const mongoose = require('mongoose');
const StudyCycle = require('../models/StudyCycle');
const Application = require('../models/Application');
const Lead = require('../models/Lead');
const Activity = require('../models/Activity');
const ApiError = require('../utils/ApiError');
const config = require('../config');
const identity = require('../utils/applicationIdentity');
const operations = require('./workflowOperation.service');
const access = require('./counselorAccess.service');

/* ==========================================================================
   STUDY CYCLE SERVICE
   --------------------------------------------------------------------------
   • A cycle never owns anything. Authorization is the candidate's current
     owner: a Counselor with an assignment (or valid queue lease at the first
     cycle) or a Supervisor. Agents can read, never write.
   • The first cycle promotes a VALID queue lease to a durable assignment.
     An expired lease is never promoted; an explicit handoff is required.
   • Promotion runs immediately before the cycle's primary write inside the
     operation journal. On a replica set both sit in one transaction. On
     standalone MongoDB a definite failure, an interrupted commit or recovery
     of an abandoned receipt calls compensatePromotion(), which only reverts a
     promotion that still points at a cycle that does not exist.
   ========================================================================== */

const NON_TERMINAL_APP_STATUSES = ['Draft', 'Preparing', 'Documents Pending', 'Ready to Submit', 'Submitted', 'Under Review'];
const idOf = value => String(value?._id || value || '');
const isWritableRole = req => ['counselor', 'supervisor'].includes(access.roleCode(req));

const enabled = () => config.studyCycles?.enabled === true;
const assertEnabled = () => {
  if (!enabled()) throw new ApiError(404, 'Study cycles are not enabled', undefined, 'FEATURE_DISABLED');
};
const assertWriter = req => {
  if (!isWritableRole(req)) {
    throw new ApiError(403, 'Only the owning Counselor or a Supervisor can create or change study cycles and applications. Hand the student to a Counselor first.', undefined, 'ROLE_NOT_PERMITTED');
  }
};
const assertValidId = (value, label) => {
  if (!mongoose.isValidObjectId(String(value))) throw new ApiError(400, `${label} must be a valid id`);
};

// Snapshot of the candidate with the caller's access enforced. Counselors go
// through the existing processing guard; Supervisors may act on any student.
const loadLead = async (req, leadId, { active = true } = {}) => {
  assertValidId(leadId, 'Student');
  const role = access.roleCode(req);
  if (role === 'counselor') return access.assertForReq(req, leadId, { active, processing: true });
  await access.assertForReq(req, leadId); // Agents: own students only.
  const [lead] = await access.snapshot({ _id: access.validId(leadId) });
  if (!lead) throw new ApiError(404, 'Student not found');
  if (active && access.closed(lead)) throw new ApiError(409, 'This student is closed or paused. A Supervisor must reopen the student first.', undefined, 'STUDENT_CLOSED');
  return lead;
};

/* ── Ownership promotion ───────────────────────────────────────────────── */

// Decide, without writing, how ownership will be satisfied. The plan is stored
// in the operation receipt BEFORE any write so recovery can undo it.
const ownershipPlan = async (lead, req, cycleId) => {
  const role = access.roleCode(req);
  const assigned = access.assignedCounselor(lead);
  const expiry = lead.counselorClaimExpiresAt ? new Date(lead.counselorClaimExpiresAt) : null;
  if (role === 'supervisor') {
    if (!assigned || expiry) {
      throw new ApiError(409, 'This student has no durable Counselor owner. Assign a Counselor (explicit handover) before creating a study cycle.', undefined, 'ASSIGN_COUNSELOR_FIRST');
    }
    return { needed: false };
  }
  if (assigned !== String(req.user._id)) throw new ApiError(403, 'This student is not assigned to you for processing');
  const marker = lead.ownershipPromotedByCycle ? String(lead.ownershipPromotedByCycle) : '';
  if (!expiry) {
    if (!marker) return { needed: false };
    if (marker === String(cycleId)) {
      // Retry of this very operation after its promotion already happened.
      return { needed: true, resumed: true, userId: String(req.user._id), previousExpiresAt: lead.ownershipPromotedFromExpiry || null };
    }
    // A promotion whose cycle never materialised (interrupted standalone commit).
    if (!await StudyCycle.exists({ lead: lead._id })) {
      return { adopt: { from: marker }, userId: String(req.user._id), previousExpiresAt: lead.ownershipPromotedFromExpiry || null };
    }
    return { needed: false };
  }
  if (expiry <= new Date()) {
    throw new ApiError(409, 'Your queue claim on this student has expired. Ask an Agent or Supervisor for an explicit handover before creating a study cycle.', undefined, 'HANDOFF_REQUIRED');
  }
  return { needed: true, userId: String(req.user._id), assignedAt: lead.counselorAssignedAt || null, previousExpiresAt: expiry };
};

