const mongoose    = require('mongoose');
const Lead        = require('../models/Lead');
const Interaction = require('../models/Interaction');
const Disposition = require('../models/Disposition');
const ApiError    = require('../utils/ApiError');
const config      = require('../config');
const { startOfDayInTz, endOfDayInTz } = require('../utils/dateTime');

/* ==========================================================================
   RNR WORKFLOW — the single source of truth for Ring-No-Response leads.

   RULES
     ATTEMPT DAY      one business calendar day (agents call 9 AM to 8 PM IST). Up to
                      3 RNRs per lead per day; a 4th is rejected until the next day.
     BUCKET 1         all the lead's RNRs so far are from today (its first RNR day).
     BUCKET 2         the first RNR day is over and the lead has 6 or fewer RNRs.
     RNR 6+           MORE THAN 6 RNRs in total, by any agent. The lead leaves
                      the daily queues and Fetch Call; the agent calls it from
                      the RNR 6+ tile. The 3-per-window limit still applies.

   All counts are DERIVED from the Interaction history — there is no separate
   counter to drift.

TWO INDEPENDENT WORK QUEUES (never merged)
        RNR            → the lead's latest disposition is exactly RNR.
        Not Reachable  → the lead's latest disposition is exactly
                         "Switched Off / Not Reachable". Its limit is still 3 per
                         business calendar day.

     Consumers:
       interaction.service  → the submission gates
       activity.service     → Fetch Call / Ready to Call eligibility
       dashboard.service    → RNR bucket tabs, "RNR 6+" and "Not Reachable" lists
   ========================================================================== */

const RNR_DISPOSITION_NAME = 'RNR';

// The Not Reachable queue's disposition, stored verbatim as
// Disposition.name and snapshotted into Interaction.dispositionName. Verified
// byte-exact (28 chars, single unambiguous value) and resolved by NAME at
// runtime, never by a hardcoded _id.
const NOT_REACHABLE_DISPOSITION_NAME = 'Switched Off / Not Reachable';

const RNR_MAX_PER_DAY     = 3;   // per business calendar day, for both RNR and Not Reachable
const RNR_ESCALATION_MIN  = 7;   // "more than 6"
const RNR_WINDOW_MS       = 24 * 60 * 60 * 1000;
const BUSINESS_TIMEZONE   = config.businessTimezone;

// Drawer/KPI filter modes. They are DELIBERATELY different buckets:
//   current       → the agent's live RNR workload (latest disposition is RNR,
//                   and today's RNR allowance is NOT yet used up)
//   not-reachable → the agent's live Not Reachable workload (latest disposition
//                   is Switched Off / Not Reachable, today's allowance not used)
//   escalated     → LIFETIME escalation bucket: every assigned lead with a total
//                   (ever) RNR count BY THIS AGENT >= 6 — regardless of status,
//                   drop state, which day the RNRs happened, or whether the lead
//                   is in today's RNR queue. RNR attempts made by OTHER agents
//                   are never added to this agent's count. This is NOT a
//                   current-day filter and does NOT consume or feed either
//                   current queue.
// Kebab-case so it survives the controller's `.toLowerCase()` normalisation.
const RNR_MODE = { CURRENT: 'current', BUCKET_1: 'bucket-1', BUCKET_2: 'bucket-2', NOT_REACHABLE: 'not-reachable', ESCALATED: 'escalated' };
const RNR_MODES = new Set(Object.values(RNR_MODE));

// Statuses that take a lead out of the agent's active workload — mirrors the
// TERMINAL_STATUSES used by workqueue.service and dashboard.service. Used ONLY
// for the `current` (RNR Leads) bucket so it is scoped exactly like every other
// workload count on the dashboard. The `escalated` (RNR 6+) bucket is a
// lifetime filter and deliberately ignores status and drop state.
const TERMINAL_STATUSES = ['submitted', 'lost', 'callback-completed'];

