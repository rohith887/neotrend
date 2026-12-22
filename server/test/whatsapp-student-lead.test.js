'use strict';
/* WhatsApp student form -> Lead (POST /api/whatsapp-students), straight into the leads collection.

   Safety: MongoMemoryServer only (127.0.0.1); MONGODB_URI is set before the app config loads and the run
   refuses to continue if the connection is anything else. Requests go through the real Express app.

   Run:  node --test test/whatsapp-student-lead.test.js  */

const test = require('node:test');
const assert = require('node:assert/strict');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mem; let mongoose; let server; let base; let Lead; let LeadSource; let Country;

const payload = (over = {}) => ({ studentName: 'Wa Student', mobile: '9876512345', email: 'wa.student@example.test', preferredCountry: 'Canada', preferredIntake: 'Fall 2027', ...over });
const post = async (body) => {
  const res = await fetch(`${base}/api/whatsapp-students`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

test.before(async () => {
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri('wa_student_lead');
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(uri)) throw new Error('refusing: not a local in-memory database');
  process.env.MONGODB_URI = uri; process.env.NODE_ENV = 'test';
  mongoose = require('mongoose');
  await mongoose.connect(uri);
  Lead = require('../src/models/Lead'); LeadSource = require('../src/models/LeadSource'); Country = require('../src/models/Country');
  const app = require('../src/app');
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.closeAllConnections(); server.close(); await mongoose.disconnect(); await mem.stop(); });
test.beforeEach(async () => {
  await Promise.all([Lead.deleteMany({}), LeadSource.deleteMany({}), Country.deleteMany({}),
    mongoose.connection.collection('counters').deleteMany({}), mongoose.connection.collection('whatsappstudents').deleteMany({})]);
});

test('a submission goes straight into leads as WhatsApp / new / unassigned, with nothing in whatsappstudents', async () => {
  const canada = await Country.create({ name: 'Canada', code: 'CA' });
  const res = await post(payload());
  assert.equal(res.status, 201);
  assert.equal(res.body.success, true);
  assert.equal(res.body.message, 'Student details submitted successfully');
  assert.deepEqual(Object.keys(res.body.data).sort(), ['leadId', 'leadReference']);
  const lead = await Lead.findById(res.body.data.leadId).populate('source').lean();
  assert.equal(lead.referenceId, res.body.data.leadReference);
  assert.equal(lead.source.name, 'WhatsApp'); assert.equal(lead.status, 'new'); assert.equal(lead.assignedTo, undefined);
  assert.equal(lead.studentName, 'Wa Student'); assert.equal(lead.intake, 'Fall 2027'); assert.equal(String(lead.countryPreferred), String(canada._id));
  assert.equal(lead.dispositionHistory[0].dispositionName, 'WhatsApp Enquiry');
  assert.equal(lead.dispositionHistory[0].note, 'Submitted through the WhatsApp student form. Preferred country: Canada. Preferred intake: Fall 2027.');
  assert.equal(await mongoose.connection.collection('whatsappstudents').countDocuments(), 0);
});

test('the same phone or email reuses the existing lead: no duplicate, no field overwritten, the enquiry is added as a note', async () => {
  const existing = await Lead.create({ referenceId: 'GR-000900', studentName: 'Old Name', mobile: '+91 98765 12345', email: 'old@example.test', status: 'in-progress', assignedTo: new mongoose.Types.ObjectId() });
  const before = await Lead.findById(existing._id).lean();
  const byPhone = await post(payload({ email: 'new@example.test', preferredCountry: 'Germany' }));
  const byEmail = await post(payload({ mobile: '9111111111', email: 'OLD@example.test' }));
  for (const res of [byPhone, byEmail]) {
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, { leadId: String(existing._id), leadReference: 'GR-000900' });
  }
  assert.equal(await Lead.countDocuments(), 1);
  const after = await Lead.findById(existing._id).lean();
  const strip = ({ dispositionHistory, ...rest }) => rest;
  assert.deepEqual(strip(after), strip(before));
  assert.deepEqual(after.dispositionHistory.map((d) => d.dispositionName), ['WhatsApp Enquiry', 'WhatsApp Enquiry']);
  assert.ok(after.dispositionHistory[0].note.includes('Preferred country: Germany.'));
});

test('simultaneous submissions from one person create exactly one lead', async () => {
  const results = await Promise.all(Array.from({ length: 6 }, (_, i) => post(payload({ mobile: i % 2 ? '+91 98765 12345' : '9876512345' }))));
  assert.equal(await Lead.countDocuments(), 1);
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(new Set(results.map((r) => r.body.data.leadId)).size, 1);
});

test('the existing validation still applies (422) and creates nothing', async () => {
  for (const over of [{ studentName: '' }, { mobile: '' }, { email: 'bad' }, { preferredCountry: '' }, { preferredIntake: '' }]) {
    const res = await post(payload(over));
    assert.equal(res.status, 422, JSON.stringify(over));
  }
  assert.equal(await Lead.countDocuments(), 0);
});
