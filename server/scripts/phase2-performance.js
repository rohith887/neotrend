// Owns a disposable database. Never accepts a CRM URI or starts provider services.
process.env.NODE_ENV = 'test';
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
for (const file of fs.readdirSync(path.join(__dirname, '../src/models')).filter(f => f.endsWith('.js'))) require('../src/models/' + file);
const { Lead, Interaction, Document, Payment, Application, University, Country, Role, User, Activity } = mongoose.models;
const access = require('../src/services/counselorAccess.service');
const queue = require('../src/services/workqueue.service');
const ops = require('../src/services/counselor.ops.service');
const stages = node => node ? { stage: node.stage, indexName: node.indexName,
  ...(node.inputStage ? { input: stages(node.inputStage) } : {}),
  ...(node.inputStages ? { inputs: node.inputStages.map(stages) } : {}) } : null;
const summarize = plan => ({ returned: plan.executionStats?.nReturned,
  documentsExamined: plan.executionStats?.totalDocsExamined, keysExamined: plan.executionStats?.totalKeysExamined,
  milliseconds: plan.executionStats?.executionTimeMillis, plan: stages(plan.queryPlanner?.winningPlan),
  lookups: plan.stages?.filter(stage => stage.$lookup).map(stage => ({ from: stage.$lookup.from,
    documentsExamined: stage.totalDocsExamined, keysExamined: stage.totalKeysExamined,
    collectionScans: stage.collectionScans, indexesUsed: stage.indexesUsed })) });
