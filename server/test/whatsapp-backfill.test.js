'use strict';
/* WhatsApp student -> Lead backfill (scripts/backfill-whatsapp-leads.js).

   Safety: runs only against MongoMemoryServer (127.0.0.1). MONGODB_URI is set for this process BEFORE the
   app config loads, and the run refuses to continue if the connection is anything else. No real database,
   lead or student is touched.

   Run:  node --test test/whatsapp-backfill.test.js  */

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mem; let mongoose; let Lead; let LeadSource; let WhatsAppStudent; let Counter; let backfill; let controller;

const silent = () => {};
const run = (options = {}) => backfill({ log: silent, ...options });
const snapshot = async () => {
  const dump = async (Model) => (await Model.find().sort({ _id: 1 }).lean());
  return crypto.createHash('sha256').update(JSON.stringify({
    leads: await dump(Lead), students: await dump(WhatsAppStudent), sources: await dump(LeadSource), counters: await Counter.find().lean(),
  })).digest('hex');
};
let seq = 0;
const student = (over = {}) => WhatsAppStudent.collection.insertOne({
  studentName: `Student ${++seq}`, mobile: `98765${String(10000 + seq)}`, email: `student${seq}@example.test`,
  preferredCountry: 'Canada', preferredIntake: 'Sep 2026', lead: null, leadCreated: false, createdAt: new Date(), updatedAt: new Date(), ...over,
}).then((r) => r.insertedId);
const existingLead = (over = {}) => Lead.create({ referenceId: `GR-X${++seq}`, studentName: 'Existing Person', mobile: '9000000001', email: 'existing@example.test', status: 'in-progress', ...over });

test.before(async () => {
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri('wa_backfill');
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(uri)) throw new Error('refusing: not a local in-memory database');
  process.env.MONGODB_URI = uri; process.env.NODE_ENV = 'test';
  mongoose = require('mongoose');
  await mongoose.connect(uri);
  Lead = require('../src/models/Lead'); LeadSource = require('../src/models/LeadSource'); WhatsAppStudent = require('../src/models/WhatsAppStudent'); Counter = require('../src/models/Counter');
  require('../src/models/Country'); require('../src/models/University');
  controller = require('../src/services/leadIntake.service');
  ({ backfill } = require('../scripts/backfill-whatsapp-leads'));
});
test.after(async () => { await mongoose.disconnect(); await mem.stop(); });
test.beforeEach(async () => { await Promise.all([Lead, WhatsAppStudent, LeadSource, Counter].map((M) => M.deleteMany({}))); await mongoose.connection.collection('leadintakelocks').deleteMany({}); });

test('a submission with no lead creates a WhatsApp / new / unassigned lead and links it', async () => {
  const id = await student({ studentName: 'Asha Rao', mobile: '9876500001', email: 'asha@example.test' });
  const report = await run({ apply: true });
  assert.equal(report.leadsCreated, 1); assert.equal(report.recordsLinked, 1); assert.equal(report.failed, 0);
  const rec = await WhatsAppStudent.findById(id).lean();
  const lead = await Lead.findById(rec.lead).populate('source').lean();
  assert.equal(rec.leadCreated, true);
  assert.equal(lead.status, 'new'); assert.equal(lead.source.name, 'WhatsApp');
  assert.equal(lead.assignedTo, undefined); assert.equal(lead.studentName, 'Asha Rao'); assert.equal(lead.email, 'asha@example.test');
});

test('an existing lead is matched by phone, by email, or by both, and is never modified', async () => {
  const lead = await existingLead({ mobile: '+91 90000 00001', email: 'existing@example.test' });
  const before = JSON.stringify(await Lead.findById(lead._id).lean());
  const byPhone = await student({ mobile: '9000000001', email: 'someone.else@example.test', studentName: 'Phone Match' });
  const byEmail = await student({ mobile: '9111111111', email: 'EXISTING@example.test', studentName: 'Email Match' });
  const byBoth = await student({ mobile: '09000000001', email: 'existing@example.test', studentName: 'Both Match' });
  const report = await run({ apply: true });
  assert.equal(report.matchedExisting, 3); assert.equal(report.leadsCreated, 0);
  for (const id of [byPhone, byEmail, byBoth]) {
    const rec = await WhatsAppStudent.findById(id).lean();
    assert.equal(String(rec.lead), String(lead._id)); assert.equal(rec.leadCreated, false);
  }
  assert.equal(await Lead.countDocuments(), 1);
  assert.equal(JSON.stringify(await Lead.findById(lead._id).lean()), before, 'existing lead data must be untouched');
});

