// Assigning a lead tells the agent and every supervisor; several leads become ONE summary per recipient;
// a notification failure never throws into the assignment. MongoMemoryServer only (127.0.0.1).
const test = require('node:test');
const assert = require('node:assert/strict');

let mem; let mongoose; let svc; let Notification; let User; let Role;
const oid = () => new mongoose.Types.ObjectId();

test.before(async () => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri('lead_assigned_test');
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\//);
  process.env.MONGODB_URI = uri; process.env.NODE_ENV = 'test';
  mongoose = require('mongoose');
  await mongoose.connect(uri);
  Notification = require('../src/models/Notification'); User = require('../src/models/User'); Role = require('../src/models/Role');
  svc = require('../src/services/notification.service');
});
test.after(async () => {
  try { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); } catch { /* ignore */ }
  if (mem) await mem.stop();
});

test('one lead: the agent and each active supervisor get a notification naming the student', async () => {
  const roleId = oid();
  await Role.collection.insertOne({ _id: roleId, name: 'SUPERVISOR', isActive: true });
  const sup1 = oid(); const sup2 = oid(); const agent = oid();
  await User.collection.insertMany([
    { _id: sup1, role: roleId, isActive: true, email: 's1@test.local' }, { _id: sup2, role: roleId, isActive: true, email: 's2@test.local' },
  ]);
  const lead = oid();
  await svc.notifyLeadAssigned({ agentId: agent, agentName: 'Diya Katti', actorId: sup1, actorName: 'Lokesh D',
    leads: [{ _id: lead, referenceId: 'GR-000001', studentName: 'Asha' }] });

  const forAgent = await Notification.find({ user: agent, type: 'lead-assigned' }).lean();
  assert.equal(forAgent.length, 1);
  assert.match(forAgent[0].title, /Asha/);
  assert.equal(String(forAgent[0].lead), String(lead));
  assert.equal(await Notification.countDocuments({ user: { $in: [sup1, sup2] }, type: 'lead-assigned' }), 2);
});

test('several leads for one agent: one summary each, not one per lead', async () => {
  await Notification.deleteMany({});
  const agent = oid();
  await svc.notifyLeadAssigned({ agentId: agent, agentName: 'Diya Katti', leads: [{ studentName: 'A' }, { studentName: 'B' }, { studentName: 'C' }] });
  const rows = await Notification.find({ user: agent }).lean();
  assert.equal(rows.length, 1);
  assert.match(rows[0].title, /3 new leads/);
});

test('a failure never throws', async () => {
  await svc.notifyLeadAssigned({ agentId: 'not-an-id', leads: [{ studentName: 'A' }] });
  await svc.notifyLeadAssigned({});
});

test('unreadCount can count only the given types', async () => {
  await Notification.deleteMany({});
  const u = oid();
  await Notification.collection.insertMany([
    { user: u, type: 'lead-assigned', title: 'a', read: false }, { user: u, type: 'task-overdue', title: 'b', read: false },
    { user: u, type: 'supervisor-mention', title: 'c', read: true },
  ]);
  assert.equal(await svc.unreadCount(u), 2);
  assert.equal(await svc.unreadCount(u, { types: ['lead-assigned', 'supervisor-mention'] }), 1);
});
