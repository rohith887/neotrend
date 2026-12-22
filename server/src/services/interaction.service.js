const mongoose = require('mongoose');
const crypto = require('node:crypto');
const operations = require('./workflowOperation.service');
const Operation = require('../models/WorkflowOperation');
const { agentDefinition } = require('./disposition.service');
const Interaction = require('../models/Interaction');
const Disposition = require('../models/Disposition');
const Lead        = require('../models/Lead');
const User        = require('../models/User');
const Call        = require('../models/Call');
const Notification = require('../models/Notification');
const Activity    = require('../models/Activity');
const ApiError    = require('../utils/ApiError');
const { syncReferralStatus } = require('./referral.service');
const lifecycle   = require('./lifecycle.service');
const notificationService = require('./notification.service');
const { localClockToUtc, businessTimezone } = require('../utils/dateTime');
// RNR rules (3 attempts per lead per business calendar day) live in
// rnr.service — the single source of truth shared by the submission gate,
// the availability queue, the dashboard KPIs and the Assigned Leads drawer.
const {
  validateRnrLimits,
  validateNotReachableLimits,
  getRnrLimits,
  countRnrsForDay,
  RNR_DISPOSITION_NAME,
  NOT_REACHABLE_DISPOSITION_NAME,
  RNR_MAX_PER_DAY,
  BUSINESS_TIMEZONE,
} = require('./rnr.service');

// ── Accidental duplicate-save guard ─────────────────────────────
// Preserve the old four-second guard for callers with neither a request key
// nor a real Call ID. New callers identify an intent explicitly, and distinct
// actual calls remain distinct even within this window. Atomic Lead fencing,
// rather than this preliminary read, prevents concurrent acceptance.
const DUP_WINDOW_MS = 4000;

// ── TEMPORARY dialer integration bypass ─────────────────────────
// The dialer does not yet provide reliable answered-call evidence, so agents
// must be able to record Connected without a confirmed answered Call record.
// Set this to true (or restore the unconditional check) once the dialer
// integration is complete. Authentication, ownership, call-id matching and the
// duplicate / concurrency guards below remain enforced.
const CONNECTED_CALL_EVIDENCE_REQUIRED = false;

// ── @mention resolution ─────────────────────────────────────────
// Users that may be referenced with "@Name" inside remarks. A mention is
// stored as { user, name, role } — an identity link to a real user, not
// just the typed string. Invalid/unknown/inactive ids are skipped so a
// stray id can never block a disposition save.
const MENTIONABLE_ROLE_CODES = ['agent', 'counselor', 'supervisor'];

const resolveMentionUsers = async (mentions) => {
  const raw = Array.isArray(mentions) ? mentions.filter(Boolean) : [];
  if (!raw.length) return [];

  const seen = new Set();
  const result = [];
  for (const id of raw) {
    const key = String(id);
    if (seen.has(key)) continue;
    seen.add(key);

    let user = null;
    try {
      user = await User.findById(id).populate('role', 'name code').select('firstName lastName status').lean();
    } catch {
      user = null; // malformed ObjectId — not a mention sender error
    }
    if (!user || String(user.status) !== 'active') continue;

    const roleCode = String(user.role?.code || '').toLowerCase();
    if (!MENTIONABLE_ROLE_CODES.includes(roleCode)) continue;

    result.push({
      user: user._id,
      name: [user.firstName, user.lastName].filter(Boolean).join(' '),
      role: String(user.role?.name || '').toUpperCase(),
    });
  }
  return result;
};

