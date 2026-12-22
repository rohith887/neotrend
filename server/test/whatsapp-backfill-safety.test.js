'use strict';
/* WhatsApp backfill, review round: one shared matching rule, concurrency, retry safety and the skipped-record report.

   Safety: MongoMemoryServer only (127.0.0.1); MONGODB_URI is set before the app config loads and the run
   refuses to continue if the connection is anything else. No real database is touched.

   Run:  node --test test/whatsapp-backfill-safety.test.js  */

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mem; let mongoose; let Lead; let LeadSource; let WhatsAppStudent; let Counter; let backfill; let controller;

const silent = () => {};
const run = (options = {}) => backfill({ log: silent, ...options });
const snapshot = async () => {
  const dump = async (Model) => (await Model.find().sort({ _id: 1 }).lean());
  return crypto.createHash('sha256').update(JSON.stringify({
    leads: await dump(Lead), students: await dump(WhatsAppStudent), sources: await dump(LeadSource), counters: await Counter.find().lean(),
    locks: await mongoose.connection.collection('leadintakelocks').find().toArray(),
  })).digest('hex');
};
let seq = 0;
const student = (over = {}) => WhatsAppStudent.collection.insertOne({
  studentName: `Student ${++seq}`, mobile: `98765${String(10000 + seq)}`, email: `student${seq}@example.test`,
  preferredCountry: 'Canada', preferredIntake: 'Sep 2026', lead: null, leadCreated: false, createdAt: new Date(), updatedAt: new Date(), ...over,
}).then((r) => r.insertedId);
const existingLead = (over = {}) => Lead.create({ referenceId: `GR-X${++seq}`, studentName: 'Existing Person', mobile: '9000000001', email: 'existing@example.test', status: 'in-progress', ...over });
const form = (over = {}) => ({ studentName: 'Form Student', mobile: '9876543210', email: 'form@example.test', preferredCountry: 'Canada', preferredIntake: 'Sep 2026', ...over });

test.before(async () => {
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri('wa_backfill_safety');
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
test.beforeEach(async () => {
  await Promise.all([Lead, WhatsAppStudent, LeadSource, Counter].map((M) => M.deleteMany({})));
  await mongoose.connection.collection('leadintakelocks').deleteMany({});
});

test('matchDuplicateIn (dry run) and findDuplicateLead (database) agree for every phone/email format', async () => {
  await existingLead({ mobile: '98765 43210', email: 'a@example.test', studentName: 'A' });
  await existingLead({ mobile: '+91-90000-00002', email: 'b@example.test', studentName: 'B' });
  await existingLead({ mobile: '8000000003', email: undefined, studentName: 'C' });
  const queries = [
    { mobile: '9876543210' }, { mobile: '+919876543210' }, { mobile: '09876543210' }, { mobile: '98765-43210', email: 'zzz@example.test' },
    { mobile: '1', email: 'B@example.test' }, { mobile: '9000000002' }, { mobile: '8000000003' }, { mobile: '+91 80000 00003' },
    { mobile: '7777777777', email: 'none@example.test' }, { mobile: '', email: '' }, { mobile: 'abc', email: 'a@example.test' }, { mobile: '123456' },
  ];
  const all = await Lead.find().lean();
  for (const q of queries) {
    const db = await controller.findDuplicateLead(q);
    const mem = controller.matchDuplicateIn(all, q);
    assert.equal(String(mem?._id || ''), String(db?._id || ''), `query ${JSON.stringify(q)}`);
  }
});

test('dry run predicts exactly what apply does on a mixed data set', async () => {
  await existingLead({ mobile: '98765 11111', email: 'known@example.test' });
  const mix = [
    ['9876511111', 'x1@example.test'], ['+91 98765 22222', 'p@example.test'], ['9876522222', 'p2@example.test'], ['09876522222', 'p3@example.test'],
    ['9000000099', 'known@example.test'], ['9333300000', 'shared@example.test'], ['9444400000', 'SHARED@example.test'], ['nope', 'n@example.test'],
    ['9555500000', 'broken'], ['98765-33333', 'q@example.test'], ['9876533333', 'q@example.test'],
  ];
  for (const [mobile, email] of mix) await student({ mobile, email });
  const before = await snapshot();
  const dry = await run({ apply: false });
  assert.equal(await snapshot(), before, 'dry run must not write anything, not even a lock');
  const applied = await run({ apply: true });
  const pick = (r) => [r.scanned, r.alreadyLinked, r.matchedExisting, r.skipped, r.failed];
  assert.deepEqual(pick(dry), pick(applied));
  assert.equal(dry.leadsToCreate, applied.leadsCreated);
  assert.equal(dry.recordsToLink, applied.recordsLinked);
  assert.deepEqual(dry.skippedList, applied.skippedList);
  assert.equal(await Lead.countDocuments(), 1 + applied.leadsCreated);
});

test('concurrency: simultaneous form submissions from the same person create exactly one lead', async () => {
  const formats = ['9876543210', '+91 98765 43210', '09876543210', '98765-43210'];
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => controller.createLeadFromWhatsappForm(form({ mobile: formats[i % 4], email: i % 2 ? 'form@example.test' : `alt${i}@example.test` }))));
  assert.equal(await Lead.countDocuments(), 1);
  assert.equal(results.filter((r) => r.created).length, 1);
  assert.equal(new Set(results.map((r) => String(r.lead._id))).size, 1);
  assert.equal(await mongoose.connection.collection('leadintakelocks').countDocuments(), 0, 'locks must be released');
});

