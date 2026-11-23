import axios from 'axios';
import { getToken, clearAuth } from './storage.js';
import { getNavigate } from './navigation.js';
import { logger } from '../utils/logger.js';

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

/* Transport-level failures (no response, timeout, 5xx, 429) get ONE consistent, friendly message. It is
   shown as a toast (throttled, so a polling screen cannot spam) and also set as `error.message`, so the many
   call sites that fall back to `err.message` show it instead of axios' "Request failed with status code 500".
   Server messages in `response.data` are never rewritten here. 4xx validation/permission errors are untouched,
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

const handleTransportError = (error) => {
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
  const now = Date.now();
  if (apiErrorNotifier && !error.config?.skipErrorToast && now - (lastToastAt[kind] || 0) > TOAST_GAP_MS) {
    lastToastAt[kind] = now;
    apiErrorNotifier(FRIENDLY[kind]);
  }
};

client.interceptors.response.use(
  (res) => res,
  (error) => {
    if (error.response && error.response.status === 401) {
      if (onUnauthorized) {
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
    else handleTransportError(error);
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
