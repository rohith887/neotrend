'use strict';
/* GET /api/tasks now runs listTasksRules (+ assignedTo / type checks). Normal use still works, bad values
   get 422. Also checks the only client call, GET /api/tasks/mine?status=open, is unaffected.

   Safety: MongoMemoryServer only (127.0.0.1); refuses anything else.
   Run:  node --test test/task-list-validation.test.js  */

const test = require('node:test');
const assert = require('node:assert/strict');

let mem; let mongoose; let app; let request; let token; let userId;
const oid = () => new mongoose.Types.ObjectId();
const list = (qs = '') => request(app).get(`/api/tasks${qs}`).set('Authorization', `Bearer ${token}`);

test.before(async () => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri('task_list_validation_test');
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/task_list_validation_test/);
  process.env.MONGODB_URI = uri; process.env.NODE_ENV = 'test'; delete process.env.STUDY_CYCLES_ENABLED;
  const config = require('../src/config');
  assert.equal(config.mongoUri, uri, 'config must use the disposable test database');
  mongoose = require('mongoose');
  await mongoose.connect(uri);
  request = require('supertest');
  app = require('../src/app');
  const db = mongoose.connection.db;
  const role = oid(); userId = oid();
  await db.collection('roles').insertOne({ _id: role, name: 'SUPERVISOR', code: 'supervisor', permissions: ['user:read'], isActive: true });
  await db.collection('users').insertOne({ _id: userId, firstName: 'Task', lastName: 'Sup', email: 'task-sup@test.invalid', role, status: 'active', password: 'x' });
  await db.collection('tasks').insertOne({ _id: oid(), title: 'Call back', type: 'callback', priority: 'P3', status: 'pending', assignedTo: userId, createdBy: userId, createdAt: new Date(), updatedAt: new Date() });
  token = require('jsonwebtoken').sign({ id: userId, role: 'supervisor' }, config.jwt.secret, { expiresIn: '1h' });
});
test.after(async () => {
  try { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); } catch { /* ignore */ }
  if (mem) await mem.stop();
});

test('normal use: no filters, and every filter with a valid value, return 200', async () => {
  assert.equal((await list()).status, 200);
  const res = await list(`?scope=team&status=open&type=callback&assignedTo=${userId}&page=1&pageSize=25`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.length, 1);
  assert.equal((await list('?scope=mine&status=pending&type=')).status, 200, 'empty type means no filter');
});

test('the client call GET /api/tasks/mine?status=open is unaffected', async () => {
  const res = await request(app).get('/api/tasks/mine?status=open').set('Authorization', `Bearer ${token}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
});

test('bad values are rejected with 422 naming the field', async () => {
  for (const [qs, field] of [
    ['?type=zzz', 'type'], ['?assignedTo=not-an-id', 'assignedTo'], ['?status=zzz', 'status'],
    ['?status=open&status=done', 'status'], ['?pageSize=500', 'pageSize'], ['?page=0', 'page'], ['?scope=everyone', 'scope'],
  ]) {
    const res = await list(qs);
    assert.equal(res.status, 422, `${qs}: ${JSON.stringify(res.body)}`);
    assert.equal(res.body.errors[0].field, field, qs);
  }
});
