const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { requestTimeout } = require('../src/middleware/requestTimeout');

const makeRes = () => Object.assign(new EventEmitter(), { headersSent: false });
const runWith = (req, env, fn) => {
  const saved = { a: process.env.REQUEST_TIMEOUT_MS, b: process.env.REQUEST_TIMEOUT_LONG_MS };
  Object.assign(process.env, env);
  try { return fn(); } finally {
    for (const [k, v] of [['REQUEST_TIMEOUT_MS', saved.a], ['REQUEST_TIMEOUT_LONG_MS', saved.b]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('an unanswered request gets a 504 "taking longer than expected" error', async () => {
  const res = makeRes();
  const calls = [];
  runWith({ path: '/leads', headers: {} }, { REQUEST_TIMEOUT_MS: '30' }, () => requestTimeout({ path: '/leads', headers: {} }, res, (e) => calls.push(e)));
  assert.equal(calls.length, 1, 'passes the request on straight away');
  await wait(80);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].statusCode, 504);
  assert.equal(calls[1].code, 'REQUEST_TIMEOUT');
  assert.match(calls[1].message, /admin team/);
});

test('a request that finishes in time is never timed out', async () => {
  const res = makeRes();
  const calls = [];
  runWith({}, { REQUEST_TIMEOUT_MS: '30' }, () => requestTimeout({ path: '/leads', headers: {} }, res, (e) => calls.push(e)));
  res.emit('finish');
  await wait(80);
  assert.equal(calls.length, 1);
});

test('nothing is sent when a reply already went out', async () => {
  const res = makeRes();
  const calls = [];
  runWith({}, { REQUEST_TIMEOUT_MS: '30' }, () => requestTimeout({ path: '/leads', headers: {} }, res, (e) => calls.push(e)));
  res.headersSent = true;
  await wait(80);
  assert.equal(calls.length, 1);
});

test('health check, imports and uploads are not held to the short limit; 0 turns it off', async () => {
  for (const req of [
    { path: '/health', headers: {} },
    { path: '/leads/import', headers: {} },
    { path: '/documents', headers: { 'content-type': 'multipart/form-data; boundary=x' } },
  ]) {
    const res = makeRes();
    const calls = [];
    runWith(req, { REQUEST_TIMEOUT_MS: '30', REQUEST_TIMEOUT_LONG_MS: '100000' }, () => requestTimeout(req, res, (e) => calls.push(e)));
    await wait(80);
    assert.equal(calls.length, 1, `${req.path} should not time out`);
    res.emit('close');
  }
  const res = makeRes();
  const calls = [];
  runWith({}, { REQUEST_TIMEOUT_MS: '0' }, () => requestTimeout({ path: '/leads', headers: {} }, res, (e) => calls.push(e)));
  await wait(50);
  assert.equal(calls.length, 1);
});