// ── Business-day bounds (Asia/Kolkata by default) ────────────────────────
// Reused from utils/dateTime so the RNR day boundary is identical to the one
// every report, KPI and dashboard widget already uses.
const dayBounds = (now = new Date()) => ({
  start: startOfDayInTz(now),
  end:   endOfDayInTz(now),
});

/**
 * Is this fetched Interaction row an RNR attempt?
 * Pure predicate — usable on lean documents already loaded by a caller
 * (work queue, logout gate, call assist) without another query.
 */
const isRnrInteraction = (it) =>
  String(it?.dispositionName || '').trim().toUpperCase() === RNR_DISPOSITION_NAME;

/**
 * Has the lead used up today's RNR allowance (closed for today)?
 * Uses RNR_MAX_PER_DAY so the queue and the submission gate always agree.
 */
const isClosedForToday = (rnrCountToday) => Number(rnrCountToday || 0) >= RNR_MAX_PER_DAY;

/**
 * Mongo matcher for RNR rows. Matches on the disposition ref OR the
 * dispositionName snapshot so legacy rows (written before the snapshot field
 * existed) are still counted exactly once.
 */
const rnrRowMatch = (rnrDisp) =>
  rnrDisp
    ? { $or: [{ disposition: rnrDisp._id }, { dispositionName: RNR_DISPOSITION_NAME }] }
    : { dispositionName: RNR_DISPOSITION_NAME };

const rnrDisposition = async () =>
  Disposition.findOne({ name: RNR_DISPOSITION_NAME }).select('_id').lean().catch(() => null);

/**
 * Is this fetched Interaction row a NOT REACHABLE attempt?
 *
 * Strict match on "Switched Off / Not Reachable" ONLY. This is the predicate
 * that defines the Not Reachable queue, and it is deliberately NOT shared with
 * isRnrInteraction — a lead in this state never enters the RNR queue, and an
 * RNR row never enters the Not Reachable queue.
 *
 * Pure predicate — usable on lean documents already loaded by a caller without
 * another query.
 */
const isNotReachableInteraction = (it) =>
  String(it?.dispositionName || '').trim().toUpperCase() ===
  NOT_REACHABLE_DISPOSITION_NAME.toUpperCase();

/**
 * Mongo matcher for Not Reachable rows. Matches the disposition ref OR the
 * dispositionName snapshot so legacy rows (written before the snapshot field
 * existed) are still counted exactly once.
 */
const notReachableRowMatch = (disp) =>
  disp
    ? { $or: [{ disposition: disp._id }, { dispositionName: NOT_REACHABLE_DISPOSITION_NAME }] }
    : { dispositionName: NOT_REACHABLE_DISPOSITION_NAME };

const notReachableDisposition = async () =>
  Disposition.findOne({ name: NOT_REACHABLE_DISPOSITION_NAME }).select('_id').lean().catch(() => null);

/**
 * Not Reachable attempts per lead on the current business-timezone calendar day.
 *
 * A COMPLETELY SEPARATE counter from getRnrCounts: a lead with 2 RNRs and 1 Not
 * Reachable today reads { rnr: 2, notReachable: 1 }. Neither is ever added to
 * the other.
 *
 * No lifetime total is computed here — RNR 6+ derives from RNR rows only, so it
 * is structurally immune to this queue.
 *
 * @returns {Promise<Map<string, number>>} keyed by String(leadId).
 */
const getNotReachableCounts = async (leadIds, now = new Date()) => {
  const ids = (leadIds || []).filter(Boolean);
  const counts = new Map();
  if (!ids.length) return counts;

  const [disp, { start, end }] = await Promise.all([notReachableDisposition(), dayBounds(now)]);
  if (!disp) return counts;

  const rows = await Interaction.aggregate([
    { $match: { lead: { $in: ids }, ...notReachableRowMatch(disp) } },
    {
      $group: {
        _id: '$lead',
        today: {
          $sum: {
            $cond: [{ $and: [{ $gte: ['$calledAt', start] }, { $lte: ['$calledAt', end] }] }, 1, 0],
          },
        },
      },
    },
  ]);

  for (const r of rows) counts.set(String(r._id), r.today || 0);
  return counts;
};

