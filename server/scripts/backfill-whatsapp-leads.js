#!/usr/bin/env node
/**
 * Backfill: WhatsApp student submissions (collection "whatsappstudents") that never became Leads.
 *
 * For every submission with no valid lead link it either links the existing Lead with the same phone or email,
 * or creates a Lead (source WhatsApp, status new, unassigned). It reuses the live code paths
 * (findDuplicateLead / createLeadFromWhatsappForm) so the matching and creation rules cannot drift from the form.
 *
 *   node scripts/backfill-whatsapp-leads.js --uri "mongodb://..."                    dry run (default): writes nothing
 *   node scripts/backfill-whatsapp-leads.js --uri "mongodb://..." --apply            performs the writes
 *
 * Options:  --batch-size <n>  records read per batch (default 100, max 1000)
 *           --limit <n>       stop after n records needing work (useful for a first small run)
 *           --report <file>   write every skipped and failed record (WhatsApp student id + reason) to a CSV
 *
 * Safety:
 *   - The database must be named with --uri; the script never reads MONGODB_URI from .env, so it cannot run
 *     against a database by accident. Only host and database name are printed, never credentials.
 *   - Dry run uses read-only queries (no lead, source or counter is written).
 *   - Idempotent: linked records are skipped, an existing lead is never modified, and a re-run after a crash
 *     links the lead that the interrupted run created instead of creating another.
 *   - One record failing never stops the rest; every failure is listed with its id and reason, exit code 1.
 */
const fs = require('fs');
const mongoose = require('mongoose');

const arg = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : undefined; };

const digitsOf = (value) => String(value || '').replace(/\D/g, '');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Returns the reason a record cannot become a new lead, or '' when it can. */
const unusableReason = (rec) => {
  if (!String(rec.studentName || '').trim()) return 'missing student name';
  if (digitsOf(rec.mobile).length < 7) return 'invalid or missing phone number';
  if (String(rec.email || '').trim() && !EMAIL.test(String(rec.email).trim())) return 'invalid email address';
  return '';
};

const csvCell = (value) => `"${String(value ?? '').replace(/[\r\n]+/g, ' ').replace(/"/g, '""')}"`;