// ── @mention → alert ────────────────────────────────────────────
// When a remark mentions another user (agent/counselor/supervisor), create a
// shared Notification alert addressed to that mentioned user and linked to
// this lead — the same Notification collection and 'supervisor-mention' type
// the Agent alerts already use. This keeps Agent + Counselor + Supervisor on
// one connected alert stream: if an agent (or supervisor, or another
// counselor) mentions a counselor, that counselor sees it in their Alerts.
// The actor never alerts themselves; invalid/unknown recipients are skipped.
const notifyMentionedUsers = async ({ mentionedUsers, actorId, senderName, leadId, leadRef, leadLabel, message, operationId, at }) => {
  for (const mention of mentionedUsers || []) {
    if (!mention.user || String(mention.user) === String(actorId)) continue;
    const id = operations.hash({ operationId: String(operationId), recipient: String(mention.user), type: 'mention' }).slice(0, 24);
    await Notification.updateOne({ _id: id }, { $setOnInsert: {
      user: mention.user, type: 'supervisor-mention', title: `${senderName} mentioned you`.slice(0, 200),
      body: String(message).slice(0, 1000), lead: leadId, sender: actorId, createdAt: at,
      meta: { senderName: String(senderName), leadRef: String(leadRef), leadStudent: String(leadLabel) },
    } }, { upsert: true, runValidators: true, timestamps: false });
  }
};

const DISPOSITION_TO_LEAD_STATUS = {
  'RNR':            'assigned',
  'Not Interested': 'completed',
  'Drop Lead':      'dropped',
};

// RNR never schedules a callback even if a legacy DB row has the
// requiresCallback flag set — the agent just rings again later.
const NEVER_REQUIRES_CALLBACK = new Set(['RNR']);

// Mandatory student-profile fields. Mirrors client/src/utils/leadProfile.js
// REQUIRED_PROFILE_FIELDS — the single source of truth for which fields gate
// a disposition. Enforced ONLY for dispositions flagged requiresProfile
// (currently 'Interested'), never for Callback / RNR / Not Interested.
const REQUIRED_PROFILE_FIELDS = [
  { key: 'studentName',      label: 'Student Name' },
  { key: 'countryPreferred', label: 'Country Preference' },
  { key: 'intake',           label: 'Intake' },
  { key: 'highestEducation', label: 'Highest Education' },
  { key: 'source',           label: 'Lead Type' },
];

const missingProfileFields = (lead) =>
  REQUIRED_PROFILE_FIELDS.filter(({ key }) => {
    const v = lead[key];
    if (v == null) return true;
    if (typeof v === 'string') return v.trim() === '';
    return false;
  }).map(({ label }) => label);

/**
 * Build a combined ISO datetime string from separate date + time strings.
 * Returns null when either part is missing.
 */
const buildCallbackDateTime = (date, time) => {
  if (!date || !time) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day || hour > 23 || minute > 59) return null;
  return localClockToUtc(businessTimezone, year, month, day, hour, minute);
};

/**
 * Create a new Interaction document and update the parent Lead accordingly.
 *
 * @param {ObjectId} agentId   - req.user._id
 * @param {string}   roleName  - req.role.name (ownership enforcement)
 * @param {object}   payload   - validated body from controller
 */
