import axios from 'axios';
import { getToken, clearAuth } from './storage.js';
import { getNavigate } from './navigation.js';
import { logger } from '../utils/logger.js';
import { setConnectionStatus } from './connectionStatus.js';

// A request that has not answered after this long is abandoned instead of leaving a spinner forever.
export const REQUEST_TIMEOUT_MS = 30000;

const client = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  headers: { 'Content-Type': 'application/json' },
  timeout: REQUEST_TIMEOUT_MS,
});

client.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

/* A 401 must tear down the WHOLE session, not just the stored token. Clearing
   storage alone leaves AuthContext.user populated, so the router bounces off
   /signin straight back into a dashboard that can only 401 again. The session
   owner (AuthProvider) registers the real teardown here; this fallback covers
   the window before it has mounted. */
let onUnauthorized = null;
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

// Session expiry mid-work: a 401 on a normal request opens the "sign in again" dialog instead of signing out,
// so the page (typed text, a live call) stays put. Auth calls never trigger it (a wrong OTP is just an error),
// and the startup profile check (`authCheck: true`) keeps the old sign-out behaviour.
let onSessionExpired = null;
export const setSessionExpiredHandler = (fn) => { onSessionExpired = fn; };
const AUTH_CALL = /^\/?auth\/(login|otp\/)/;
export const SESSION_EXPIRED_MESSAGE = 'Your session expired. Sign in again, then try again.';

/* Transport-level failures (no response, timeout, 5xx, 429) get ONE consistent, friendly message. It is
   shown as a toast (throttled, so a polling screen cannot spam) and also set as `error.message`, so the many
   call sites that fall back to `err.message` show it instead of axios' "Request failed with status code 500".
   Server messages in `response.data` are kept; a 5xx only gets its "(Reference: id)" appended. 4xx errors are untouched,
   and requests sent with `skipErrorToast: true` stay silent. */
const FRIENDLY = {
  network: "Can't reach the server. Check your connection and try again.",
  timeout: 'The server took too long to respond. Please try again.',
  server: 'Something went wrong on our side. Please try again in a moment.',
  'rate-limit': 'Too many requests. Please wait a moment and try again.',
};
const TOAST_GAP_MS = 8000;
const lastToastAt = {};
let apiErrorNotifier = null;
export const setApiErrorNotifier = (fn) => { apiErrorNotifier = fn; };

const classify = (error) => {
  if (axios.isCancel(error)) return null;
  if (error.response) {
    if (error.response.status === 429) return 'rate-limit';
    return error.response.status >= 500 ? 'server' : null;
  }
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return 'timeout';
  return error.request || error.message === 'Network Error' ? 'network' : null;
};

const handleTransportError = (error, { toast = true } = {}) => {
  const kind = classify(error);
  if (!kind) return;
  logger.warn('api-error', error, {
    kind,
    status: error.response?.status,
    method: error.config?.method,
    url: error.config?.url,
    requestId: error.response?.headers?.['x-request-id'],
  });
  if (kind !== 'rate-limit') error.message = FRIENDLY[kind];
  // A 5xx carries a requestId that matches the server log. The ~110 screens that show
  // `response.data.message` then show "… (Reference: ab12cd34)" without each having to change.
  const data = error.response?.data;
  if (kind === 'server' && data && typeof data.message === 'string' && data.requestId && !data.message.includes(data.requestId)) {
    data.message = `${data.message} (Reference: ${data.requestId})`;
  }
  const now = Date.now();
  if (toast && apiErrorNotifier && !error.config?.skipErrorToast && now - (lastToastAt[kind] || 0) > TOAST_GAP_MS) {
    lastToastAt[kind] = now;
    apiErrorNotifier(FRIENDLY[kind]);
  }
};

/* Reads (GET) that fail on the network, time out or get a 5xx are retried automatically, 3 tries in all,
   with backoff. Writes (POST/PUT/PATCH/DELETE: dispositions, call actions, ...) are NEVER retried here.
   While retrying the ConnectionBanner shows "Reconnecting…"; if the last try fails it offers Retry instead
   of a toast. A request can opt out with `noRetry: true`. */
const RETRY_DELAYS_MS = [1000, 3000];
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const isRetryableRead = (error, kind) =>
  !!error.config
  && String(error.config.method || 'get').toLowerCase() === 'get'
  && !error.config.noRetry
  && (kind === 'network' || kind === 'timeout' || kind === 'server');

client.interceptors.response.use(
  (res) => {
    setConnectionStatus('ok');
    return res;
  },
  async (error) => {
    if (error.response && error.response.status === 401) {
      const url = String(error.config?.url || '');
      if (AUTH_CALL.test(url)) {
        // Sign-in / re-login attempts: the caller shows the error; nothing is cleared.
      } else if (onSessionExpired && !error.config?.authCheck && getToken()) {
        if (error.response.data && typeof error.response.data === 'object') error.response.data.message = SESSION_EXPIRED_MESSAGE;
        onSessionExpired();
      } else if (onUnauthorized) {
        onUnauthorized();
      } else {
        clearAuth();
        const navigate = getNavigate();
        if (navigate) {
          navigate('/signin', { replace: true });
        } else {
          window.location.href = '/signin';
        }
      }
    }
    else {
      const kind = classify(error);
      if (isRetryableRead(error, kind)) {
        const attempt = error.config.__retryAttempt || 0;
        if (attempt < RETRY_DELAYS_MS.length && !error.config.signal?.aborted) {
          error.config.__retryAttempt = attempt + 1;
          setConnectionStatus('reconnecting');
          await sleep(RETRY_DELAYS_MS[attempt]);
          return client.request(error.config);
        }
        // Unreachable (network/timeout) vs reachable-but-failing (5xx): the banner words them differently.
        setConnectionStatus(kind === 'server' ? 'degraded' : 'offline');
        handleTransportError(error, { toast: false }); // the banner reports it, with Retry
      } else {
        if (error.response && kind !== 'server') setConnectionStatus('ok'); // the server answered
        handleTransportError(error);
      }
    }
    return Promise.reject(error);
  }
);

// The key belongs to one user intent, not to similar-looking records. Callers
// can retain it across retries; one transport retry always reuses that key.
export const writeWithReceipt = async (method, url, payload, key = crypto.randomUUID()) => {
  // The first attempt is silent: if the retry succeeds the user must not have seen an error toast.
  const request = (quiet = false) => client.request({ method, url, data: payload, headers: { 'Idempotency-Key': key }, skipErrorToast: quiet });
  try { return await request(true); }
  catch (error) {
    if (!error.response || error.response.status >= 500) return request();
    throw error;
  }
};

export default client;
