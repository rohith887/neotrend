// Audit the configured database using GET routes only. No handoff, login,
// migrations, index creation, phone calls, or record cleanup are performed.
process.env.NODE_ENV = 'test';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
mongoose.set('autoIndex', false); mongoose.set('autoCreate', false);
for (const file of fs.readdirSync(path.join(__dirname, '../src/models')).filter(file => file.endsWith('.js'))) require('../src/models/' + file);
const express = require('express');
const jwt = require('jsonwebtoken');
const config = require('../src/config');
const Lead = require('../src/models/Lead');
const User = require('../src/models/User');
const access = require('../src/services/counselorAccess.service');
const { errorHandler } = require('../src/middleware/errorHandler');
const fingerprint = async () => {
  const rows = {};
  for (const name of ['leads', 'interactions', 'callbacks', 'applications', 'shortlists', 'payments', 'documents', 'tasks', 'notifications']) {
    rows[name] = await mongoose.connection.collection(name).find({}).sort({ _id: 1 }).toArray();
  }
  return crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
};
async function main() {
  let server;
  try {
    await mongoose.connect(config.mongoUri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 7000 });
    const before = await fingerprint();
    const counselors = (await User.find({ status: 'active' }).populate('role').lean()).filter(user => user.role?.code === 'counselor' && user.role.isActive);
    const app = express();
    app.use('/api/counselor', require('../src/routes/counselor.routes'));
    app.use('/api/documents', require('../src/routes/document.routes'));
    app.use('/api/payments', require('../src/routes/payment.routes'));
    app.use('/api/agent/dashboard', require('../src/routes/dashboard.routes'));
    app.use('/api/tasks', require('../src/routes/task.routes'));
    app.use('/api/notifications', require('../src/routes/notification.routes'));
    app.use(errorHandler);
    server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const report = { counselorsChecked: counselors.length, comparisons: 0, unauthorizedStudents: 0, nextSelectionsChecked: 0, perCounselor: [] };
    for (let index = 0; index < counselors.length; index++) {
      const user = counselors[index]; const token = jwt.sign({ id: String(user._id) }, config.jwt.secret, { expiresIn: '10m' });
      const get = async (endpoint, query = {}, status = 200) => {
        const response = await fetch(`${base}${endpoint}?${new URLSearchParams(query)}`, { headers: { Authorization: `Bearer ${token}` } });
        const result = await response.json(); assert.equal(response.status, status, endpoint); return result.data;
      };
      const owned = await access.owned(user._id);
      const ownedIds = new Set(owned.map(row => String(row._id)));
      const summary = await get('/counselor/dashboard');
      const students = await get('/counselor/my-students', { limit: 100 });
      assert.equal(students.total, owned.length); assert.equal(summary.totalAssignedStudents, owned.length); report.comparisons += 2;
      for (let page = 1; page <= Math.ceil(students.total / 100); page++) {
        const result = page === 1 ? students : await get('/counselor/my-students', { limit: 100, page });
        for (const row of result.students) assert.ok(ownedIds.has(String(row._id)), 'Unowned student in list');
      }
      for (const [query, count] of [
        [{ journeyStage: 'in-progress' }, summary.counseling.inProgress],
        [{ registrationStatus: 'active' }, summary.registration.inProgress],
        [{ visaStatus: 'active' }, summary.visa.inProgress],
        [{ bucket: 'applications-active' }, summary.applications.inProgress],
        [{ bucket: 'documents-pending' }, summary.documents.pending],
      ]) { assert.equal((await get('/counselor/my-students', query)).total, count); report.comparisons++; }
      const documents = await get('/documents/counselor/queue');
      const payments = await get('/payments', { status: 'pending' });
      assert.equal(documents.summary.pending, summary.documents.pending); assert.equal(payments.total, summary.payments.pending); report.comparisons += 2;
      const next = await get('/counselor/my-students', { next: true });
      assert.equal(next.total, summary.readyToFetchStudents); report.comparisons++;
      if (next.students.length) { assert.ok(ownedIds.has(String(next.students[0]._id))); report.nextSelectionsChecked++; }
      const callbacks = await get('/agent/dashboard/callbacks');
      assert.equal(callbacks.pendingCount, summary.pendingCallbacks); report.comparisons++;
      const performance = await get('/agent/dashboard/report');
      assert.equal(performance.summary.totalAssignedLeads, owned.length); report.comparisons++;
      const registration = await get('/counselor/registration/queue');
      assert.ok(registration.students.every(row => ownedIds.has(String(row._id))));
      const candidate = await Lead.findOne({ counselorAssigned: { $ne: user._id }, status: 'completed' }).select('_id').lean();
      if (candidate) { await get(`/counselor/registration/${candidate._id}`, {}, 403); report.comparisons++; }
      report.perCounselor.push({ counselor: index + 1, eligibleStudents: students.total,
        registrationStudents: registration.total, pendingDocuments: documents.summary.pending, pendingPayments: payments.total,
        nextReturned: next.students.length, pendingCallbacks: callbacks.pendingCount });
    }
    report.legacyUnassignedCompletedRecords = await Lead.countDocuments({ counselorAssigned: null, status: 'completed' });
    report.recordsUnchanged = before === await fingerprint(); assert.ok(report.recordsUnchanged, 'Records changed during verification; retry when the database is quiet');
    console.log(JSON.stringify(report, null, 2));
  } finally { if (server) await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); }
}
main().catch(error => { console.error('Read-only counselor audit failed:', error.name, error.message); process.exitCode = 1; });
