'use strict';
/* Counselor payment queue: scenario tests against the REAL service and a disposable, in-memory MongoDB.

   Safety: MongoMemoryServer only (127.0.0.1). MONGODB_URI is set for this process BEFORE the app config
   loads and the run refuses to continue if it is anything else. Never touches a real database.
   STUDY_CYCLES_ENABLED is not set.

   Run:  node --test test/counselor-payment-queue.test.js  */

const test = require('node:test');
const assert = require('node:assert/strict');

let mem; let mongoose; let Lead; let Payment; let svc;
const oid = () => new mongoose.Types.ObjectId();
const day = 864e5;

// Every test uses its own counselor, so scenarios cannot leak into each other.
const lead = async (counselor, over = {}) => {
  const _id = oid();
  await Lead.collection.insertOne({
    _id, referenceId: `PQ-${_id.toString().slice(-6)}`, studentName: 'Student', status: 'in-progress', lifecycleStage: 'APPLICATION',
    assignedTo: oid(), counselorAssigned: counselor, counselorAssignedAt: new Date(Date.now() - 3600e3),
    counselorClaimExpiresAt: new Date(Date.now() + 3600e3), createdAt: new Date(), updatedAt: new Date(), ...over,
  });
  return _id;
};
const feeDue = { registrationStatus: 'fee-pending', feeStatus: 'pending' };
const pay = async (leadId, over = {}) => Payment.collection.insertOne({
  _id: oid(), lead: leadId, studentName: 'Student', referenceId: 'X', paymentType: 'Registration Fee', amount: 1000, currency: 'INR',
  status: 'pending', dueDate: null, paidDate: null, createdAt: new Date(), updatedAt: new Date(), ...over,
});
const queue = (counselor, query = {}) => svc.getPaymentQueue(counselor, query);
const categoryOf = async (counselor, id) => (await queue(counselor, { category: 'no-payment-due', limit: 100 }).then(async none => {
  const all = [];
  for (const category of ['needs-payment', 'pending', 'paid']) all.push(...(await queue(counselor, { category, limit: 100 })).students);
  return [...all, ...none.students].find(row => String(row._id) === String(id));
}))?.paymentCategory;

test.before(async () => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri('payment_queue_test');
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/payment_queue_test/);
  process.env.MONGODB_URI = uri; process.env.NODE_ENV = 'test'; delete process.env.STUDY_CYCLES_ENABLED;
  const config = require('../src/config');
  assert.equal(config.mongoUri, uri, 'config must use the disposable test database');
  mongoose = require('mongoose');
  await mongoose.connect(uri);
  Lead = require('../src/models/Lead'); Payment = require('../src/models/Payment');
  require('../src/models/User');
  svc = require('../src/services/counselorPaymentQueue.service');
});
test.after(async () => {
  try { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); } catch { /* ignore */ }
  if (mem) await mem.stop();
});

test('eligible student with no payment record -> Needs Payment, no invented amount', async () => {
  const c = oid(); const id = await lead(c, feeDue);
  const res = await queue(c);
  const row = res.students.find(r => String(r._id) === String(id));
  assert.equal(row.paymentCategory, 'needs-payment');
  assert.equal(row.amount, null);
  assert.deepEqual(row.records, []);
  assert.equal(res.counts.needsPayment, 1);
});

test('no payment record and no eligibility -> not Needs Payment, hidden by default, explicit No Payment Due', async () => {
  const c = oid(); const id = await lead(c);
  const plain = await lead(c, { registrationStatus: 'fee-pending', feeStatus: 'not-applicable' });
  const half = await lead(c, { registrationStatus: 'registration-pending', feeStatus: 'pending' });
  const res = await queue(c);
  assert.equal(res.students.length, 0, 'default view lists only the three actionable groups');
  assert.equal(res.counts.needsPayment, 0);
  assert.equal(res.counts.noPaymentDue, 3);
  const none = await queue(c, { category: 'no-payment-due' });
  assert.deepEqual(none.students.map(r => String(r._id)).sort(), [id, plain, half].map(String).sort());
  assert.ok(none.students.every(r => r.paymentCategory === 'no-payment-due'));
});

test('pending and link-sent -> Pending', async () => {
  const c = oid(); const a = await lead(c); const b = await lead(c);
  await pay(a, { status: 'pending', amount: 500 }); await pay(b, { status: 'link-sent', amount: 700 });
  assert.equal(await categoryOf(c, a), 'pending');
  assert.equal(await categoryOf(c, b), 'pending');
  assert.equal((await queue(c)).counts.pending, 2);
});

