const mongoose = require('mongoose');
const Application = require('../models/Application');
const Shortlist = require('../models/Shortlist');
const Lead = require('../models/Lead');
const University = require('../models/University');
const Activity = require('../models/Activity');
const ApiError = require('../utils/ApiError');
const { parseListQuery } = require('../middleware/paginate');
const lifecycle = require('./lifecycle.service');
const taskService = require('./task.service');
const operations = require('./workflowOperation.service');
const config = require('../config');
const identity = require('../utils/applicationIdentity');
const studyCycles = require('./studyCycle.service');
const StudyCycle = require('../models/StudyCycle');

/* ==========================================================================
   APPLICATION SERVICE (Phase 4)
   --------------------------------------------------------------------------
   Canonical application workflow built on top of Phases 1â€“3:
   â€¢ Applications are born ONLY from a Confirmed shortlist entry.
   â€¢ The canonical Application collection is the source of truth. A mapped
     mirror is written through to the legacy embedded lead.applications[]
     array + lead.applicationStatus so Phase 1â€“2 derivations
     (deriveStage fallback, dashboards) stay coherent untouched.
   â€¢ Lifecycle changes go exclusively through the Phase 2 engine
     (forward-only). One university's rejection/withdrawal never regresses
     or terminates the student journey.
   â€¢ Every meaningful action records an Activity event; preparation,
     document follow-up and submission triggers create tasks through the
     existing Task defaults, with durable receipt reconciliation.
   ========================================================================== */

const assertValidId = (value, label) => {
  if (!mongoose.Types.ObjectId.isValid(String(value))) {
    throw new ApiError(400, `${label} must be a valid id`);
  }
};

/* Counselor queue is workflow-stage driven (see counselor.ops.service
   getMyStudents) â€” the same status set grants shortlist/application
   management for students currently in the counselor stage. */
const COUNSELOR_WORKFLOW_STATUSES = ['completed', 'documents-pending', 'offer-received', 'visa-process'];

/* Supervisors manage any application; counselors/agents manage students
   they own or are actively working (mirrors the Phase 2/3 guard). */
const assertCanManage = (lead, req) => {
  const upperRole = String(req.role?.name || '').toUpperCase();
  if (upperRole === 'SUPERVISOR') return;
  if (upperRole === 'COUNSELOR') {
    if (!require('./counselorAccess.service').processingOwns(lead, req.user._id)) throw new ApiError(403, 'This student is not assigned to you');
    return;
  }
  const uid = String(req.user._id);
  const isAssigned = lead.assignedTo && String(lead.assignedTo) === uid;
  const isFetcher = lead.fetchedBy && String(lead.fetchedBy) === uid;
  if (!isAssigned && !isFetcher) {
    throw new ApiError(403, 'Forbidden: you are not assigned to this student');
  }
};

const POPULATE = [
  { path: 'university', select: 'institutionName country city stateRegion ownership isActive', populate: { path: 'country', select: 'name code' } },
  { path: 'owner', select: 'firstName lastName' },
  { path: 'cycle', select: 'label target status kind' },
];

// Read the journal in one batch, without exposing private receipt data or
// mutating anything on GET. Unfinished receipts have no completion TTL.
const withPropagation = async apps => {
  const ids = apps.map(app => app.lastMutation).filter(Boolean);
  const receipts = ids.length ? await require('../models/WorkflowOperation').find({ _id: { $in: ids } }).select('state').lean() : [];
  const states = new Map(receipts.map(receipt => [String(receipt._id), receipt.state]));
  return apps.map(({ lastMutation, ...app }) => ({ ...app, propagation: {
    status: lastMutation && states.has(String(lastMutation)) && states.get(String(lastMutation)) !== 'complete' ? 'pending' : 'complete',
    primaryCommitted: true,
  } }));
};
const populatedApplication = async id => {
  const app = await Application.findById(id).select('+lastMutation').populate(POPULATE).populate('shortlist', 'status').lean();
  return app ? (await withPropagation([app]))[0] : null;
};

const loadLeadForAccess = async (leadId, req, { active = true } = {}) => {
  const lead = await Lead.findById(leadId).select('counselorAssigned assignedTo fetchedBy status studentName').lean();
  if (!lead) throw new ApiError(404, 'Student not found');
  await require('./counselorAccess.service').assertForReq(req, lead._id, { active, processing: true });
  // With study cycles enabled the journey belongs to the Counselor (or a
  // Supervisor). Agents keep read access; they never create or change applications.
  if (active && config.studyCycles?.enabled) studyCycles.assertWriter(req);
  if (!(String(req.role?.code || '').toLowerCase() === 'counselor' && !active)) assertCanManage(lead, req);
  return lead;
};

