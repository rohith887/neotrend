'use strict';
/* Study cycles: scenario tests against the REAL services and a disposable, standalone MongoDB.

   Safety: this file starts its own throwaway mongod (127.0.0.1, random port, temp data dir),
   sets MONGODB_URI for this process BEFORE the app config is loaded, and refuses to run if the
   resolved URI is anything else. It never reads or prints credentials and never touches a real
   database. STUDY_CYCLES_ENABLED is switched on for this process only; the repository default
   stays off.

   Run:  npm run test:study-cycles        (set MONGOD_PATH if mongod is not in a standard location)  */

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const candidates = [process.env.MONGOD_PATH,
  ...['8.2', '8.0', '7.0', '6.0'].map(v => `C:\\Program Files\\MongoDB\\Server\\${v}\\bin\\mongod.exe`),
  '/usr/bin/mongod', '/usr/local/bin/mongod'].filter(Boolean);
const mongodPath = candidates.find(p => fs.existsSync(p));

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
  server.on('error', reject);
});

let mongod; let dbPath; let mongoose; let svc; let access; let models; let config;
const oid = () => new mongoose.Types.ObjectId();
let keySeq = 0;
const key = (label = 'k') => `${label}-${Date.now()}-${++keySeq}-abcdefgh`;

const reqFor = (role, userId, idemKey = key()) => ({
  user: { _id: userId }, role: { code: role, name: role[0].toUpperCase() + role.slice(1) }, headers: {}, get: name => (String(name).toLowerCase() === 'idempotency-key' ? idemKey : undefined),
});

const people = {};
const makeLead = async (over = {}) => {
  const _id = oid();
  await models.Lead.collection.insertOne({
    _id, referenceId: `TEST-${_id}`, studentName: 'Test Student', status: 'in-progress', lifecycleStage: 'APPLICATION',
    assignedTo: people.agent, counselorAssigned: people.counselor,
    counselorAssignedAt: new Date(Date.now() - 3600e3), counselorClaimExpiresAt: new Date(Date.now() + 3600e3),
    createdAt: new Date(), updatedAt: new Date(), ...over,
  });
  return _id;
};
const leadRow = id => models.Lead.collection.findOne({ _id: id });
const rejectsWith = (promise, { status, code }) => assert.rejects(promise, err => {
  if (status !== undefined) assert.equal(err.statusCode, status, `status ${err.statusCode} / ${err.message}`);
  if (code !== undefined) assert.equal(err.code, code, `code ${err.code} / ${err.message}`);
  return true;
});
const cycleBody = (term = 'Fall', year = 2027, extra = {}) => ({ target: { term, year }, ...extra });

test.before(async () => {
  if (!mongodPath) { console.log('SKIP: no mongod binary found (set MONGOD_PATH)'); return; }
  const port = await freePort();
  dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'tasa-cycles-test-'));
  mongod = spawn(mongodPath, ['--dbpath', dbPath, '--port', String(port), '--bind_ip', '127.0.0.1', '--quiet'], { stdio: 'ignore', windowsHide: true });
  process.env.MONGODB_URI = `mongodb://127.0.0.1:${port}/tasa_study_cycles_test`;
  process.env.STUDY_CYCLES_ENABLED = 'true';
  process.env.NODE_ENV = 'test';
  config = require('../src/config');
  // Hard safety net: only the throwaway local instance is acceptable.
  assert.equal(config.mongoUri, process.env.MONGODB_URI, 'config must use the disposable test database');
  assert.match(config.mongoUri, /^mongodb:\/\/127\.0\.0\.1:\d+\/tasa_study_cycles_test$/);
  mongoose = require('mongoose');
  for (let attempt = 0; ; attempt += 1) {
    try { await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 1500 }); break; }
    catch (error) { if (attempt > 20) throw error; await new Promise(r => setTimeout(r, 500)); }
  }
  for (const file of fs.readdirSync(path.join(__dirname, '../src/models'))) if (file.endsWith('.js')) require(path.join('../src/models', file));
  models = { Lead: require('../src/models/Lead'), StudyCycle: require('../src/models/StudyCycle'), Application: require('../src/models/Application'),
    Operation: require('../src/models/WorkflowOperation'), Activity: require('../src/models/Activity') };
  await Promise.all([models.StudyCycle.init(), models.Application.init(), models.Operation.init()]);
  svc = require('../src/services/studyCycle.service');
  access = require('../src/services/counselorAccess.service');
  Object.assign(people, { agent: oid(), counselor: oid(), otherCounselor: oid(), supervisor: oid() });
});