const promotionFields = (cycleId, previousExpiresAt, now) => ({
  counselorClaimExpiresAt: null, ownershipPromotedAt: now, ownershipPromotedByCycle: cycleId,
  ownershipPromotedFromExpiry: previousExpiresAt ? new Date(previousExpiresAt) : null,
});

// Runs inside the journal commit, immediately before the cycle is saved.
const applyPromotion = async (plan, leadId, cycleId, userId) => {
  if (!plan.needed && !plan.adopt) return;
  const me = String(userId);
  const reread = () => Lead.findById(leadId).select('counselorAssigned counselorClaimExpiresAt ownershipPromotedByCycle').lean();
  if (plan.resumed) {
    const lead = await reread();
    if (!lead || String(lead.counselorAssigned) !== me || lead.counselorClaimExpiresAt || String(lead.ownershipPromotedByCycle) !== String(cycleId)) {
      throw new ApiError(409, 'Ownership changed while this request was pending. Reload and retry.', undefined, 'OWNERSHIP_CHANGED');
    }
    return;
  }
  const now = new Date();
  const filter = plan.adopt
    ? { _id: leadId, counselorAssigned: me, counselorClaimExpiresAt: null, ownershipPromotedByCycle: plan.adopt.from }
    : { _id: leadId, counselorAssigned: me, counselorAssignedAt: plan.assignedAt, counselorClaimExpiresAt: { $gt: now } };
  const written = await Lead.updateOne(filter, {
    $set: plan.adopt ? { ownershipPromotedByCycle: cycleId } : promotionFields(cycleId, plan.previousExpiresAt, now),
  }, { timestamps: false });
  if (written.matchedCount) return;
  // Lost the compare-and-set: succeed only if the candidate is already durably mine.
  const lead = await reread();
  if (lead && String(lead.counselorAssigned) === me && !lead.counselorClaimExpiresAt) return;
  throw new ApiError(409, plan.adopt ? 'Ownership changed while this request was pending. Reload and retry.'
    : 'Your queue claim on this student ended. Ask an Agent or Supervisor for an explicit handover before creating a study cycle.',
  undefined, plan.adopt ? 'OWNERSHIP_CHANGED' : 'HANDOFF_REQUIRED');
};

/* Undo a promotion whose cycle never committed. Safe by construction: it only
   matches while the Lead still names THIS cycle as the promoter, and never
   runs if any cycle exists for the candidate. Callers hold the receipt lease,
   so a same-key retry cannot interleave. */
const compensatePromotion = async op => {
  const plan = op.effects?.promotion;
  if (!plan || (!plan.needed && !plan.adopt)) return false;
  if (await StudyCycle.exists({ $or: [{ _id: op.entity }, { lead: op.lead }] })) return false;
  const reverted = await Lead.updateOne(
    { _id: op.lead, counselorAssigned: plan.userId, ownershipPromotedByCycle: op.entity, counselorClaimExpiresAt: null },
    { $set: { counselorClaimExpiresAt: plan.previousExpiresAt ? new Date(plan.previousExpiresAt) : new Date(0),
      ownershipPromotedAt: null, ownershipPromotedByCycle: null, ownershipPromotedFromExpiry: null } },
    { timestamps: false });
  return reverted.matchedCount > 0;
};

/* ── Views ─────────────────────────────────────────────────────────────── */

