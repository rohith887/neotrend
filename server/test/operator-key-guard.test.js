'use strict';
/* Global `$`-key guard (middleware/rejectOperatorKeys): any key starting with `$` at any depth in the body
   or query -> 400 "Invalid request"; bodies nested deeper than 20 -> 400. Normal third-party-style
   payloads on the public intake endpoints still work; dotted keys and `$` inside a key are allowed.

   Safety: MongoMemoryServer only (127.0.0.1); refuses anything else.
   Run:  node --test test/operator-key-guard.test.js  */

const test = require('node:test');
const assert = require('node:assert/strict');

let mem; let mongoose; let app; let request; let Lead;

const websitePayload = (over = {}) => ({
  fullName: 'Guard Website', email: 'guard.website@example.test', phone: '7894300001', preferredDestination: 'United States',
  studyLevel: 'Diploma / Pathway', preferredIntake: 'Spring 2027 (Jan/Feb)', counsellingMode: 'Online Video',
  preferredBranch: 'Mumbai - BKC Head Office', preferredDate: '2026-08-10', preferredTime: '11:00 AM', notes: '', ...over,
});
const waStudentPayload = (over = {}) => ({
  studentName: 'Guard Wa Student', mobile: '9876500002', email: 'guard.wa@example.test', preferredCountry: 'Canada', preferredIntake: 'Fall 2027', ...over,
});
const nest = (depth) => { let v = { leaf: 'x' }; for (let i = 1; i < depth; i++) v = { n: v }; return v; };
const isGuard400 = (res) => res.status === 400 && res.body && res.body.message === 'Invalid request';

test.before(async () => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri('operator_key_guard_test');
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/operator_key_guard_test/);
  process.env.MONGODB_URI = uri; process.env.NODE_ENV = 'test'; delete process.env.STUDY_CYCLES_ENABLED;
  const config = require('../src/config');
  assert.equal(config.mongoUri, uri, 'config must use the disposable test database');
  mongoose = require('mongoose');
  await mongoose.connect(uri);
  request = require('supertest');
  app = require('../src/app');
  Lead = require('../src/models/Lead');
});
test.after(async () => {
  try { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); } catch { /* ignore */ }
  if (mem) await mem.stop();
});

test('website enquiry form: a normal payload is still accepted (201)', async () => {
  const res = await request(app).post('/api/leads/website').send(websitePayload());
  assert.equal(res.status, 201, JSON.stringify(res.body));
});

test('website enquiry form: a $ne value is rejected with 400 "Invalid request" and nothing is saved', async () => {
  const before = await Lead.countDocuments();
  const res = await request(app).post('/api/leads/website').send(websitePayload({ phone: '7894300009', email: { $ne: null } }));
  assert.ok(isGuard400(res), JSON.stringify(res.body));
  assert.deepEqual(Object.keys(res.body).sort(), ['message', 'success']);
  assert.equal(await Lead.countDocuments(), before);
});

test('WhatsApp student form: a normal payload is still accepted; a $ne value is rejected', async () => {
  const ok = await request(app).post('/api/whatsapp-students').send(waStudentPayload());
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const bad = await request(app).post('/api/whatsapp-students').send(waStudentPayload({ mobile: { $ne: '' } }));
  assert.ok(isGuard400(bad), JSON.stringify(bad.body));
});

test('WhatsApp bot lead intake (POST /api/leads/whatsapp): normal payload not blocked; $ne rejected', async () => {
  const ok = await request(app).post('/api/leads/whatsapp').send({ studentName: 'Guard Bot', mobile: '9876500003' });
  assert.ok(ok.status < 400, `normal payload should pass, got ${ok.status} ${JSON.stringify(ok.body)}`);
  const bad = await request(app).post('/api/leads/whatsapp').send({ studentName: 'Guard Bot', mobile: { $gt: '' } });
  assert.ok(isGuard400(bad), JSON.stringify(bad.body));
});

test('public mobile check (query): normal query works; status[$ne] style query is rejected', async () => {
  const ok = await request(app).get('/api/leads/check-mobile').query({ phone: '9876500004' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const bad = await request(app).get('/api/leads/check-mobile?phone[$ne]=x');
  assert.ok(isGuard400(bad), JSON.stringify(bad.body));
});

test('operators hidden inside arrays and deeper objects are found', async () => {
  const inArray = await request(app).post('/api/whatsapp-students').send(waStudentPayload({ tags: [{ ok: 1 }, { $gt: '' }] }));
  assert.ok(isGuard400(inArray), JSON.stringify(inArray.body));
  const deep = await request(app).post('/api/leads/website').send(websitePayload({ extra: { a: { b: { c: { $where: '1' } } } } }));
  assert.ok(isGuard400(deep), JSON.stringify(deep.body));
  const topLevelQuery = await request(app).get('/api/health?$where=1');
  assert.ok(isGuard400(topLevelQuery), JSON.stringify(topLevelQuery.body));
});

test('dotted keys and `$` that is not the first character are allowed', async () => {
  const res = await request(app).post('/api/leads/website').send(websitePayload({ phone: '7894300005', email: 'dots@example.test', 'meta.source': 'site', price$: 1 }));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const q = await request(app).get('/api/health?a.b=1&c$=2');
  assert.equal(q.status, 200);
});

test('nesting: depth 20 passes the guard, depth 21 is rejected, and a 10,000-deep body is rejected without crashing', async () => {
  const at20 = await request(app).post('/api/leads/website').send(websitePayload({ phone: '7894300006', email: 'depth20@example.test', extra: nest(19) }));
  assert.ok(!isGuard400(at20), `depth 20 must not be rejected by the guard: ${JSON.stringify(at20.body)}`);
  const at21 = await request(app).post('/api/leads/website').send(websitePayload({ extra: nest(20) }));
  assert.ok(isGuard400(at21), JSON.stringify(at21.body));
  const huge = await request(app).post('/api/leads/website').set('Content-Type', 'application/json').send(`${'{"n":'.repeat(10000)}1${'}'.repeat(10000)}`);
  assert.ok(isGuard400(huge), `status ${huge.status} ${JSON.stringify(huge.body)}`);
  const health = await request(app).get('/api/health');
  assert.equal(health.status, 200, 'server still healthy');
});

test('authenticated routes are guarded too (rejected before auth runs)', async () => {
  const res = await request(app).get('/api/tasks/mine?status[$ne]=done').set('Authorization', 'Bearer not-a-token');
  assert.ok(isGuard400(res), JSON.stringify(res.body));
});
