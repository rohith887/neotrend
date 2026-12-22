// Explicit source only: never connects to the configured CRM URI. Use a
// read-only database account. No ODM models, index creation or database writes.
const { MongoClient } = require('mongodb');
const { localClockToUtc, offsetMinutesAt } = require('../src/utils/dateTime');
const fs = require('node:fs');

function classifyCallback(row, timezone = 'Asia/Kolkata') {
  const base = { collection: row.collection || 'interactions', entityId: String(row._id), leadId: String(row.lead || ''),
    timezone, businessReviewRequired: false };
  if (!row.callbackDate || !row.callbackTime) return { ...base, classification: 'original-wall-clock-unavailable',
    confidence: 'low', businessReviewRequired: true, reason: 'An instant alone cannot establish the author’s intended local time.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.callbackDate) || !/^\d{2}:\d{2}$/.test(row.callbackTime)) {
    return { ...base, classification: 'invalid-source-clock', confidence: 'high', businessReviewRequired: true };
  }
  const [y, m, d] = row.callbackDate.split('-').map(Number), [h, minute] = row.callbackTime.split(':').map(Number);
  const calendar = new Date(Date.UTC(y, m - 1, d));
  if (calendar.getUTCFullYear() !== y || calendar.getUTCMonth() !== m - 1 || calendar.getUTCDate() !== d || h > 23 || minute > 59) {
    return { ...base, classification: 'invalid-source-clock', confidence: 'high', businessReviewRequired: true };
  }
  const expected = localClockToUtc(timezone, y, m, d, h, minute);
  const stored = new Date(row.callbackDateTime || row.scheduledAt);
  if (!Number.isFinite(+stored)) return { ...base, classification: 'missing-or-invalid-instant', confidence: 'high', businessReviewRequired: true };
  const driftMinutes = (+stored - +expected) / 60000;
  if (Math.abs(driftMinutes) < 1) return { ...base, classification: 'consistent-with-configured-clock', confidence: 'high' };
  return { ...base, classification: Math.abs(driftMinutes) === Math.abs(offsetMinutesAt(timezone, expected))
    ? 'possible-host-timezone-drift' : 'wall-clock-instant-mismatch',
  confidence: 'medium', driftMinutes, businessReviewRequired: true,
  reason: 'Stored clock and instant disagree; rescheduling or a historical timezone policy can also explain this. Confirm intent before migration.' };
}