/** Writes every skipped and failed record (WhatsApp student id + reason) to a CSV the team can review. */
const writeReviewFile = (file, report) => {
  const rows = [['whatsappStudentId', 'outcome', 'reason'], ...report.skippedList.map((r) => [r.id, 'skipped', r.reason]), ...report.failedList.map((r) => [r.id, 'failed', r.reason])];
  fs.writeFileSync(file, rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n');
};

const backfill = async ({ apply = false, batchSize = 100, limit = Infinity, log = console.log } = {}) => {
  // Loaded here (not at the top) so that requiring this file for its CLI helpers never pulls in the app.
  const Lead = require('../src/models/Lead');
  const WhatsAppStudent = require('../src/models/WhatsAppStudent');
  const leadIntake = require('../src/services/leadIntake.service');

  const size = Math.min(Math.max(parseInt(batchSize, 10) || 100, 1), 1000);
  const report = { mode: apply ? 'apply' : 'dry-run', scanned: 0, alreadyLinked: 0, matchedExisting: 0, leadsToCreate: 0, leadsCreated: 0, recordsToLink: 0, recordsLinked: 0, skipped: 0, failed: 0, deferred: 0, skippedList: [], failedList: [] };
  // Dry run only: the leads this run WOULD have created, so later duplicates match them exactly as they would in apply.
  const virtualLeads = [];
  let lastId = null;
  let worked = 0;

  const skip = (id, reason) => { report.skipped += 1; report.skippedList.push({ id, reason }); log(`  skipped   ${id}: ${reason}`); };

  for (;;) {
    const batch = await WhatsAppStudent.find(lastId ? { _id: { $gt: lastId } } : {}).sort({ _id: 1 }).limit(size).lean();
    if (!batch.length) break;
    lastId = batch[batch.length - 1]._id;

    // A link only counts if the lead still exists.
    const linkedIds = batch.filter((rec) => rec.lead).map((rec) => rec.lead);
    const present = new Set((linkedIds.length ? await Lead.find({ _id: { $in: linkedIds } }).select('_id').lean() : []).map((l) => String(l._id)));

    for (const rec of batch) {
      report.scanned += 1;
      if (rec.lead && present.has(String(rec.lead))) { report.alreadyLinked += 1; continue; }
      if (worked >= limit) { report.deferred += 1; continue; }
      worked += 1;
      const id = String(rec._id);
      try {
        // ONE decision for both modes: the real database lookup, plus (dry run only) the leads this run would have created,
        // matched with the same terms (matchDuplicateIn shares duplicateCriteria with findDuplicateLead).
        const query = { mobile: rec.mobile, email: rec.email };
        let existing = await leadIntake.findDuplicateLead(query);
        const virtual = !existing && !apply ? leadIntake.matchDuplicateIn(virtualLeads, query) : null;
        const matched = existing || virtual;
        if (!matched) {
          const reason = unusableReason(rec);
          if (reason) { skip(id, reason); continue; }
        }

        if (!apply) {
          if (matched) { report.matchedExisting += 1; log(`  would link ${id} to ${virtual ? 'the lead created for an earlier submission in this run' : `existing lead ${matched.referenceId}`}`); }
          else { report.leadsToCreate += 1; virtualLeads.push({ mobile: String(rec.mobile).trim(), email: String(rec.email || '').trim().toLowerCase() || undefined }); log(`  would create a lead and link ${id}`); }
          report.recordsToLink += 1;
          continue;
        }

        // Apply: createLeadFromWhatsappForm repeats the lookup under the person's lock, so a submission arriving at
        // the same moment (or another backfill) can never produce a second lead.
        let created = false;
        if (!existing) {
          const result = await leadIntake.createLeadFromWhatsappForm(rec);
          existing = result.lead; created = result.created; if (created) report.leadsCreated += 1; // counted even if the link below loses a race
        }
        // Guarded on the link value we read: a record linked or changed meanwhile is never overwritten.
        const res = await WhatsAppStudent.updateOne({ _id: rec._id, lead: rec.lead || null }, { $set: { lead: existing._id, leadCreated: created } });
        if (!res.modifiedCount) {
          const now = await WhatsAppStudent.findById(rec._id).select('lead').lean();
          if (now?.lead && await Lead.exists({ _id: now.lead })) { report.alreadyLinked += 1; log(`  kept      ${id}: it was linked by someone else while the backfill ran`); }
          else skip(id, 'record changed while the backfill ran');
          continue;
        }
        if (!created) report.matchedExisting += 1;
        report.recordsLinked += 1;
        log(`  linked    ${id} -> ${existing.referenceId}${created ? ' (new lead)' : ' (existing lead)'}`);
      } catch (error) {
        report.failed += 1; report.failedList.push({ id, reason: error.message });
        log(`  FAILED    ${id}: ${error.message}`);
      }
    }
  }
  return report;
};

const printReport = (report, log = console.log) => {
  const apply = report.mode === 'apply';
  log('');
  log(`WhatsApp student backfill - ${apply ? 'APPLIED' : 'DRY RUN (nothing was written)'}`);
  log(`  records scanned            ${report.scanned}`);
  log(`  already linked             ${report.alreadyLinked}`);
  log(`  matched an existing lead   ${report.matchedExisting}`);
  log(`  leads ${apply ? 'created' : 'to be created'}          ${apply ? report.leadsCreated : report.leadsToCreate}`);
  log(`  records ${apply ? 'linked' : 'to be linked'}          ${apply ? report.recordsLinked : report.recordsToLink}`);
  log(`  skipped                    ${report.skipped}`);
  log(`  failed                     ${report.failed}`);
  if (report.deferred) log(`  not processed (--limit)    ${report.deferred}`);
  for (const r of report.skippedList) log(`  SKIPPED ${r.id}: ${r.reason}`);
  for (const r of report.failedList) log(`  FAILED  ${r.id}: ${r.reason}`);
  if (!apply) log('Re-run with --apply to perform these changes.');
};

module.exports = { backfill, printReport, unusableReason, writeReviewFile };

if (require.main === module) {
  (async () => {
    const uri = arg('--uri');
    if (!uri) { console.error('Refusing to run: name the database explicitly with --uri. Dry run is the default; add --apply to write.'); process.exit(1); }
    const apply = process.argv.includes('--apply');
    let target;
    try { const u = new URL(uri.replace(/^mongodb(\+srv)?:\/\/[^@]*@/, 'mongodb://')); target = `${u.hostname}${u.pathname}`; } catch { target = '(unparsed uri)'; }
    console.log(`${apply ? 'APPLY' : 'DRY RUN'} against ${target}`);
    // No automatic index or collection creation: this tool only reads, and links/creates leads.
    await mongoose.connect(uri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 8000 });
    try {
      const report = await backfill({ apply, batchSize: arg('--batch-size'), limit: arg('--limit') ? parseInt(arg('--limit'), 10) : Infinity });
      printReport(report);
      const reviewFile = arg('--report');
      if (reviewFile) { writeReviewFile(reviewFile, report); console.log(`Skipped/failed records written to ${reviewFile}`); }
      else if (report.skipped || report.failed) console.log('Tip: add --report <file.csv> to save the skipped and failed records for review.');
      if (report.failed) process.exitCode = 1;
    } finally { await mongoose.disconnect(); }
  })().catch((error) => { console.error('Backfill failed:', error.message); process.exit(1); });
}
