const { phase } = require('./counselorStages.service');

// Fresh counseling work is distinct from an ongoing student case. Interested
// saved by an Agent qualifies intake; Interested saved by a Counselor starts it.
const handled = lead => ['in-progress', 'completed'].includes(lead.counselingStatus) ||
  Boolean(lead._lastCounselorWork) || phase(lead) !== 'counseling';
const dueFollowUp = (lead, now = new Date()) => {
  if (['callback-completed', 'submitted', 'lost', 'dropped'].includes(lead.status)) return false;
  const latest = lead._latestInteraction;
  const name = latest?.dispositionName || lead._disposition?.name;
  if (['RNR', 'Switched Off / Not Reachable'].includes(name)) return true; // Daily caps remain in fetchRows.
  const due = latest ? latest.callbackDateTime : lead._legacyCallback?.scheduledAt;
  return Boolean(due && new Date(due) <= now);
};
const needsFetch = lead => !handled(lead) || dueFollowUp(lead);

module.exports = { handled, dueFollowUp, needsFetch };