test.after(async () => {
  try { if (mongoose) { await mongoose.connection.dropDatabase().catch(() => {}); await mongoose.disconnect(); } } catch { /* ignore */ }
  if (mongod) { mongod.kill(); await new Promise(r => setTimeout(r, 500)); }
  if (dbPath) fs.rmSync(dbPath, { recursive: true, force: true, maxRetries: 3 });
});

const run = (name, fn) => test(name, { skip: !mongodPath && 'mongod not available' }, fn);

run('flag off: every cycle entry point is FEATURE_DISABLED and nothing is written', async () => {
  config.studyCycles.enabled = false;
  try {
    const leadId = await makeLead();
    await rejectsWith(svc.list({ leadId, req: reqFor('counselor', people.counselor) }), { status: 404, code: 'FEATURE_DISABLED' });
    await rejectsWith(svc.create({ leadId, body: cycleBody(), req: reqFor('counselor', people.counselor) }), { status: 404, code: 'FEATURE_DISABLED' });
    assert.equal(await models.StudyCycle.countDocuments({ lead: leadId }), 0);
    assert.ok((await leadRow(leadId)).counselorClaimExpiresAt, 'lease untouched while the flag is off');
  } finally { config.studyCycles.enabled = true; }
});

run('Agents can read but never create or change cycles', async () => {
  const leadId = await makeLead();
  await rejectsWith(svc.create({ leadId, body: cycleBody(), req: reqFor('agent', people.agent) }), { status: 403, code: 'ROLE_NOT_PERMITTED' });
  const listing = await svc.list({ leadId, req: reqFor('agent', people.agent) });
  assert.equal(listing.canWrite, false);
});