const prepareInteraction = async (agentId, roleName, payload, entity, keyed) => {
  const {
    leadId,
    dispositionId,
    interestLevel = null,
    remarks       = '',
    callbackDate  = '',
    callbackTime  = '',
    education     = null,
    reference     = null,
    durationSec   = 0,
    mentions      = undefined,
    callId        = null,
    catalog,
    qualifyForCounselor = false,
    applicationId = null,
  } = payload;

  // ── Validate referenced documents exist ─────────────────────
  let [storedLead, disposition] = await Promise.all([
    Lead.findById(leadId).select('+dispositionOperation').lean(),
    Disposition.findById(dispositionId),
  ]);
  // Business validation retains Mongoose defaults, but the acceptance fence
  // must compare the actual stored values. Legacy Leads can lack fields added
  // with defaults later; a hydrated default is not a concurrent DB change.
  let lead = storedLead ? Lead.hydrate(storedLead) : null;

  if (!lead)        throw new ApiError(404, 'Lead not found');
  if (!disposition) throw new ApiError(404, 'Disposition not found');
  if (!disposition.isActive) throw new ApiError(400, 'This disposition is inactive');
  const standard = agentDefinition(disposition);
  if (catalog !== undefined && catalog !== 'agent') throw new ApiError(400, 'Invalid disposition catalog');
  if (catalog === 'agent' && !standard) throw new ApiError(400, 'Select a supported Agent call status');
  if (typeof qualifyForCounselor !== 'boolean') throw new ApiError(400, 'Invalid qualification decision');
  if (qualifyForCounselor && !standard) throw new ApiError(400, 'Qualification decision requires a standardized call status');
  if (standard && qualifyForCounselor && !standard.allowsQualification) throw new ApiError(400, 'This outcome cannot qualify a student');
  if (standard && !qualifyForCounselor && interestLevel) throw new ApiError(400, 'Record a separate qualification decision before setting priority');
  if (standard && qualifyForCounselor && !['P1', 'P2', 'P3'].includes(interestLevel)) throw new ApiError(400, 'Select a qualification priority');
  let application = null;
  if (applicationId) {
    if (!standard?.applicationContext || !mongoose.isValidObjectId(applicationId)) throw new ApiError(400, 'Invalid application context');
    application = await require('../models/Application').findOne({ _id: applicationId, lead: lead._id }).select('_id').lean();
    if (!application) throw new ApiError(400, 'Application does not belong to this student');
  }

  // Check the same Lead snapshot that supplies the acceptance fence. Checking
  // an earlier read would let a command prepared across another acceptance
  // replace its head while its Interaction is still awaiting recovery.
  if (lead.dispositionOperation) {
    const previous = await Operation.findById(lead.dispositionOperation).lean();
    if (previous && previous.state !== 'complete') {
      const recovered = await operations.reconcileOne(previous._id);
      if (recovered?.state !== 'complete') throw new ApiError(409, 'Previous disposition is committed; related updates are pending. Retry shortly.', undefined, 'IDEMPOTENCY_PREVIOUS_PENDING');
      storedLead = await Lead.findById(leadId).select('+dispositionOperation').lean();
      lead = storedLead ? Lead.hydrate(storedLead) : null;
      if (!lead || String(lead.dispositionOperation) !== String(previous._id)) {
        throw new ApiError(409, 'Another disposition was accepted. Reload before starting a new request.');
      }
    }
  }

  // ── Ownership guard — agents/counselors can only log calls on their own leads ──
  const upperRole  = String(roleName).toUpperCase();
  if (upperRole === 'COUNSELOR') await require('./counselorAccess.service').assertStudent(agentId, lead._id);
  const isSupervisor = upperRole === 'SUPERVISOR';
  const isCounselor  = upperRole === 'COUNSELOR';
  const isAssigned   = lead.assignedTo && String(lead.assignedTo) === String(agentId);
  const isFetchedBy  = lead.fetchedBy  && String(lead.fetchedBy)  === String(agentId);
  if (!isSupervisor && !isCounselor && !isAssigned && !isFetchedBy) {
    throw new ApiError(403, 'Forbidden: you are not assigned to this lead');
  }

  // ── Click-to-call linkage ─────────────────────────────────────
  // When the disposition save carries the caller's callId (the Call._id the
  // click-to-call created for THIS agent + lead), the interaction is linked
  // back to the live call so the chain Lead → Call → Disposition → Call
  // Assist Feedback stays complete. Wrong/mismatched call ids are rejected
  // rather than silently mis-linked.
  let callRefId = null;
  let linkedCall = null;
  if (callId) {
    const call = await Call.findOne({ _id: callId, agent: agentId, lead: lead._id });
    if (!call) throw new ApiError(400, 'Invalid call reference for this lead');
    if (call.interaction || await Interaction.exists({ call: call._id })) throw new ApiError(409, 'This call already has a disposition');
    callRefId = call._id;
    linkedCall = call;
  }
  const answered = Boolean(linkedCall?.answeredAt || ['answered', 'connected'].includes(linkedCall?.status));
  if (CONNECTED_CALL_EVIDENCE_REQUIRED && standard?.code === 'CONNECTED' && !answered) {
    throw new ApiError(400, 'Connected requires this student\'s answered call');
  }

  // ── RNR daily limit ─────────────────────────────────────────
  // Enforce max 3 RNR callback attempts per lead per calendar day.
  // There is no minimum interval between attempts. Only applies to RNR
  // dispositions — all other dispositions pass through unaffected.
  if (disposition.name === RNR_DISPOSITION_NAME) {
    await validateRnrLimits(lead._id);
  }
  // ── Not Reachable daily limit ─────────────────────────────
  // Separate, independent allowance: a lead with 2 RNRs today still gets its
  // full 3 Not Reachable attempts, and vice versa. The counters are never
  // combined. Blocking only prevents a further attempt today — the existing
  // interactions and the lead's latest disposition are left untouched.
  if (disposition.name === NOT_REACHABLE_DISPOSITION_NAME) {
    await validateNotReachableLimits(lead._id);
  }

  // ── Accidental duplicate-save guard ───────────────────────────
  // Reject a second interaction for the same lead + disposition from the
  // same agent created within the duplicate window. See DUP_WINDOW_MS.
  {
    const dupStart = new Date(Date.now() - DUP_WINDOW_MS);
    const recentDup = await Interaction.findOne({
      lead: lead._id,
      agent: agentId,
      disposition: disposition._id,
      // An actual different Call ID is a distinct attempt, even seconds later.
      ...(callRefId ? { call: callRefId } : {}),
      calledAt: { $gte: dupStart },
    }).sort({ calledAt: -1 }).lean();
    if (!keyed && recentDup) {
      throw new ApiError(
        400,
        'This disposition was just saved for this lead. Avoid submitting the same disposition twice in quick succession.'
      );
    }
  }

  // ── Drop Lead disposition rules ────────────────────────────────
  // A 'Drop Lead' submission is a SUPERVISOR-GATED request, not a silent drop.
  // The lead first enters a 'drop-requested' (Drop Pending) state and every
  // supervisor gets a drop-request alert to Approve (→ truly dropped, still
  // revivable) or Deny (→ back to the active working state). While pending,
  // no other disposition may be saved on the lead — it is on hold awaiting
  // the supervisor's decision. A reason is mandatory and double requests are
  // rejected (no duplicate alerts for the same drop attempt).
  const dropState = String(lead.dropStatus || 'active');
  if (dropState === 'drop-requested') {
    throw new ApiError(409, 'This lead has a pending Drop Lead request awaiting supervisor approval.');
  }
  if (disposition.name === 'Drop Lead') {
    if (dropState === 'dropped' || String(lead.status || '') === 'dropped') {
      throw new ApiError(409, 'This lead is already dropped. Revive it to continue working it.');
    }
    const dropReason = String(remarks || '').trim();
    if (!dropReason) {
      throw new ApiError(400, 'A drop reason is required — please explain why this lead is being dropped.');
    }
  }

  // Journey position BEFORE this call — the transition's previousStage.
  const previousStage = lifecycle.deriveStage(lead);
  const priorCalls = await Interaction.countDocuments({ lead: lead._id });

  // ── Mandatory student profile (only when the disposition requires it) ──
  // Mirror of the frontend gate — Callback / RNR / Not Interested submit
  // even with an incomplete profile. Interested blocks until the profile
  // fields are filled in.
  if (standard ? qualifyForCounselor : disposition.requiresProfile) {
    const missing = missingProfileFields(lead);
    if (missing.length) {
      throw new ApiError(
        400,
        `Complete the student profile before submitting this disposition. Missing: ${missing.join(', ')}`
      );
    }
  }

  // ── Build callbackDateTime ───────────────────────────────────
  if (standard && !standard.requiresCallback && (callbackDate || callbackTime)) throw new ApiError(400, 'This status does not schedule a callback');
  const callbackDateTime = buildCallbackDateTime(callbackDate, callbackTime);

  const needsCallback = disposition.requiresCallback && !NEVER_REQUIRES_CALLBACK.has(disposition.name);
  if (needsCallback && !callbackDateTime) {
    throw new ApiError(400, 'Callback date and time are required for this disposition');
  }

  // Callback date must not be in the past
  if (callbackDateTime && callbackDateTime < new Date()) {
    throw new ApiError(400, 'Callback date/time cannot be in the past');
  }

  // Resolve @mention recipients once — stored on the Interaction and used to
  // emit connected alerts to the mentioned users (see notifyMentionedUsers).
  const mentionedUsers = await resolveMentionUsers(mentions);

  const interaction = new Interaction({
    _id: entity,
    lead: lead._id,
    agent: agentId,
    call: callRefId || undefined,
    disposition: disposition._id,
    dispositionName: disposition.name,
    ...(standard ? { dispositionCode: standard.code, qualificationDecision: qualifyForCounselor,
      connectionOutcome: !['RNR', 'NOT_REACHABLE'].includes(standard.code) && answered ? 'connected' : 'not-connected' } : {}),
    application: application?._id,
    dispositionType: disposition.type,
    dispositionPriority: disposition.priority,
    interestLevel: interestLevel || null,
    remarks: remarks || undefined,
    mentionedUsers: mentionedUsers || undefined,
    callbackDate: callbackDate || undefined,
    callbackTime: callbackTime || undefined,
    callbackDateTime: callbackDateTime || undefined,
    education: education || undefined,
    reference: reference || undefined,
    durationSec: Number.isFinite(durationSec) ? Math.max(0, Math.round(durationSec)) : 0,
    calledAt: new Date(),
  });

  const newStatus = standard && !needsCallback
    ? (qualifyForCounselor ? 'in-progress' : standard.code === 'NOT_ELIGIBLE' ? 'completed'
      : standard.code === 'RNR' || ['fetched', 'callback'].includes(lead.status) ? 'assigned' : lead.status)
    : needsCallback
    ? 'callback'
    : (DISPOSITION_TO_LEAD_STATUS[disposition.name] || 'in-progress');

  // Drop Lead is now a SUPERVISOR-GATED soft-drop request, not a silent drop:
  //   active → (Drop Lead saved) → drop-requested / Drop Pending → supervisor
  //   approves → dropped (revivable) OR denies → back to the active state.
  // At request time the working status is preserved (never flipped to
  // 'dropped'); the pre-drop snapshot (droppedFromStatus/Disposition) is taken
  // by the supervisor's Approve action, and the REQUESTED event is appended to
  // dropHistory. Pending leads are held out of the active queues.
  const isDropLead = disposition.name === 'Drop Lead';
  const setFields = {
    currentDisposition: disposition._id,
    // Only write an explicit qualification priority. A submission without one
    // must not overwrite a concurrent profile edit with a stale capture.
    ...(interestLevel ? { interestLevel } : {}),
    // Preserve the current working status for a pending drop; other
    // dispositions advance status as before.
    status:             isDropLead ? (lead.status || 'assigned') : newStatus,
    lastCallAt:         new Date(),
    // Release the cross-agent lock so the lead can be re-fetched
    // (by the same agent for callbacks/RNRs, or reassigned by a supervisor).
    fetchedBy:          null,
    fetchedAt:          null,
    ...(newStatus === 'completed' && !standard ? { submittedAt: new Date(), submittedBy: agentId } : {}),
  };
  // Stamp first qualification without changing disposition, Agent ownership,
  // callback limits, or the lifecycle transition below. Legacy history supplies
  // the original timestamp when this record qualified before queue support.
  const queueAccess = require('./counselorAccess.service');
  if (isCounselor && (lead.counselingStatus || 'not-started') === 'not-started' &&
      (qualifyForCounselor || disposition.name === 'Interested' || ['P1', 'P2', 'P3'].includes(disposition.priority))) {
    setFields.counselingStatus = 'in-progress';
  }
  if (!lead.counselorEligibleAt && !isDropLead && (standard ? qualifyForCounselor : require('../utils/agentLeadBucketRules').isQualified({
    ...lead.toObject(), status: newStatus, _disposition: disposition, _latestInteraction: { dispositionName: disposition.name },
  }))) {
    const [priorQualification] = await queueAccess.snapshot({ _id: lead._id });
    setFields.counselorEligibleAt = queueAccess.eligibleAt({ ...priorQualification, lastCallAt: new Date(),
      lifecycleUpdatedAt: null, assignedAt: null, counselorAssignedAt: null });
  }
  const pushFields = {
    // Audit trail — every disposition change is recorded on the lead.
    dispositionHistory: {
      disposition: disposition._id,
      dispositionName: disposition.name,
      note: remarks || undefined,
      changedBy: agentId,
      changedAt: new Date(),
    },
  };
  if (isDropLead) {
    setFields.dropStatus = 'drop-requested';
    pushFields.dropHistory = {
      action: 'REQUESTED',
      by: agentId,
      reason: String(remarks || '').trim(),
      at: new Date(),
    };
  }

  const targetStage = standard ? (qualifyForCounselor ? 'INTERESTED' : null)
    : lifecycle.stageFromDisposition({ disposition, callIndex: priorCalls + 1, currentStage: previousStage });
  // Freeze the command in the private receipt before attempting the atomic
  // Lead fence. Recovery never guesses a command from similar-looking data.
  return { doc: interaction, effects: { dispositionName: disposition.name, targetStage }, command: {
    interaction: interaction.toObject(), setFields, pushFields,
    targetStage, isDropLead, role: upperRole, followUpType: standard?.taskType || null,
    dropRecipients: isDropLead ? await (async () => {
      const role = await require('../models/Role').findOne({ name: 'SUPERVISOR', isActive: true }).select('_id').lean();
      return role ? (await User.find({ role: role._id, status: 'active' }).select('_id').lean()).map(user => user._id) : [];
    })() : [],
    guard: { updatedAt: storedLead.updatedAt, previous: storedLead.dispositionOperation || null,
      assignedTo: storedLead.assignedTo || null, fetchedBy: storedLead.fetchedBy || null,
      counselorAssigned: storedLead.counselorAssigned || null, counselorAssignedAt: storedLead.counselorAssignedAt || null,
      status: storedLead.status ?? null, currentDisposition: storedLead.currentDisposition || null,
      lifecycleStage: storedLead.lifecycleStage ?? null, dropStatus: storedLead.dropStatus ?? null,
      interestLevel: storedLead.interestLevel ?? null, counselingStatus: storedLead.counselingStatus ?? null,
      counselorEligibleAt: storedLead.counselorEligibleAt ?? null },
  } };
};

