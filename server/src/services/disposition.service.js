const Disposition = require('../models/Disposition');
const ApiError = require('../utils/ApiError');

// Ordered Agent call outcomes. Legacy master rows/IDs remain intact for
// Counselor workflows, old clients and historical reports.
const AGENT_DISPOSITIONS = [
  ['CONNECTED', 'Connected'],
  ['RNR', 'RNR'],
  ['NOT_REACHABLE', 'Switched Off / Not Reachable'],
  ['CALL_BACK_REQUESTED', 'Call Back Requested'],
  ['FOLLOW_UP_REQUIRED', 'Follow-up Required', 'follow-up'],
  ['NOT_ELIGIBLE', 'Not Eligible'],
  ['APPLICATION_FOLLOW_UP', 'Application Status Follow-up', 'application'],
  ['OFFER_FOLLOW_UP', 'Offer Letter Follow-up', 'application'],
  ['DEPOSIT_FOLLOW_UP', 'Deposit Follow-up', 'payment'],
  ['VISA_FOLLOW_UP', 'Visa Follow-up', 'visa'],
].map(([code, name, taskType], order) => ({ code, name, order, taskType: taskType || null,
  requiresCallback: code === 'CALL_BACK_REQUESTED' || Boolean(taskType),
  allowsQualification: !['RNR', 'NOT_REACHABLE', 'NOT_ELIGIBLE'].includes(code),
  applicationContext: ['APPLICATION_FOLLOW_UP', 'OFFER_FOLLOW_UP', 'DEPOSIT_FOLLOW_UP', 'VISA_FOLLOW_UP'].includes(code),
}));
const agentDefinition = disposition => AGENT_DISPOSITIONS.find(definition => definition.code === disposition?.code);

const INTEREST_LEVELS = [
  { code: 'P1', label: 'P1 — Register / Enroll immediately',     description: 'Interested and ready to enroll/register immediately.' },
  { code: 'P2', label: 'P2 — Needs parent discussion first',     description: 'Interested but wants to discuss with parents before proceeding.' },
  { code: 'P3', label: 'P3 — Exploring options only',            description: 'Exploring options only.' },
];

/**
 * Return all active master dispositions, ordered by type then name.
 * Only exposes fields the agent needs — no internal config leaks.
 */
const listDispositions = async ({ catalog = 'legacy' } = {}) => {
  if (!['agent', 'legacy'].includes(catalog)) throw new ApiError(400, 'Invalid disposition catalog');
  const docs = await Disposition.find({ isActive: true, ...(catalog === 'agent'
    ? { code: { $in: AGENT_DISPOSITIONS.map(d => d.code) } } : { agentOnly: { $ne: true } }) })
    .sort({ type: 1, name: 1 })
    .lean();

  const ordered = catalog === 'agent' ? AGENT_DISPOSITIONS.map(def => docs.find(d => d.code === def.code)).filter(Boolean) : docs;
  return ordered.map((d) => ({
    id:               String(d._id),
    name:             d.name,
    label:            d.label || d.name,
    requiresCallback: d.requiresCallback,
    requiresProfile:  d.requiresProfile,
    priority:         d.priority,
    type:             d.type,
    timezone:         require('../utils/dateTime').businessTimezone,
    ...(agentDefinition(d) ? { ...agentDefinition(d), label: agentDefinition(d).name } : {}),
  }));
};

/**
 * Return static interest levels.
 * Returned as a simple array so the frontend can render them
 * identically to how it handles API-driven dispositions.
 */
const listInterestLevels = () => INTEREST_LEVELS;

// ── Default dispositions (idempotent bootstrap) ─────────────────────
// The disposition collection is managed via migration/seed scripts, but
// 'Drop Lead' and 'Switched Off / Not Reachable' are core workflow
// dispositions the application relies on (agents/counselors log them through
// the regular disposition save). Ensure they exist on every server start so
// the workflow never depends on manual seeding.
const DEFAULT_DISPOSITIONS = [
  {
    name:             'Drop Lead',
    label:            'Drop Lead',
    type:             'normal',
    priority:         null,
    color:            '#d64545',
    requiresCallback: false,
    requiresProfile:  false,
    isActive:         true,
  },
  {
    name:             'Switched Off / Not Reachable',
    label:            'Switched Off / Not Reachable',
    type:             'normal',
    priority:         null,
    color:            '#94a3b8',
    requiresCallback: false,
    requiresProfile:  false,
    isActive:         true,
  },
];

const ensureDefaultDispositions = async () => {
  for (const d of DEFAULT_DISPOSITIONS) {
    await Disposition.updateOne(
      { name: d.name },
      { $set: d },
      { upsert: true }
    );
  }
  for (const definition of AGENT_DISPOSITIONS) {
    await Disposition.updateOne({ name: definition.name }, { $set: {
      code: definition.code, label: definition.name, type: 'normal', priority: null,
      requiresCallback: definition.requiresCallback, requiresProfile: false,
      agentOnly: !['RNR', 'NOT_REACHABLE'].includes(definition.code), isActive: true,
    } }, { upsert: true });
  }
  return true;
};

module.exports = { listDispositions, listInterestLevels, ensureDefaultDispositions, AGENT_DISPOSITIONS, agentDefinition };
