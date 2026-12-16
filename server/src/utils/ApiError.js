class ApiError extends Error {
  constructor(statusCode, message, errors = undefined, code = undefined) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;
    if (errors) this.errors = errors;
    if (code) this.code = code;
    if (['IDEMPOTENCY_IN_PROGRESS', 'IDEMPOTENCY_PREVIOUS_PENDING'].includes(code)) this.retryable = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

module.exports = ApiError;