const assertOwner = async (agentId, roleName, leadId, { replay = false } = {}) => {
  if (!mongoose.isValidObjectId(leadId)) throw new ApiError(400, 'Invalid lead id');
  const lead = await Lead.findById(leadId).select('+dispositionOperation');
  if (!lead) throw new ApiError(404, 'Lead not found');
  const role = String(roleName).toUpperCase();
  if (role === 'COUNSELOR') {
    const access = require('./counselorAccess.service');
    const snapshot = await access.assertStudent(agentId, leadId, { active: !replay });
    // A committed Not Interested/Drop outcome can itself close the student.
    // Reading that receipt is allowed only while the same claim remains live;
    // preparation and acceptance still enforce all active-workflow gates.
    if (!access.owns(snapshot, agentId)) throw new ApiError(403, 'Fetch Student to claim this student before taking action');
  }
  if (!['COUNSELOR', 'SUPERVISOR'].includes(role) &&
      ![lead.assignedTo, lead.fetchedBy].some(id => String(id || '') === String(agentId))) {
    throw new ApiError(403, 'Forbidden: you are not assigned to this lead');
  }
  return lead;
};

const createInteraction = async (agentId, roleName, payload, requestKey) => {
  // Authorization is checked on every replay, before looking up its receipt.
  await assertOwner(agentId, roleName, payload.leadId, { replay: true });
  const input = Object.fromEntries(['leadId', 'dispositionId', 'interestLevel', 'remarks', 'callbackDate', 'callbackTime',
    'education', 'reference', 'durationSec', 'mentions', 'callId', 'catalog', 'qualifyForCounselor', 'applicationId'].filter(key => payload[key] !== undefined).map(key => [key, payload[key]]));
  const key = requestKey || (payload.callId ? `call:${payload.callId}` : crypto.randomUUID());
  const result = await operations.run({ actor: agentId, scope: 'interaction:create', key, payload: input,
    model: 'Interaction', lead: payload.leadId, action: 'created', prepare: entity =>
      prepareInteraction(agentId, roleName, input, entity, Boolean(requestKey || payload.callId)) });
  const interaction = await Interaction.findById(result.id).lean();
  return { interaction, lead: await lifecycle.populatedLead(Lead.findById(payload.leadId)),
    propagation: result.propagation, replayed: result.replayed };
};