const appByIdOr404 = async (applicationId) => {
  assertValidId(applicationId, 'Application');
  const app = await Application.findById(applicationId)
    .populate({ path: 'university', select: 'institutionName isActive country city stateRegion', populate: { path: 'country', select: 'name code' } })
    .lean();
  if (!app) throw new ApiError(404, 'Application not found');
  return app;
};

/* â”€â”€ Legacy mirror â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
   Keeps lead.applications[] (string-name entries) and lead.applicationStatus
   aligned with the canonical collection. Rejection deliberately does NOT
   propagate to applicationStatus so legacy fallback derivation can never
   drag the whole student into the REJECTED terminal stage because one
   university said no.                                                     */

const LEGACY_RANK = ['not-started', 'draft', 'submitted', 'under-review', 'offer-received'];

const syncLegacyMirror = async (leadId, attempt = 0) => {
  const baseline = await Lead.findById(leadId).select('+applicationMirrorVersion').lean();
  if (!baseline) throw new ApiError(404, 'Student not found');
  const apps = await Application.find({ lead: leadId })
    .populate({ path: 'university', select: 'institutionName country', populate: { path: 'country', select: 'name' } })
    .lean();

  const entries = apps.map((a) => ({
    university: a.university?.institutionName || '',
    country: a.university?.country?.name || '',
    course: a.programme?.name || '',
    status: ['Withdrawn', 'Deferred'].includes(a.status) ? 'not-started' : Application.LEGACY_STATUS_MAP[a.status] || 'draft',
    applicationDate: a.createdAt ? new Date(a.createdAt).toISOString().slice(0, 10) : '',
    offerStatus: a.status === 'Offer Received' ? 'Offer Received' : '',
    importantDates: '',
    remarks: a.status === 'Withdrawn' ? 'Application withdrawn' : a.status === 'Deferred' ? 'Application deferred' : '',
  }));

  const positiveStatuses = apps
    .map((a) => Application.LEGACY_STATUS_MAP[a.status])
    .filter((s) => s && s !== 'rejected');
  const furthest = positiveStatuses.reduce(
    (best, s) => (LEGACY_RANK.indexOf(s) > LEGACY_RANK.indexOf(best) ? s : best),
    null
  );

  const written = await Lead.updateOne(
    { _id: leadId, ...(baseline.applicationMirrorVersion === undefined
      ? { applicationMirrorVersion: { $exists: false } } : { applicationMirrorVersion: baseline.applicationMirrorVersion }) },
    { $set: { applications: entries, applicationStatus: furthest }, $inc: { applicationMirrorVersion: 1 } }
  );
  if (!written.matchedCount) {
    if (attempt >= 3) throw new ApiError(409, 'Application mirror changed concurrently; reconciliation will retry');
    return syncLegacyMirror(leadId, attempt + 1);
  }
};

/* â”€â”€ Non-blocking task triggers (existing Task service contract) â”€â”€â”€â”€â”€â”€ */
const setLeadNextAction = async (leadId, actorId, nextAction) => {
  const lead = await Lead.findById(leadId).lean();
  if (!lead) throw new ApiError(404, 'Student not found');
  return lifecycle.applyTransition({ leadId, actorId, toStage: lifecycle.deriveStage(lead),
    skipIfEqual: true, nextAction, source: 'application', durable: true });
};

const remainingActiveCount = (application) =>
  Application.countDocuments({
    _id: { $ne: application._id },
    lead: application.lead,
    status: { $in: Application.APPLICATION_ACTIVE_STATUSES },
  });

const continueNextAction = async (application, actorId) => {
  const others = await remainingActiveCount(application);
  await setLeadNextAction(
    application.lead,
    actorId,
    others > 0 ? 'Continue with remaining applications' : 'Start a new application'
  );
};

/* â•â• PUBLIC API â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

/**
 * GET /leads/:id/applications â€” paginated list for one student.
 * Filters: status, owner, university, createdFrom/createdTo; search across
 * university name. Never loads everything â€” server-side pagination.
 */
