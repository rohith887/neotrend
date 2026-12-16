const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { validate } = require('../src/middleware/validate');
const { errorHandler } = require('../src/middleware/errorHandler');
const { rescheduleCallbackRules, completeCallbackRules, applicationIdParam } = require('../src/validation/workqueue.validation');

const ID = '64b7f0f2a1b2c3d4e5f60718';

// Tiny app: the real rules + the real validate/errorHandler; the "controller" just says it was reached.
const build = () => {
  const app = express();
  app.use(express.json());
  const reached = (req, res) => res.json({ ok: true });
  app.patch('/reschedule', rescheduleCallbackRules, validate, reached);
  app.post('/complete', completeCallbackRules, validate, reached);
  app.patch('/applications/:applicationId', applicationIdParam, validate, reached);
  app.use(errorHandler);
  return app;
};

const call = (app, method, path, body) => new Promise((resolve, reject) => {
  const server = app.listen(0, () => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ port: server.address().port, method, path, headers: { 'content-type': 'application/json' } }, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => { server.close(); resolve({ status: res.statusCode, body: JSON.parse(raw) }); });
    });
    req.on('error', (e) => { server.close(); reject(e); });
    if (data) req.write(data);
    req.end();
  });
});

test('valid callback requests reach the controller', async () => {
  const app = build();
  assert.equal((await call(app, 'PATCH', '/reschedule', { leadId: ID, callbackDate: '2026-12-20', callbackTime: '10:30' })).status, 200);
  assert.equal((await call(app, 'POST', '/complete', { leadId: ID })).status, 200);
});

test('missing values are left to the service, so its own messages are unchanged', async () => {
  const app = build();
  assert.equal((await call(app, 'PATCH', '/reschedule', {})).status, 200);
  assert.equal((await call(app, 'POST', '/complete', {})).status, 200);
});

test('wrongly typed or malformed values are stopped with a clear 422', async () => {
  const app = build();
  for (const bad of [{ leadId: ['a', 'b'] }, { leadId: { x: 1 } }, { leadId: 123 }, { leadId: 'not-an-id' }]) {
    const r = await call(app, 'POST', '/complete', bad);
    assert.equal(r.status, 422, JSON.stringify(bad));
    assert.equal(r.body.errors[0].field, 'leadId');
  }
  const r = await call(app, 'PATCH', '/reschedule', { leadId: ID, callbackDate: { d: 1 }, callbackTime: 'x'.repeat(100) });
  assert.equal(r.status, 422);
  assert.deepEqual(r.body.errors.map((e) => e.field).sort(), ['callbackDate', 'callbackTime']);
});

test('application id in the URL must be a valid id', async () => {
  const app = build();
  assert.equal((await call(app, 'PATCH', `/applications/${ID}`, {})).status, 200);
  const r = await call(app, 'PATCH', '/applications/undefined', {});
  assert.equal(r.status, 422);
  assert.equal(r.body.errors[0].field, 'applicationId');
});