async function main() {
  let database;
  try {
    database = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
    await mongoose.connect(database.getUri());
    await Promise.all([Lead, Interaction, Document, Payment, Application, Activity].map(model => model.init()));
    const role = await Role.create({ code: 'counselor', name: 'COUNSELOR' });
    const actor = await User.create({ firstName: 'Performance fixture', email: 'perf@example.test', role: role._id });
    const country = await Country.create({ name: 'Performance Country', code: 'PC' });
    const university = await University.create({ institutionName: 'Performance University', country: country._id });
    // Recreate the pre-change candidates only inside this disposable DB.
    await Interaction.collection.dropIndex('lead_1_calledAt_-1_createdAt_-1__id_-1');
    await Interaction.collection.createIndex({ lead: 1, calledAt: -1 });
    await Payment.collection.dropIndex('lead_1_createdAt_-1__id_-1');
    const population = 600, history = 50;
    const leads = await Lead.insertMany(Array.from({ length: population }, (_, i) => ({
      referenceId: `PERF-${i}`, studentName: `Fixture ${i}`, mobile: String(9000000000 + i), assignedTo: actor._id,
      counselorAssigned: i < 100 ? null : actor._id, counselingStatus: 'completed', registrationStatus: 'completed',
      status: 'in-progress', lifecycleStage: 'INTERESTED', counselorEligibleAt: new Date('2026-01-01'),
    })));
    const interactions = leads.flatMap(lead => Array.from({ length: history }, (_, j) => ({
      lead: lead._id, agent: actor._id, disposition: new mongoose.Types.ObjectId(), dispositionName: 'Callback',
      calledAt: new Date(Date.UTC(2026, 0, 1, 0, j)), createdAt: new Date(Date.UTC(2026, 0, 1, 0, j)),
      callbackDateTime: new Date('2027-01-01T05:00:00Z'),
    })));
    await Interaction.insertMany(interactions);
    await Document.insertMany(leads.flatMap(lead => Array.from({ length: 15 }, () => ({ lead: lead._id,
      studentName: lead.studentName, referenceId: lead.referenceId, documentType: 'Passport', status: 'missing' }))));
    await Payment.insertMany(leads.flatMap(lead => Array.from({ length: 60 }, (_, i) => ({ lead: lead._id,
      studentName: lead.studentName, referenceId: lead.referenceId, paymentType: 'Other Fee', amount: i + 1 }))));
    await Payment.insertMany(Array.from({ length: 1940 }, (_, i) => ({ lead: leads[0]._id, studentName: leads[0].studentName,
      referenceId: leads[0].referenceId, paymentType: 'Other Fee', amount: i + 1 })));
    await Application.insertMany(leads.map(lead => ({ lead: lead._id, university: university._id,
      shortlist: new mongoose.Types.ObjectId(), owner: actor._id, status: 'Draft' })));
    const result = { generatedAt: new Date().toISOString(), environment: 'isolated MongoDB 7.0.14, single local process; warm samples, no production/load SLA claim',
      volume: { students: population, interactions: interactions.length, documents: 9000, payments: 37940, applications: population }, before: {}, after: {}, timings: {} };
    const first = leads[0]._id, ids = leads.map(lead => lead._id);
    const plans = async target => {
      target.latestInteraction = summarize(await Interaction.find({ lead: first }).sort({ calledAt: -1, createdAt: -1, _id: -1 }).limit(1).explain('executionStats'));
      target.payments = summarize(await Payment.find({ lead: first }).sort({ createdAt: -1, _id: -1 }).limit(50).explain('executionStats'));
      target.documents = summarize(await Document.find({ lead: first }).sort({ createdAt: 1, _id: 1 }).explain('executionStats'));
      target.applications = summarize(await Application.find({ lead: first }).sort({ createdAt: -1 }).limit(10).explain('executionStats'));
      target.student = summarize(await Lead.find({ referenceId: 'PERF-0' }).explain('executionStats'));
      target.sharedQueueCandidates = summarize(await Lead.find({ counselorAssigned: null, counselorEligibleAt: { $ne: null } })
        .sort({ counselorEligibleAt: 1, _id: 1 }).limit(25).explain('executionStats'));
      target.oldFullInteractionHistory = summarize(await Interaction.find({ lead: { $in: ids } }).sort({ calledAt: -1, createdAt: -1 }).explain('executionStats'));
    };
    await plans(result.before);
    // Candidate indexes exist only in this disposable database until measured.
    await Interaction.collection.createIndex({ lead: 1, calledAt: -1, createdAt: -1, _id: -1 });
    await Payment.collection.createIndex({ lead: 1, createdAt: -1, _id: -1 });
    // Fifteen checklist rows need no additional index; the measured small sort is retained.
    result.indexDecisions = { interaction: 'adopted: latest lookup scans 1 rather than 50 per student',
      payment: 'adopted: sorted page scans 50 rather than 2000 for a long ledger', document: 'no new index: only 15 rows, negligible sort cost' };
    await plans(result.after);
    const time = async (name, fn) => {
      const samples = [];
      let output;
      for (let i = 0; i < 3; i++) { const begin = performance.now(); output = await fn(); samples.push(Math.round(performance.now() - begin)); }
      result.timings[name] = { milliseconds: samples, returned: Array.isArray(output) ? output.length : undefined };
      return output;
    };
    await time('oldFullInteractionHistory', () => Interaction.find({ lead: { $in: ids } }).sort({ calledAt: -1, createdAt: -1 }).lean());
    const rows = await time('accessSnapshot', () => access.owned(actor._id));
    await time('workQueue', () => queue.getWorkQueue(actor._id));
    const dashboard = await time('dashboardIncludingNeedsAttention', () => ops.getCounselorDashboard(actor._id));
    result.attention = { warnings: dashboard.attention?.warnings, accessibleStudents: rows.length };
    result.after.latestLookup = summarize(await Lead.aggregate([
      { $match: { _id: { $in: ids } } },
      { $lookup: { from: 'interactions', let: { student: '$_id' }, pipeline: [
        { $match: { $expr: { $eq: ['$lead', '$$student'] } } },
        { $sort: { calledAt: -1, createdAt: -1, _id: -1 } }, { $limit: 1 },
      ], as: 'latest' } },
    ]).explain('executionStats'));
    const output = path.resolve(__dirname, '../../docs/phase2-performance.json');
    fs.writeFileSync(output, JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ output, volume: result.volume, timings: result.timings, attention: result.attention }, null, 2));
  } finally { await mongoose.disconnect(); if (database) await database.stop(); }
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