test('duplicate submissions from one person produce a single lead', async () => {
  const a = await student({ mobile: '9876500009', email: 'dup@example.test', studentName: 'Dup One' });
  const b = await student({ mobile: '+91 98765 00009', email: 'other@example.test', studentName: 'Dup Two' });
  const c = await student({ mobile: '9222222222', email: 'dup@example.test', studentName: 'Dup Three' });
  const report = await run({ apply: true });
  assert.equal(await Lead.countDocuments(), 1);
  assert.equal(report.leadsCreated, 1); assert.equal(report.matchedExisting, 2);
  const links = (await WhatsAppStudent.find({ _id: { $in: [a, b, c] } }).lean()).map((r) => String(r.lead));
  assert.equal(new Set(links).size, 1);
  assert.equal((await WhatsAppStudent.findById(a).lean()).leadCreated, true);
  assert.equal((await WhatsAppStudent.findById(b).lean()).leadCreated, false);
});

test('records that already have a valid lead are skipped; a link to a deleted lead is repaired', async () => {
  const lead = await existingLead();
  const linked = await student({ lead: lead._id, leadCreated: true });
  const dangling = await student({ lead: new mongoose.Types.ObjectId(), mobile: '9333333333', email: 'dangling@example.test' });
  const report = await run({ apply: true });
  assert.equal(report.alreadyLinked, 1); assert.equal(report.leadsCreated, 1);
  assert.equal(String((await WhatsAppStudent.findById(linked).lean()).lead), String(lead._id));
  const repaired = await WhatsAppStudent.findById(dangling).lean();
  assert.ok(await Lead.exists({ _id: repaired.lead }));
});

test('missing or invalid phone/email: skipped with a reason, never a junk lead', async () => {
  const noPhone = await student({ mobile: 'n/a', email: 'nophone@example.test' });
  const badEmail = await student({ mobile: '9444444444', email: 'not-an-email' });
  const noName = await student({ studentName: '   ', mobile: '9555555555' });
  const matchedDespiteBadPhone = await existingLead({ mobile: '9666666666', email: 'known@example.test' });
  const linkable = await student({ mobile: '12', email: 'known@example.test' });
  const report = await run({ apply: true });
  assert.equal(report.skipped, 3); assert.equal(report.failed, 0);
  assert.deepEqual(report.skippedList.map((s) => s.reason).sort(), ['invalid email address', 'invalid or missing phone number', 'missing student name']);
  for (const id of [noPhone, badEmail, noName]) assert.equal((await WhatsAppStudent.findById(id).lean()).lead, null);
  assert.equal(String((await WhatsAppStudent.findById(linkable).lean()).lead), String(matchedDespiteBadPhone._id));
  assert.equal(await Lead.countDocuments(), 1);
});

test('a failing record is reported, the rest still run, and a re-run finishes the job', async () => {
  const bad = await student({ mobile: '9777777777', email: 'bad@example.test', studentName: 'Will Fail' });
  const good = await student({ mobile: '9888888888', email: 'good@example.test', studentName: 'Will Work' });
  const original = controller.createLeadFromWhatsappForm;
  // The script resolves the function from the shared intake service at call time, so patching the export is enough.
  const realCreate = original;
  controller.createLeadFromWhatsappForm = async (rec) => {
    if (rec.studentName === 'Will Fail') throw new Error('simulated failure');
    return realCreate(rec);
  };
  let report;
  try { report = await run({ apply: true }); } finally { controller.createLeadFromWhatsappForm = realCreate; }
  assert.equal(report.failed, 1); assert.equal(report.failedList[0].id, String(bad)); assert.match(report.failedList[0].reason, /simulated failure/);
  assert.equal(report.recordsLinked, 1);
  assert.ok((await WhatsAppStudent.findById(good).lean()).lead);
  assert.equal((await WhatsAppStudent.findById(bad).lean()).lead, null);
  const second = await run({ apply: true });
  assert.equal(second.failed, 0); assert.equal(second.leadsCreated, 1);
  assert.ok((await WhatsAppStudent.findById(bad).lean()).lead);
});

