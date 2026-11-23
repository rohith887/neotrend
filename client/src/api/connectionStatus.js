/**
 * Connection status shared between the axios client (outside React) and the ConnectionBanner.
 *   'ok'           requests are getting through
 *   'reconnecting' a read request failed (network, timeout or 5xx) and is being retried
 *   'offline'      the retries ran out on a network error or timeout: the server can't be reached
 *   'degraded'     the retries ran out on a 5xx: the server answers, but some data could not be loaded
 */
let state = { status: 'ok' };
const listeners = new Set();

export const getConnectionStatus = () => state;

export const subscribeConnection = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const setConnectionStatus = (status) => {
  if (state.status === status) return;
  state = { status };
  for (const fn of listeners) {
    try { fn(state); } catch { /* a listener must never break the API layer */ }
  }
};