test('partially-paid -> Pending, flagged Partially Paid, no invented paid amount, not collected', async () => {
  const c = oid(); const id = await lead(c);
  await pay(id, { status: 'partially-paid', amount: 2000 });
  const res = await queue(c, { category: 'pending' });
  assert.equal(res.students[0].paymentCategory, 'pending');
  assert.equal(res.students[0].partiallyPaid, true);
  assert.equal(res.students[0].amount, 2000, 'record amount, shown as due, not as collected');
  assert.equal(res.totalCollected, 0);
});

test('fully paid -> Paid with paid date; collected counts it', async () => {
  const c = oid(); const id = await lead(c);
  const paidDate = new Date(Date.now() - 2 * day);
  await pay(id, { status: 'paid', amount: 1500, paidDate });
  const res = await queue(c, { category: 'paid' });
  assert.equal(res.students[0].paymentCategory, 'paid');
  assert.equal(res.students[0].amount, 1500);
  assert.equal(new Date(res.students[0].date).getTime(), paidDate.getTime());
  assert.equal(res.students[0].dateKind, 'paid');
  assert.equal(res.totalCollected, 1500);
});

test('failed-only and refunded-only are neither Paid nor Needs Payment', async () => {
  const c = oid(); const failed = await lead(c); const refunded = await lead(c);
  await pay(failed, { status: 'failed' }); await pay(refunded, { status: 'refunded', amount: 900 });
  assert.equal(await categoryOf(c, failed), 'no-payment-due');
  assert.equal(await categoryOf(c, refunded), 'no-payment-due');
  const res = await queue(c);
  assert.equal(res.counts.paid, 0);
  assert.equal(res.totalCollected, 0, 'a refunded record is not collected');
});

test('a failed record does not by itself qualify; with the fee rule met it is Needs Payment', async () => {
  const c = oid(); const eligible = await lead(c, feeDue); const notEligible = await lead(c);
  await pay(eligible, { status: 'failed' }); await pay(notEligible, { status: 'failed' });
  assert.equal(await categoryOf(c, eligible), 'needs-payment');
  assert.equal(await categoryOf(c, notEligible), 'no-payment-due');
});

test('registration-fee rule: a paid fee or an open fee with a due date removes Needs Payment', async () => {
  const c = oid(); const paid = await lead(c, feeDue); const dated = await lead(c, feeDue); const undated = await lead(c, feeDue);
  await pay(paid, { status: 'paid' });
  await pay(dated, { status: 'pending', dueDate: new Date(Date.now() + 5 * day) });
  await pay(undated, { status: 'pending', dueDate: null });
  assert.equal(await categoryOf(c, paid), 'paid');
  assert.equal(await categoryOf(c, dated), 'pending');
  assert.equal(await categoryOf(c, undated), 'needs-payment', 'open fee without a due date does not satisfy the exclusion');
});

test('Application Fee and Other Fee never make a student Needs Payment on their own', async () => {
  const c = oid(); const id = await lead(c);
  await pay(id, { paymentType: 'Application Fee', status: 'failed' }); await pay(id, { paymentType: 'Other Fee', status: 'refunded' });
  assert.equal(await categoryOf(c, id), 'no-payment-due');
  const pending = await lead(c); await pay(pending, { paymentType: 'Application Fee', status: 'pending' });
  assert.equal(await categoryOf(c, pending), 'pending', 'but an outstanding record is Pending');
});