const loadCommand = async op => {
  const receipt = await Operation.findById(op._id).select('+command').lean();
  if (!receipt?.command) throw new Error('Disposition recovery command unavailable');
  return receipt.command;
};
const persistInteraction = async (op, command) => {
  const values = { ...command.interaction, lastMutation: op._id, createdAt: op.createdAt, updatedAt: op.createdAt };
  await Interaction.updateOne({ _id: op.entity }, { $setOnInsert: values }, { upsert: true, runValidators: true, timestamps: false });
};
// Structured, PII-free diagnostics for a rejected acceptance fence. Only
// identifiers and the names of the fields that differ are emitted; student
// name/contact/remarks never enter this payload.
const conflictFields = ['dispositionOperation', 'assignedTo', 'fetchedBy', 'status',
  'currentDisposition', 'lifecycleStage', 'dropStatus', 'counselorAssigned', 'counselorAssignedAt',
  'interestLevel', 'counselingStatus', 'counselorEligibleAt'];
const conflictValue = value => value == null ? null
  : value instanceof Date ? value.toISOString()
    : typeof value === 'object' && mongoose.isValidObjectId(value) ? String(value) : value;
const sameValue = (left, right) => String(left ?? '') === String(right ?? '');
const logLeadConflict = async (op, command, guard) => {
  try {
    const actual = await Lead.findById(op.lead).select('+dispositionOperation').lean();
    const mismatches = actual ? conflictFields
      .map(field => ({ field, expected: conflictValue(guard[field === 'dispositionOperation' ? 'previous' : field]),
        actual: conflictValue(actual[field]) }))
      .filter(item => !sameValue(item.expected, item.actual)) : [];
    console.warn('[disposition-conflict]', JSON.stringify({
      operationId: String(op._id), operationState: op.state, leadId: String(op.lead),
      actorId: String(op.actor), role: command.role, reason: actual ? 'fence-mismatch' : 'lead-missing',
      updatedAtChanged: actual ? !sameValue(guard.updatedAt, actual.updatedAt) : null,
      mismatches,
    }));
  } catch (diagnosticError) {
    console.warn('[disposition-conflict]', JSON.stringify({
      operationId: String(op._id), leadId: String(op.lead), actorId: String(op.actor),
      role: command.role, reason: 'diagnostics-unavailable', error: diagnosticError.name,
    }));
  }
};