/** Not Reachable attempts for ONE lead on the current business day. */
const countNotReachableForDay = async (leadId, now = new Date()) => {
  const [disp, { start, end }] = await Promise.all([notReachableDisposition(), dayBounds(now)]);
  if (!disp) return 0;
  return Interaction.countDocuments({
    lead: leadId,
    ...notReachableRowMatch(disp),
    calledAt: { $gte: start, $lte: end },
  });
};

/**
 * Where a lead stands, from the times of all its RNR attempts.
 *   used      attempts inside the window that is running at `now` (0 if none is)
 *   total     attempts ever
 *   bucket    1 = first window still running, 2 = after it, 0 = never RNR'd
 *   reopensAt when a new attempt is allowed again, if the window is full
 */
const dayKey = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: BUSINESS_TIMEZONE });

const rnrWindowState = (times, now = new Date()) => {
  const at = (times || []).filter((t) => t != null).map((t) => new Date(t).getTime()).filter(Number.isFinite).sort((a, b) => a - b);
  const today = dayKey(now.getTime());
  const days = new Set(at.map(dayKey));
  const used = at.filter((t) => dayKey(t) === today).length;
  return {
    used,
    total: at.length,
    // Bucket 1 = every RNR so far happened on ONE calendar day and that day is today.
    // From the next day the lead is Bucket 2.
    bucket: !at.length ? 0 : days.size === 1 && days.has(today) ? 1 : 2,
    // Full for today: it opens again at the start of the next business day.
    reopensAt: used >= RNR_MAX_PER_DAY ? new Date(endOfDayInTz(now).getTime() + 1) : null,
  };
};

const isEscalated = (total) => Number(total || 0) >= RNR_ESCALATION_MIN;

/**
 * RNR window state for a batch of leads, in ONE aggregation.
 * @returns {Promise<Map<string, { used, total, bucket, reopensAt }>>} keyed by
 *          String(leadId); leads with no RNR history are simply absent.
 */
const getRnrCounts = async (leadIds, now = new Date()) => {
  // An aggregation does NOT cast strings to ObjectIds the way find/count do, and callers pass ids as strings
  // (query string, request body). Cast here, otherwise a string id matches nothing: total 0, limit never reached.
  const ids = (leadIds || []).filter(Boolean)
    .filter((id) => mongoose.isValidObjectId(id))
    .map((id) => new mongoose.Types.ObjectId(String(id)));
  const counts = new Map();
  if (!ids.length) return counts;

  const rnrDisp = await rnrDisposition();
  if (!rnrDisp) return counts; // no RNR disposition configured, so no RNR can exist

  const rows = await Interaction.aggregate([
    { $match: { lead: { $in: ids }, ...rnrRowMatch(rnrDisp) } },
    { $group: { _id: '$lead', times: { $push: '$calledAt' } } },
  ]);

  for (const r of rows) counts.set(String(r._id), rnrWindowState(r.times, now));
  return counts;
};

/** RNR attempts for ONE lead today (business day). */
const countRnrsForDay = async (leadId, now = new Date()) =>
  (await getRnrCounts([leadId], now)).get(String(leadId))?.used || 0;

/** Lifetime (never resetting) RNR attempts for ONE lead, made by ANY agent. */
const countRnrsTotal = async (leadId) => {
  const rnrDisp = await rnrDisposition();
  if (!rnrDisp) return 0;
  return Interaction.countDocuments({ lead: leadId, ...rnrRowMatch(rnrDisp) });
};

/**
 * Read-only RNR limit status for a lead (drives the disposition form + call
 * assist). Never throws.
 *
 * @returns {{ usedToday, total, maxPerDay, isBlocked, reason, timezone,
 *             closedForToday, escalationThreshold }}
 *
 * `usedToday` counts RNR attempts ONLY. Not Reachable has its own independent
 * allowance (see getNotReachableLimits) and the two are never combined.
 */
