// Explicit configured-database inspection. GET routes and read commands only;
// never import server.js (startup seeds data and starts recovery/providers).
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
mongoose.set('autoIndex', false);
mongoose.set('autoCreate', false);
for (const file of fs.readdirSync(path.join(__dirname, '../src/models')).filter(file => file.endsWith('.js'))) {
  require(path.join(__dirname, '../src/models', file));
}
const config = require('../src/config');
const jwt = require('jsonwebtoken');
const express = require('express');
const { Lead, User, Role, Application } = mongoose.models;
const readCommands = new Set(['aggregate', 'find', 'getMore', 'killCursors', 'listIndexes', 'hello', 'endSessions']);

async function inspect() {
  let listener;
  const commands = new Set();
  try {
    await mongoose.connect(config.mongoUri, { autoIndex: false, autoCreate: false,
      monitorCommands: true, serverSelectionTimeoutMS: 7000, appName: 'tasa-application-readonly-audit' });
    mongoose.connection.getClient().on('commandStarted', event => commands.add(event.commandName));
    const db = mongoose.connection.db;
    const report = { at: new Date().toISOString(), source: 'configured database; deployed environment not attested',
      database: db.databaseName, readOnly: true, counts: {}, endpoints: [], counselors: [] };
    report.connectionScope = ['localhost', '127.0.0.1', '::1'].includes(mongoose.connection.host) ? 'local' : 'remote';
    const hello = await db.admin().command({ hello: 1 });
    report.topology = hello.msg === 'isdbgrid' ? 'mongos' : hello.setName ? 'replica-set' : 'standalone';
    for (const collection of ['leads', 'applications', 'shortlists', 'documents', 'payments']) {
      report.counts[collection] = await db.collection(collection).countDocuments({});
    }
    const groups = async (collection, field, match = {}) => db.collection(collection).aggregate([
      { $match: match }, { $group: { _id: `$${field}`, count: { $sum: 1 } } },
    ], { maxTimeMS: 15000 }).toArray();
    report.shortlistStatuses = await groups('shortlists', 'status');
    report.applicationStatuses = await groups('applications', 'status');
    report.registrationStatuses = await groups('leads', 'registrationStatus');
    report.counselingStatuses = await groups('leads', 'counselingStatus');
    report.applicationReceipts = await groups('workflowoperations', 'state', { model: 'Application' });
    report.legacyMirrors = (await Lead.aggregate([{ $group: { _id: null,
      students: { $sum: { $cond: [{ $gt: [{ $size: { $ifNull: ['$applications', []] } }, 0] }, 1, 0] } },
      rows: { $sum: { $size: { $ifNull: ['$applications', []] } } },
    } }]))[0] || { students: 0, rows: 0 };
    report.brokenApplicationLinks = await Application.aggregate([
      { $lookup: { from: 'leads', localField: 'lead', foreignField: '_id', as: 'student' } },
      { $lookup: { from: 'universities', localField: 'university', foreignField: '_id', as: 'universityRecord' } },
      { $lookup: { from: 'shortlists', localField: 'shortlist', foreignField: '_id', as: 'origin' } },
      { $group: { _id: null, missingLead: { $sum: { $cond: [{ $eq: [{ $size: '$student' }, 0] }, 1, 0] } },
        missingUniversity: { $sum: { $cond: [{ $eq: [{ $size: '$universityRecord' }, 0] }, 1, 0] } },
        missingShortlist: { $sum: { $cond: [{ $eq: [{ $size: '$origin' }, 0] }, 1, 0] } } } },
    ]).option({ maxTimeMS: 15000 });
    report.indexes = {};
    for (const collection of ['applications', 'workflowoperations']) {
      report.indexes[collection] = (await db.collection(collection).listIndexes().toArray())
        .map(({ name, key, unique, partialFilterExpression, expireAfterSeconds }) =>
          ({ name, key, unique, partialFilterExpression, expireAfterSeconds }));
    }

    // Real HTTP/controller/auth/service path; short-lived tokens remain only
    // in memory. No login, last-login update, record mutation or provider call.
    const app = express();
    app.use((req, res, next) => req.method === 'GET' ? next() : res.sendStatus(405));
    app.use('/api/counselor', require('../src/routes/counselor.routes'));
    app.use('/api/applications', require('../src/routes/application.routes'));
    app.use(require('../src/middleware/errorHandler').errorHandler);
    listener = await new Promise(resolve => { const server = app.listen(0, '127.0.0.1', () => resolve(server)); });
    const base = `http://127.0.0.1:${listener.address().port}/api`;
    const get = async (user, endpoint) => {
      const token = jwt.sign({ id: String(user._id) }, config.jwt.secret, { expiresIn: '5m' });
      const response = await fetch(base + endpoint, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      return { status: response.status, body };
    };
    const roles = await Role.find({ isActive: true, code: { $in: ['counselor', 'supervisor', 'agent'] } }).select('_id code').lean();
    for (const role of roles) {
      const users = await User.find({ role: role._id, status: 'active',
        ...(role.code === 'counselor' && process.env.AUDIT_COUNSELOR_EMAIL ? { email: process.env.AUDIT_COUNSELOR_EMAIL } : {}) })
        .select('_id').sort({ _id: 1 }).lean();
      for (const [index, user] of users.entries()) {
        if (role.code === 'counselor') {
          const result = await get(user, '/counselor/my-students?area=applications&page=1&limit=25');
          assert.equal(result.status, 200);
          const ids = await require('../src/services/counselorAccess.service').ids(user._id);
          report.counselors.push({ actor: `counselor-${index + 1}`, endpoint: '/api/counselor/my-students?area=applications&page=1&limit=25',
            status: result.status, total: result.body.data.total, returnedRows: result.body.data.students.length,
            summary: result.body.data.summary, canonicalApplicationsInReadScope: await Application.countDocuments({ lead: { $in: ids } }) });
        } else if (index === 0) {
          const result = await get(user, '/applications?page=1&limit=10');
          assert.equal(result.status, role.code === 'supervisor' ? 200 : 403);
          report.endpoints.push({ role: role.code, endpoint: '/api/applications?page=1&limit=10', status: result.status,
            ...(result.status === 200 ? { total: result.body.data.total, summary: result.body.data.summary } : {}) });
        }
      }
    }
    report.observedDatabaseCommands = [...commands].sort();
    report.requestedCounselorMatched = process.env.AUDIT_COUNSELOR_EMAIL ? report.counselors.length > 0 : null;
    report.nonReadCommands = [...commands].filter(name => !readCommands.has(name));
    assert.deepEqual(report.nonReadCommands, [], 'Read-only audit issued an unexpected database command');
    return report;
  } finally {
    if (listener) await new Promise(resolve => listener.close(resolve));
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  if (!process.argv.includes('--configured')) {
    console.error('Explicit --configured is required. This script performs GET/read-only inspection only.');
    process.exitCode = 1;
  } else inspect().then(report => {
    const outputIndex = process.argv.indexOf('--output');
    if (outputIndex >= 0 && process.argv[outputIndex + 1]) fs.writeFileSync(process.argv[outputIndex + 1], JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
  }).catch(error => {
    // Database errors can contain connection strings; expose only their type.
    console.error(JSON.stringify({ failed: true, errorType: error.name, message: 'Read-only inspection failed; no credentials logged.' }));
    process.exitCode = 1;
  });
}