const commitOperation = async op => {
  const owned = await Operation.exists({ _id: op._id, owner: op.owner, state: 'committing' });
  if (!owned) throw new ApiError(409, 'This request lease changed before it could be committed.', undefined, 'IDEMPOTENCY_IN_PROGRESS');
  const command = await loadCommand(op);
  await assertOwner(op.actor, command.role, op.lead);
  const { guard } = command;
  const callback = command.interaction.callbackDateTime;
  if (callback && new Date(callback) < new Date()) throw new ApiError(400, 'Callback date/time cannot be in the past');
  // Fresh assertStudent above validates the live claim (including an active
  // call). The optimistic fence uses disposition-relevant identity only:
  //  • the renewable lease timestamp is deliberately absent (a heartbeat or
  //    renewal must never invalidate an authorized in-flight submission);
  //  • updatedAt is deliberately absent (an unrelated profile/assessment edit
  //    must not block a disposition) — every field this command writes is
  //    fenced explicitly, including interest/counseling state.
  const filter = { _id: op.lead, dispositionOperation: guard.previous,
    assignedTo: guard.assignedTo, fetchedBy: guard.fetchedBy,
    status: guard.status, currentDisposition: guard.currentDisposition,
    lifecycleStage: guard.lifecycleStage, dropStatus: guard.dropStatus,
    interestLevel: guard.interestLevel, counselingStatus: guard.counselingStatus,
    counselorEligibleAt: guard.counselorEligibleAt };
  if (command.role === 'COUNSELOR') Object.assign(filter, {
    counselorAssigned: guard.counselorAssigned, counselorAssignedAt: guard.counselorAssignedAt,
  });
  const accepted = await Lead.updateOne(filter, { $set: { ...command.setFields, dispositionOperation: op._id }, $push: command.pushFields });
  if (!accepted.matchedCount) {
    await logLeadConflict(op, command, guard);
    throw new ApiError(409, 'Lead or ownership changed while saving the disposition. Reload before starting a new request.', undefined, 'LEAD_CONFLICT');
  }
  // Replica set: receipt + Lead + Interaction commit together. Standalone:
  // the Lead marker proves acceptance and the private receipt is its outbox.
  await persistInteraction(op, command);
};