test('concurrency: one shared email with different phones maps to one lead, different people stay separate', async () => {
  const same = Array.from({ length: 6 }, (_, i) => controller.createLeadFromWhatsappForm(form({ mobile: `98000000${10 + i}`, email: 'shared@example.test' })));
  const others = Array.from({ length: 5 }, (_, i) => controller.createLeadFromWhatsappForm(form({ mobile: `97000000${10 + i}`, email: `person${i}@example.test` })));
  await Promise.all([...same, ...others]);
  assert.equal(await Lead.countDocuments(), 1 + 5);
});

test('concurrency: the backfill racing live form submissions creates one lead and keeps every link', async () => {
  const old = await student({ mobile: '9123456789', email: 'race@example.test', studentName: 'Race Old' });
  const racers = Array.from({ length: 6 }, () => controller.createLeadFromWhatsappForm(form({ mobile: '+91 91234 56789', email: 'race@example.test', studentName: 'Race Live' })));
  const [report] = await Promise.all([run({ apply: true }), ...racers]);
  assert.equal(report.failed, 0);
  assert.equal(await Lead.countDocuments(), 1);
  assert.equal(String((await WhatsAppStudent.findById(old).lean()).lead), String((await Lead.findOne().lean())._id));
});

test('concurrency: two backfills at once create one lead per person and never overwrite each other', async () => {
  for (let i = 0; i < 6; i += 1) await student({ mobile: `9300000${100 + i}`, email: `two${i}@example.test` });
  await student({ mobile: '9300000100', email: 'two0-again@example.test' });
  const [a, b] = await Promise.all([run({ apply: true, batchSize: 2 }), run({ apply: true, batchSize: 3 })]);
  assert.equal(a.failed + b.failed, 0);
  assert.equal(await Lead.countDocuments(), 6);
  assert.ok((await WhatsAppStudent.find().lean()).every((r) => r.lead));
  assert.equal(a.leadsCreated + b.leadsCreated, 6);
});

test('an existing student-to-lead link is never overwritten, even if it appears while the backfill runs', async () => {
  await existingLead({ mobile: '9000000001', email: 'existing@example.test' });
  const other = await existingLead({ mobile: '9000000555', email: 'other@example.test', studentName: 'Someone Else' });
  const id = await student({ mobile: '9000000001', email: 'existing@example.test' });
  const real = controller.findDuplicateLead;
  controller.findDuplicateLead = async (q) => { const hit = await real(q); await WhatsAppStudent.updateOne({ _id: id }, { $set: { lead: other._id, leadCreated: false } }); return hit; };
  let report;
  try { report = await run({ apply: true }); } finally { controller.findDuplicateLead = real; }
  assert.equal(String((await WhatsAppStudent.findById(id).lean()).lead), String(other._id), 'a link added meanwhile must win');
  assert.equal(report.recordsLinked, 0); assert.equal(report.alreadyLinked, 1);
});

test('a failure while writing the link is retried safely: the lead already created is reused, never duplicated', async () => {
  const id = await student({ mobile: '9606060606', email: 'retry@example.test' });
  const realUpdate = WhatsAppStudent.updateOne;
  let calls = 0;
  WhatsAppStudent.updateOne = function patched(...args) { calls += 1; if (calls === 1) return Promise.reject(new Error('simulated write failure')); return realUpdate.apply(this, args); };
  let first;
  try { first = await run({ apply: true }); } finally { WhatsAppStudent.updateOne = realUpdate; }
  assert.equal(first.failed, 1); assert.equal(first.failedList[0].id, String(id));
  assert.equal(await Lead.countDocuments(), 1); assert.equal((await WhatsAppStudent.findById(id).lean()).lead, null);
  const retry = await run({ apply: true });
  assert.equal(retry.failed, 0); assert.equal(retry.matchedExisting, 1); assert.equal(retry.leadsCreated, 0);
  assert.equal(await Lead.countDocuments(), 1);
  assert.ok((await WhatsAppStudent.findById(id).lean()).lead);
});

