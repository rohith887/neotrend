'use strict';
/* Upload and import limits:
   - multer's size error -> 413 "File is too large (max 10 MB)."; other multer limits -> 422 (errorHandler)
   - wrong file type on the import endpoints -> 422 (middleware/upload.js)
   - more than 5,000 rows on the lead / university import -> 422 with a clear message (utils/importLimits.js)
   Safety: MongoMemoryServer only (127.0.0.1); refuses anything else.
   Run:  node --test test/upload-limits.test.js  */

const test = require('node:test');
const assert = require('node:assert/strict');
const multer = require('multer');

let mem; let mongoose; let app; let request; let supToken; let agentToken;
const oid = () => new mongoose.Types.ObjectId();
const csv = (header, rows) => Buffer.from([header, ...rows].join('\n'), 'utf8');
const leadRows = (n) => Array.from({ length: n }, (_, i) => `Student ${i},9${String(100000000 + i).slice(0, 9)}`);
const uniRows = (n) => Array.from({ length: n }, (_, i) => `University ${i},Canada`);

test.before(async () => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri('upload_limits_test');
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/upload_limits_test/);
  process.env.MONGODB_URI = uri; process.env.NODE_ENV = 'test'; delete process.env.STUDY_CYCLES_ENABLED;
  const config = require('../src/config');
  assert.equal(config.mongoUri, uri, 'config must use the disposable test database');
  mongoose = require('mongoose');
  await mongoose.connect(uri);
  request = require('supertest');
  app = require('../src/app');
  const db = mongoose.connection.db;
  const supRole = oid(); const agentRole = oid(); const sup = oid(); const agent = oid();
  await db.collection('roles').insertMany([
    { _id: supRole, name: 'SUPERVISOR', code: 'supervisor', permissions: ['lead:create'], isActive: true },
    { _id: agentRole, name: 'AGENT', code: 'agent', permissions: ['lead:create'], isActive: true },
  ]);
  await db.collection('users').insertMany([
    { _id: sup, firstName: 'Up', lastName: 'Sup', email: 'up-sup@test.invalid', role: supRole, status: 'active', password: 'x' },
    { _id: agent, firstName: 'Up', lastName: 'Agent', email: 'up-agent@test.invalid', role: agentRole, status: 'active', password: 'x' },
  ]);
  const jwt = require('jsonwebtoken');
  supToken = jwt.sign({ id: sup, role: 'supervisor' }, config.jwt.secret, { expiresIn: '1h' });
  agentToken = jwt.sign({ id: agent, role: 'agent' }, config.jwt.secret, { expiresIn: '1h' });
});
test.after(async () => {
  try { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); } catch { /* ignore */ }
  if (mem) await mem.stop();
});

const leadImport = (buf, name) => request(app).post('/api/leads/import').set('Authorization', `Bearer ${agentToken}`)
  .field('mode', 'validate').field('duplicateMode', 'skip').attach('file', buf, name);
const uniPreview = (buf, name) => request(app).post('/api/universities/import/preview').set('Authorization', `Bearer ${supToken}`)
  .attach('file', buf, name);

test('a file over 10 MB is rejected with 413 "File is too large (max 10 MB)." on both imports', async () => {
  const big = Buffer.alloc(10 * 1024 * 1024 + 1024, 'a');
  for (const res of [await leadImport(big, 'big.csv'), await uniPreview(big, 'big.csv')]) {
    assert.equal(res.status, 413, JSON.stringify(res.body));
    assert.equal(res.body.message, 'File is too large (max 10 MB).');
  }
});

test('an unsupported file type is rejected with 422 and the existing message', async () => {
  const res = await leadImport(Buffer.from('hello'), 'notes.txt');
  assert.equal(res.status, 422, JSON.stringify(res.body));
  assert.match(res.body.message, /Unsupported file type/);
});

test('more than 5,000 rows is rejected with 422 and a clear message on both imports', async () => {
  const leads = await leadImport(csv('Student Name,Mobile', leadRows(5001)), 'leads.csv');
  assert.equal(leads.status, 422, JSON.stringify(leads.body));
  assert.match(leads.body.message, /5,001 rows\. The limit is 5,000 rows per import/);
  const unis = await uniPreview(csv('Institution Name,Country', uniRows(5001)), 'unis.csv');
  assert.equal(unis.status, 422, JSON.stringify(unis.body));
  assert.match(unis.body.message, /5,001 rows\. The limit is 5,000 rows per import/);
});

test('the row cap allows exactly 5,000 rows', () => {
  const { assertImportRowLimit, MAX_IMPORT_ROWS } = require('../src/utils/importLimits');
  assert.equal(MAX_IMPORT_ROWS, 5000);
  assert.doesNotThrow(() => assertImportRowLimit(5000));
  assert.throws(() => assertImportRowLimit(5001), (e) => e.statusCode === 422);
});

test('errorHandler maps multer errors: size -> 413, other limits -> 422 (never a 500)', () => {
  const { errorHandler } = require('../src/middleware/errorHandler');
  const run = (err) => {
    const res = { statusCode: 0, body: null, headers: {}, set(k, v) { this.headers[k] = v; return this; }, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    errorHandler(err, { method: 'POST', originalUrl: '/api/x' }, res, () => {});
    return res;
  };
  const size = run(new multer.MulterError('LIMIT_FILE_SIZE', 'file'));
  assert.equal(size.statusCode, 413);
  assert.equal(size.body.message, 'File is too large (max 10 MB).');
  const extra = run(new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'other'));
  assert.equal(extra.statusCode, 422);
});

test('a normal university CSV can be previewed (CSV parsing reads from a stream)', async () => {
  const res = await uniPreview(csv('Institution Name,Country', uniRows(3)), 'unis.csv');
  assert.notEqual(res.status, 500, JSON.stringify(res.body));
  assert.ok(res.status < 300, `status ${res.status} ${JSON.stringify(res.body)}`);
});
