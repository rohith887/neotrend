// Read-only audit for the Study Cycle rollout. Writes nothing and builds no
// indexes. Run against the database the live backend uses, before enabling
// STUDY_CYCLES_ENABLED, and again after enabling it.
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const config = require('../src/config');

const fingerprint = async db => {
  const rows = await db.collection('applications').find({}).sort({ _id: 1 }).toArray();
  return { count: rows.length, hash: crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex') };
};

async function main() {
  await mongoose.connect(config.mongoUri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 8000 });
  try {
    const db = mongoose.connection.db;
    const before = await fingerprint(db);
    const names = new Set((await db.listCollections().toArray()).map(item => item.name));
    console.log('Feature flag in this environment:', config.studyCycles.enabled ? 'ENABLED' : 'disabled');
    console.log('applications:', before.count, '| studycycles collection present:', names.has('studycycles'));

    if (names.has('applications')) {
      const indexes = await db.collection('applications').indexes();
      const key = indexes.find(index => index.name === 'activeKey_1');
      console.log('activeKey index:', key ? JSON.stringify({ unique: Boolean(key.unique), partial: key.partialFilterExpression }) : 'MISSING (will be created at startup)');
      const formats = await db.collection('applications').aggregate([
        { $match: { activeKey: { $type: 'string' } } },
        { $group: { _id: { $cond: [{ $regexMatch: { input: '$activeKey', regex: /^[a-f0-9]{24}:[a-f0-9]{24}$/ } }, 'legacy', { $cond: [{ $regexMatch: { input: '$activeKey', regex: /^v2\|/ } }, 'v2', 'unrecognised'] }] }, n: { $sum: 1 } } },
      ]).toArray();
      console.log('active key formats:', JSON.stringify(Object.fromEntries(formats.map(row => [row._id, row.n]))));
      const dupes = await db.collection('applications').aggregate([
        { $match: { status: { $nin: ['Rejected', 'Withdrawn', 'Deferred'] } } },
        { $group: { _id: { lead: '$lead', university: '$university' }, n: { $sum: 1 }, ids: { $push: '$_id' } } },
        { $match: { n: { $gt: 1 } } }, { $limit: 20 },
      ]).toArray();
      console.log('students with several active applications at one university (legit once identity is recorded):', dupes.length);
      console.log('applications without a recorded cycle/identity:', await db.collection('applications').countDocuments({ cycle: { $in: [null] } }));
      console.log('Deferred applications without a successor:', await db.collection('applications').countDocuments({ status: 'Deferred', successor: { $in: [null] } }));
    }

    // Students a counselor could not continue after the flag is on: the counselor
    // is recorded but the queue lease has lapsed and no cycle exists yet.
    const lapsed = await db.collection('leads').find({ counselorAssigned: { $ne: null }, counselorClaimExpiresAt: { $ne: null, $lte: new Date() } },
      { projection: { referenceId: 1, studentName: 1, counselorAssigned: 1, counselorClaimExpiresAt: 1 } }).limit(500).toArray();
    let needsHandoff = 0;
    for (const lead of lapsed) {
      const hasApps = names.has('applications') && await db.collection('applications').countDocuments({ lead: lead._id }, { limit: 1 });
      const hasCycle = names.has('studycycles') && await db.collection('studycycles').countDocuments({ lead: lead._id }, { limit: 1 });
      if (hasApps && !hasCycle) { needsHandoff++; console.log('  needs explicit handoff:', lead.referenceId, lead.studentName); }
    }
    console.log('lapsed-lease students with applications and no cycle (need a Supervisor handoff):', needsHandoff);

    if (names.has('studycycles')) {
      const orphans = await db.collection('leads').find({ ownershipPromotedByCycle: { $ne: null } }, { projection: { referenceId: 1, ownershipPromotedByCycle: 1 } }).limit(500).toArray();
      let orphaned = 0;
      for (const lead of orphans) if (!await db.collection('studycycles').countDocuments({ lead: lead._id }, { limit: 1 })) { orphaned++; console.log('  promoted but no cycle (recovery pending):', lead.referenceId); }
      console.log('promoted students with no cycle:', orphaned);
    }

    const after = await fingerprint(db);
    console.log('database unchanged by this audit:', before.hash === after.hash && before.count === after.count);
  } finally { await mongoose.disconnect(); }
}
main().catch(error => { console.error('Audit failed:', error.message); process.exitCode = 1; });
