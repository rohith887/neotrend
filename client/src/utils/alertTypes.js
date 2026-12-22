// Notification types shown on the Agent Alerts page. The header badge counts
// only these, so the badge always matches what the page can show. (Without
// this, the badge counted every unread notification, including task alerts
// the Agent page never shows, so it could say "2" over an empty page.)
export const AGENT_ALERT_TYPES = ['supervisor-mention', 'lead-assigned'];

export const isAgentAlert = (n) => AGENT_ALERT_TYPES.includes(n?.type);

// Fired by the Alerts page after it marks alerts read, so the header badge
// refreshes immediately instead of waiting for its 30s poll.
export const ALERTS_CHANGED_EVENT = 'tasa:alerts-changed';
export const notifyAlertsChanged = () => {
  try { window.dispatchEvent(new Event(ALERTS_CHANGED_EVENT)); } catch (_) { /* noop */ }
};