test('multiple records: precedence Needs > Pending > Paid > None', async () => {
  const c = oid();
  const mixedPaidPending = await lead(c); await pay(mixedPaidPending, { status: 'paid', amount: 1000 }); await pay(mixedPaidPending, { paymentType: 'Application Fee', status: 'link-sent', amount: 300 });
  const allPaid = await lead(c); await pay(allPaid, { status: 'paid', amount: 400 }); await pay(allPaid, { paymentType: 'Other Fee', status: 'paid', amount: 600 });
  const paidAndFailed = await lead(c); await pay(paidAndFailed, { status: 'paid' }); await pay(paidAndFailed, { paymentType: 'Other Fee', status: 'failed' });
  const paidAndRefunded = await lead(c); await pay(paidAndRefunded, { status: 'paid' }); await pay(paidAndRefunded, { paymentType: 'Other Fee', status: 'refunded' });
  const feeDueWithPending = await lead(c, feeDue); await pay(feeDueWithPending, { paymentType: 'Application Fee', status: 'pending' });
  assert.equal(await categoryOf(c, mixedPaidPending), 'pending');
  assert.equal(await categoryOf(c, allPaid), 'paid');
  assert.equal(await categoryOf(c, paidAndFailed), 'no-payment-due', 'not all records are fully paid');
  assert.equal(await categoryOf(c, paidAndRefunded), 'no-payment-due');
  assert.equal(await categoryOf(c, feeDueWithPending), 'needs-payment');
  const row = (await queue(c, { category: 'paid' })).students.find(r => String(r._id) === String(allPaid));
  assert.equal(row.amount, 1000, 'sum of the paid records');
  assert.equal(row.records.length, 2);
  const mixed = (await queue(c, { category: 'pending' })).students.find(r => String(r._id) === String(mixedPaidPending));
  assert.equal(mixed.amount, 300, 'only the outstanding record');
  assert.deepEqual(mixed.records.map(r => r.status).sort(), ['link-sent', 'paid']);
});

test('counselor access isolation: other counselors\' students and payments never appear or count', async () => {
  const mine = oid(); const other = oid();
  const a = await lead(mine, feeDue); const b = await lead(other, feeDue); const bPaid = await lead(other);
  await pay(bPaid, { status: 'paid', amount: 99999 });
  const res = await queue(mine);
  assert.deepEqual(res.students.map(r => String(r._id)), [String(a)]);
  assert.equal(res.counts.needsPayment, 1);
  assert.equal(res.totalCollected, 0);
  const theirs = await queue(other, { category: 'paid' });
  assert.equal(theirs.students.length, 1);
  assert.equal(theirs.totalCollected, 99999);
  assert.ok(![...res.students].some(r => String(r._id) === String(b)));
});

test('counts and collected are server-side over the whole scope, independent of page, search and filter; collected = paid only', async () => {
  const c = oid(); const ids = [];
  for (let i = 1; i <= 7; i += 1) ids.push(await lead(c, { studentName: `Needs ${String(i).padStart(2, '0')}`, ...feeDue }));
  for (let i = 1; i <= 4; i += 1) { const id = await lead(c, { studentName: `Pend ${i}` }); await pay(id, { status: 'pending', amount: 50 }); }
  for (let i = 1; i <= 3; i += 1) { const id = await lead(c, { studentName: `Paid ${i}` }); await pay(id, { status: 'paid', amount: 100 * i }); }
  const first = await queue(c, { limit: 5, page: 1 });
  assert.deepEqual(first.counts, { needsPayment: 7, pending: 4, paid: 3, noPaymentDue: 0 });
  assert.equal(first.totalCollected, 600, 'pending amounts are not collected');
  assert.equal(first.total, 14); assert.equal(first.pages, 3); assert.equal(first.students.length, 5);
  assert.ok(first.students.every(r => r.paymentCategory === 'needs-payment'), 'needs first');
  const last = await queue(c, { limit: 5, page: 3 });
  assert.equal(last.students.length, 4);
  const searched = await queue(c, { search: 'paid 2' });
  assert.equal(searched.total, 1);
  assert.deepEqual(searched.counts, first.counts, 'search does not change the summary');
  const filtered = await queue(c, { category: 'pending', limit: 2, page: 2 });
  assert.equal(filtered.total, 4); assert.equal(filtered.students.length, 2);
  assert.equal(filtered.totalCollected, 600);
  const byRef = await queue(c, { search: ids.length ? (await Lead.collection.findOne({ _id: ids[0] })).referenceId : '' });
  assert.equal(byRef.total, 1);
});

test('empty scope returns zeroes and an empty list', async () => {
  const res = await queue(oid());
  assert.deepEqual(res.students, []); assert.equal(res.total, 0); assert.equal(res.pages, 1);
  assert.deepEqual(res.counts, { needsPayment: 0, pending: 0, paid: 0, noPaymentDue: 0 });
  assert.equal(res.totalCollected, 0);
});

test('read-only: building the queue changes no Payment or Lead document', async () => {
  const c = oid(); const id = await lead(c, feeDue); await pay(id, { status: 'failed' });
  const before = JSON.stringify([await Payment.collection.find({}).toArray(), await Lead.collection.find({}).toArray()]);
  await queue(c);
  assert.equal(JSON.stringify([await Payment.collection.find({}).toArray(), await Lead.collection.find({}).toArray()]), before);
});