const deliverOperation = async op => {
  const command = await loadCommand(op);
  await persistInteraction(op, command);
  const interaction = await Interaction.findById(op.entity).lean();
  const lead = await Lead.findById(op.lead).lean();
  if (!lead) throw new Error('Disposition lead unavailable');
  if (interaction.call) {
    const linked = await Call.updateOne({ _id: interaction.call, agent: op.actor, lead: op.lead,
      $or: [{ interaction: null }, { interaction: op.entity }] }, { $set: { interaction: op.entity } });
    if (!linked.matchedCount) throw new Error('Disposition call link changed');
  }
  if (command.targetStage) await lifecycle.applyTransition({ leadId: op.lead, actorId: op.actor,
    toStage: command.targetStage, source: 'disposition', forwardOnly: command.targetStage !== 'NOT_INTERESTED',
    note: interaction.remarks || undefined, durable: true, dispositionOperation: op._id });
  await Activity.updateOne({ _id: op._id }, { $setOnInsert: {
    user: op.actor, type: 'DISPOSITION_SAVED', lead: op.lead, createdAt: interaction.calledAt,
    metadata: { dispositionName: interaction.dispositionName, interactionId: String(op.entity), leadRef: lead.referenceId,
      ...(interaction.dispositionCode ? { dispositionCode: interaction.dispositionCode, qualificationDecision: interaction.qualificationDecision,
        applicationId: interaction.application ? String(interaction.application) : null } : {}) },
  } }, { upsert: true, timestamps: false });
  if (command.followUpType) {
    const taskId = operations.hash({ interaction: String(op.entity), effect: 'follow-up' }).slice(0, 24);
    await require('../models/Task').updateOne({ _id: taskId }, { $setOnInsert: {
      title: interaction.dispositionName, description: interaction.remarks || '', type: command.followUpType,
      priority: 'P3', lead: op.lead, application: interaction.application || null,
      sourceInteraction: op.entity, assignedTo: op.actor, assignedBy: op.actor,
      dueAt: interaction.callbackDateTime, createdAt: interaction.calledAt,
      status: interaction.callbackCompletedAt ? 'done' : 'pending', completedAt: interaction.callbackCompletedAt || null,
    } }, { upsert: true, runValidators: true, timestamps: false });
  }
  const actor = await User.findById(op.actor).select('firstName lastName email').lean();
  const senderName = actor ? [actor.firstName, actor.lastName].filter(Boolean).join(' ') || actor.email : 'A team member';
  await notifyMentionedUsers({ mentionedUsers: interaction.mentionedUsers, actorId: op.actor, senderName,
    leadId: op.lead, leadRef: lead.referenceId, leadLabel: lead.studentName,
    message: interaction.remarks || 'You were mentioned on this lead', operationId: op._id, at: interaction.calledAt });
  if (command.isDropLead) await notificationService.createDropRequestAlert({ leadId: op.lead, referenceId: lead.referenceId,
    studentName: lead.studentName, actorId: op.actor, actorName: senderName, reason: interaction.remarks,
    operationId: op._id, at: interaction.calledAt, recipientIds: command.dropRecipients });
  // This preexisting optional mirror remains best effort; it is not an
  // exactly-once transport or a prerequisite for disposition acceptance.
  await syncReferralStatus(op.lead, op.actor);
};

/**
 * List interactions for a given lead (supervisor / reporting use).
 */
const listByLead = async (leadId) => {
  const docs = await Interaction.find({ lead: leadId })
    .sort({ calledAt: -1 })
    .populate('agent',       'firstName lastName email')
    .populate('disposition', 'name label color')
    .lean();
  return docs;
};

module.exports = {
  createInteraction,
  commitOperation,
  deliverOperation,
  listByLead,
  buildCallbackDateTime,
  validateRnrLimits,
  getRnrLimits,
  countRnrsForDay,
  RNR_MAX_PER_DAY,
  BUSINESS_TIMEZONE,
};
