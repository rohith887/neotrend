// Runs the changed GET endpoints against the configured database without logging
// in, updating accounts, creating fixtures, or running migrations/index builds.
process.env.NODE_ENV = 'test';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
mongoose.set('autoIndex', false);
mongoose.set('autoCreate', false);
for (const file of fs.readdirSync(path.join(__dirname, '../src/models')).filter(f => f.endsWith('.js'))) require('../src/models/' + file);
const express = require('express');
const jwt = require('jsonwebtoken');
const config = require('../src/config');
const Lead = require('../src/models/Lead');
const User = require('../src/models/User');
const { BUCKET_KEYS, readAssignedSnapshot } = require('../src/services/agentDashboardBuckets.service');
const { isNotInterested, isRegistrationReady } = require('../src/utils/agentLeadBucketRules');
const { errorHandler } = require('../src/middleware/errorHandler');

const hashDatabaseRecords = async () => {
  const leadRows = await Lead.collection.find({ assignedTo: { $ne: null } }).sort({ _id: 1 }).toArray();
  const interactions = await mongoose.connection.collection('interactions')
    .find({ lead: { $in: leadRows.map(lead => lead._id) } }).sort({ _id: 1 }).toArray();
  return crypto.createHash('sha256').update(JSON.stringify({ leadRows, interactions })).digest('hex');
};

async function main() {
  let server;
  try {
    await mongoose.connect(config.mongoUri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 7000 });
    const before = await hashDatabaseRecords();
    const agentIds = await Lead.distinct('assignedTo', { assignedTo: { $ne: null } });
    const accounts = await User.find({ _id: { $in: agentIds }, status: 'active' }).populate('role').lean();
    const agents = accounts.filter(user => user.role?.code === 'agent' && user.role.isActive &&
      ['activity:status', 'lead:read-own'].every(permission => user.role.permissions.includes(permission)));
    if (!agents.length) throw new Error('No active agent accounts with dashboard read permissions');
    const app = express();
    app.use('/api/agent/dashboard', require('../src/routes/dashboard.routes'));
    app.use(errorHandler);
    server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
    const base = `http://127.0.0.1:${server.address().port}/api/agent/dashboard`;
    const output = { testedAgents: agents.length, assignedOwnersWithoutActiveAgentAccess: agentIds.length - agents.length,
      apiComparisons: 0, rejectedLeadsChecked: 0, notReachableLeadsChecked: 0, legitimateRegistrationLeadsChecked: 0, wrongBucketLeaks: 0,
      totals: Object.fromEntries([...BUCKET_KEYS].map(key => [key, 0])) };
    for (const agent of agents) {
      const token = jwt.sign({ id: String(agent._id) }, config.jwt.secret, { expiresIn: '10m' });
      const get = async (endpoint, params = {}) => {
        const response = await fetch(`${base}${endpoint}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` } });
        const json = await response.json();
        assert.equal(response.status, 200, `${endpoint}: ${json.message}`);
        return json.data;
      };
      const snapshot = await readAssignedSnapshot(agent._id);
      const rejected = new Set(snapshot.filter(lead => isNotInterested(lead)).map(lead => String(lead._id)));
      const legitimate = new Set(snapshot.filter(isRegistrationReady).map(lead => String(lead._id)));
      const notReachable = new Set(snapshot.filter(lead => [lead._disposition?.name, lead._latestInteraction?.dispositionName]
        .some(name => String(name || '').trim().toLowerCase() === 'switched off / not reachable')).map(lead => String(lead._id)));
      output.rejectedLeadsChecked += rejected.size;
      output.notReachableLeadsChecked += notReachable.size;
      output.legitimateRegistrationLeadsChecked += legitimate.size;
      const summary = await get('/summary');
      for (const bucket of BUCKET_KEYS) {
        const first = await get('/assigned-leads', { bucket, pageSize: 50, page: 1 });
        assert.equal(first.total, summary[bucket], `${bucket}: count versus drawer`);
        assert.equal(first.allCount, summary[bucket], `${bucket}: header versus KPI`);
        const rows = [...first.rows];
        for (let page = 2; page <= Math.ceil(first.total / 50); page++) {
          rows.push(...(await get('/assigned-leads', { bucket, pageSize: 50, page })).rows);
        }
        const rowIds = new Set(rows.map(row => row.id));
        assert.equal(rowIds.size, summary[bucket], `${bucket}: paginated population`);
        if (['readyForRegistration', 'qualifiedLeads', 'readyToCall', 'p1Leads'].includes(bucket)) {
          for (const id of rowIds) assert.ok(!rejected.has(id), `Rejected lead leaked into ${bucket}`);
        }
        if (bucket === 'readyForRegistration') assert.deepEqual(rowIds, legitimate);
        if (bucket === 'qualifiedLeads') for (const id of rowIds) assert.ok(!notReachable.has(id), 'Not Reachable lead leaked into Qualified');
        output.totals[bucket] += summary[bucket]; output.apiComparisons++;
      }
    }
    output.recordsUnchanged = before === await hashDatabaseRecords();
    assert.ok(output.recordsUnchanged, 'Records changed during the verification window; recheck when the database is quiet');
    console.log(JSON.stringify(output, null, 2));
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }
}
main().catch(error => { console.error('Read-only verification failed:', error.name, error.message); process.exitCode = 1; });
