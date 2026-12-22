// Leads flagged P1 by hand ("Move to P1" in the agent workspace) have no call behind them, so the
// call-based P1 Created metric would miss them. These helpers count / list them per window.
const Lead = require('../models/Lead');

const scopeOf = (userIds) => (userIds && userIds.length ? { p1MovedBy: { $in: userIds } } : { p1MovedBy: { $ne: null } });

// windows: { key: { start, end } } -> { key: count }
const countManualP1 = async (windows, userIds) => {
  const keys = Object.keys(windows);
  const oldest = keys.reduce((m, k) => (windows[k].start < m ? windows[k].start : m), windows[keys[0]].start);
  const facet = {};
  for (const k of keys) {
    facet[k] = [{ $match: { p1MovedAt: { $gte: windows[k].start, $lte: windows[k].end } } }, { $count: 'n' }];
  }
  const [agg = {}] = await Lead.aggregate([
    { $match: { ...scopeOf(userIds), p1MovedAt: { $gte: oldest } } },
    { $facet: facet },
  ]);
  return Object.fromEntries(keys.map((k) => [k, agg[k]?.[0]?.n || 0]));
};

const listManualP1 = (window, userId, limit = 200) => Lead.find({
  ...scopeOf(userId ? [userId] : null),
  p1MovedAt: { $gte: window.start, $lte: window.end },
}).select('studentName referenceId mobile p1MovedAt').sort({ p1MovedAt: -1 }).limit(limit).lean();

module.exports = { countManualP1, listManualP1 };
