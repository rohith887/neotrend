const ApiError = require('../utils/ApiError');

/**
 * requestTimeout — a request that is still unanswered after N ms gets a clear "taking too long" reply
 * (504, with the same Reference id as any other server error) instead of hanging forever, for example on
 * a stuck external call or a slow database query.
 *
 * Express cannot cancel a handler that is already running. The work may still finish in the background;
 * errorHandler never writes a second response if it fails afterwards.
 *
 *   REQUEST_TIMEOUT_MS       default 60000. 0 turns the timeout off.
 *   REQUEST_TIMEOUT_LONG_MS  default 180000 — for imports, exports and file uploads.
 */
const TIMEOUT_MESSAGE = 'This is taking longer than expected. Please try again, or contact the admin team if it keeps happening.';

const toMs = (value, fallback) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

const isLongRunning = (req) => {
  const path = String(req.path || '');
  return /\/(import|export|backfill)(\/|$)/i.test(path)
    || String(req.headers['content-type'] || '').toLowerCase().startsWith('multipart/');
};

const requestTimeout = (req, res, next) => {
  // Mounted at /api, so req.path has no /api prefix here.
  if (req.path === '/health') return next();

  const ms = isLongRunning(req)
    ? toMs(process.env.REQUEST_TIMEOUT_LONG_MS, 180000)
    : toMs(process.env.REQUEST_TIMEOUT_MS, 60000);
  if (ms === 0) return next();

  const timer = setTimeout(() => {
    if (!res.headersSent) {
      const err = new ApiError(504, TIMEOUT_MESSAGE, undefined, 'REQUEST_TIMEOUT');
      err.retryable = true;
      next(err);
    }
  }, ms);
  timer.unref();

  const clear = () => clearTimeout(timer);
  res.once('finish', clear);
  res.once('close', clear);
  return next();
};

module.exports = { requestTimeout, TIMEOUT_MESSAGE };