const view = cycle => {
  const { lastMutation, openKey, ...rest } = cycle;
  return rest;
};
const withCounts = async cycles => {
  if (!cycles.length) return [];
  const rows = await Application.aggregate([
    { $match: { cycle: { $in: cycles.map(cycle => cycle._id) } } },
    { $group: { _id: { cycle: '$cycle', status: '$status' }, n: { $sum: 1 } } },
  ]);
  const counts = new Map();
  for (const row of rows) {
    const entry = counts.get(String(row._id.cycle)) || { total: 0, active: 0, byStatus: {} };
    entry.total += row.n; entry.byStatus[row._id.status] = row.n;
    if (Application.APPLICATION_ACTIVE_STATUSES.includes(row._id.status)) entry.active += row.n;
    counts.set(String(row._id.cycle), entry);
  }
  return cycles.map(cycle => ({ ...view(cycle), applications: counts.get(String(cycle._id)) || { total: 0, active: 0, byStatus: {} } }));
};
const withPropagation = async cycles => {
  const ids = cycles.map(cycle => cycle.lastMutation).filter(Boolean);
  const receipts = ids.length ? await require('../models/WorkflowOperation').find({ _id: { $in: ids } }).select('state').lean() : [];
  const states = new Map(receipts.map(receipt => [String(receipt._id), receipt.state]));
  return cycles.map(cycle => ({ ...cycle, propagation: { status: cycle.lastMutation && states.has(String(cycle.lastMutation)) &&
    states.get(String(cycle.lastMutation)) !== 'complete' ? 'pending' : 'complete', primaryCommitted: true } }));
};
const populated = async id => {
  const cycle = await StudyCycle.findById(id).select('+lastMutation').lean();
  return cycle ? (await withCounts(await withPropagation([cycle])))[0] : null;
};
const result = async op => ({
  cycle: await populated(op.id),
  lead: await require('./lifecycle.service').populatedLead(Lead.findById((await StudyCycle.findById(op.id).select('lead').lean()).lead)),
  propagation: op.propagation,
});

/* ── Reads ─────────────────────────────────────────────────────────────── */

const list = async ({ leadId, req }) => {
  assertEnabled();
  const lead = await loadLead(req, leadId, { active: false });
  const cycles = await StudyCycle.find({ lead: leadId }).select('+lastMutation').sort({ createdAt: -1 }).lean();
  return {
    cycles: await withCounts(await withPropagation(cycles)),
    ownership: {
      durable: Boolean(access.assignedCounselor(lead)) && !lead.counselorClaimExpiresAt,
      leased: Boolean(lead.counselorClaimExpiresAt),
      promotedAt: lead.ownershipPromotedAt || null,
    },
    canWrite: isWritableRole(req) && (access.roleCode(req) === 'supervisor' || access.processingOwns(lead, req.user._id)) && !access.closed(lead),
  };
};
const getById = async ({ leadId, cycleId, req }) => {
  assertEnabled();
  assertValidId(cycleId, 'Study cycle');
  await loadLead(req, leadId, { active: false });
  const cycle = await StudyCycle.findOne({ _id: cycleId, lead: leadId }).select('+lastMutation').lean();
  if (!cycle) throw new ApiError(404, 'Study cycle not found');
  return { cycle: (await withCounts(await withPropagation([cycle])))[0] };
};

/* ── Writes ────────────────────────────────────────────────────────────── */

const create = async ({ leadId, body = {}, req }) => {
  assertEnabled();
  assertWriter(req);
  assertValidId(leadId, 'Student');
  const target = identity.intakeField(body.target, 'Target intake');
  const kind = body.kind === undefined ? 'initial' : String(body.kind);
  if (!StudyCycle.CYCLE_KINDS.includes(kind)) throw new ApiError(422, `kind must be one of: ${StudyCycle.CYCLE_KINDS.join(', ')}`);
  const predecessor = body.predecessor ? String(body.predecessor) : null;
  if (predecessor) assertValidId(predecessor, 'Predecessor cycle');
  if (kind === 'initial' && predecessor) throw new ApiError(422, 'An initial cycle cannot have a predecessor');
  if (kind === 'deferral' && !predecessor) throw new ApiError(422, 'A deferral cycle requires the cycle it continues');
  const label = identity.cleanText(body.label).slice(0, 80);
  const payload = { target: { term: identity.normalizeText(target.term), year: target.year }, kind, predecessor, label };

  return result(await operations.run({
    actor: req.user._id, key: operations.keyFrom(req), scope: `studycycle:create:${leadId}`,
    model: 'StudyCycle', lead: leadId, action: 'created', payload,
    prepare: async id => {
      const lead = await loadLead(req, leadId);
      if (predecessor) {
        const previous = await StudyCycle.findOne({ _id: predecessor, lead: leadId }).select('status').lean();
        if (!previous) throw new ApiError(404, 'Predecessor cycle not found for this student');
        if (kind === 'deferral' && !StudyCycle.CYCLE_OPEN_STATUSES.includes(previous.status)) {
          throw new ApiError(409, 'A deferral cycle must continue an Open or OnHold cycle');
        }
      }
      const doc = new StudyCycle({ _id: id, lead: leadId, label, target, kind, predecessor, status: 'Open', createdBy: req.user._id });
      await doc.validate();
      const existing = await StudyCycle.findOne({ openKey: doc.openKey, _id: { $ne: id } }).select('_id').lean();
      if (existing) throw new ApiError(409, 'An open study cycle for this target intake already exists', { existingCycleId: String(existing._id) }, 'CYCLE_EXISTS');
      const plan = await ownershipPlan(lead, req, id);
      return { doc, effects: { action: 'created', to: 'Open', promotion: plan, kind },
        beforeCommit: () => applyPromotion(plan, leadId, id, req.user._id) };
    },
  }));
};