test('a crash after the lead was created but before linking does not create a second lead', async () => {
  const id = await student({ mobile: '9101010101', email: 'crash@example.test', studentName: 'Crash Case' });
  await controller.createLeadFromWhatsappForm(await WhatsAppStudent.findById(id).lean()); // lead exists, link was never written
  assert.equal(await Lead.countDocuments(), 1);
  const report = await run({ apply: true });
  assert.equal(report.leadsCreated, 0); assert.equal(report.matchedExisting, 1);
  assert.equal(await Lead.countDocuments(), 1);
});

test('running the backfill twice changes nothing the second time', async () => {
  await student(); await student(); await student({ mobile: 'bad', email: 'x@example.test' });
  await run({ apply: true });
  const afterFirst = await snapshot();
  const second = await run({ apply: true });
  assert.equal(second.leadsCreated, 0); assert.equal(second.recordsLinked, 0); assert.equal(second.alreadyLinked, 2);
  assert.equal(await snapshot(), afterFirst, 'second run must not write anything');
});

test('dry run performs no writes at all and predicts what apply then does', async () => {
  const lead = await existingLead({ mobile: '9000000001', email: 'existing@example.test' });
  await student({ mobile: '9000000001', email: 'a@example.test' });          // matches existing
  await student({ mobile: '9876500020', email: 'new@example.test' });        // new
  await student({ mobile: '9876500020', email: 'new@example.test' });        // duplicate of the one above
  await student({ mobile: 'zz', email: 'q@example.test' });                  // skipped
  const before = await snapshot();
  const dry = await run({ apply: false });
  assert.equal(await snapshot(), before, 'dry run wrote to the database');
  assert.equal(await Counter.countDocuments(), 0); assert.equal(await LeadSource.countDocuments(), 0);
  assert.equal(dry.mode, 'dry-run');
  assert.deepEqual([dry.scanned, dry.matchedExisting, dry.leadsToCreate, dry.recordsToLink, dry.skipped, dry.failed], [4, 2, 1, 3, 1, 0]);
  const applied = await run({ apply: true });
  assert.deepEqual([applied.matchedExisting, applied.leadsCreated, applied.recordsLinked, applied.skipped], [dry.matchedExisting, dry.leadsToCreate, dry.recordsToLink, dry.skipped]);
  assert.equal(String((await Lead.findById(lead._id).lean())._id), String(lead._id));
});

test('unrelated leads are untouched and batches/limit are honoured', async () => {
  const bystander = await existingLead({ mobile: '9300000000', email: 'bystander@example.test', studentName: 'Bystander' });
  const before = JSON.stringify(await Lead.findById(bystander._id).lean());
  for (let i = 0; i < 7; i += 1) await student();
  const limited = await run({ apply: true, batchSize: 2, limit: 3 });
  assert.equal(limited.leadsCreated, 3); assert.equal(limited.scanned, 7);
  const rest = await run({ apply: true, batchSize: 3 });
  assert.equal(rest.leadsCreated, 4); assert.equal(rest.alreadyLinked, 3);
  assert.equal(await Lead.countDocuments(), 8);
  assert.equal(JSON.stringify(await Lead.findById(bystander._id).lean()), before);
});

test('the command line refuses to run without an explicit --uri', () => {
  let failure;
  try { execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'backfill-whatsapp-leads.js')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (error) { failure = error; }
  assert.ok(failure, 'must exit non-zero'); assert.match(String(failure.stderr), /--uri/);
});
