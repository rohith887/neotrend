#!/usr/bin/env node
/**
 * One-time, idempotent migration for Manage Agents v2.
 *
 *   - login access fields (access.status, invitation token hash, ...) are removed: partner agents have no
 *     login. Username and login ID are kept as informational records under loginRecord.
 *   - IDP / PTE document records are moved to category "other" (IDP and PTE are consultancies, not document
 *     types); the original category is kept in the notes so nothing is lost.
 *   - the default consultancies (IDP, PTE) are ensured, and the index on the old access.loginId is replaced.
 *
 * It does nothing unless you point it at a database explicitly, and it only reports what it WOULD do
 * unless you pass --apply:
 *
 *   node scripts/migrate-partner-agents-v2.js --uri "mongodb://..."            (dry run)
 *   node scripts/migrate-partner-agents-v2.js --uri "mongodb://..." --apply
 *
 * Run it against a copy first. Safe to run more than once.
 */
const mongoose = require('mongoose');

const arg = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : undefined; };

const migrate = async ({ apply = false, log = console.log } = {}) => {
  const db = mongoose.connection.db;
  const agents = db.collection('partneragents');
  const report = { agents: await agents.countDocuments(), loginRecordsMoved: 0, accessRemoved: 0, documentsRecategorised: 0, indexDropped: false, consultanciesEnsured: [] };

  // 1. login access -> informational login record
  const withAccess = await agents.find({ access: { $exists: true } }).toArray();
  for (const doc of withAccess) {
    const set = {};
    if (!doc.loginRecord?.loginId && doc.access?.loginId) set['loginRecord.loginId'] = doc.access.loginId;
    if (!doc.loginRecord?.username && doc.access?.username) set['loginRecord.username'] = doc.access.username;
    if (Object.keys(set).length) report.loginRecordsMoved += 1;
    report.accessRemoved += 1;
    if (apply) {
      // The unique index on the old path would otherwise keep the stale value, so unset it in the same update.
      await agents.updateOne({ _id: doc._id }, { ...(Object.keys(set).length ? { $set: set } : {}), $unset: { access: '' } });
    }
  }

  // 2. IDP / PTE documents -> "other", keeping the original label in the notes
  const withOldDocs = await agents.find({ 'documents.category': { $in: ['idp', 'pte'] } }).toArray();
  for (const doc of withOldDocs) {
    const documents = doc.documents.map((d) => (['idp', 'pte'].includes(d.category)
      ? { ...d, category: 'other', notes: [`Previously categorised as ${d.category.toUpperCase()}`, d.notes].filter(Boolean).join('. ').slice(0, 1000) }
      : d));
    report.documentsRecategorised += doc.documents.filter((d) => ['idp', 'pte'].includes(d.category)).length;
    if (apply) await agents.updateOne({ _id: doc._id }, { $set: { documents } });
  }

  // 3. index on the old path
  const indexes = await agents.indexes().catch(() => []);
  if (indexes.some((i) => i.name === 'access.loginId_1')) {
    report.indexDropped = true;
    if (apply) await agents.dropIndex('access.loginId_1');
  }

  // 4. default consultancies and the new indexes
  report.consultanciesEnsured = ['IDP', 'PTE'];
  if (apply) {
    const PartnerConsultancy = require('../src/models/PartnerConsultancy');
    const PartnerAgent = require('../src/models/PartnerAgent');
    for (const c of ['IDP', 'PTE']) await PartnerConsultancy.updateOne({ code: c }, { $setOnInsert: { name: c, isActive: true } }, { upsert: true });
    await PartnerAgent.createIndexes();
  }
  log(`${apply ? 'APPLIED' : 'DRY RUN (nothing changed)'}: ${JSON.stringify(report)}`);
  return report;
};

module.exports = { migrate };

if (require.main === module) {
  const uri = arg('--uri');
  if (!uri) { console.error('Refusing to run: pass the database explicitly with --uri. Use --apply to change data (default is a dry run).'); process.exit(1); }
  mongoose.connect(uri).then(() => migrate({ apply: process.argv.includes('--apply') }))
    .then(() => mongoose.disconnect()).catch((err) => { console.error('Migration failed:', err.message); process.exit(1); });
}