const ACTIONS = {
  hold: { from: ['Open'], to: 'OnHold', past: 'held', verb: 'put on hold' },
  resume: { from: ['OnHold'], to: 'Open', past: 'resumed', verb: 'resumed' },
  complete: { from: ['Open'], to: 'Completed', past: 'completed', verb: 'completed' },
  close: { from: ['Open', 'OnHold'], to: 'Closed', past: 'closed', verb: 'closed' },
  reopen: { from: ['Completed', 'Closed'], to: 'Open', past: 'reopened', verb: 'reopened', supervisorOnly: true },
  defer: { from: ['Open', 'OnHold'], to: 'Deferred', past: 'deferred', verb: 'deferred' },
};

const mutate = async ({ leadId, cycleId, action, payload = {}, req }) => {
  assertEnabled();
  assertWriter(req);
  assertValidId(leadId, 'Student');
  assertValidId(cycleId, 'Study cycle');
  const current = await StudyCycle.findOne({ _id: cycleId, lead: leadId }).select('_id').lean();
  if (!current) throw new ApiError(404, 'Study cycle not found');
  await loadLead(req, leadId);
  const normalized = action === 'note' ? { text: String(payload.text || '').trim() }
    : action === 'update' ? { label: payload.label, target: payload.target }
      : { reason: String(payload.reason || '').trim().slice(0, 500), successorCycleId: payload.successorCycleId ? String(payload.successorCycleId) : null };
  return result(await operations.run({
    actor: req.user._id, key: operations.keyFrom(req), scope: `studycycle:${action}:${cycleId}`,
    entity: current._id, lead: leadId, model: 'StudyCycle', action, payload: normalized,
    prepare: async () => {
      const doc = await StudyCycle.findOne({ _id: cycleId, lead: leadId });
      if (!doc) throw new ApiError(404, 'Study cycle not found');
      const from = doc.status;
      if (action === 'note') {
        if (normalized.text.length < 1 || normalized.text.length > 1000) throw new ApiError(422, 'A note must be 1-1000 characters');
        doc.notes.push({ text: normalized.text, createdBy: req.user._id });
        return { doc, effects: { action: 'noted', from, to: from } };
      }
      if (action === 'update') {
        if (normalized.label === undefined && normalized.target === undefined) throw new ApiError(400, 'Nothing to update; provide label or target');
        if (normalized.label !== undefined) doc.label = identity.cleanText(normalized.label).slice(0, 80);
        if (normalized.target !== undefined) {
          if (!StudyCycle.CYCLE_OPEN_STATUSES.includes(from)) throw new ApiError(409, 'Only an Open or OnHold cycle can change its target intake');
          if (await Application.exists({ cycle: doc._id })) throw new ApiError(409, 'The target intake cannot change once applications exist in this cycle');
          doc.target = identity.intakeField(normalized.target, 'Target intake');
          const clash = await StudyCycle.findOne({ lead: leadId, _id: { $ne: doc._id }, status: { $in: StudyCycle.CYCLE_OPEN_STATUSES } }).select('target').lean();
          if (clash && identity.sameIntake(clash.target, doc.target)) throw new ApiError(409, 'An open study cycle for this target intake already exists', undefined, 'CYCLE_EXISTS');
        }
        return { doc, effects: { action: 'updated', from, to: from } };
      }
      const rule = ACTIONS[action];
      if (!rule) throw new ApiError(400, 'Unknown study cycle action');
      if (rule.supervisorOnly && access.roleCode(req) !== 'supervisor') throw new ApiError(403, 'Only a Supervisor can reopen a study cycle');
      if (!rule.from.includes(from)) throw new ApiError(409, `A ${from} study cycle cannot be ${rule.verb}`);
      if (action === 'close' && normalized.reason.length < 3) throw new ApiError(422, 'A closure reason is required');
      const apps = await Application.find({ cycle: doc._id }).select('status').lean();
      const active = apps.filter(app => Application.APPLICATION_ACTIVE_STATUSES.includes(app.status));
      if (['close', 'complete', 'defer'].includes(action)) {
        // A deferral commits before its successor application exists. Do not end the
        // successor's cycle until that delivery has finished.
        // Only receipts that can still commit or deliver count; failed/abandoned ones never will.
        const pendingSuccessor = await require('../models/WorkflowOperation').exists({ model: 'Application', action: 'deferred',
          'effects.successorCycle': String(doc._id), state: { $in: ['prepared', 'committing', 'committed'] } });
        if (pendingSuccessor) throw new ApiError(409, 'An application deferral into this cycle is still being completed. Retry shortly.', undefined, 'DEFERRAL_PENDING');
      }
      if (action === 'close' && active.length) throw new ApiError(409, `Withdraw, reject or defer the ${active.length} active application(s) before closing this cycle`, undefined, 'CYCLE_HAS_ACTIVE_APPLICATIONS');
      if (action === 'complete' && apps.some(app => NON_TERMINAL_APP_STATUSES.includes(app.status))) {
        throw new ApiError(409, 'Finish or close in-progress applications before completing this cycle', undefined, 'CYCLE_HAS_ACTIVE_APPLICATIONS');
      }
      if (action === 'defer') {
        if (active.length) throw new ApiError(409, `Defer, withdraw or reject the ${active.length} active application(s) before deferring this cycle`, undefined, 'CYCLE_HAS_ACTIVE_APPLICATIONS');
        if (!normalized.successorCycleId) throw new ApiError(422, 'Choose the successor cycle this cycle continues into');
        assertValidId(normalized.successorCycleId, 'Successor cycle');
        const successor = await StudyCycle.findOne({ _id: normalized.successorCycleId, lead: leadId }).select('status kind predecessor').lean();
        if (!successor || successor.kind !== 'deferral' || idOf(successor.predecessor) !== String(doc._id) || !StudyCycle.CYCLE_OPEN_STATUSES.includes(successor.status)) {
          throw new ApiError(409, 'The successor must be an Open or OnHold deferral cycle that continues this cycle', undefined, 'INVALID_SUCCESSOR_CYCLE');
        }
        doc.successorCycle = successor._id;
      }
      doc.status = rule.to;
      if (action === 'reopen') {
        // Reopening recomputes the open key; report a clash as a conflict, not a server error.
        await doc.validate();
        const clash = await StudyCycle.findOne({ openKey: doc.openKey, _id: { $ne: doc._id } }).select('_id').lean();
        if (clash) throw new ApiError(409, 'An open study cycle for this target intake already exists', { existingCycleId: String(clash._id) }, 'CYCLE_EXISTS');
      }
      if (['Completed', 'Closed', 'Deferred'].includes(rule.to)) {
        doc.closedAt = new Date(); doc.closedBy = req.user._id; doc.closureReason = normalized.reason;
      } else if (action === 'reopen') { doc.closedAt = null; doc.closedBy = null; doc.closureReason = ''; }
      return { doc, effects: { action: rule.past, from, to: doc.status } };
    },
  }));
};

// Projections of a committed operation. Stable activity id => replay-safe.
const deliverOperation = async op => {
  const cycle = await StudyCycle.findById(op.entity).select('_id target status').lean();
  if (!cycle) throw new Error('Committed study cycle is unavailable');
  const { action, from, to, promotion } = op.effects || {};
  await Activity.updateOne({ _id: op._id }, { $setOnInsert: {
    user: op.actor, type: 'STUDY_CYCLE_CHANGED', lead: op.lead, createdAt: op.committedAt || op.createdAt,
    metadata: { cycleId: String(cycle._id), action, from: from || null, to: to || cycle.status,
      target: `${cycle.target.term} ${cycle.target.year}`,
      ...((promotion?.needed || promotion?.adopt) ? { ownershipPromoted: true } : {}) },
  } }, { upsert: true, timestamps: false });
};

module.exports = {
  enabled, assertEnabled, assertWriter, list, getById, create, mutate, deliverOperation, compensatePromotion,
  // exported for scenario validation
  _ownershipPlan: ownershipPlan, _applyPromotion: applyPromotion,
};
