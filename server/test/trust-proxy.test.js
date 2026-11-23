'use strict';
/* `trust proxy` from TRUST_PROXY (utils/trustProxy.js, set in app.js).
   - the setting parser (default 1 in production, off otherwise, numbers, false/true words, pass-through)
   - with it ON, the public form rate limiter keys on X-Forwarded-For: one visitor hitting the limit does not
     block another visitor
   - with it OFF, X-Forwarded-For is ignored and the limiter still works (keyed on the direct peer)

   Safety: MongoMemoryServer only (127.0.0.1); refuses anything else.
   Run:  node --test test/trust-proxy.test.js  */

const test = require('node:test');
const assert = require('node:assert/strict');
const { trustProxySetting } = require('../src/utils/trustProxy');

let mem; let mongoose; let request;
const LIMIT = 30; // websiteLead.routes.js publicSubmitLimiter

// app.js reads TRUST_PROXY when it loads, so load a fresh copy for each setting.
// app.js takes NODE_ENV from the loaded config (config.nodeEnv), so that is what is switched here.
const loadApp = (trustProxy, nodeEnv = 'test') => {
  if (trustProxy === undefined) delete process.env.TRUST_PROXY; else process.env.TRUST_PROXY = trustProxy;
  const config = require('../src/config');
  const saved = config.nodeEnv;
  config.nodeEnv = nodeEnv;
  delete require.cache[require.resolve('../src/app')];
  const app = require('../src/app');
  config.nodeEnv = saved;
  return app;
};
// An empty body is rejected by validation (422) after the limiter has counted it; nothing is saved.
const submit = (app, ip) => {
  const r = request(app).post('/api/leads/website').send({});
  return ip ? r.set('X-Forwarded-For', ip) : r;
};

test.before(async () => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri('trust_proxy_test');
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/trust_proxy_test/);
  process.env.MONGODB_URI = uri; process.env.NODE_ENV = 'test'; delete process.env.STUDY_CYCLES_ENABLED;
  const config = require('../src/config');
  assert.equal(config.mongoUri, uri, 'config must use the disposable test database');
  mongoose = require('mongoose');
  await mongoose.connect(uri);
  request = require('supertest');
});
test.after(async () => {
  delete process.env.TRUST_PROXY;
  try { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); } catch { /* ignore */ }
  if (mem) await mem.stop();
});

test('setting parser', () => {
  assert.equal(trustProxySetting(undefined, 'production'), 1);
  assert.equal(trustProxySetting('', 'production'), 1);
  assert.equal(trustProxySetting(undefined, 'development'), false);
  assert.equal(trustProxySetting(undefined, 'test'), false);
  for (const off of ['false', '0', 'off', 'no', ' FALSE ']) assert.equal(trustProxySetting(off, 'production'), false, off);
  assert.equal(trustProxySetting('1', 'development'), 1);
  assert.equal(trustProxySetting('2', 'production'), 2);
  assert.equal(trustProxySetting('true', 'production'), true);
  assert.equal(trustProxySetting('loopback', 'production'), 'loopback');
  assert.equal(trustProxySetting('127.0.0.1, 10.0.0.0/8', 'production'), '127.0.0.1, 10.0.0.0/8');
});

test('app setting: default 1 in production, off elsewhere, TRUST_PROXY overrides', () => {
  assert.equal(loadApp(undefined, 'production').get('trust proxy'), 1);
  assert.equal(loadApp(undefined, 'development').get('trust proxy'), false);
  assert.equal(loadApp('false', 'production').get('trust proxy'), false);
  assert.equal(loadApp('1', 'development').get('trust proxy'), 1);
});

test('trust proxy ON: the rate limiter keys on X-Forwarded-For (one visitor at the limit does not block another)', async () => {
  const app = loadApp('1');
  for (let i = 0; i < LIMIT; i++) assert.equal((await submit(app, '203.0.113.10')).status, 422, `request ${i + 1}`);
  const blocked = await submit(app, '203.0.113.10');
  assert.equal(blocked.status, 429, 'the same visitor is limited');
  assert.equal(blocked.body.message, 'Too many submissions. Please try again later.');
  assert.equal((await submit(app, '198.51.100.20')).status, 422, 'a different visitor is not limited');
});

test('trust proxy OFF: X-Forwarded-For is ignored and the limiter still works on the direct peer', async () => {
  const app = loadApp('false');
  // Different forwarded addresses all count against the same direct peer (this test client).
  for (let i = 0; i < LIMIT; i++) assert.equal((await submit(app, `192.0.2.${i + 1}`)).status, 422, `request ${i + 1}`);
  assert.equal((await submit(app, '192.0.2.200')).status, 429, 'forwarded address cannot dodge the limit');
  assert.equal((await submit(app)).status, 429, 'plain requests from the same peer are limited too');
});