run('first cycle promotes a valid lease to a durable assignment, replays by key, rejects a changed payload', async () => {
  const leadId = await makeLead();
  const created = key('create');
  const first = await svc.create({ leadId, body: cycleBody(), req: reqFor('counselor', people.counselor, created) });
  assert.equal(first.cycle.status, 'Open');
  const lead = await leadRow(leadId);
  assert.equal(lead.counselorClaimExpiresAt, null, 'lease cleared');
  assert.equal(String(lead.ownershipPromotedByCycle), String(first.cycle._id));
  assert.ok(lead.ownershipPromotedAt && lead.ownershipPromotedFromExpiry, 'promotion recorded');
  const replay = await svc.create({ leadId, body: cycleBody(), req: reqFor('counselor', people.counselor, created) });
  assert.equal(String(replay.cycle._id), String(first.cycle._id), 'same key returns the stored cycle');
  assert.equal(await models.StudyCycle.countDocuments({ lead: leadId }), 1);
  await rejectsWith(svc.create({ leadId, body: cycleBody('Spring', 2028), req: reqFor('counselor', people.counselor, created) }),
    { status: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
});

run('ownership rules: expired lease, wrong counselor, supervisor without a durable owner', async () => {
  const expired = await makeLead({ counselorClaimExpiresAt: new Date(Date.now() - 1000) });
  await rejectsWith(svc.create({ leadId: expired, body: cycleBody(), req: reqFor('counselor', people.counselor) }), { status: 409, code: 'HANDOFF_REQUIRED' });
  assert.equal(await models.StudyCycle.countDocuments({ lead: expired }), 0);
  const mine = await makeLead();
  await rejectsWith(svc.create({ leadId: mine, body: cycleBody(), req: reqFor('counselor', people.otherCounselor) }), { status: 403 });
  await rejectsWith(svc.create({ leadId: mine, body: cycleBody(), req: reqFor('supervisor', people.supervisor) }), { status: 409, code: 'ASSIGN_COUNSELOR_FIRST' });
  const durable = await makeLead({ counselorClaimExpiresAt: null });
  const bySupervisor = await svc.create({ leadId: durable, body: cycleBody(), req: reqFor('supervisor', people.supervisor) });
  assert.equal(bySupervisor.cycle.status, 'Open');
  assert.equal((await leadRow(durable)).ownershipPromotedByCycle ?? null, null, 'no promotion when ownership is already durable');
});

run('closed students cannot start a cycle; one open cycle per target intake', async () => {
  const paused = await makeLead({ lifecycleStage: 'ON_HOLD' });
  await rejectsWith(svc.create({ leadId: paused, body: cycleBody(), req: reqFor('counselor', people.counselor) }), { status: 409 });
  const leadId = await makeLead();
  await svc.create({ leadId, body: cycleBody('Fall', 2027), req: reqFor('counselor', people.counselor) });
  await rejectsWith(svc.create({ leadId, body: cycleBody(' fall ', 2027), req: reqFor('counselor', people.counselor) }), { status: 409, code: 'CYCLE_EXISTS' });
  const other = await svc.create({ leadId, body: cycleBody('Spring', 2028), req: reqFor('counselor', people.counselor) });
  assert.equal(other.cycle.status, 'Open');
});

run('notes are append-only, validated, idempotent and returned by the list', async () => {
  const leadId = await makeLead();
  const { cycle } = await svc.create({ leadId, body: cycleBody(), req: reqFor('counselor', people.counselor) });
  const noteKey = key('note');
  const added = await svc.mutate({ leadId, cycleId: cycle._id, action: 'note', payload: { text: '  Student prefers Fall.  ' }, req: reqFor('counselor', people.counselor, noteKey) });
  assert.equal(added.cycle.notes.length, 1);
  assert.equal(added.cycle.notes[0].text, 'Student prefers Fall.', 'trimmed');
  const replay = await svc.mutate({ leadId, cycleId: cycle._id, action: 'note', payload: { text: '  Student prefers Fall.  ' }, req: reqFor('counselor', people.counselor, noteKey) });
  assert.equal(replay.cycle.notes.length, 1, 'a replayed key does not add a second note');
  await rejectsWith(svc.mutate({ leadId, cycleId: cycle._id, action: 'note', payload: { text: '   ' }, req: reqFor('counselor', people.counselor) }), { status: 422 });
  await rejectsWith(svc.mutate({ leadId, cycleId: cycle._id, action: 'note', payload: { text: 'x'.repeat(1001) }, req: reqFor('counselor', people.counselor) }), { status: 422 });
  await svc.mutate({ leadId, cycleId: cycle._id, action: 'note', payload: { text: 'Second note' }, req: reqFor('counselor', people.counselor) });
  const listing = await svc.list({ leadId, req: reqFor('agent', people.agent) });
  assert.deepEqual(listing.cycles[0].notes.map(n => n.text), ['Student prefers Fall.', 'Second note']);
  await rejectsWith(svc.mutate({ leadId, cycleId: cycle._id, action: 'note', payload: { text: 'agent note' }, req: reqFor('agent', people.agent) }), { status: 403, code: 'ROLE_NOT_PERMITTED' });
});

run('update: label always, target only while Open/OnHold with no applications', async () => {
  const leadId = await makeLead();
  const { cycle } = await svc.create({ leadId, body: cycleBody('Fall', 2027), req: reqFor('counselor', people.counselor) });
  const labelled = await svc.mutate({ leadId, cycleId: cycle._id, action: 'update', payload: { label: '  Main plan ' }, req: reqFor('counselor', people.counselor) });
  assert.equal(labelled.cycle.label, 'Main plan');
  const moved = await svc.mutate({ leadId, cycleId: cycle._id, action: 'update', payload: { target: { term: 'Spring', year: 2028 } }, req: reqFor('counselor', people.counselor) });
  assert.deepEqual({ term: moved.cycle.target.term, year: moved.cycle.target.year }, { term: 'Spring', year: 2028 });
  await svc.create({ leadId, body: cycleBody('Fall', 2029), req: reqFor('counselor', people.counselor) });
  await rejectsWith(svc.mutate({ leadId, cycleId: cycle._id, action: 'update', payload: { target: { term: 'fall', year: 2029 } }, req: reqFor('counselor', people.counselor) }),
    { status: 409, code: 'CYCLE_EXISTS' });
  await rejectsWith(svc.mutate({ leadId, cycleId: cycle._id, action: 'update', payload: {}, req: reqFor('counselor', people.counselor) }), { status: 400 });
  await models.Application.collection.insertOne({ _id: oid(), lead: leadId, cycle: cycle._id, status: 'Draft', createdAt: new Date(), updatedAt: new Date() });
  await rejectsWith(svc.mutate({ leadId, cycleId: cycle._id, action: 'update', payload: { target: { term: 'Winter', year: 2030 } }, req: reqFor('counselor', people.counselor) }), { status: 409 });
  const stillLabel = await svc.mutate({ leadId, cycleId: cycle._id, action: 'update', payload: { label: 'Renamed after apps' }, req: reqFor('counselor', people.counselor) });
  assert.equal(stillLabel.cycle.label, 'Renamed after apps', 'label stays editable once applications exist');
});

run('lifecycle: hold, resume, complete, close (reason required), reopen is Supervisor-only', async () => {
  const leadId = await makeLead();
  const counselor = () => reqFor('counselor', people.counselor);
  const { cycle } = await svc.create({ leadId, body: cycleBody(), req: counselor() });
  const step = (action, payload, req = counselor()) => svc.mutate({ leadId, cycleId: cycle._id, action, payload, req });
  assert.equal((await step('hold')).cycle.status, 'OnHold');
  await rejectsWith(step('complete'), { status: 409 });
  assert.equal((await step('resume')).cycle.status, 'Open');
  await rejectsWith(step('close', { reason: '' }), { status: 422 });
  assert.equal((await step('complete')).cycle.status, 'Completed');
  await rejectsWith(step('reopen'), { status: 403 });
  assert.equal((await step('reopen', {}, reqFor('supervisor', people.supervisor))).cycle.status, 'Open');
  const closed = await step('close', { reason: 'Student withdrew interest' });
  assert.equal(closed.cycle.status, 'Closed');
  assert.equal(closed.cycle.closureReason, 'Student withdrew interest');
});

run('cycle deferral: needs a deferral successor that continues it; completed cycle never writes the student stage', async () => {
  const leadId = await makeLead();
  const counselor = () => reqFor('counselor', people.counselor);
  const a = (await svc.create({ leadId, body: cycleBody('Fall', 2027), req: counselor() })).cycle;
  await rejectsWith(svc.create({ leadId, body: cycleBody('Spring', 2028, { kind: 'deferral' }), req: counselor() }), { status: 422 });
  const b = (await svc.create({ leadId, body: cycleBody('Spring', 2028, { kind: 'deferral', predecessor: String(a._id) }), req: counselor() })).cycle;
  await rejectsWith(svc.mutate({ leadId, cycleId: a._id, action: 'defer', payload: {}, req: counselor() }), { status: 422 });
  await rejectsWith(svc.mutate({ leadId, cycleId: a._id, action: 'defer', payload: { successorCycleId: String(oid()) }, req: counselor() }), { status: 409, code: 'INVALID_SUCCESSOR_CYCLE' });
  const stageBefore = (await leadRow(leadId)).lifecycleStage;
  const deferred = await svc.mutate({ leadId, cycleId: a._id, action: 'defer', payload: { successorCycleId: String(b._id) }, req: counselor() });
  assert.equal(deferred.cycle.status, 'Deferred');
  assert.equal(String(deferred.cycle.successorCycle), String(b._id));
  assert.equal((await leadRow(leadId)).lifecycleStage, stageBefore, 'cycle deferral never writes the student lifecycle stage');
});

run('closing a cycle with an active application is refused', async () => {
  const leadId = await makeLead();
  const { cycle } = await svc.create({ leadId, body: cycleBody(), req: reqFor('counselor', people.counselor) });
  await models.Application.collection.insertOne({ _id: oid(), lead: leadId, cycle: cycle._id, status: 'Submitted', createdAt: new Date(), updatedAt: new Date() });
  await rejectsWith(svc.mutate({ leadId, cycleId: cycle._id, action: 'close', payload: { reason: 'No longer needed' }, req: reqFor('counselor', people.counselor) }),
    { status: 409, code: 'CYCLE_HAS_ACTIVE_APPLICATIONS' });
});

run('recovery: compensatePromotion restores the lease only while no cycle exists', async () => {
  const lease = new Date(Date.now() + 3600e3);
  const leadId = await makeLead({ counselorClaimExpiresAt: lease });
  const cycleId = oid();
  const [snapshot] = await access.snapshot({ _id: leadId });
  const plan = await svc._ownershipPlan(snapshot, reqFor('counselor', people.counselor), cycleId);
  assert.equal(plan.needed, true);
  await svc._applyPromotion(plan, leadId, cycleId, people.counselor);
  let lead = await leadRow(leadId);
  assert.equal(lead.counselorClaimExpiresAt, null);
  assert.equal(String(lead.ownershipPromotedByCycle), String(cycleId));
  // Crash between the two writes: no cycle exists, so recovery must undo the promotion.
  const op = { effects: { promotion: plan }, entity: cycleId, lead: leadId };
  assert.equal(await svc.compensatePromotion(op), true);
  lead = await leadRow(leadId);
  assert.equal(new Date(lead.counselorClaimExpiresAt).getTime(), lease.getTime(), 'original lease restored exactly');
  assert.equal(lead.ownershipPromotedByCycle, null);
  // Promote again, but this time the cycle did commit: a valid promotion is never undone.
  await svc._applyPromotion(plan, leadId, cycleId, people.counselor);
  await models.StudyCycle.collection.insertOne({ _id: cycleId, lead: leadId, target: { term: 'Fall', year: 2027 }, kind: 'initial', status: 'Open', createdBy: people.counselor, notes: [], createdAt: new Date(), updatedAt: new Date() });
  assert.equal(await svc.compensatePromotion(op), false);
  lead = await leadRow(leadId);
  assert.equal(lead.counselorClaimExpiresAt, null, 'promotion kept because the cycle exists');
});

run('promotion is a compare-and-set: a lease that expired or changed cannot be promoted', async () => {
  const leadId = await makeLead();
  const cycleId = oid();
  const [snapshot] = await access.snapshot({ _id: leadId });
  const plan = await svc._ownershipPlan(snapshot, reqFor('counselor', people.counselor), cycleId);
  await models.Lead.collection.updateOne({ _id: leadId }, { $set: { counselorClaimExpiresAt: new Date(Date.now() - 1000) } });
  await rejectsWith(svc._applyPromotion(plan, leadId, cycleId, people.counselor), { status: 409, code: 'HANDOFF_REQUIRED' });
  assert.equal((await leadRow(leadId)).ownershipPromotedByCycle ?? null, null);
});

/* ── Applications inside cycles ────────────────────────────────────────────────────────────────────────── */

const appSvc = () => require('../src/services/application.service');
const makeUniversity = async (name = 'Test University') => {
  const _id = oid();
  await mongoose.connection.collection('universities').insertOne({ _id, institutionName: `${name} ${_id}`, isActive: true, createdAt: new Date(), updatedAt: new Date() });
  return _id;
};
const makeShortlist = async (leadId, universityId) => {
  const existing = await mongoose.connection.collection('shortlists').findOne({ lead: leadId, university: universityId });
  if (existing) return existing._id; // one shortlist entry per student and university
  const _id = oid();
  await mongoose.connection.collection('shortlists').insertOne({ _id, lead: leadId, university: universityId, status: 'Confirmed', createdAt: new Date(), updatedAt: new Date() });
  return _id;
};
// A durable-owner student with one open Fall 2027 cycle, plus a helper to start applications as a Supervisor.
const appScenario = async () => {
  const leadId = await makeLead({ counselorClaimExpiresAt: null });
  const sup = () => reqFor('supervisor', people.supervisor);
  const cycle = (await svc.create({ leadId, body: cycleBody('Fall', 2027), req: sup() })).cycle;
  const university = await makeUniversity();
  const start = async (over = {}, req = sup()) => appSvc().create({ leadId, shortlistId: await makeShortlist(leadId, over.university || university), req,
    body: { cycleId: String(cycle._id), programme: 'MSc Computer Science', campus: 'Main Campus', intake: { term: 'Fall', year: 2027 }, ...over.body } });
  return { leadId, cycle, university, sup, start };
};
const appRow = id => models.Application.collection.findOne({ _id: new mongoose.Types.ObjectId(String(id)) });

run('application create: identity required, v2 active key, duplicate rule, other programme allowed', async () => {
  const { leadId, university, cycle, sup, start } = await appScenario();
  await rejectsWith(appSvc().create({ leadId, shortlistId: await makeShortlist(leadId, university), body: {}, req: sup() }), { status: 422, code: 'CYCLE_REQUIRED' });
  const first = await start();
  const row = await appRow(first.application._id);
  assert.equal(String(row.cycle), String(cycle._id));
  assert.match(row.activeKey, /^v2\|/, 'identity-scoped key');
  assert.equal(row.programme.normalized, 'msc computer science');
  await rejectsWith(start({ body: { programme: '  msc   COMPUTER science ' } }), { status: 409, code: 'APPLICATION_EXISTS' });
  const other = await start({ body: { programme: 'MBA' } });
  assert.notEqual(other.application._id, first.application._id, 'a different programme at the same university is allowed');
});

run('application create: Agents blocked; intake must match the cycle unless a reason overrides it', async () => {
  const { leadId, university, start } = await appScenario();
  await rejectsWith(appSvc().create({ leadId, shortlistId: await makeShortlist(leadId, university), body: {}, req: reqFor('agent', people.agent) }),
    { status: 403, code: 'ROLE_NOT_PERMITTED' });
  await rejectsWith(start({ body: { intake: { term: 'Spring', year: 2028 } } }), { status: 422, code: 'INTAKE_CYCLE_MISMATCH' });
  await rejectsWith(start({ body: { intake: { term: 'Spring', year: 2028 }, intakeOverride: { reason: 'no' } } }), { status: 422, code: 'INTAKE_CYCLE_MISMATCH' });
  const overridden = await start({ university: await makeUniversity('Other University'), body: { intake: { term: 'Spring', year: 2028 }, intakeOverride: { reason: 'University only offers Spring' } } });
  const row = await appRow(overridden.application._id);
  assert.equal(row.intakeOverride.reason, 'University only offers Spring');
  assert.ok(row.intakeOverride.by && row.intakeOverride.at, 'override actor and time recorded');
});

run('legacy application: untouched, surfaced as a warning, identity recorded once and never overwritten', async () => {
  const { leadId, university, cycle, sup, start } = await appScenario();
  const legacyId = oid();
  const legacyKey = `${leadId}:${university}`;
  await models.Application.collection.insertOne({ _id: legacyId, lead: leadId, university, owner: people.supervisor, status: 'Draft', activeKey: legacyKey, createdAt: new Date(), updatedAt: new Date() });
  const created = await start();
  assert.equal(created.warning?.code, 'LEGACY_APPLICATION_UNRECORDED');
  assert.equal(created.warning.applicationId, String(legacyId));
  let legacy = await models.Application.collection.findOne({ _id: legacyId });
  assert.equal(legacy.activeKey, legacyKey, 'legacy active key preserved byte-for-byte');
  assert.equal(legacy.cycle ?? null, null, 'nothing is back-filled');
  const identityBody = { cycleId: String(cycle._id), programme: 'MSc Data Science', campus: 'City Campus', intake: { term: 'Fall', year: 2027 } };
  const recorded = await appSvc().recordIdentity({ applicationId: legacyId, body: identityBody, req: sup() });
  assert.equal(String(recorded.application.cycle?._id || recorded.application.cycle), String(cycle._id));
  legacy = await models.Application.collection.findOne({ _id: legacyId });
  assert.match(legacy.activeKey, /^v2\|/);
  await rejectsWith(appSvc().recordIdentity({ applicationId: legacyId, body: { ...identityBody, programme: 'Something else' }, req: sup() }), { status: 409, code: 'IDENTITY_ALREADY_RECORDED' });
});

run('application deferral: predecessor Deferred, linked successor created once, replay-safe, guarded', async () => {
  const { leadId, cycle, sup, start } = await appScenario();
  const pred = await start();
  const predId = new mongoose.Types.ObjectId(pred.application._id);
  const deferralCycle = (await svc.create({ leadId, body: cycleBody('Spring', 2028, { kind: 'deferral', predecessor: String(cycle._id) }), req: sup() })).cycle;
  // Draft is not deferrable.
  await rejectsWith(appSvc().defer({ applicationId: predId, payload: { successorCycleId: String(deferralCycle._id) }, req: sup() }), { status: 409, code: 'NOT_DEFERRABLE' });
  await models.Application.collection.updateOne({ _id: predId }, { $set: { status: 'Submitted', submittedAt: new Date() } });
  await rejectsWith(appSvc().defer({ applicationId: predId, payload: { successorCycleId: String(cycle._id) }, req: sup() }), { status: 409, code: 'INVALID_SUCCESSOR_CYCLE' });
  const deferKey = key('defer');
  const body = { successorCycleId: String(deferralCycle._id), reason: 'University moved intake' };
  const done = await appSvc().defer({ applicationId: predId, payload: body, req: reqFor('supervisor', people.supervisor, deferKey) });
  assert.equal(done.propagation.status, 'complete');
  const predecessor = await models.Application.collection.findOne({ _id: predId });
  assert.equal(predecessor.status, 'Deferred');
  const successor = await models.Application.collection.findOne({ _id: predecessor.successor });
  assert.ok(successor, 'successor created by the delivery step');
  assert.equal(String(successor.deferredFrom), String(predId));
  assert.equal(String(successor.cycle), String(deferralCycle._id));
  assert.equal(successor.status, 'Submitted', 'the successor carries the same status');
  assert.deepEqual({ term: successor.intake.term, year: successor.intake.year }, { term: 'Spring', year: 2028 });
  assert.equal(successor.programme.normalized, predecessor.programme.normalized);
  const replay = await appSvc().defer({ applicationId: predId, payload: body, req: reqFor('supervisor', people.supervisor, deferKey) });
  assert.equal(replay.propagation.status, 'complete');
  assert.equal(await models.Application.countDocuments({ lead: leadId, deferredFrom: predId }), 1, 'a replay never creates a second successor');
  // Deferred is not an active status, so the cycle can now be deferred in turn.
  const cycleDeferred = await svc.mutate({ leadId, cycleId: cycle._id, action: 'defer', payload: { successorCycleId: String(deferralCycle._id) }, req: sup() });
  assert.equal(cycleDeferred.cycle.status, 'Deferred');
});

run('application deferral requires a recorded identity', async () => {
  const { leadId, cycle, university, sup } = await appScenario();
  const legacyId = oid();
  await models.Application.collection.insertOne({ _id: legacyId, lead: leadId, university, owner: people.supervisor, status: 'Submitted', activeKey: `${leadId}:${university}`, createdAt: new Date(), updatedAt: new Date() });
  const deferralCycle = (await svc.create({ leadId, body: cycleBody('Spring', 2028, { kind: 'deferral', predecessor: String(cycle._id) }), req: sup() })).cycle;
  await rejectsWith(appSvc().defer({ applicationId: legacyId, payload: { successorCycleId: String(deferralCycle._id) }, req: sup() }), { status: 409, code: 'IDENTITY_REQUIRED' });
});

run('flag off: application creation keeps the legacy rules and ignores cycles', async () => {
  config.studyCycles.enabled = false;
  try {
    const leadId = await makeLead({ counselorClaimExpiresAt: null });
    const university = await makeUniversity('Legacy University');
    const sup = () => reqFor('supervisor', people.supervisor);
    const created = await appSvc().create({ leadId, shortlistId: await makeShortlist(leadId, university), body: {}, req: sup() });
    const row = await appRow(created.application._id);
    assert.equal(row.activeKey, `${leadId}:${university}`, 'legacy lead:university key');
    assert.equal(row.cycle ?? null, null);
    await rejectsWith(appSvc().create({ leadId, shortlistId: await makeShortlist(leadId, university), body: {}, req: sup() }), { status: 409 });
    await rejectsWith(appSvc().create({ leadId, shortlistId: await makeShortlist(leadId, await makeUniversity('Other')), body: { cycleId: String(oid()) }, req: sup() }), { status: 404, code: 'FEATURE_DISABLED' });
    await rejectsWith(appSvc().defer({ applicationId: new mongoose.Types.ObjectId(String(created.application._id)), payload: {}, req: sup() }), { status: 404, code: 'FEATURE_DISABLED' });
  } finally { config.studyCycles.enabled = true; }
});

/* ── Handoff prerequisite and the recovery worker ──────────────────────────────────────────────────────── */

run('handoff prerequisite: an expired lease becomes durable; a live lease is refused (conversion deferred); a durable one is a no-op', async () => {
  const roleId = oid();
  await mongoose.connection.collection('roles').insertOne({ _id: roleId, name: `COUNSELOR-${roleId}`, code: 'counselor', isActive: true, createdAt: new Date(), updatedAt: new Date() }).catch(() => {});
  const role = await mongoose.connection.collection('roles').findOne({ code: 'counselor' });
  await mongoose.connection.collection('users').insertOne({ _id: people.counselor, firstName: 'Cora', lastName: 'Counselor', email: `cora-${people.counselor}@example.test`, status: 'active', role: role._id, createdAt: new Date(), updatedAt: new Date() });
  const handoff = require('../src/services/counselorHandoff.service');
  const leased = await makeLead(); // live lease held by people.counselor
  assert.ok((await leadRow(leased)).counselorClaimExpiresAt);
  await assert.rejects(handoff.handoff(leased, people.counselor, reqFor('supervisor', people.supervisor)),
    err => err.statusCode === 409, 'a live lease is not converted by a handoff (deferred to the transfer-hardening package)');
  const stillLeased = await leadRow(leased);
  assert.ok(stillLeased.counselorClaimExpiresAt, 'the live lease is untouched');
  assert.equal(String(stillLeased.counselorAssignedAt), String((await leadRow(leased)).counselorAssignedAt));
  const expired = await makeLead({ counselorClaimExpiresAt: new Date(Date.now() - 1000) });
  await handoff.handoff(expired, people.counselor, reqFor('supervisor', people.supervisor));
  const converted = await leadRow(expired);
  assert.equal(converted.counselorClaimExpiresAt, null, 'an expired lease is converted to a durable assignment');
  assert.equal(String(converted.counselorAssigned), String(people.counselor));
  const other = await makeLead(); // live lease held by someone else: assigning a different counselor stays blocked
  await assert.rejects(handoff.handoff(other, people.otherCounselor, reqFor('supervisor', people.supervisor)), err => err.statusCode === 409 || err.statusCode === 422);
  const durable = await makeLead({ counselorClaimExpiresAt: null });
  const before = await leadRow(durable);
  await handoff.handoff(durable, people.counselor, reqFor('supervisor', people.supervisor));
  const after = await leadRow(durable);
  assert.equal(String(after.counselorAssignedAt), String(before.counselorAssignedAt), 'an already-durable assignment is left untouched');
});

run('recovery worker: an abandoned StudyCycle receipt reverts a dangling promotion and settles as abandoned', async () => {
  const operations = require('../src/services/workflowOperation.service');
  const lease = new Date(Date.now() + 3600e3);
  const leadId = await makeLead({ counselorClaimExpiresAt: lease });
  const cycleId = oid();
  const [snapshot] = await access.snapshot({ _id: leadId });
  const plan = await svc._ownershipPlan(snapshot, reqFor('counselor', people.counselor), cycleId);
  await svc._applyPromotion(plan, leadId, cycleId, people.counselor); // promotion written, cycle never saved
  assert.equal((await leadRow(leadId)).counselorClaimExpiresAt, null);
  const receipt = await models.Operation.create({ actor: people.counselor, scope: `studycycle:create:${leadId}`, key: key('crash'), hash: 'h'.repeat(64),
    model: 'StudyCycle', entity: cycleId, lead: leadId, action: 'created', state: 'committing', lease: new Date(0), effects: { promotion: plan } });
  await operations.reconcileOne(receipt._id);
  const lead = await leadRow(leadId);
  assert.equal(new Date(lead.counselorClaimExpiresAt).getTime(), lease.getTime(), 'the original lease is back');
  assert.equal(lead.ownershipPromotedByCycle, null);
  assert.equal((await models.Operation.findById(receipt._id).lean()).state, 'abandoned');
  assert.equal(await models.StudyCycle.countDocuments({ lead: leadId }), 0);
});

run('recovery worker: a committed cycle whose delivery was lost is completed (activity written once)', async () => {
  const operations = require('../src/services/workflowOperation.service');
  const leadId = await makeLead({ counselorClaimExpiresAt: null });
  const cycleId = oid();
  const op = await models.Operation.create({ actor: people.supervisor, scope: `studycycle:create:${leadId}`, key: key('commit'), hash: 'c'.repeat(64),
    model: 'StudyCycle', entity: cycleId, lead: leadId, action: 'created', state: 'committed', lease: new Date(0), effects: { action: 'created', to: 'Open' } });
  await models.StudyCycle.collection.insertOne({ _id: cycleId, lead: leadId, target: { term: 'Fall', year: 2027 }, kind: 'initial', status: 'Open', createdBy: people.supervisor,
    notes: [], lastMutation: op._id, openKey: `${leadId}:fall:2027`, createdAt: new Date(), updatedAt: new Date() });
  await operations.reconcileOne(op._id);
  await operations.reconcileOne(op._id); // a second pass is a no-op
  assert.equal((await models.Operation.findById(op._id).lean()).state, 'complete');
  assert.equal(await models.Activity.countDocuments({ _id: op._id, type: 'STUDY_CYCLE_CHANGED' }), 1);
});
