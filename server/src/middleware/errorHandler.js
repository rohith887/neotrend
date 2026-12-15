const ApiError = require('../utils/ApiError');
const { logError } = require('../utils/logger');

// The client appends " (Reference: <id>)" to 5xx messages, so the user sees what to quote to the admin team.
const GENERIC_5XX_MESSAGE = 'Something went wrong. Please try again, or contact the admin team if it keeps happening.';
const UNAVAILABLE_MESSAGE = 'The system is temporarily unavailable. Please try again in a minute, or contact the admin team if it continues.';

// Database unreachable / not connected / topology closed: a temporary outage, not a bug in the request.
const DB_UNAVAILABLE_NAMES = new Set([
  'MongoNetworkError', 'MongoNetworkTimeoutError', 'MongoServerSelectionError',
  'MongooseServerSelectionError', 'MongoNotConnectedError', 'MongoTopologyClosedError',
]);
const isDbUnavailable = (err) => DB_UNAVAILABLE_NAMES.has(err && err.name)
  || /buffering timed out/i.test(String((err && err.message) || ''));

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  // A timeout reply (or any earlier reply) already went out and the original handler failed afterwards:
  // log it, but never write a second response. Calling next(err) here would close the connection.
  if (res.headersSent) {
    logError('http-error-after-response', err, { method: req.method, path: String(req.originalUrl || '').split('?')[0] });
    return undefined;
  }

  let error = err;
  let toLog = null; // the real cause, when the reply shown to the user hides it

  if (isDbUnavailable(err)) {
    toLog = err;
    error =new ApiError(503, UNAVAILABLE_MESSAGE, undefined, 'SERVICE_UNAVAILABLE');
    error.retryable = true;
  }

  if (err.name === 'CastError') {
    error = new ApiError(400, `Invalid ${err.path}`);
  }
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    error = new ApiError(409, `${field} already exists`);
  }
  if (err.name === 'ValidationError') {
    const errors = Object.entries(err.errors).map(([field, e]) => ({ field, message: e.message }));
    error = new ApiError(422, 'Validation failed', errors);
  }
  if (err.name === 'JsonWebTokenError') {
    error = new ApiError(401, 'Invalid token');
  }
  if (err.name === 'TokenExpiredError') {
    error = new ApiError(401, 'Token expired');
  }
  // Upload limits (multer): a clear 413/422 instead of a generic 500.
  if (err.name === 'MulterError') {
    error = err.code === 'LIMIT_FILE_SIZE'
      ? new ApiError(413, 'File is too large (max 10 MB).')
      : new ApiError(422, 'The upload could not be accepted. Upload one file of a supported type and try again.');
  }

  const statusCode = error.statusCode || 500;

  // HTTP responses NEVER carry a stack trace. The full stack is written to the
  // server-side log only — never echoed to clients, in any environment.
  // Every 5xx is logged with a requestId that is also returned to the client. Deliberate (operational)
  // ApiErrors keep their message; anything unexpected (TypeError, driver errors, unknown throws) gets a
  // generic message so internals never reach the browser.
  let requestId;
  if (statusCode >= 500) {
    requestId = logError('http-error', toLog || error, { status: statusCode, method: req.method, path: String(req.originalUrl || '').split('?')[0] });
    res.set('X-Request-Id', requestId);
    if (!error.isOperational) {
      return res.status(statusCode).json({ success: false, message: GENERIC_5XX_MESSAGE, requestId });
    }
  }

  const body = {
    success: false,
    message: error.message || 'Internal Server Error',
  };
  if (error.code) body.code = error.code;
  if (error.retryable) body.retryable = true;
  if (error.errors) body.errors = error.errors;
  if (requestId) body.requestId = requestId;

  return res.status(statusCode).json(body);
};

module.exports = { errorHandler };