const listForLead = async ({ leadId, query = {}, req }) => {
  if (req) await require('./counselorAccess.service').assertForReq(req, leadId, { active: false, processing: true });
  assertValidId(leadId, 'Student');
  const { query: parsed, sort, meta } = parseListQuery(query, ['status', 'owner']);

  const filter = { lead: leadId, ...parsed };
  if (query.cycle && mongoose.Types.ObjectId.isValid(String(query.cycle))) filter.cycle = query.cycle;
  if (query.createdFrom || query.createdTo) {
    filter.createdAt = {};
    if (query.createdFrom) filter.createdAt.$gte = new Date(query.createdFrom);
    if (query.createdTo) filter.createdAt.$lte = new Date(query.createdTo);
  }

  let universityFilter = null;
  if (query.university && mongoose.Types.ObjectId.isValid(String(query.university))) {
    filter.university = query.university;
  } else if (query.search && String(query.search).trim()) {
    // Search by university name within this student's applications.
    const rx = new RegExp(String(query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    universityFilter = await University.find({ institutionName: rx }).select('_id').lean();
    filter.university = { $in: universityFilter.map((u) => u._id) };
  }

  const [apps, total] = await Promise.all([
    Application.find(filter).select('+lastMutation').sort(sort).skip(meta.skip).limit(meta.limit).populate(POPULATE).lean(),
    Application.countDocuments(filter),
  ]);

  return {
    applications: await withPropagation(apps),
    // Student-wide state: a pending operation on a different page/filter must
    // still prevent the handoff from claiming all application saves completed.
    propagationPending: Boolean(await require('../models/WorkflowOperation').exists({ lead: leadId, model: 'Application', state: { $in: ['committed', 'committing', 'prepared'] } })),
    total,
    page: meta.page,
    pages: Math.ceil(total / meta.limit) || 0,
    limit: meta.limit,
  };
};

/**
 * POST /leads/:id/applications  body: { shortlistId }
 * Only a CONFIRMED shortlist entry can start an application.
 */
const operationResult = async result => ({
  application: await populatedApplication(result.id),
  lead: await lifecycle.populatedLead(Lead.findById((await Application.findById(result.id).select('lead').lean()).lead)),
  propagation: result.propagation,
});

// Identity of a new application when study cycles are enabled. Nothing is
// guessed: the cycle, programme, campus and intake must all be supplied.
const resolveCycleIdentity = async ({ body, lead }) => {
  if (!body?.cycleId) throw new ApiError(422, 'Choose the study cycle for this application', undefined, 'CYCLE_REQUIRED');
  assertValidId(body.cycleId, 'Study cycle');
  const cycle = await StudyCycle.findOne({ _id: body.cycleId, lead: lead._id }).lean();
  if (!cycle) throw new ApiError(404, 'Study cycle not found for this student');
  if (cycle.status !== 'Open') throw new ApiError(409, `Applications can only be added to an Open study cycle (this one is ${cycle.status})`, undefined, 'CYCLE_NOT_OPEN');
  const parsed = identity.parseIdentity(body);
  let intakeOverride;
  if (!identity.sameIntake(parsed.intake, cycle.target)) {
    const reason = String(body.intakeOverride?.reason || '').trim();
    if (reason.length < 5) {
      throw new ApiError(422, `The application intake (${parsed.intake.term} ${parsed.intake.year}) does not match the cycle target (${cycle.target.term} ${cycle.target.year}). Correct it, or confirm the mismatch with a reason.`, undefined, 'INTAKE_CYCLE_MISMATCH');
    }
    intakeOverride = { reason: reason.slice(0, 300) };
  }
  return { cycle, ...parsed, intakeOverride };
};

const identityPayload = ctx => ({ cycleId: String(ctx.cycle._id), programme: ctx.programme.normalized, campus: ctx.campus.normalized,
  intake: { term: identity.normalizeText(ctx.intake.term), year: ctx.intake.year }, intakeOverride: ctx.intakeOverride?.reason || null });

const identityFields = (ctx, userId) => ({ cycle: ctx.cycle._id, programme: ctx.programme, campus: ctx.campus, intake: ctx.intake,
  ...(ctx.intakeOverride ? { intakeOverride: { ...ctx.intakeOverride, by: userId, at: new Date() } } : {}) });

const create = async ({ leadId, shortlistId, body = {}, req }) => {
  assertValidId(leadId, 'Student');
  assertValidId(shortlistId, 'Shortlist entry');
  const cyclesOn = config.studyCycles?.enabled === true;
  if (!cyclesOn && body.cycleId) studyCycles.assertEnabled();
  const lead = await loadLeadForAccess(leadId, req);
  const ctx = cyclesOn ? await resolveCycleIdentity({ body, lead }) : null;
  const created = await operations.run({
    actor: req.user._id, key: operations.keyFrom(req), scope: `application:create:${leadId}`,
    model: 'Application', lead: lead._id, action: 'created', payload: ctx ? { shortlistId, ...identityPayload(ctx) } : { shortlistId },
    prepare: async id => {
      const entry = await Shortlist.findById(shortlistId).populate('university', 'institutionName isActive').lean();
      if (!entry) throw new ApiError(404, 'Shortlist entry not found');
      if (String(entry.lead) !== String(lead._id)) throw new ApiError(400, 'This shortlist entry belongs to a different student');
      if (entry.status !== 'Confirmed') throw new ApiError(400, 'Only universities on the confirmed shortlist can start an application');
      if (!entry.university) throw new ApiError(404, 'University not found');
      if (!entry.university.isActive) throw new ApiError(400, 'This university is inactive; a new application cannot be started');
      const counselorLead = await require('./counselorAccess.service').assertForReq(req, lead._id, { processing: true });
      if (counselorLead && !require('./counselorStages.service').applicationsEligible(counselorLead)) throw new ApiError(409, 'Start registration before creating an application');
      const fields = { _id: id, lead: lead._id, university: entry.university._id,
        shortlist: entry._id, owner: req.user._id, status: 'Draft', nextAction: 'Complete application documents' };
      if (ctx) {
        // Re-read inside prepare: the cycle may have changed since the request began.
        const fresh = await StudyCycle.findOne({ _id: ctx.cycle._id, lead: lead._id }).select('status').lean();
        if (!fresh || fresh.status !== 'Open') throw new ApiError(409, 'The study cycle is no longer open', undefined, 'CYCLE_NOT_OPEN');
        Object.assign(fields, identityFields(ctx, req.user._id));
      }
      const doc = new Application(fields);
      if (ctx) {
        await doc.validate();
        const existing = await Application.findOne({ activeKey: doc.activeKey, _id: { $ne: id } }).select('_id').lean();
        if (existing) throw new ApiError(409, 'An active application for this university, programme, campus and intake already exists', { existingApplicationId: String(existing._id) }, 'APPLICATION_EXISTS');
      } else if (await Application.exists({ lead: lead._id, university: entry.university._id,
        status: { $in: Application.APPLICATION_ACTIVE_STATUSES } })) throw new ApiError(409, 'An active application for this university already exists');
      return { doc, effects: { action: 'created', to: 'Draft' } };
    },
  });
  const result = await operationResult(created);
  if (ctx) {
    // A legacy record with no recorded identity never blocks, but is surfaced.
    const legacy = await Application.findOne({ lead: lead._id, university: result.application.university?._id, cycle: null,
      _id: { $ne: created.id }, status: { $in: Application.APPLICATION_ACTIVE_STATUSES } }).select('_id').lean();
    if (legacy) result.warning = { code: 'LEGACY_APPLICATION_UNRECORDED', applicationId: String(legacy._id),
      message: 'This student has an earlier application at the same university with no recorded programme, campus or intake. Complete its details to avoid duplicates.' };
  }
  return result;
};

/**
 * PATCH /applications/:id/identity — set-once identity for a legacy record.
 * Only fills an application that has no cycle/identity yet; never overwrites.
 */
const recordIdentity = async ({ applicationId, body = {}, req }) => {
  studyCycles.assertEnabled();
  const current = await appByIdOr404(applicationId);
  const lead = await loadLeadForAccess(current.lead, req);
  const ctx = await resolveCycleIdentity({ body, lead });
  return operationResult(await operations.run({
    actor: req.user._id, key: operations.keyFrom(req), scope: `application:identity:${applicationId}`,
    entity: current._id, lead: current.lead, model: 'Application', action: 'identity', payload: identityPayload(ctx),
    prepare: async () => {
      const doc = await Application.findById(applicationId);
      if (!doc) throw new ApiError(404, 'Application not found');
      if (doc.cycle || doc.programme || doc.campus || doc.intake) throw new ApiError(409, 'This application already has its identity recorded', undefined, 'IDENTITY_ALREADY_RECORDED');
      Object.assign(doc, identityFields(ctx, req.user._id));
      await doc.validate();
      if (doc.activeKey) {
        const clash = await Application.findOne({ activeKey: doc.activeKey, _id: { $ne: doc._id } }).select('_id').lean();
        if (clash) throw new ApiError(409, 'Another active application already has this university, programme, campus and intake', { existingApplicationId: String(clash._id) }, 'APPLICATION_EXISTS');
      }
      return { doc, effects: { action: 'identity_recorded', from: doc.status, to: doc.status } };
    },
  }));
};

/** GET /applications/:id */
const getById = async ({ applicationId, req }) => {
  const app = await appByIdOr404(applicationId);
  await loadLeadForAccess(app.lead, req, { active: false });
  return populatedApplication(app._id);
};

// PATCH-allowed transitions. Submission goes through POST /submit;
// withdrawal through POST /withdraw.
const TRANSITIONS = {
  'Draft':            ['Preparing', 'Documents Pending', 'Ready to Submit'],
  'Preparing':        ['Draft', 'Documents Pending', 'Ready to Submit'],
  'Documents Pending':['Draft', 'Preparing', 'Ready to Submit'],
  'Ready to Submit':  ['Draft', 'Preparing', 'Documents Pending'],
  'Submitted':        ['Under Review'],
  'Under Review':     ['Offer Received', 'Rejected'],
  'Offer Received':   [],
  'Rejected':         [],
  'Withdrawn':        [],
  'Deferred':         [],
};

/**
 * PATCH /applications/:id  body: { status?, nextAction? }
 */
const mutate = async ({ applicationId, payload = {}, req, action }) => {
  const current = await appByIdOr404(applicationId);
  await loadLeadForAccess(current.lead, req);
  // Replays are resolved before transition validation, but after live access checks.
  return operationResult(await operations.run({ actor: req.user._id, key: operations.keyFrom(req),
    scope: `application:${action}:${applicationId}`, entity: current._id, lead: current.lead,
    model: 'Application', action, payload,
    prepare: async () => {
      const doc = await Application.findById(applicationId);
      if (!doc) throw new ApiError(404, 'Application not found');
      const from = doc.status;
      let eventAction;
      if (action === 'update') {
        if (payload.nextAction !== undefined) doc.nextAction = String(payload.nextAction || '').trim().slice(0, 200);
        if (payload.status !== undefined && payload.status !== doc.status) {
          const target = String(payload.status || '').trim();
          if (!Application.APPLICATION_STATUSES.includes(target)) throw new ApiError(400, `status must be one of: ${Application.APPLICATION_STATUSES.join(', ')}`);
          if (target === 'Submitted') throw new ApiError(400, 'Use the submit action to mark an application as Submitted');
          if (target === 'Withdrawn') throw new ApiError(400, 'Use the withdraw action to withdraw an application');
          if (target === 'Deferred') throw new ApiError(400, 'Use the defer action to defer an application');
          if (!(TRANSITIONS[doc.status] || []).includes(target)) throw new ApiError(400, `Cannot move an application from "${doc.status}" to "${target}"`);
          doc.status = target;
          eventAction = target === 'Offer Received' ? 'offer' : target === 'Rejected' ? 'rejected' : 'status_changed';
          if (target === 'Offer Received') { doc.offerReceivedAt = new Date(); doc.decidedAt = new Date(); }
          if (target === 'Rejected') { doc.decidedAt = new Date(); doc.closedAt = new Date(); doc.closureReason = String(payload.reason || '').trim().slice(0, 500); }
        }
        if (!eventAction && payload.nextAction === undefined) throw new ApiError(400, 'Nothing to update; provide status or nextAction');
      } else if (action === 'submit') {
        if (!['Draft', 'Preparing', 'Documents Pending', 'Ready to Submit'].includes(doc.status)) throw new ApiError(400, `An application in status "${doc.status}" cannot be submitted`);
        doc.status = 'Submitted'; doc.submittedAt = new Date(); doc.submittedBy = req.user._id;
        doc.nextAction = 'Await university response'; eventAction = 'submitted';
      } else if (action === 'withdraw') {
        if (doc.status !== 'Withdrawn') {
          doc.status = 'Withdrawn'; doc.closedAt = new Date();
          doc.closureReason = String(payload.reason || '').trim().slice(0, 500); eventAction = 'withdrawn';
        }
      }
      return { doc, effects: { action: eventAction || null, from, to: doc.status } };
    },
  }));
};
const updateStatus = args => mutate({ ...args, action: 'update' });
const submit = args => mutate({ ...args, action: 'submit' });
const withdraw = args => mutate({ ...args, action: 'withdraw' });

/* Deferral: the predecessor is committed as Deferred with a deterministic
   successor id; the retryable delivery step then creates the successor. This
   never needs a multi-document transaction, so it behaves the same on
   standalone MongoDB (eventually consistent, fully retryable) and replica sets. */
const DEFERRABLE = ['Submitted', 'Under Review', 'Offer Received'];
const successorIdFor = predecessorId => new mongoose.Types.ObjectId(
  require('node:crypto').createHash('sha256').update(`application-deferral:${predecessorId}`).digest('hex').slice(0, 24));

const refId = value => value?._id || value;
const successorFields = (pred, cycle, status) => ({
  _id: pred.successor, lead: refId(pred.lead), university: refId(pred.university), shortlist: refId(pred.shortlist) || null, owner: refId(pred.owner),
  status, nextAction: status === 'Offer Received' ? 'Review deferred offer with student' : 'Await university response',
  cycle: cycle._id, programme: pred.programme, campus: pred.campus, intake: cycle.target, deferredFrom: pred._id,
  submittedAt: pred.submittedAt || null, submittedBy: pred.submittedBy || null,
  offerReceivedAt: pred.offerReceivedAt || null, decidedAt: pred.decidedAt || null,
});

const defer = async ({ applicationId, payload = {}, req }) => {
  studyCycles.assertEnabled();
  const current = await appByIdOr404(applicationId);
  await loadLeadForAccess(current.lead, req);
  const successorCycleId = String(payload.successorCycleId || '');
  if (!successorCycleId) throw new ApiError(422, 'Choose the successor study cycle for this deferral', undefined, 'CYCLE_REQUIRED');
  assertValidId(successorCycleId, 'Successor study cycle');
  const reason = String(payload.reason || '').trim().slice(0, 500);
  return operationResult(await operations.run({
    actor: req.user._id, key: operations.keyFrom(req), scope: `application:defer:${applicationId}`,
    entity: current._id, lead: current.lead, model: 'Application', action: 'deferred', payload: { successorCycleId, reason },
    prepare: async () => {
      const doc = await Application.findById(applicationId);
      if (!doc) throw new ApiError(404, 'Application not found');
      if (!DEFERRABLE.includes(doc.status)) throw new ApiError(409, `An application in status "${doc.status}" cannot be deferred`, undefined, 'NOT_DEFERRABLE');
      if (!identity.identityComplete(doc)) throw new ApiError(409, 'Record this application’s cycle, programme, campus and intake before deferring it', undefined, 'IDENTITY_REQUIRED');
      const cycle = await StudyCycle.findOne({ _id: successorCycleId, lead: doc.lead }).lean();
      if (!cycle || cycle.kind !== 'deferral' || String(cycle.predecessor) !== String(doc.cycle) || !StudyCycle.CYCLE_OPEN_STATUSES.includes(cycle.status)) {
        throw new ApiError(409, 'The successor must be an Open or OnHold deferral cycle that continues this application’s cycle', undefined, 'INVALID_SUCCESSOR_CYCLE');
      }
      const from = doc.status;
      doc.successor = successorIdFor(doc._id);
      const draft = new Application(successorFields(doc, cycle, from));
      await draft.validate();
      const clash = await Application.findOne({ activeKey: draft.activeKey, _id: { $ne: doc.successor } }).select('_id').lean();
      if (clash) throw new ApiError(409, 'An active application with this identity already exists in the successor cycle', { existingApplicationId: String(clash._id) }, 'APPLICATION_EXISTS');
      doc.status = 'Deferred'; doc.deferredAt = new Date(); doc.closedAt = doc.deferredAt;
      doc.closureReason = reason || `Deferred to ${cycle.target.term} ${cycle.target.year}`; doc.nextAction = '';
      return { doc, effects: { action: 'deferred', from, to: 'Deferred', successorId: String(doc.successor), successorCycle: String(cycle._id), carried: from } };
    },
  }));
};

// Reconciliation replays projections of a committed operation, never its
// business command. All sinks use stable IDs and retain the original actor.
const ensureSuccessor = async (op, pred) => {
  const cycle = await StudyCycle.findById(op.effects.successorCycle).lean();
  if (!cycle) throw new Error('Deferral successor cycle is unavailable');
  if (!await Application.exists({ _id: pred.successor })) {
    // Fence the successor's cycle before adding an active application to it: a close
    // that loaded the cycle earlier now fails its version check, and a cycle that has
    // already ended is reported instead of silently receiving an active application.
    // The receipt stays pending; once a Supervisor reopens the cycle the worker finishes it.
    const fenced = await StudyCycle.updateOne({ _id: cycle._id, status: { $in: StudyCycle.CYCLE_OPEN_STATUSES } },
      { $inc: { __v: 1 } }, { timestamps: false });
    if (!fenced.matchedCount) throw new Error('Deferral successor cycle is no longer open; a Supervisor must reopen it so the deferral can finish');
  }
  const draft = new Application({ ...successorFields(pred, cycle, op.effects.carried), lastMutation: op._id });
  await draft.validate();
  const values = draft.toObject();
  try {
    await Application.updateOne({ _id: pred.successor }, { $setOnInsert: values }, { upsert: true });
  } catch (error) {
    // The id is deterministic, so an existing document with it means a replay.
    if (error.code !== 11000 || !await Application.exists({ _id: pred.successor })) {
      throw new Error('Deferral successor conflicts with an existing application; Supervisor review required');
    }
  }
};

const deliverOperation = async op => {
  const app = await Application.findById(op.entity).populate('university', 'institutionName').lean();
  if (!app) throw new Error('Committed application is unavailable');
  if (op.effects?.action === 'deferred') await ensureSuccessor(op, app);
  await syncLegacyMirror(op.lead);
  const { action, from, to } = op.effects;
  if (action) await Activity.updateOne({ _id: op._id }, { $setOnInsert: {
    user: op.actor, type: 'APPLICATION_UPDATED', lead: op.lead, createdAt: op.committedAt || op.createdAt,
    metadata: { action, applicationId: String(app._id), universityId: String(app.university._id),
      universityName: app.university.institutionName, status: to, ...(from ? { from, to } : {}),
      ...(['withdrawn', 'rejected'].includes(action) ? { reason: app.closureReason } : {}) },
  } }, { upsert: true, timestamps: false });
  if (action === 'created') await lifecycle.ensureStageReached({ leadId: op.lead, actorId: op.actor,
    toStage: 'APPLICATION', source: 'application-created', durable: true });
  if (to === 'Submitted' && action === 'submitted') await lifecycle.applyTransition({ leadId: op.lead, actorId: op.actor,
    toStage: 'SUBMITTED', skipIfEqual: true, forwardOnly: true, source: 'application-submitted',
    waitingOn: 'University', nextAction: 'Await university response', note: 'Application submitted', durable: true });
  if (to === 'Offer Received' && action === 'offer') await lifecycle.applyTransition({ leadId: op.lead, actorId: op.actor,
    toStage: 'OFFER_RECEIVED', skipIfEqual: true, forwardOnly: true, source: 'application-offer',
    nextAction: 'Review offer with student', note: 'Offer received', durable: true });
  if (action === 'rejected' || action === 'withdrawn' || action === 'deferred') await continueNextAction(app, op.actor);
  const task = action === 'created' ? { type: 'application', title: `Prepare application: ${app.university.institutionName}` }
    : action === 'submitted' ? { type: 'application', title: `University follow-up: ${app.university.institutionName}` }
    : action === 'status_changed' && to === 'Documents Pending' ? { type: 'documents', title: `Follow up documents: ${app.university.institutionName}` } : null;
  if (task) await taskService.ensureApplicationTask(op._id, op.actor, {
    ...task, leadId: op.lead, applicationId: op.entity,
  });
};

/**
 * GET /applications/:id/timeline — audited history for ONE application.
 * Same access contract as every other application read (supervisor or
 * counselor-eligible owner of the student). Returns the exact event shape
 * the unified Activity timeline already renders ({ id, type, at, user,
 * metadata }) so clients need no adapter.
 */
const getTimeline = async ({ applicationId, req }) => {
  assertValidId(applicationId, 'Application');
  const app = await appByIdOr404(applicationId);
  const lead = await Lead.findById(app.lead).select('counselorAssigned assignedTo fetchedBy status').lean();
  if (!lead) throw new ApiError(404, 'Student not found');
  await require('./counselorAccess.service').assertForReq(req, lead._id, { active: false, processing: true });
  if (String(req.role?.code || '').toLowerCase() !== 'counselor') assertCanManage(lead, req);

  const docs = await Activity
    .find({
      type: 'APPLICATION_UPDATED',
      lead: app.lead,
      'metadata.applicationId': String(app._id),
    })
    .sort({ createdAt: -1 })
    .limit(200)
    .populate('user', 'firstName lastName')
    .lean();

  const events = docs.map((doc) => ({
    id: String(doc._id),
    type: doc.type,
    at: doc.createdAt,
    user: doc.user ? [doc.user.firstName, doc.user.lastName].filter(Boolean).join(' ') : null,
    metadata: Object.fromEntries(
      Object.entries(doc.metadata || {}).map(([k, v]) => [k, v])
    ),
  }));

  return {
    application: {
      _id: String(app._id),
      status: app.status,
      nextAction: app.nextAction || '',
      submittedAt: app.submittedAt,
      offerReceivedAt: app.offerReceivedAt,
      closedAt: app.closedAt,
      closureReason: app.closureReason,
    },
    events,
  };
};

const SUPERVISOR_ONLY_MSG = 'Forbidden: supervisor access required';
const STALE_DAYS_DEFAULT = 14;

/**
 * GET /api/applications — supervisor OPERATIONAL overview (read-only).
 * Counts by status, derived attention buckets, stale-active detection and
 * a paginated list with student/university resolution. Counselors/agents
 * are explicitly rejected here — their surface stays lead-scoped.
 */
const overview = async ({ query = {}, req }) => {
  const upperRole = String(req.role?.name || '').toUpperCase();
  if (upperRole !== 'SUPERVISOR') throw new ApiError(403, SUPERVISOR_ONLY_MSG);

  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(query.limit, 10) || 10));
  const staleDays = Math.max(1, parseInt(query.staleDays, 10) || STALE_DAYS_DEFAULT);

  const filter = {};
  if (query.status && Application.APPLICATION_STATUSES.includes(String(query.status))) {
    filter.status = query.status;
  }
  let universityFilter = null;
  if (query.search && String(query.search).trim()) {
    const rx = new RegExp(String(query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    universityFilter = await University.find({ institutionName: rx }).select('_id').lean();
    filter.university = { $in: universityFilter.map((u) => u._id) };
  }

  const staleCutoff = new Date(Date.now() - staleDays * 24 * 60 * 60 * 1000);

  const [apps, total, byStatusRaw, staleCount, recentDocs] = await Promise.all([
    Application.find(filter)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate(POPULATE)
      .populate('lead', 'studentName referenceId')
      .lean(),
    Application.countDocuments(filter),
    Application.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    Application.countDocuments({
      status: { $in: Application.APPLICATION_ACTIVE_STATUSES },
      updatedAt: { $lt: staleCutoff },
    }),
    Activity.find({ type: 'APPLICATION_UPDATED' })
      .sort({ createdAt: -1 })
      .limit(15)
      .populate('user', 'firstName lastName')
      .populate('lead', 'studentName referenceId')
      .lean(),
  ]);

  const byStatus = Object.fromEntries(byStatusRaw.map((r) => [r._id, r.n]));
  const PRE_SUBMISSION = ['Draft', 'Preparing', 'Documents Pending', 'Ready to Submit'];
  const sumOf = (keys) => keys.reduce((acc, k) => acc + (byStatus[k] || 0), 0);

  return {
    summary: {
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      byStatus,
      inPreparation: sumOf(['Draft', 'Preparing']),
      awaitingDocuments: byStatus['Documents Pending'] || 0,
      readyToSubmit: byStatus['Ready to Submit'] || 0,
      awaitingAction: sumOf(PRE_SUBMISSION),
      submittedInFlight: sumOf(['Submitted', 'Under Review']),
      offers: byStatus['Offer Received'] || 0,
      rejections: byStatus['Rejected'] || 0,
      withdrawals: byStatus['Withdrawn'] || 0,
      deferrals: byStatus['Deferred'] || 0,
      staleCount,
      staleDays,
    },
    applications: apps,
    total,
    page,
    pages: Math.ceil(total / limit) || 0,
    limit,
    recentActivity: recentDocs.map((doc) => ({
      id: String(doc._id),
      at: doc.createdAt,
      user: doc.user ? [doc.user.firstName, doc.user.lastName].filter(Boolean).join(' ') : null,
      leadName: doc.lead?.studentName || null,
      referenceId: doc.lead?.referenceId || null,
      metadata: Object.fromEntries(
        Object.entries(doc.metadata || {}).map(([k, v]) => [k, v])
      ),
    })),
  };
};

module.exports = {
  deliverOperation,
  listForLead,
  create,
  getById,
  getTimeline,
  overview,
  updateStatus,
  submit,
  withdraw,
  defer,
  recordIdentity,
};