const getRnrLimits = async (leadId, { now, maxPerDay } = {}) => {
  const _max = maxPerDay ?? RNR_MAX_PER_DAY;
  const state = (await getRnrCounts([leadId], now || new Date())).get(String(leadId))
    || { used: 0, total: 0, bucket: 0, reopensAt: null };

  const blocked = state.used >= _max;
  const reopens = state.reopensAt
    ? state.reopensAt.toLocaleString('en-IN', { timeZone: BUSINESS_TIMEZONE, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
    : null;
  return {
    usedToday: state.used, // attempts today
    total: state.total,
    bucket: state.bucket,
    maxPerDay: _max,
    isBlocked: blocked,
    closedForToday: blocked,
    reopensAt: blocked ? state.reopensAt : null,
    reason: blocked
      ? `RNR limit reached. Maximum ${_max} RNR attempts are allowed per lead per day — you can call again from tomorrow (${reopens}).`
      : null,
    timezone: BUSINESS_TIMEZONE,
    escalationThreshold: RNR_ESCALATION_MIN,
  };
};

/**
 * Submission gate for the RNR disposition. Throws once the lead has used its
 * daily RNR allowance; otherwise returns silently. Never mutates the lead —
 * it only blocks a further attempt today.
 */
const validateRnrLimits = async (leadId, { now, maxPerDay } = {}) => {
  const status = await getRnrLimits(leadId, { now, maxPerDay });
  if (status.isBlocked) throw new ApiError(400, status.reason);
};

/**
 * Read-only Not Reachable limit status. Mirrors getRnrLimits but counts ONLY
 * "Switched Off / Not Reachable" rows, so a lead with 2 RNRs and 1 Not Reachable
 * today reports usedToday = 1 here and usedToday = 2 in getRnrLimits.
 *
 * Deliberately exposes no lifetime `total`: Not Reachable never feeds RNR 6+.
 */
const getNotReachableLimits = async (leadId, { now, maxPerDay } = {}) => {
  const _max = maxPerDay ?? RNR_MAX_PER_DAY;
  const usedToday = await countNotReachableForDay(leadId, now || new Date());
  const blocked = usedToday >= _max;
  return {
    usedToday,
    maxPerDay: _max,
    isBlocked: blocked,
    closedForToday: blocked,
    reason: blocked
      ? `Not Reachable limit reached for today. Maximum ${_max} Not Reachable attempts are allowed per lead per day — this lead is closed for today and reopens on the next calendar day.`
      : null,
    timezone: BUSINESS_TIMEZONE,
  };
};

/**
 * Submission gate for the Not Reachable disposition. Independent of, and never
 * combined with, the RNR daily allowance.
 */
const validateNotReachableLimits = async (leadId, { now, maxPerDay } = {}) => {
  const status = await getNotReachableLimits(leadId, { now, maxPerDay });
  if (status.isBlocked) throw new ApiError(400, status.reason);
};

/**
 * The agent's THREE lead sets — the single source of BOTH the dashboard KPIs
 * and the Assigned Leads drawer filters, so a count and its list can never
 * disagree.
 *
 *   current       → LIVE RNR QUEUE. Active-surface leads whose latest
 *                   disposition is EXACTLY RNR and whose today RNR allowance is
 *                   not yet used up.
 *   notReachable  → LIVE NOT REACHABLE QUEUE. Active-surface leads whose latest
 *                   disposition is EXACTLY "Switched Off / Not Reachable" and
 *                   whose today Not Reachable allowance is not yet used up.
 *                   Completely disjoint from `current`.
 *   escalated     → LIFETIME RNR 6+ BUCKET. EVERY lead assigned to this agent
 *                   whose TOTAL (ever) RNR count BY THIS AGENT is >= 6 — across
 *                   all days, no matter the current status, drop state, or which
 *                   current queue the lead is in. RNRs made by other agents are
 *                   never counted towards this agent's escalation. Feeds neither
 *                   queue.
 *
 * A lead is placed in at most one current queue, chosen purely by its latest
 * disposition.
 *
 * @returns {Promise<{ current: ObjectId[], notReachable: ObjectId[], escalated: ObjectId[] }>}
 */
const getAgentRnrSets = async (agentId, now = new Date()) => {
  const empty = { current: [], bucket1: [], bucket2: [], notReachable: [], escalated: [] };
  const assigned = await Lead.find({ assignedTo: agentId })
    .select('_id status dropStatus')
    .lean();

  if (!assigned.length) return empty;

  // Active-surface scope for the daily queues. RNR 6+ deliberately ignores it.
  const activeScope = new Set(
    assigned
      .filter(
        (l) =>
          !TERMINAL_STATUSES.includes(l.status) &&
          l.dropStatus !== 'dropped' &&
          l.dropStatus !== 'drop-requested',
      )
      .map((l) => String(l._id)),
  );

  const ids = assigned.map((l) => l._id);
  const [interactions, rnrCounts, notReachableCounts] = await Promise.all([
    // Newest-first so the first row seen for a lead IS its latest disposition.
    Interaction.find({ lead: { $in: ids } })
      .sort({ calledAt: -1, createdAt: -1 })
      .select('lead dispositionName')
      .lean(),
    getRnrCounts(ids, now),
    getNotReachableCounts(ids, now),
  ]);

  const latestByLead = new Map();
  for (const it of interactions) {
    const key = String(it.lead);
    if (!latestByLead.has(key)) latestByLead.set(key, it);
  }

  const sets = { current: [], bucket1: [], bucket2: [], notReachable: [], escalated: [] };
  for (const lead of assigned) {
    const key = String(lead._id);
    const c = rnrCounts.get(key) || { used: 0, total: 0, bucket: 0 };
    const escalated = isEscalated(c.total); // counts every agent's RNRs
    if (escalated) sets.escalated.push(lead._id);

    const latest = latestByLead.get(key);
    if (!latest || !activeScope.has(key)) continue;

    // A full window hides the lead until the window ends.
    if (isRnrInteraction(latest)) {
      if (!escalated && !isClosedForToday(c.used)) {
        sets.current.push(lead._id);
        (c.bucket === 1 ? sets.bucket1 : sets.bucket2).push(lead._id);
      }
      continue;
    }
    if (isNotReachableInteraction(latest) && !isClosedForToday(notReachableCounts.get(key) || 0)) {
      sets.notReachable.push(lead._id);
    }
  }

  return sets;
};

/**
 * Lead ids for ONE RNR mode (what the drawer's `rnr` filter matches on).
 * @param {'current'|'bucket-1'|'bucket-2'|'not-reachable'|'escalated'} mode
 */
const getRnrLeadIds = async (agentId, mode, now = new Date()) => {
  const m = String(mode || '').trim().toLowerCase();
  const sets = await getAgentRnrSets(agentId, now);
  if (m === RNR_MODE.ESCALATED) return sets.escalated;
  if (m === RNR_MODE.NOT_REACHABLE) return sets.notReachable;
  if (m === RNR_MODE.BUCKET_1) return sets.bucket1;
  if (m === RNR_MODE.BUCKET_2) return sets.bucket2;
  return sets.current;
};

module.exports = {
  RNR_DISPOSITION_NAME,
  NOT_REACHABLE_DISPOSITION_NAME,
  RNR_MAX_PER_DAY,
  RNR_ESCALATION_MIN,
  RNR_MODE,
  RNR_MODES,
  BUSINESS_TIMEZONE,
  dayBounds,
  isRnrInteraction,
  isNotReachableInteraction,
  isClosedForToday,
  isEscalated,
  rnrWindowState,
  getRnrCounts,
  getNotReachableCounts,
  countRnrsForDay,
  countRnrsTotal,
  countNotReachableForDay,
  getRnrLimits,
  validateRnrLimits,
  getNotReachableLimits,
  validateNotReachableLimits,
  getAgentRnrSets,
  getRnrLeadIds,
};
