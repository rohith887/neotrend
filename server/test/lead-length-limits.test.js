'use strict';
/* Length limits on lead text: studentName (200) on PATCH /api/leads/:id, counselor note text (5000) on
   POST /api/leads/:id/counselor-notes. Also proves an existing lead whose name is already longer than
   the new schema limit can still be saved and edited without touching the name.

   Safety: MongoMemoryServer only (127.0.0.1); refuses to run against anything else.
   Run:  node --test test/lead-length-limits.test.js  */

const test = require('node:test');
const assert = require('node:assert/strict');

let mem; let mongoose; let app; let request; let Lead; let agentToken; let counselorToken; let agent; let counselor;
const oid = () => new mongoose.Types.ObjectId();

const insertLead = async (over = {}) => {
  const _id = oid();
  await Lead.collection.insertOne({
    _id, referenceId: `LL-${_id.toString().slice(-6)}`, studentName: 'Length Test Student', mobile: '9000000001',
    status: 'new', priority: 'P3', assignedTo: agent, counselorAssigned: counselor, counselorAssignedAt: new Date(),
    counselorClaimExpiresAt: new Date(Date.now() + 3600e3), lifecycleStage: 'NEW_LEAD', createdAt: new Date(), updatedAt: new Date(), ...over,
  });
  return _id;
};
const patchLead = (id, body) => request(app).patch(`/api/leads/${id}`).set('Authorization', `Bearer ${agentToken}`).send(body);
const addNote = (id, text) => request(app).post(`/api/leads/${id}/counselor-notes`).set('Authorization', `Bearer ${counselorToken}`).send({ text });

test.before(async () => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri('lead_length_limits_test');
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/lead_length_limits_test/);
  process.env.MONGODB_URI = uri; process.env.NODE_ENV = 'test'; delete process.env.STUDY_CYCLES_ENABLED;
  const config = require('../src/config');
  assert.equal(config.mongoUri, uri, 'config must use the disposable test database');
  mongoose = require('mongoose');
  await mongoose.connect(uri);
  request = require('supertest');
  app = require('../src/app');
  Lead = require('../src/models/Lead');
  const jwt = require('jsonwebtoken');
  const db = mongoose.connection.db;
  const roleA = oid(); const roleC = oid();
  await db.collection('roles').insertMany([
    { _id: roleA, name: 'AGENT', code: 'agent', permissions: [], isActive: true },
    { _id: roleC, name: 'COUNSELOR', code: 'counselor', permissions: [], isActive: true },
  ]);
  agent = oid(); counselor = oid();
  await db.collection('users').insertMany([
    { _id: agent, firstName: 'Len', lastName: 'Agent', email: 'len-agent@test.invalid', role: roleA, status: 'active', password: 'x' },
    { _id: counselor, firstName: 'Len', lastName: 'Counselor', email: 'len-counselor@test.invalid', role: roleC, status: 'active', password: 'x' },
  ]);
  agentToken = jwt.sign({ id: agent, role: 'agent' }, config.jwt.secret, { expiresIn: '1h' });
  counselorToken = jwt.sign({ id: counselor, role: 'counselor' }, config.jwt.secret, { expiresIn: '1h' });
});
test.after(async () => {
  try { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); } catch { /* ignore */ }
  if (mem) await mem.stop();
});

test('PATCH /api/leads/:id: studentName over 200 characters is rejected with 422 and nothing is saved', async () => {
  const id = await insertLead();
  const res = await patchLead(id, { studentName: 'a'.repeat(201) });
  assert.equal(res.status, 422);
  assert.equal(res.body.message, 'Validation failed');
  assert.equal(res.body.errors[0].field, 'studentName');
  assert.match(res.body.errors[0].message, /at most 200/);
  assert.equal((await Lead.findById(id).lean()).studentName, 'Length Test Student');
});

test('PATCH /api/leads/:id: exactly 200 characters (after trimming) is accepted', async () => {
  const id = await insertLead();
  const name = 'b'.repeat(200);
  const res = await patchLead(id, { studentName: `   ${name}   ` });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal((await Lead.findById(id).lean()).studentName, name);
});

test('PATCH /api/leads/:id: a non-text studentName is rejected with 422', async () => {
  const id = await insertLead();
  const res = await patchLead(id, { studentName: { first: 'A', last: 'B' } }); // ($-operator objects are stopped earlier by the global guard)
  assert.equal(res.status, 422);
  assert.equal(res.body.errors[0].field, 'studentName');
});

test('existing lead with a name already over 200 characters: other edits and save() still work, name unchanged', async () => {
  const longName = 'L'.repeat(300);
  const id = await insertLead({ studentName: longName });
  // Through the API, editing a different field.
  const res = await patchLead(id, { intake: 'Fall 2027' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  let saved = await Lead.findById(id).lean();
  assert.equal(saved.intake, 'Fall 2027');
  assert.equal(saved.studentName, longName);
  // Through a document save(), as the controller's lead.save() paths do.
  const doc = await Lead.findById(id);
  doc.intake = 'Spring 2028';
  await doc.save();
  saved = await Lead.findById(id).lean();
  assert.equal(saved.intake, 'Spring 2028');
  assert.equal(saved.studentName, longName);
});

test('POST /api/leads/:id/counselor-notes: text over 5000 characters is rejected with 422; 5000 is accepted', async () => {
  const id = await insertLead();
  const tooLong = await addNote(id, 'n'.repeat(5001));
  assert.equal(tooLong.status, 422);
  assert.equal(tooLong.body.errors[0].field, 'text');
  assert.match(tooLong.body.errors[0].message, /at most 5000/);
  assert.equal(((await Lead.findById(id).lean()).counselorNotes || []).length, 0);

  const ok = await addNote(id, 'n'.repeat(5000));
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal((await Lead.findById(id).lean()).counselorNotes.length, 1);
});

test('POST /api/leads/:id/counselor-notes: a blank note still gets the existing 400', async () => {
  const id = await insertLead();
  const res = await addNote(id, '   ');
  assert.equal(res.status, 400);
  assert.equal(res.body.message, 'Note text is required');
});

test('schema: changing a name to more than 200 characters through save() is still rejected', async () => {
  const id = await insertLead();
  const doc = await Lead.findById(id);
  doc.studentName = 'z'.repeat(201);
  await assert.rejects(doc.save(), /at most 200 characters/);
  assert.equal((await Lead.findById(id).lean()).studentName, 'Length Test Student');
});
