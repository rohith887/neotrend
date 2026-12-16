// Regression: callers pass the lead id as a STRING (query string, request body). The RNR count uses an
// aggregation, which does not cast strings to ObjectIds. With a string id it found nothing: every RNR
// remark said "RNR #1" and the 3-per-24-hours limit was never reached.
// Safety: MongoMemoryServer only (127.0.0.1); nothing touches a real database.
const test = require('node:test');
const assert = require('node:assert/strict');

let mem; let mongoose; let svc; let Interaction; let Disposition;
const oid = () => new mongoose.Types.ObjectId();
const rnrAt = (lead, hoursAgo) => Interaction.collection.insertOne({
  _id: oid(), lead, agent: oid(), disposition: null, dispositionName: 'RNR',
  calledAt: new Date(Date.now() - hoursAgo * 3600e3), createdAt: new Date(), updatedAt: new Date(),
});

test.before(async () => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri('rnr_string_id_test');
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\//);
  process.env.MONGODB_URI = uri; process.env.NODE_ENV = 'test';
  mongoose = require('mongoose');
  await mongoose.connect(uri);
  Interaction = require('../src/models/Interaction'); Disposition = require('../src/models/Disposition');
  svc = require('../src/services/rnr.service');
  await Disposition.collection.insertOne({ _id: oid(), name: 'RNR', code: 'RNR', isActive: true, createdAt: new Date(), updatedAt: new Date() });
});
test.after(async () => {
  try { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); } catch { /* ignore */ }
  if (mem) await mem.stop();
});

test('RNR #1, #2, #3: the lifetime total counts up when the lead id is a string, like an ObjectId', async () => {
  const lead = oid();
  for (let n = 0; n < 3; n += 1) {
    const asString = await svc.getRnrLimits(String(lead));
    const asObjectId = await svc.getRnrLimits(lead);
    assert.equal(asString.total, n, `string id, after ${n} RNRs`);
    assert.deepEqual(asString, asObjectId);
    await rnrAt(lead, 3 - n); // the next saved RNR, a little later each time
  }
  const full = await svc.getRnrLimits(String(lead));
  assert.equal(full.total, 3);
  assert.equal(full.usedToday, 3);
  assert.equal(full.isBlocked, true, 'the 4th attempt in 24 hours is blocked, also for a string id');
  await assert.rejects(() => svc.validateRnrLimits(String(lead)), /RNR limit reached/);
});

test('an invalid id is ignored instead of throwing', async () => {
  assert.equal((await svc.getRnrLimits('not-an-id')).total, 0);
  assert.equal((await svc.getRnrCounts(['nope', null, undefined])).size, 0);
});
