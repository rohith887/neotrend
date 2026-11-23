'use strict';
/* PATCH /api/leads/:id/lifecycle input rules: nextAction <= 500, note <= 2000, subStatus <= 100 (text only),
   waitingOn not a list/object -> 422; no known field -> 400; the client's real payload still works; values
   already stored longer than the caps do not block other edits.

   Safety: MongoMemoryServer only (127.0.0.1); refuses anything else.
   Run:  node --test test/lead-lifecycle-validation.test.js  */

const test = require('node:test');
const assert = require('node:assert/strict');

let mem; let mongoose; let app; let request; let Lead; let counselor; let token;
const oid = () => new mongoose.Types.ObjectId();

const insertLead = async (over = {}) => {
  const _id = oid();
  await Lead.collection.insertOne({
    _id, referenceId: `LC-${_id.toString().slice(-6)}`, studentName: 'Lifecycle Student', mobile: '9000000003', status: 'qualified',
    priority: 'P2', assignedTo: oid(), counselorAssigned: counselor, counselorAssignedAt: new Date(),
    counselorClaimExpiresAt: new Date(Date.now() + 3600e3), lifecycleStage: 'COUNSELLING', createdAt: new Date(), updatedAt: new Date(), ...over,
  });
  return _id;
};
const patch = (id, body) => request(app).patch(`/api/leads/${id}/lifecycle`).set('Authorization', `Bearer ${token}`).send(body);
// Exactly what StudentOverviewPanel.jsx sends when saving the workflow dialog.
const clientPayload = (over = {}) => ({ stage: 'INTERESTED', subStatus: '', waitingOn: null, nextAction: '', nextActionDue: null, ...over });
const expect422 = (res, field) => {
  assert.equal(res.status, 422, JSON.stringify(res.body));
  assert.equal(res.body.message, 'Validation failed');
  assert.equal(res.body.errors[0].field, field);
};

test.before(async () => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri('lead_lifecycle_validation_test');
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/lead_lifecycle_validation_test/);
  process.env.MONGODB_URI = uri; process.env.NODE_ENV = 'test'; delete process.env.STUDY_CYCLES_ENABLED;
  const config = require('../src/config');
  assert.equal(config.mongoUri, uri, 'config must use the disposable test database');
  mongoose = require('mongoose');
  await mongoose.connect(uri);
  request = require('supertest');
  app = require('../src/app');
  Lead = require('../src/models/Lead');
  const db = mongoose.connection.db;
  const role = oid(); counselor = oid();
  await db.collection('roles').insertOne({ _id: role, name: 'COUNSELOR', code: 'counselor', permissions: [], isActive: true });
  await db.collection('users').insertOne({ _id: counselor, firstName: 'Life', lastName: 'Cycle', email: 'lifecycle@test.invalid', role, status: 'active', password: 'x' });
  token = require('jsonwebtoken').sign({ id: counselor, role: 'counselor' }, config.jwt.secret, { expiresIn: '1h' });
});
test.after(async () => {
  try { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); } catch { /* ignore */ }
  if (mem) await mem.stop();
});

test("the client's real payload (stage + empty texts + nulls) still works", async () => {
  const id = await insertLead();
  const res = await patch(id, clientPayload({ subStatus: 'Documents Pending', waitingOn: 'Student', nextAction: 'Call back', nextActionDue: '2027-01-15' }));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const lead = await Lead.findById(id).lean();
  assert.equal(lead.nextAction, 'Call back');
  assert.equal(lead.waitingOn, 'Student');
  assert.equal((await patch(id, clientPayload())).status, 200, 'empty texts and nulls are fine');
});

test('nextAction: 500 characters accepted, 501 rejected (422), non-text rejected (422)', async () => {
  const id = await insertLead();
  assert.equal((await patch(id, { nextAction: 'a'.repeat(500) })).status, 200);
  expect422(await patch(id, { nextAction: 'a'.repeat(501) }), 'nextAction');
  expect422(await patch(id, { nextAction: 123 }), 'nextAction');
  assert.equal((await Lead.findById(id).lean()).nextAction.length, 500, 'rejected requests changed nothing');
});

test('note: 2000 characters accepted, 2001 rejected, object rejected', async () => {
  const id = await insertLead();
  assert.equal((await patch(id, { nextAction: 'x', note: 'n'.repeat(2000) })).status, 200);
  expect422(await patch(id, { note: 'n'.repeat(2001) }), 'note');
  expect422(await patch(id, { note: { a: 1 } }), 'note');
});

test('subStatus: 100 characters accepted, 101 rejected, list rejected', async () => {
  const id = await insertLead();
  assert.equal((await patch(id, { subStatus: 's'.repeat(100) })).status, 200);
  expect422(await patch(id, { subStatus: 's'.repeat(101) }), 'subStatus');
  expect422(await patch(id, { subStatus: ['Documents Pending'] }), 'subStatus');
});

test('waitingOn: a list or an object is rejected (422); a single allowed value and null are accepted', async () => {
  const id = await insertLead();
  expect422(await patch(id, { waitingOn: ['Student'] }), 'waitingOn');
  expect422(await patch(id, { waitingOn: { who: 'Student' } }), 'waitingOn');
  assert.equal((await patch(id, { waitingOn: 'Student' })).status, 200);
  assert.equal((await patch(id, { waitingOn: null })).status, 200);
});

test('no known field -> 400: empty body, array body, only unknown keys', async () => {
  const id = await insertLead();
  for (const body of [{}, [1, 2, 3], { foo: 'bar', notes: 'typo of note' }]) {
    const res = await patch(id, body);
    assert.equal(res.status, 400, `${JSON.stringify(body)} -> ${JSON.stringify(res.body)}`);
    assert.match(res.body.message, /^Nothing to update/);
  }
});

test('values already stored longer than the caps do not block other edits and stay unchanged', async () => {
  const longAction = 'A'.repeat(900); const longSub = 'S'.repeat(300);
  const id = await insertLead({ nextAction: longAction, lifecycleSubStatus: longSub });
  const res = await patch(id, { waitingOn: 'University' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const lead = await Lead.findById(id).lean();
  assert.equal(lead.waitingOn, 'University');
  assert.equal(lead.nextAction, longAction);
  assert.equal(lead.lifecycleSubStatus, longSub);
});
