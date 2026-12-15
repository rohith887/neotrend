const test = require('node:test');
const assert = require('node:assert/strict');
const ApiError = require('../src/utils/ApiError');
const { errorHandler } = require('../src/middleware/errorHandler');

// Minimal Express-like req/res so the handler can be exercised without a server or database.
const run = (err) => {
  const res = {
    statusCode: 200, headers: {}, body: undefined,
    status(code) { this.statusCode = code; return this; },
    set(key, value) { this.headers[key.toLowerCase()] = value; return this; },
    json(body) { this.body = body; return this; },
  };
  const req = { method: 'GET', originalUrl: '/api/leads?search=jane@example.com' };
  const originalError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(' '));
  try { errorHandler(err, req, res, () => {}); } finally { console.error = originalError; }
  return { res, logged: logged.join('\n') };
};

test('unexpected error (TypeError) -> 500, generic message + requestId, real error only in the log', () => {
  const { res, logged } = run(new TypeError("Cannot read properties of undefined (reading 'name')"));
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, 'Something went wrong. Please try again, or contact the admin team if it keeps happening.');
  assert.match(res.body.requestId, /^[0-9a-f]{8}$/);
  assert.equal(res.headers['x-request-id'], res.body.requestId);
  assert.ok(!JSON.stringify(res.body).includes('Cannot read properties'));
  assert.ok(logged.includes(res.body.requestId), 'log line carries the same requestId');
  assert.ok(logged.includes('Cannot read properties'), 'the real error is logged');
  assert.ok(!logged.includes('jane@example.com'), 'query string / personal data is not logged');
});

test('unexpected driver-style error with its own code -> generic body, no code leaked', () => {
  const err = Object.assign(new Error('Cannot read the cursor'), { name: 'MongoServerError', code: 'ECONNREFUSED' });
  const { res } = run(err);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(Object.keys(res.body).sort(), ['message', 'requestId', 'success']);
});

test('database unreachable -> 503 "temporarily unavailable", retryable, real cause only in the log', () => {
  const errs = [
    Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:27017'), { name: 'MongoNetworkError', code: 'ECONNREFUSED' }),
    Object.assign(new Error('Server selection timed out after 30000 ms'), { name: 'MongooseServerSelectionError' }),
    new Error('Operation `leads.find()` buffering timed out after 10000ms'),
  ];
  for (const err of errs) {
    const { res, logged } = run(err);
    assert.equal(res.statusCode, 503);
    assert.match(res.body.message, /temporarily unavailable/);
    assert.match(res.body.message, /admin team/);
    assert.equal(res.body.code, 'SERVICE_UNAVAILABLE');
    assert.equal(res.body.retryable, true);
    assert.match(res.body.requestId, /^[0-9a-f]{8}$/);
    assert.ok(!JSON.stringify(res.body).includes('10.0.0.5'), 'no internal address in the reply');
    assert.ok(logged.includes(err.message), 'the real cause is logged');
  }
});

test('a failure after a reply was already sent never writes a second response', () => {
  const res = {
    headersSent: true,
    status() { throw new Error('must not write'); },
    set() { throw new Error('must not write'); },
    json() { throw new Error('must not write'); },
  };
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.doesNotThrow(() => errorHandler(new Error('late failure'), { method: 'POST', originalUrl: '/api/x' }, res, () => { throw new Error('must not call next'); }));
  } finally { console.error = originalError; }
});

test('operational 502 and 503 keep their message and also carry a requestId', () => {
  for (const [status, message] of [
    [502, 'The PBX rejected the call. Please try again.'],
    [503, 'WhatsApp is not configured. Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID.'],
  ]) {
    const { res } = run(new ApiError(status, message));
    assert.equal(res.statusCode, status);
    assert.equal(res.body.message, message);
    assert.match(res.body.requestId, /^[0-9a-f]{8}$/);
  }
});

test('4xx responses are unchanged (no requestId), including the Mongoose mappings', () => {
  const cases = [
    [new ApiError(404, 'Lead not found'), 404, 'Lead not found'],
    [Object.assign(new Error('Cast to ObjectId failed'), { name: 'CastError', path: '_id' }), 400, 'Invalid _id'],
    [Object.assign(new Error('E11000 duplicate key'), { code: 11000, keyPattern: { email: 1 } }), 409, 'email already exists'],
    [Object.assign(new Error('Validation failed'), { name: 'ValidationError', errors: { name: { message: 'Name is required' } } }), 422, 'Validation failed'],
  ];
  for (const [err, status, message] of cases) {
    const { res } = run(err);
    assert.equal(res.statusCode, status);
    assert.equal(res.body.message, message);
    assert.equal(res.body.requestId, undefined);
  }
  const { res } = run(Object.assign(new Error('Validation failed'), { name: 'ValidationError', errors: { name: { message: 'Name is required' } } }));
  assert.deepEqual(res.body.errors, [{ field: 'name', message: 'Name is required' }]);
});