test('a run interrupted part-way through its batches finishes on the next run with no duplicates', async () => {
  for (let i = 0; i < 6; i += 1) await student({ mobile: `9808080${100 + i}`, email: `half${i}@example.test` });
  const realCreate = controller.createLeadFromWhatsappForm;
  let n = 0;
  controller.createLeadFromWhatsappForm = async (rec) => { n += 1; if (n === 4) throw new Error('process died'); return realCreate(rec); };
  let first;
  try { first = await run({ apply: true, batchSize: 3 }); } finally { controller.createLeadFromWhatsappForm = realCreate; }
  assert.equal(first.failed, 1); assert.equal(await Lead.countDocuments(), 5);
  const second = await run({ apply: true, batchSize: 3 });
  assert.equal(second.alreadyLinked, 5); assert.equal(second.leadsCreated, 1);
  assert.equal(await Lead.countDocuments(), 6);
});

test('skipped and failed records are reported with their WhatsApp student id and reason, in the summary and in a CSV', async () => {
  const a = await student({ mobile: 'n/a', email: 'a@example.test' });
  const b = await student({ studentName: ' ', mobile: '9707070707' });
  await student({ mobile: '9606060000', email: 'fine@example.test' });
  const { printReport, writeReviewFile } = require('../scripts/backfill-whatsapp-leads');
  const report = await run({ apply: false });
  const lines = [];
  printReport(report, (line) => lines.push(line));
  assert.ok(lines.some((l) => l.includes(`SKIPPED ${a}: invalid or missing phone number`)));
  assert.ok(lines.some((l) => l.includes(`SKIPPED ${b}: missing student name`)));
  const file = path.join(os.tmpdir(), `wa-skipped-${Date.now()}.csv`);
  report.failedList.push({ id: 'abc', reason: 'boom, "quoted"\nnewline' });
  writeReviewFile(file, report);
  const csv = fs.readFileSync(file, 'utf8').trim().split('\n');
  fs.unlinkSync(file);
  assert.equal(csv[0], '"whatsappStudentId","outcome","reason"');
  assert.ok(csv.includes(`"${a}","skipped","invalid or missing phone number"`));
  assert.ok(csv.includes(`"${b}","skipped","missing student name"`));
  assert.ok(csv.includes('"abc","failed","boom, ""quoted"" newline"'));
  assert.equal(report.skipped, report.skippedList.length);
});

test('records left unprocessed by --limit are counted, not silently dropped', async () => {
  for (let i = 0; i < 5; i += 1) await student();
  const report = await run({ apply: true, limit: 2 });
  assert.equal(report.leadsCreated, 2); assert.equal(report.deferred, 3);
  assert.equal(report.scanned, report.alreadyLinked + report.leadsCreated + report.matchedExisting + report.skipped + report.failed + report.deferred);
});

test('intake lock: released after an error, an expired lock is taken over, a held lock times out with a 503', async () => {
  const { withIntakeLock } = require('../src/services/leadIntakeLock.service');
  const locks = mongoose.connection.collection('leadintakelocks');
  await assert.rejects(withIntakeLock(['phone:1111111111'], async () => { throw new Error('inside'); }), /inside/);
  assert.equal(await locks.countDocuments(), 0);
  await locks.insertOne({ _id: 'phone:2222222222', token: 'dead', expiresAt: new Date(Date.now() - 1000) });
  assert.equal(await withIntakeLock(['phone:2222222222'], async () => 'ran'), 'ran');
  await locks.insertOne({ _id: 'phone:3333333333', token: 'alive', expiresAt: new Date(Date.now() + 60000) });
  await assert.rejects(withIntakeLock(['phone:3333333333'], async () => 'never', { waitMs: 200 }), (error) => error.statusCode === 503 || error.status === 503);
  assert.equal(await locks.countDocuments({ _id: 'phone:3333333333', token: 'alive' }), 1, 'a live lock held by someone else must not be released');
  assert.equal(await withIntakeLock([], async () => 'no keys'), 'no keys');
});