async function report(db, { timezone = 'Asia/Kolkata', limit = 10000 } = {}) {
  const result = { generatedAt: new Date().toISOString(), mode: 'read-only', timezone, limit,
    callbacks: [], countryMirrors: [], truncated: {}, examined: {} };
  const scan = async (name, filter, projection, visit) => {
    let count = 0;
    const cursor = db.collection(name).find(filter, { projection }).batchSize(100).limit(limit + 1);
    for await (const row of cursor) {
      if (++count > limit) { result.truncated[name] = true; break; }
      await visit(row);
    }
    await cursor.close(); result.examined[name] = Math.min(count, limit);
  };
  await scan('interactions', { $or: [{ callbackDateTime: { $exists: true } }, { callbackDate: { $exists: true } }] },
    { lead: 1, callbackDate: 1, callbackTime: 1, callbackDateTime: 1 }, row => result.callbacks.push(classifyCallback(row, timezone)));
  await scan('callbacks', {}, { lead: 1, scheduledAt: 1 }, row => result.callbacks.push(classifyCallback({ ...row, collection: 'callbacks' }, timezone)));
  // One bounded aggregation joins canonical IDs, rather than guessing identity
  // from similar institution names or issuing one query per mirror row.
  const cursor = db.collection('applications').aggregate([
    { $sort: { _id: 1 } }, { $limit: limit + 1 },
    { $lookup: { from: 'universities', localField: 'university', foreignField: '_id', as: 'university' } },
    { $lookup: { from: 'countries', localField: 'university.country', foreignField: '_id', as: 'country' } },
    { $lookup: { from: 'leads', localField: 'lead', foreignField: '_id', as: 'student' } },
    { $project: { lead: 1, 'university._id': 1, 'university.institutionName': 1, 'country.name': 1, 'student.applications': 1 } },
  ]).batchSize(100);
  let count = 0;
  for await (const app of cursor) {
    if (++count > limit) { result.truncated.applications = true; break; }
    const university = app.university[0], expected = app.country[0]?.name;
    const mirrors = (app.student[0]?.applications || []).filter(row => row.university === university?.institutionName);
    let classification;
    if (!university || !expected) classification = 'canonical-country-unavailable';
    else if (mirrors.length !== 1) classification = 'mirror-identity-ambiguous-or-missing';
    else if (!String(mirrors[0].country || '').trim()) classification = 'empty-country-mirror';
    else if (mirrors[0].country !== expected) classification = 'country-mirror-mismatch';
    if (classification) result.countryMirrors.push({ entityId: String(app._id), leadId: String(app.lead),
      universityId: String(university?._id || ''), classification,
      confidence: classification === 'empty-country-mirror' ? 'high' : 'medium',
      businessReviewRequired: true, reason: 'Legacy mirrors lack canonical application IDs; review master-data changes and same-name institutions before repair.' });
  }
  await cursor.close(); result.examined.applications = Math.min(count, limit);
  const legacy = db.collection('leads').aggregate([
    { $match: { applications: { $elemMatch: { country: { $in: ['', null] } } } } },
    { $sort: { _id: 1 } }, { $limit: limit + 1 },
    { $lookup: { from: 'applications', localField: '_id', foreignField: 'lead', as: 'canonical' } },
    { $lookup: { from: 'universities', localField: 'canonical.university', foreignField: '_id', as: 'universities' } },
    { $project: { applications: 1, 'universities.institutionName': 1 } },
  ]).batchSize(100);
  let legacyCount = 0;
  for await (const row of legacy) {
    if (++legacyCount > limit) { result.truncated.legacyMirrors = true; break; }
    for (const [index, mirror] of (row.applications || []).entries()) {
      if (String(mirror.country || '').trim() || row.universities.some(uni => uni.institutionName === mirror.university)) continue;
      result.countryMirrors.push({ leadId: String(row._id), mirrorIndex: index, classification: 'legacy-mirror-without-canonical-match',
        confidence: 'low', businessReviewRequired: true, reason: 'No canonical application identity supports this mirror; an empty country alone does not identify the correct university.' });
    }
  }
  await legacy.close(); result.examined.legacyMirrors = Math.min(legacyCount, limit);
  result.counts = { callbacks: result.callbacks.length, suspiciousCallbacks: result.callbacks.filter(r => r.businessReviewRequired).length,
    incompleteCountryMirrors: result.countryMirrors.length };
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  const value = flag => args[args.indexOf(flag) + 1];
  if (!args.includes('--uri') || !args.includes('--output')) throw new Error('Required: --uri <explicit read-only MongoDB URI> --output <report.json> [--timezone Asia/Kolkata] [--limit 10000]');
  const limit = Number(args.includes('--limit') ? value('--limit') : 10000);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100000) throw new Error('limit must be 1-100000');
  const client = new MongoClient(value('--uri'), { appName: 'tasa-phase2-readonly', serverSelectionTimeoutMS: 10000 });
  try { await client.connect(); fs.writeFileSync(value('--output'), JSON.stringify(await report(client.db(), {
    timezone: args.includes('--timezone') ? value('--timezone') : 'Asia/Kolkata', limit,
  }), null, 2)); } finally { await client.close(); }
}
if (require.main === module) main().catch(() => { console.error('Read-only report failed; check explicit source, permissions, timezone and output path. No database writes were requested.'); process.exitCode = 1; });
module.exports = { classifyCallback, report };
