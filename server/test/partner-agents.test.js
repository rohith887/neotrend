'use strict';
/* Manage Agents (external partner agents): rules, authorization and service behaviour.

   Safety: service tests use MongoMemoryServer only (127.0.0.1). MONGODB_URI is set for this process
   BEFORE the app config loads and the run refuses to continue if it is anything else. No real
   database, user, role or lead is touched, and nothing here sends email or calls an external service.

   Run:  node --test test/partner-agents.test.js  */

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const rules = require('../src/services/partnerAgent.rules');
const day = 864e5;
const iso = (offsetDays) => new Date(Date.now() + offsetDays * day).toISOString();

/* ── Commission and agreement rules (no database) ─────────────────── */
const pct = (over = {}) => ({ type: 'percentage', rate: 10, effectiveFrom: iso(-30), ...over });
const throwsStatus = (fn, status = 422) => assert.throws(fn, (err) => err.statusCode === status || err.status === status);

test('commission: percentage must be 0-100, flat must be >= 0, type is required', () => {
  assert.equal(rules.normalizeRule(pct({ rate: 0 })).rate, 0);
  assert.equal(rules.normalizeRule(pct({ rate: 100 })).rate, 100);
  throwsStatus(() => rules.normalizeRule(pct({ rate: 100.5 })));
  throwsStatus(() => rules.normalizeRule(pct({ rate: -1 })));
  throwsStatus(() => rules.normalizeRule(pct({ rate: 'abc' })));
  throwsStatus(() => rules.normalizeRule({ effectiveFrom: iso(0) }));
  assert.equal(rules.normalizeRule({ type: 'flat', flatAmount: 5000, effectiveFrom: iso(0) }).flatAmount, 5000);
  throwsStatus(() => rules.normalizeRule({ type: 'flat', flatAmount: -5, effectiveFrom: iso(0) }));
});

test('commission: effective dates are validated', () => {
  throwsStatus(() => rules.normalizeRule(pct({ effectiveFrom: 'not-a-date' })));
  throwsStatus(() => rules.normalizeRule(pct({ effectiveFrom: iso(10), effectiveTo: iso(5) })));
  assert.equal(rules.normalizeRule(pct({ effectiveTo: '' })).effectiveTo, null);
});

test('commission slabs: ordered, non-overlapping, only the last may be open ended', () => {
  const slab = (slabs) => rules.normalizeRule({ type: 'slab', slabBasis: 'students-enrolled', slabs, effectiveFrom: iso(0) });
  const ok = slab([{ from: 11, to: 20, rate: 12 }, { from: 1, to: 10, rate: 10 }, { from: 21, to: null, rate: 15 }]);
  assert.deepEqual(ok.slabs.map((s) => s.from), [1, 11, 21], 'slabs are stored in order');
  throwsStatus(() => slab([]));
  throwsStatus(() => slab([{ from: 1, to: 10, rate: 10 }, { from: 5, to: 20, rate: 12 }]));
  throwsStatus(() => slab([{ from: 1, to: null, rate: 10 }, { from: 5, to: 20, rate: 12 }]));
  throwsStatus(() => slab([{ from: 10, to: 5, rate: 10 }]));
  throwsStatus(() => slab([{ from: 1, to: 10, rate: 101 }]));
  throwsStatus(() => rules.normalizeRule({ type: 'slab', slabs: [{ from: 1, to: 2, rate: 5 }], effectiveFrom: iso(0) }), 422);
});

test('commission set: university rules need an active association; overlapping active rules are refused', () => {
  const u1 = '64b000000000000000000001'; const u2 = '64b000000000000000000002';
  assert.equal(rules.normalizeRuleSet([pct({ university: u1 })], [u1]).length, 1);
  throwsStatus(() => rules.normalizeRuleSet([pct({ university: u2 })], [u1]));
  throwsStatus(() => rules.normalizeRuleSet([pct(), pct({ rate: 12 })], []));
  // Same scope but separate dates, a different university, or an inactive rule are all fine.
  rules.normalizeRuleSet([pct({ effectiveTo: iso(-10) }), pct({ effectiveFrom: iso(-5), rate: 12 })], []);
  rules.normalizeRuleSet([pct(), pct({ university: u1, rate: 15 })], [u1]);
  rules.normalizeRuleSet([pct(), pct({ rate: 12, isActive: false })], []);
});

test('commission summary reads the current rule(s) and never invents a rate', () => {
  const n = (rule) => rules.normalizeRule(rule);
  assert.equal(rules.summarizeCommission([]).label, 'Not set');
  assert.equal(rules.summarizeCommission([n(pct({ effectiveFrom: iso(5) }))]).label, 'No current rule');
  assert.equal(rules.summarizeCommission([n(pct())]).label, '10%');
  const general = n(pct()); const uni = n(pct({ university: 'u1', rate: 14 }));
  assert.equal(rules.summarizeCommission([general, uni]).label, '10% + 1 university');
  assert.equal(rules.summarizeCommission([n({ type: 'flat', flatAmount: 7000, effectiveFrom: iso(-1) })]).label, 'INR 7000');
});

test('agreements: title required, end after start, expired when past its end date', () => {
  throwsStatus(() => rules.normalizeAgreement({ title: '  ' }));
  throwsStatus(() => rules.normalizeAgreement({ title: 'A', startDate: iso(10), endDate: iso(1) }));
  throwsStatus(() => rules.normalizeAgreement({ title: 'A', signedDate: 'nope' }));
  const a = rules.normalizeAgreement({ title: 'MoU', status: 'active', endDate: iso(-1) });
  assert.equal(rules.effectiveAgreementStatus(a), 'expired');
  assert.equal(rules.effectiveAgreementStatus({ ...a, endDate: iso(30) }), 'active');
  assert.equal(rules.effectiveAgreementStatus({ ...a, status: 'terminated' }), 'terminated');
  assert.equal(rules.normalizeAgreement({ title: 'x', type: 'bogus', status: 'bogus' }).status, 'draft');
});

/* ── Authorization on the real router ─────────────────────────────── */
test('every partner-agent route sits behind protect + SUPERVISOR + user:manage', () => {
  const router = require('../src/routes/partnerAgent.routes');
  const { protect } = require('../src/middleware/auth');
  const stack = router.stack;
  assert.equal(stack[0].handle, protect, 'authentication runs first');
  assert.ok(stack[1].handle.toString().includes('roles'), 'a role gate follows');
  assert.ok(stack[2].handle.toString().includes('perms'), 'a permission gate follows');
  assert.ok(stack.slice(3).every((layer) => layer.route), 'only routes follow the gates, so none can be reached around them');
  assert.ok(stack.slice(3).length >= 14);
});

test('role and permission gates reject agents, counselors and supervisors without user:manage', () => {
  const { allowRoles, allowPermissions } = require('../src/middleware/rbac');
  const run = (mw, role) => { let out; mw({ role }, {}, (err) => { out = err; }); return out; };
  const gate = allowRoles('SUPERVISOR');
  assert.equal(run(gate, { name: 'AGENT' })?.statusCode, 403);
  assert.equal(run(gate, { name: 'COUNSELOR' })?.statusCode, 403);
  assert.equal(run(gate, undefined)?.statusCode, 401);
  assert.equal(run(gate, { name: 'SUPERVISOR' }), undefined);
  const perm = allowPermissions('user:manage');
  assert.equal(run(perm, { name: 'SUPERVISOR', permissions: ['user:read'] })?.statusCode, 403);
  assert.equal(run(perm, { name: 'SUPERVISOR', permissions: ['user:manage'] }), undefined);
});

/* ── Service behaviour on a disposable in-memory database ─────────── */
let mem; let mongoose; let svc; let PartnerAgent; let PartnerConsultancy; let University; let User; let Country; let files; let importSvc; let Import; let ImportRow;
const ExcelJS = require('exceljs');
const actor = () => ({ _id: new mongoose.Types.ObjectId(), firstName: 'Sam', lastName: 'Supervisor', email: 'sup@example.test' });
const newAgent = (over = {}, who = actor()) => svc.create({ name: 'Priya Partner', email: `p${crypto.randomBytes(4).toString('hex')}@example.test`, phone: '9876543210', ...over }, who);
const makeUniversity = async (name) => University.create({ institutionName: name, country: (await Country.create({ name: `C-${name}`, code: name.slice(0, 2).toUpperCase() }))._id });
const tag = () => crypto.randomBytes(3).toString('hex');
const pdfFile = (name = 'pan.pdf', extra = '') => ({ originalname: name, buffer: Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj ${extra}\n%%EOF`) });
const bucketFiles = async () => mongoose.connection.db.collection('partnerAgentDocuments.files').countDocuments();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const untilDone = async (id, ms = 20000) => {
  const end = Date.now() + ms;
  for (;;) { const job = await importSvc.get(id); if (['completed', 'failed', 'interrupted'].includes(job.status)) return job; if (Date.now() > end) throw new Error('import did not finish: ' + JSON.stringify(job.progress)); await wait(50); }
};

test.before(async () => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri('partner_agents_test');
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/partner_agents_test/);
  process.env.MONGODB_URI = uri; process.env.NODE_ENV = 'test';
  const config = require('../src/config');
  assert.equal(config.mongoUri, uri, 'config must use the disposable test database');
  mongoose = require('mongoose');
  await mongoose.connect(uri);
  PartnerAgent = require('../src/models/PartnerAgent'); PartnerConsultancy = require('../src/models/PartnerConsultancy'); University = require('../src/models/University');
  User = require('../src/models/User'); Country = require('../src/models/Country'); Import = require('../src/models/PartnerAgentImport'); ImportRow = Import.ImportRow;
  svc = require('../src/services/partnerAgent.service'); files = require('../src/services/partnerAgentFiles.service'); importSvc = require('../src/services/partnerAgentImport.service');
  await Promise.all([PartnerAgent.init(), PartnerConsultancy.init(), Import.init(), ImportRow.init()]);
});
test.after(async () => {
  try { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); } catch { /* ignore */ }
  if (mem) await mem.stop();
});

test('create: unique sequential agent code, normalised email, audit history, no User and no login created', async () => {
  const before = await User.countDocuments();
  const a = await newAgent({ email: '  Mixed.Case@Example.TEST ' });
  const b = await newAgent();
  assert.match(a.agentCode, /^AGT-\d{4}$/); assert.notEqual(a.agentCode, b.agentCode);
  assert.equal(a.email, 'mixed.case@example.test');
  assert.equal(a.loginRecord.loginId, undefined, 'no login ID is invented');
  assert.equal(a.access, undefined, 'there is no access / login state on a partner agent');
  assert.equal(a.history[0].action, 'created'); assert.equal(a.history[0].by.name, 'Sam Supervisor');
  assert.equal(await User.countDocuments(), before, 'no internal CRM user or role is created for a partner agent');
  await assert.rejects(() => newAgent({ email: 'MIXED.case@example.test' }), (e) => e.statusCode === 409);
});

test('no authentication functionality exists: no invitation, access or password code paths, and no secrets in any read', async () => {
  for (const name of ['issueInvite', 'updateAccess', 'enableAccess', 'resetPassword']) assert.equal(svc[name], undefined, name);
  const router = require('../src/routes/partnerAgent.routes');
  const paths = router.stack.filter((l) => l.route).map((l) => l.route.path);
  assert.ok(!paths.some((p) => /access|invite|password|login(?!-record)/i.test(p)), 'no access / invite / password route');
  const a = await newAgent(); await svc.updateLoginRecord(a._id, { loginId: 'someone', username: 'Someone' }, actor());
  const text = JSON.stringify(await svc.get(a._id)) + JSON.stringify((await svc.list({ search: a.agentCode })).agents);
  assert.ok(!/"password"|inviteToken|Hash"|"token"|"secret"|"access"/i.test(text), 'no credential-like field is present');
  assert.ok(!Object.keys(PartnerAgent.schema.paths).some((p) => /password|token|secret|hash|invite/i.test(p)), 'the schema has no credential field');
});

test('list: search by name, id, email and phone; status and consultancy filters; server-side pagination', async () => {
  const t = tag(); const created = [];
  for (let i = 0; i < 5; i += 1) created.push(await newAgent({ name: `Zed ${t} ${i}`, email: `zed${t}${i}@example.test`, phone: `90000${t.length}${i}${i}${i}${i}` }));
  assert.equal((await svc.list({ search: `Zed ${t}` })).total, 5);
  assert.equal((await svc.list({ search: created[2].agentCode })).agents[0]._id.toString(), String(created[2]._id));
  assert.equal((await svc.list({ search: `zed${t}3@` })).total, 1);
  assert.equal((await svc.list({ search: created[4].phone })).total, 1);
  await svc.setStatus(created[0]._id, 'inactive', actor());
  assert.equal((await svc.list({ search: `Zed ${t}`, status: 'inactive' })).total, 1);
  assert.equal((await svc.list({ search: `Zed ${t}`, status: 'active' })).total, 4);
  const page1 = await svc.list({ search: `Zed ${t}`, limit: 2, page: 1 }); const page3 = await svc.list({ search: `Zed ${t}`, limit: 2, page: 3 });
  assert.equal(page1.agents.length, 2); assert.equal(page1.pages, 3); assert.equal(page3.agents.length, 1);
  assert.equal((await svc.list({ search: 'a.*(' })).total, 0, 'regex characters in search are escaped');
  const idp = (await svc.listConsultancies()).find((c) => c.code === 'IDP');
  await svc.addConsultancy(created[1]._id, { consultancyId: idp._id }, actor());
  const byIdp = await svc.list({ search: `Zed ${t}`, consultancy: String(idp._id) });
  assert.equal(byIdp.total, 1); assert.deepEqual(byIdp.agents[0].consultancies.map((c) => c.code), ['IDP']);
});

test('profile update edits fields, blocks a duplicate email, records history', async () => {
  const a = await newAgent(); const b = await newAgent();
  const updated = await svc.updateProfile(a._id, { phone: '111222333', address: { city: 'Pune', country: 'India' }, companyName: 'Acme Edu' }, actor());
  assert.equal(updated.phone, '111222333'); assert.equal(updated.address.city, 'Pune'); assert.equal(updated.companyName, 'Acme Edu');
  assert.equal(updated.history[0].action, 'profile-updated');
  await assert.rejects(() => svc.updateProfile(a._id, { email: b.email }, actor()), (e) => e.statusCode === 409);
  await assert.rejects(() => svc.updateProfile('not-an-id', {}, actor()), (e) => e.statusCode === 404);
});

test('status is an administrative record state: it changes nothing else and is audited', async () => {
  const a = await newAgent(); await svc.updateLoginRecord(a._id, { loginId: `id${tag()}` }, actor());
  const off = await svc.setStatus(a._id, 'inactive', actor());
  assert.equal(off.status, 'inactive'); assert.equal(off.history[0].action, 'deactivated'); assert.equal(off.loginRecord.loginId, (await svc.get(a._id)).loginRecord.loginId, 'the login record is untouched by status');
  const on = await svc.setStatus(a._id, 'active', actor());
  assert.equal(on.status, 'active'); assert.equal(on.history[0].action, 'activated');
  assert.equal((await svc.setStatus(a._id, 'active', actor())).history.filter((h) => h.action === 'activated').length, 1, 'setting the same status again adds no history');
});

test('login record: username and login ID are informational, unique, clearable, audited', async () => {
  const a = await newAgent(); const b = await newAgent();
  const set = await svc.updateLoginRecord(a._id, { loginId: 'Shared.Login', username: 'priya.p' }, actor());
  assert.equal(set.loginRecord.loginId, 'shared.login'); assert.equal(set.loginRecord.username, 'priya.p'); assert.equal(set.history[0].action, 'login-record-updated');
  await assert.rejects(() => svc.updateLoginRecord(b._id, { loginId: 'SHARED.login' }, actor()), (e) => e.statusCode === 409);
  await assert.rejects(() => svc.updateLoginRecord(b._id, {}, actor()), (e) => e.statusCode === 422);
  assert.equal((await svc.updateLoginRecord(a._id, { loginId: '' }, actor())).loginRecord.loginId, undefined, 'the login ID can be cleared');
  await svc.updateLoginRecord(b._id, { loginId: 'shared.login' }, actor()); // free again
});

test('universities: associate, no duplicates, only active universities, direct marker, removal guarded by commission rules', async () => {
  const a = await newAgent();
  const uni = await makeUniversity('Alpha University'); const dead = await makeUniversity('Dead University'); await University.updateOne({ _id: dead._id }, { isActive: false });
  const withUni = await svc.addUniversity(a._id, { universityId: uni._id, isDirect: true }, actor());
  assert.equal(withUni.universities[0].university.institutionName, 'Alpha University'); assert.equal(withUni.universities[0].isDirect, true);
  await assert.rejects(() => svc.addUniversity(a._id, { universityId: uni._id }, actor()), (e) => e.statusCode === 409);
  await assert.rejects(() => svc.addUniversity(a._id, { universityId: dead._id }, actor()), (e) => e.statusCode === 422);
  await assert.rejects(() => svc.addUniversity(a._id, { universityId: new mongoose.Types.ObjectId() }, actor()), (e) => e.statusCode === 404);
  const linkId = withUni.universities[0]._id;
  assert.equal((await svc.updateUniversity(a._id, linkId, { isDirect: false }, actor())).universities[0].isDirect, false);
  await svc.setCommission(a._id, { commissionRules: [{ type: 'percentage', rate: 12, university: uni._id, effectiveFrom: iso(-1) }] }, actor());
  await assert.rejects(() => svc.removeUniversity(a._id, linkId, actor()), (e) => e.statusCode === 409);
  await assert.rejects(() => svc.updateUniversity(a._id, linkId, { status: 'inactive' }, actor()), (e) => e.statusCode === 409);
  await svc.setCommission(a._id, { commissionRules: [] }, actor());
  assert.equal((await svc.removeUniversity(a._id, linkId, actor())).universities.length, 0);
});

test('consultancies: IDP and PTE are ordinary records, new ones need no code change, agents can have several', async () => {
  const first = await svc.listConsultancies(); const again = await svc.listConsultancies();
  assert.deepEqual(first.map((c) => c.code).sort(), ['IDP', 'PTE']); assert.equal(again.length, first.length, 'defaults are ensured once, not duplicated');
  assert.ok(!PartnerAgent.schema.path('consultancies').schema.path('consultancy').options.enum, 'consultancy is a reference, not a hardcoded enum');
  const t = tag(); const extra = await svc.createConsultancy({ name: `British Council ${t}`, description: 'x' });
  assert.match(extra.code, /^BRITISH-COUNCIL-/); assert.equal(extra.isActive, true);
  await assert.rejects(() => svc.createConsultancy({ name: `british council ${t}` }), (e) => e.statusCode === 409);
  await assert.rejects(() => svc.createConsultancy({ name: 'Other', code: 'idp' }), (e) => e.statusCode === 409);
  await assert.rejects(() => svc.createConsultancy({ name: ' ' }), (e) => e.statusCode === 422);

  const a = await newAgent(); const [idp, pte] = ['IDP', 'PTE'].map((c) => first.find((x) => x.code === c));
  await svc.addConsultancy(a._id, { consultancyId: idp._id, referenceNo: 'IDP-77' }, actor());
  await svc.addConsultancy(a._id, { consultancyId: pte._id }, actor());
  const three = await svc.addConsultancy(a._id, { consultancyId: extra._id, notes: 'regional' }, actor());
  assert.deepEqual(three.consultancies.map((c) => c.consultancy.code).sort(), ['IDP', extra.code, 'PTE'].sort());
  await assert.rejects(() => svc.addConsultancy(a._id, { consultancyId: idp._id }, actor()), (e) => e.statusCode === 409);
  await assert.rejects(() => svc.addConsultancy(a._id, { consultancyId: new mongoose.Types.ObjectId() }, actor()), (e) => e.statusCode === 404);
  const idpLink = three.consultancies.find((c) => c.consultancy.code === 'IDP');
  assert.equal(idpLink.referenceNo, 'IDP-77');
  const edited = await svc.updateConsultancyLink(a._id, idpLink._id, { referenceNo: 'IDP-78', status: 'inactive' }, actor());
  assert.equal(edited.consultancies.find((c) => c.consultancy.code === 'IDP').status, 'inactive');
  assert.equal((await svc.list({ search: a.agentCode })).agents[0].consultancies.length, 2, 'the list shows active associations only');
  // A deactivated consultancy keeps existing links but cannot be newly associated.
  await svc.updateConsultancy(extra._id, { isActive: false });
  const other = await newAgent();
  await assert.rejects(() => svc.addConsultancy(other._id, { consultancyId: extra._id }, actor()), (e) => e.statusCode === 422);
  assert.ok((await svc.get(a._id)).consultancies.some((c) => c.consultancy.code === extra.code), 'an existing association survives deactivation');
  assert.equal((await svc.removeConsultancyLink(a._id, idpLink._id, actor())).consultancies.length, 2);
  const counts = (await svc.listConsultancies()).find((c) => c.code === 'PTE'); assert.ok(counts.agentCount >= 1);
  assert.ok((await svc.get(a._id)).history.some((h) => h.action === 'consultancy-added'));
});

test('commission is reference information: stored, summarised, validated, never calculated or paid', async () => {
  const a = await newAgent();
  const uni = await makeUniversity('Beta University');
  await assert.rejects(() => svc.setCommission(a._id, { commissionRules: [{ type: 'percentage', rate: 5, university: uni._id, effectiveFrom: iso(-1) }] }, actor()), (e) => e.statusCode === 422);
  await svc.addUniversity(a._id, { universityId: uni._id }, actor());
  const saved = await svc.setCommission(a._id, {
    commissionTerms: { paymentTerms: 'Net 45 after enrolment', currency: 'inr' },
    commissionRules: [
      { type: 'percentage', rate: 8, effectiveFrom: iso(-10), conditions: 'Intake after Jan' },
      { type: 'slab', slabBasis: 'students-enrolled', slabs: [{ from: 1, to: 5, rate: 10 }, { from: 6, to: null, rate: 14 }], university: uni._id, effectiveFrom: iso(-10) },
    ],
  }, actor());
  assert.equal(saved.commissionTerms.paymentTerms, 'Net 45 after enrolment'); assert.equal(saved.commissionTerms.currency, 'INR');
  assert.equal(saved.commissionSummary.label, '8% + 1 university'); assert.ok(saved.commissionRules.every((r) => r.isCurrent));
  assert.equal(saved.history[0].action, 'commission-updated'); assert.match(saved.history[0].summary, /reference/);
  await assert.rejects(() => svc.setCommission(a._id, { commissionRules: [{ type: 'percentage', rate: 8, effectiveFrom: iso(-10) }, { type: 'percentage', rate: 9, effectiveFrom: iso(-5) }] }, actor()), (e) => e.statusCode === 422);
  assert.equal((await svc.get(a._id)).commissionRules.length, 2, 'a refused save leaves the stored rules unchanged');
  const exported = Object.keys(svc).concat(Object.keys(rules));
  assert.ok(!exported.some((n) => /calculat|payout|accrue|settle|invoice/i.test(n)), 'no commission calculation or payout function exists');
});

test('agreements: add, update, expire by date, remove, all audited', async () => {
  const a = await newAgent();
  const added = await svc.addAgreement(a._id, { title: 'Partnership MoU', type: 'partnership', status: 'active', startDate: iso(-100), endDate: iso(-1), referenceNo: 'MOU-1' }, actor());
  assert.equal(added.agreements[0].status, 'active'); assert.equal(added.agreements[0].effectiveStatus, 'expired');
  const id = added.agreements[0]._id;
  const renewed = await svc.updateAgreement(a._id, id, { endDate: iso(200) }, actor());
  assert.equal(renewed.agreements[0].effectiveStatus, 'active');
  await assert.rejects(() => svc.updateAgreement(a._id, id, { startDate: iso(10), endDate: iso(1) }, actor()), (e) => e.statusCode === 422);
  await assert.rejects(() => svc.addAgreement(a._id, { title: '' }, actor()), (e) => e.statusCode === 422);
  assert.equal((await svc.removeAgreement(a._id, id, actor())).agreements.length, 0);
  const actions = (await svc.get(a._id)).history.map((h) => h.action);
  for (const action of ['agreement-added', 'agreement-updated', 'agreement-removed']) assert.ok(actions.includes(action), action);
});

/* ── Documents: metadata, private files, optional links ─────────────── */
test('documents: IDP and PTE are not document categories; KYC / application / other, nothing mandatory', async () => {
  const a = await newAgent();
  assert.deepEqual((await svc.get(a._id)).documents, [], 'a new agent needs no documents');
  for (const category of ['idp', 'pte']) await assert.rejects(() => svc.addDocument(a._id, { category, title: 'x' }, null, actor()), (e) => e.statusCode === 422, category);
  for (const category of ['kyc', 'application', 'other']) await svc.addDocument(a._id, { category, title: `${category} record` }, null, actor());
  const full = await svc.get(a._id);
  assert.deepEqual(full.documentCounts, { kyc: 1, application: 1, other: 1 });
  assert.ok(full.documents.every((d) => d.status === 'pending' && d.hasFile === false && d.file === null));
  await assert.rejects(() => svc.addDocument(a._id, { category: 'kyc', title: ' ' }, null, actor()), (e) => e.statusCode === 422);
  await assert.rejects(() => svc.addDocument(a._id, { category: 'kyc', title: 'x', issuedDate: iso(5), expiryDate: iso(1) }, null, actor()), (e) => e.statusCode === 422);
});

test('documents: private upload, authenticated read, replace, remove; metadata, links and audit', async () => {
  const a = await newAgent(); const before = await bucketFiles();
  const withFile = await svc.addDocument(a._id, { category: 'kyc', title: 'PAN card', referenceNo: 'ABCDE1234F', status: 'received', issuedDate: iso(-30), expiryDate: iso(300), documentUrl: 'https://example.test/pan' }, pdfFile('../../pan card.pdf'), actor());
  const doc = withFile.documents[0];
  assert.equal(doc.hasFile, true); assert.equal(doc.file.contentType, 'application/pdf'); assert.ok(doc.file.size > 10);
  assert.equal(doc.file.filename, 'pan card.pdf', 'path parts are stripped from the stored name');
  assert.ok(!JSON.stringify(withFile).includes('fileId') && !JSON.stringify(withFile).includes('sha256'), 'storage internals are never returned');
  assert.equal(doc.documentUrl, 'https://example.test/pan', 'an external link can sit alongside the file');
  assert.equal(await bucketFiles(), before + 1);

  const opened = await svc.openDocumentFile(a._id, doc._id);
  const chunks = []; for await (const c of opened.stream) chunks.push(c);
  assert.ok(Buffer.concat(chunks).toString().startsWith('%PDF-1.4'), 'the stored bytes come back intact');
  await assert.rejects(() => svc.openDocumentFile(a._id, new mongoose.Types.ObjectId()), (e) => e.statusCode === 404);
  const noFile = await svc.addDocument(a._id, { category: 'other', title: 'Link only', documentUrl: 'https://example.test/x' }, null, actor());
  await assert.rejects(() => svc.openDocumentFile(a._id, noFile.documents.find((d) => d.title === 'Link only')._id), (e) => e.statusCode === 404);

  const replaced = await svc.updateDocument(a._id, doc._id, { status: 'verified' }, { originalname: 'new.png', buffer: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('rest')]) }, actor());
  const after = replaced.documents.find((d) => d._id.toString() === doc._id.toString());
  assert.equal(after.file.contentType, 'image/png'); assert.equal(after.status, 'verified');
  assert.equal(await bucketFiles(), before + 1, 'the old file was deleted when replaced');
  assert.match(replaced.history[0].summary, /file replaced/);

  assert.equal((await svc.removeDocument(a._id, doc._id, actor())).documents.length, 1);
  assert.equal(await bucketFiles(), before, 'removing a document deletes its stored file');
  const actions = (await svc.get(a._id)).history.map((h) => h.action);
  for (const action of ['document-added', 'document-updated', 'document-removed']) assert.ok(actions.includes(action), action);
});

test('documents: uploads are checked by content and size, never by name or claim', async () => {
  const a = await newAgent(); const before = await bucketFiles();
  const reject = (file, status) => assert.rejects(() => svc.addDocument(a._id, { category: 'kyc', title: 'x' }, file, actor()), (e) => e.statusCode === status);
  await reject({ originalname: 'evil.pdf', buffer: Buffer.from('<script>alert(1)</script>') }, 415);
  await reject({ originalname: 'tool.pdf', buffer: Buffer.from('MZ\x90\x00 executable') }, 415);
  await reject({ originalname: 'big.pdf', buffer: Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(files.MAX_FILE_BYTES)]) }, 413);
  await reject({ originalname: 'empty.pdf', buffer: Buffer.alloc(0) }, 400);
  assert.equal(await bucketFiles(), before, 'nothing is stored for a rejected upload');
  assert.equal((await svc.get(a._id)).documents.length, 0, 'no document record is created for a rejected upload');
  for (const [name, bytes] of [['a.jpg', [0xff, 0xd8, 0xff, 0xe0]], ['b.webp', null]]) {
    const buffer = bytes ? Buffer.from(bytes) : Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
    assert.ok((await svc.addDocument(a._id, { category: 'other', title: name }, { originalname: name, buffer }, actor())).documents.some((d) => d.title === name));
  }
});

test('documents: the download route is supervisor-gated, private, non-cacheable and audited', () => {
  const router = require('../src/routes/partnerAgent.routes');
  const route = router.stack.find((l) => l.route && l.route.path === '/:id/documents/:documentId/file');
  assert.ok(route, 'a download route exists'); assert.equal(Object.keys(route.route.methods)[0], 'get');
  assert.ok(router.stack.slice(0, 3).every((l) => !l.route), 'it sits behind the three gates');
  const src = require('fs').readFileSync(require.resolve('../src/controllers/partnerAgent.controller'), 'utf8');
  for (const needle of ["'Cache-Control', 'private, no-store'", "'X-Content-Type-Options', 'nosniff'", 'PARTNER_AGENT_DOCUMENT_ACCESSED']) assert.ok(src.includes(needle), needle);
  assert.ok(!/express\.static|sendFile/.test(src), 'files are never served statically');
});

/* ── Bulk import v2 ──────────────────────────────────────────────── */
const HEADERS = ['Name', 'Email', 'Phone', 'Company', 'Onboarding Date', 'Status', 'Universities', 'Direct Universities', 'Consultancies', 'Commission Type', 'Commission Rate (%)', 'Flat Amount', 'Currency', 'Commission Effective From', 'Commission Effective To', 'Commission Conditions', 'Payment Terms'];
const sheetBuffer = async (rows, headers = HEADERS) => { const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Agents'); ws.addRow(headers); rows.forEach((r) => ws.addRow(r)); return Buffer.from(await wb.xlsx.writeBuffer()); };
const csvBuffer = (lines) => Buffer.from(lines.join('\n'));
const row = (o) => HEADERS.map((h) => o[h] ?? '');

test('import: template documents the limits and parses back', async () => {
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await importSvc.template());
  assert.deepEqual(wb.getWorksheet('Agents').getRow(1).values.slice(1), HEADERS);
  const notes = wb.getWorksheet('Notes').getColumn(1).values.join(' ');
  assert.match(notes, /5,000/); assert.match(notes, /10 MB/); assert.match(notes, /reference only/);
  assert.equal(importSvc.LIMITS.maxRows, 5000); assert.equal(importSvc.LIMITS.maxFileMb, 10);
});

test('import preview: validates every row with errors and warnings, stages them, writes no agents', async () => {
  const t = tag(); const uni = await makeUniversity(`Import Uni ${t}`);
  const before = await PartnerAgent.countDocuments();
  const buf = await sheetBuffer([
    row({ Name: 'Good One', Email: `good${t}@example.test`, Phone: '9000000001', Company: 'Acme', 'Onboarding Date': '2026-01-15', Universities: uni.institutionName, 'Direct Universities': uni.institutionName, Consultancies: 'IDP; pte', 'Commission Rate (%)': 12, 'Payment Terms': 'Net 30', 'Commission Conditions': 'Intake after Jan' }),
    row({ Email: `noname${t}@example.test` }),
    row({ Name: 'Bad Email', Email: 'not-an-email' }),
    row({ Name: 'Dup In File', Email: `GOOD${t}@example.test` }),
    row({ Name: 'Unknown Uni', Email: `unk${t}@example.test`, Universities: 'Nowhere University' }),
    row({ Name: 'Unknown Consultancy', Email: `con${t}@example.test`, Consultancies: 'ACME-EDU' }),
    row({ Name: 'Bad Rate', Email: `rate${t}@example.test`, 'Commission Rate (%)': 140 }),
    row({ Name: 'Both Rate And Flat', Email: `both${t}@example.test`, 'Commission Rate (%)': 5, 'Flat Amount': 100 }),
    row({ Name: 'Slab', Email: `slab${t}@example.test`, 'Commission Type': 'slab' }),
    row({ Name: 'Bad Date', Email: `date${t}@example.test`, 'Onboarding Date': '31/02/2026' }),
    row({ Name: 'Bad Status', Email: `stat${t}@example.test`, Status: 'paused' }),
    row({ Name: 'Direct Not Listed', Email: `dir${t}@example.test`, 'Direct Universities': uni.institutionName }),
    row({ Name: 'Repeats', Email: `rep${t}@example.test`, Universities: `${uni.institutionName}; ${uni.institutionName}` }),
  ]);
  const { import: job, rows } = await importSvc.preview(buf, 'agents.xlsx', actor());
  assert.equal(await PartnerAgent.countDocuments(), before, 'preview writes no agents');
  assert.equal(job.status, 'previewed'); assert.ok(job.expiresAt, 'an unconfirmed preview expires by itself');
  assert.equal(await ImportRow.countDocuments({ importId: job._id }), 13, 'every row is staged');
  const byRow = Object.fromEntries((await importSvc.listRows(job._id, { filter: 'all' })).rows.map((r) => [r.rowNumber, r]));
  assert.equal(byRow[2].action, 'create'); assert.deepEqual(byRow[2].errors, []); assert.deepEqual(byRow[2].consultancies.sort(), ['IDP', 'PTE']); assert.equal(byRow[2].hasCommission, true);
  const err = (n) => byRow[n].errors.join(' | ');
  assert.match(err(3), /Name is required/); assert.match(err(4), /not valid/); assert.match(err(5), /Duplicate of row 2/); assert.match(err(6), /was not found/);
  assert.match(err(7), /Consultancy "ACME-EDU" was not found/); assert.match(err(8), /between 0 and 100/); assert.match(err(9), /either a commission rate or a flat amount/);
  assert.match(err(10), /Slab commissions cannot be imported/); assert.match(err(11), /not a real date/); assert.match(err(12), /active or inactive/); assert.match(err(13), /not in the Universities column/);
  assert.equal(byRow[14].action, 'create'); assert.match(byRow[14].warnings.join(' '), /more than once/);
  assert.equal(job.totals.rows, 13); assert.equal(job.totals.create, 2); assert.equal(job.totals.errors, 11);
  assert.ok(rows.rows.length > 0 && rows.rows.every((r) => r.action === 'error' || r.warnings.length), 'the first page returned is the issue rows');
  assert.equal((await importSvc.listRows(job._id, { filter: 'errors' })).total, 11);
});

test('import: file and row limits give clear feedback, and bad files are rejected', async () => {
  const ten = [...Array(importSvc.LIMITS.maxRows + 1)].map((_, i) => `A${i},a${i}@example.test`);
  await assert.rejects(() => importSvc.preview(csvBuffer(['Name,Email', ...ten]), 'big.csv', actor()), (e) => e.statusCode === 413 && /more than 5,000 data rows/.test(e.message) && /Split it/.test(e.message));
  await assert.rejects(() => importSvc.preview(Buffer.from('x'), 'a.xls', actor()), (e) => e.statusCode === 400 && /\.xls/.test(e.message));
  await assert.rejects(() => importSvc.preview(Buffer.from('x'), 'a.txt', actor()), (e) => e.statusCode === 400);
  await assert.rejects(() => importSvc.preview(csvBuffer(['Phone,City', '1,2']), 'a.csv', actor()), (e) => /"Name" and "Email"/.test(e.message));
  await assert.rejects(() => importSvc.preview(csvBuffer(['Name,Email']), 'a.csv', actor()), (e) => e.statusCode === 400);
  await assert.rejects(() => importSvc.preview(Buffer.from('not a workbook'), 'a.xlsx', actor()), (e) => e.statusCode === 400);
  await assert.rejects(() => importSvc.preview(Buffer.alloc(0), 'a.csv', actor()), (e) => e.statusCode === 400);
  const mw = require('../src/middleware/partnerDocumentUpload');
  assert.equal(typeof mw.importUpload, 'function'); assert.equal(typeof mw.documentUpload, 'function');
});

test('import: ambiguous university names need the country; csv is accepted', async () => {
  const t = tag(); const c1 = await Country.create({ name: `Aland ${t}`, code: 'AA' }); const c2 = await Country.create({ name: `Bland ${t}`, code: 'BB' });
  await University.create({ institutionName: `Twin ${t}`, country: c1._id }); await University.create({ institutionName: `Twin ${t}`, country: c2._id });
  const { import: job } = await importSvc.preview(csvBuffer(['Name,Email,Universities', `A,a${t}@example.test,Twin ${t}`, `B,b${t}@example.test,twin ${t} (Bland ${t})`]), 'a.csv', actor());
  const rows = (await importSvc.listRows(job._id)).rows;
  assert.match(rows[0].errors.join(' '), /matches 2 records/); assert.equal(rows[1].action, 'create'); assert.equal(rows[1].universities[0].name, `Twin ${t}`);
});

test('import run: confirmed in the background in batches, with progress, and valid-rows-only', async () => {
  const t = tag(); const u1 = await makeUniversity(`Run A ${t}`); const u2 = await makeUniversity(`Run B ${t}`);
  const buf = await sheetBuffer([
    row({ Name: 'New Agent', Email: `new${t}@example.test`, Phone: '9111111111', Company: 'NewCo', 'Onboarding Date': '2026-02-01', Status: 'inactive', Universities: `${u1.institutionName}; ${u2.institutionName}`, 'Direct Universities': u2.institutionName, Consultancies: 'IDP', 'Commission Rate (%)': 9, 'Commission Conditions': 'After intake', 'Payment Terms': 'Net 60' }),
    row({ Name: 'Flat Agent', Email: `flat${t}@example.test`, 'Commission Type': 'flat', 'Flat Amount': 7000, Currency: 'inr' }),
    row({ Name: 'Broken', Email: 'broken' }),
  ]);
  const { import: job } = await importSvc.preview(buf, 'a.xlsx', actor());
  await assert.rejects(() => importSvc.start(job._id, {}, actor()), (e) => e.statusCode === 422 && /valid rows only/.test(e.message));
  assert.equal(await PartnerAgent.countDocuments({ email: `new${t}@example.test` }), 0, 'nothing is written when invalid rows are not skipped');
  const started = await importSvc.start(job._id, { skipInvalid: true }, actor());
  assert.equal(started.status, 'running', 'start returns at once; the work continues in the background');
  const done = await untilDone(job._id);
  assert.equal(done.status, 'completed'); assert.equal(done.progress.created, 2); assert.equal(done.progress.failed, 0); assert.equal(done.progress.skipped, 1);
  assert.equal(done.progress.mappingsAdded, 2); assert.equal(done.progress.consultanciesAdded, 1); assert.ok(done.finishedAt && done.expiresAt);
  const made = await PartnerAgent.findOne({ email: `new${t}@example.test` });
  assert.equal(made.status, 'inactive'); assert.equal(made.companyName, 'NewCo'); assert.equal(made.universities.length, 2); assert.equal(made.consultancies.length, 1);
  assert.equal(made.universities.find((l) => String(l.university) === String(u2._id)).isDirect, true);
  assert.equal(made.commissionRules[0].rate, 9); assert.equal(made.commissionRules[0].conditions, 'After intake'); assert.equal(made.commissionTerms.paymentTerms, 'Net 60');
  assert.ok(made.history.some((h) => h.action === 'imported'));
  const flat = await PartnerAgent.findOne({ email: `flat${t}@example.test` });
  assert.equal(flat.commissionRules[0].type, 'flat'); assert.equal(flat.commissionRules[0].flatAmount, 7000); assert.equal(flat.commissionRules[0].currency, 'INR');
  await assert.rejects(() => importSvc.start(job._id, { skipInvalid: true }, actor()), (e) => e.statusCode === 409, 'a finished import cannot be run twice');
  assert.equal(await PartnerAgent.countDocuments({ email: `new${t}@example.test` }), 1);
  const skipped = await importSvc.listRows(job._id, { filter: 'skipped' }); assert.equal(skipped.total, 1);
});

test('import: an existing email is matched, never duplicated, and its profile and commission are never overwritten', async () => {
  const t = tag(); const [u1, u2] = [await makeUniversity(`Match A ${t}`), await makeUniversity(`Match B ${t}`)];
  const existing = await newAgent({ name: 'Original Name', email: `orig${t}@example.test`, phone: '1111111', companyName: 'Original Co' });
  await svc.addUniversity(existing._id, { universityId: u1._id }, actor());
  await svc.setCommission(existing._id, { commissionTerms: { paymentTerms: 'Original terms' }, commissionRules: [{ type: 'percentage', rate: 7, effectiveFrom: iso(-5) }] }, actor());
  const buf = await sheetBuffer([
    row({ Name: 'Changed Name', Email: `ORIG${t}@Example.test`, Phone: '9999999', Company: 'Other Co', Universities: `${u1.institutionName}; ${u2.institutionName}`, Consultancies: 'PTE', 'Commission Rate (%)': 50, 'Payment Terms': 'Changed', Status: 'inactive' }),
    row({ Name: 'No Change', Email: `orig${t}@example.test`, Universities: u1.institutionName }),
  ]);
  const { import: job } = await importSvc.preview(buf, 'm.xlsx', actor());
  const rows = (await importSvc.listRows(job._id)).rows;
  assert.equal(rows[0].action, 'update'); assert.match(rows[0].warnings.join(' '), /already exists.*profile and commission stay unchanged/); assert.match(rows[0].warnings.join(' '), /ignored for an existing agent/);
  assert.equal(rows[1].action, 'error', 'the same email twice in one file is an error');
  const done = await untilDone((await importSvc.start(job._id, { skipInvalid: true }, actor()))._id);
  assert.equal(done.progress.created, 0); assert.equal(done.progress.updated, 1);
  const after = await PartnerAgent.findOne({ email: `orig${t}@example.test` });
  assert.equal(after.name, 'Original Name'); assert.equal(after.phone, '1111111'); assert.equal(after.companyName, 'Original Co'); assert.equal(after.status, 'active');
  assert.equal(after.commissionRules.length, 1); assert.equal(after.commissionRules[0].rate, 7); assert.equal(after.commissionTerms.paymentTerms, 'Original terms');
  assert.equal(after.universities.length, 2, 'only the missing university was added'); assert.equal(after.consultancies.length, 1);
  assert.equal(await PartnerAgent.countDocuments({ email: `orig${t}@example.test` }), 1);
});

test('import retry safety: the same file again is a no-op, and a resumed run never duplicates an agent', async () => {
  const t = tag(); const u = await makeUniversity(`Retry ${t}`);
  const rowsIn = [...Array(8)].map((_, i) => row({ Name: `Retry ${i}`, Email: `retry${t}${i}@example.test`, Universities: u.institutionName, Consultancies: 'IDP' }));
  const buf = await sheetBuffer(rowsIn);
  const { import: first } = await importSvc.preview(buf, 'retry.xlsx', actor());
  const finished = await untilDone((await importSvc.start(first._id, {}, actor()))._id);
  assert.equal(finished.progress.created, 8);

  // Same file again: previewed as already imported, every row has nothing new, and no second import is possible.
  const { import: again } = await importSvc.preview(buf, 'retry.xlsx', actor());
  assert.ok(again.previousImport, 'the earlier import of this exact file is recognised'); assert.equal(again.totals.skip, 8); assert.equal(again.totals.create, 0);
  const second = await untilDone((await importSvc.start(again._id, {}, actor()))._id);
  assert.equal(second.progress.created, 0); assert.equal(second.progress.skipped, 8);
  assert.equal(await PartnerAgent.countDocuments({ email: new RegExp(`^retry${t}`) }), 8, 'retrying never creates a duplicate');

  // Interrupted run: job stuck "running" with stale heartbeat, two agents already created but their rows still pending.
  const t2 = tag();
  const buf2 = await sheetBuffer([...Array(6)].map((_, i) => row({ Name: `Crash ${i}`, Email: `crash${t2}${i}@example.test`, Universities: u.institutionName })));
  const { import: crashed } = await importSvc.preview(buf2, 'crash.xlsx', actor());
  for (let i = 0; i < 2; i += 1) await svc.create({ name: `Crash ${i}`, email: `crash${t2}${i}@example.test` }, actor());
  await ImportRow.updateMany({ importId: crashed._id, rowNumber: { $in: [2, 3] } }, { $set: { state: 'done', 'result.message': 'Agent created' } });
  await Import.updateOne({ _id: crashed._id }, { $set: { status: 'running', startedAt: new Date(), heartbeatAt: new Date(Date.now() - 10 * 60e3) } });
  assert.equal((await importSvc.get(crashed._id)).status, 'interrupted', 'a stalled run is reported as interrupted');
  const resumed = await untilDone((await importSvc.start(crashed._id, {}, actor()))._id);
  assert.equal(resumed.status, 'completed');
  assert.equal(await PartnerAgent.countDocuments({ email: new RegExp(`^crash${t2}`) }), 6, 'resuming created only the missing agents');
  assert.equal(await ImportRow.countDocuments({ importId: crashed._id, state: 'pending' }), 0);
  // A row whose agent was created before the crash but never marked done is recovered, not duplicated.
  await ImportRow.updateMany({ importId: crashed._id, rowNumber: 4 }, { $set: { state: 'pending' } });
  await Import.updateOne({ _id: crashed._id }, { $set: { status: 'failed' } });
  const recovered = await untilDone((await importSvc.start(crashed._id, {}, actor()))._id);
  assert.equal(recovered.status, 'completed');
  assert.equal(await PartnerAgent.countDocuments({ email: new RegExp(`^crash${t2}`) }), 6);
  assert.match((await importSvc.listRows(crashed._id, { filter: 'all' })).rows.find((r) => r.rowNumber === 4).result.message, /already existed/);
});

test('import at scale: hundreds of rows run in batches without blocking, and a failing row does not stop the run', async () => {
  const t = tag(); const u = await makeUniversity(`Scale ${t}`);
  const total = 320;
  const buf = await sheetBuffer([...Array(total)].map((_, i) => row({ Name: `Scale ${i}`, Email: `scale${t}${i}@example.test`, Universities: u.institutionName, Consultancies: i % 2 ? 'IDP' : 'PTE', 'Commission Rate (%)': 5 })));
  const { import: job } = await importSvc.preview(buf, 'scale.xlsx', actor());
  assert.equal(job.totals.create, total); assert.equal(job.fileSize, buf.length);
  // Make one row fail at processing time: its university is deactivated after the preview.
  await ImportRow.updateOne({ importId: job._id, rowNumber: 10 }, { $set: { 'plan.universities.0._id': String(new mongoose.Types.ObjectId()) } });
  const startedAt = Date.now(); const started = await importSvc.start(job._id, {}, actor());
  assert.ok(Date.now() - startedAt < 1500, 'start returns immediately instead of waiting for the whole file');
  let sawProgress = false; const end = Date.now() + 60000;
  for (;;) { const j = await importSvc.get(job._id); if (j.progress.processed > 0 && j.progress.processed < total) sawProgress = true; if (j.status !== 'running') break; if (Date.now() > end) throw new Error('too slow'); await wait(40); }
  const done = await importSvc.get(job._id);
  assert.equal(started.status, 'running'); assert.equal(done.status, 'completed'); assert.ok(sawProgress, 'progress is visible while the run is in flight');
  assert.equal(done.progress.created, total - 1); assert.equal(done.progress.failed, 1);
  const failed = await importSvc.listRows(job._id, { filter: 'failed' });
  assert.equal(failed.total, 1); assert.equal(failed.rows[0].rowNumber, 10); assert.ok(failed.rows[0].result.message);
  const hist = await importSvc.history({ page: 1, limit: 50 });
  const entry = hist.imports.find((h) => String(h._id) === String(job._id));
  assert.ok(entry); assert.equal(entry.fileName, 'scale.xlsx'); assert.equal(entry.progress.created, total - 1); assert.equal(entry.progress.failed, 1); assert.equal(entry.createdBy.name, 'Sam Supervisor');
  assert.ok(hist.imports.every((h) => h.status !== 'previewed'), 'history lists confirmed runs, not abandoned previews');
});

test('import routes: supervisor-gated, fixed paths before /:id, no old single-step commit endpoint', () => {
  const router = require('../src/routes/partnerAgent.routes');
  const paths = router.stack.filter((l) => l.route).map((l) => `${Object.keys(l.route.methods)[0]} ${l.route.path}`);
  for (const route of ['get /import/template', 'post /import/preview', 'get /import', 'get /import/:importId', 'get /import/:importId/rows', 'post /import/:importId/start',
    'get /consultancies', 'post /consultancies', 'patch /consultancies/:consultancyId', 'post /:id/consultancies', 'patch /:id/login-record', 'get /:id/documents/:documentId/file']) assert.ok(paths.includes(route), route);
  assert.ok(!paths.includes('post /import'), 'the old commit-in-one-request endpoint is gone');
  assert.ok(paths.indexOf('get /import/:importId') < paths.indexOf('get /:id') && paths.indexOf('get /consultancies') < paths.indexOf('get /:id'), 'fixed paths are registered before /:id');
  assert.ok(router.stack.slice(0, 3).every((l) => !l.route), 'the three gates come before every route');
});

/* ── Migration ───────────────────────────────────────────────────── */
test('migration: removes login access, keeps username / login ID as a record, recategorises IDP/PTE documents, idempotent, dry-run by default', async () => {
  const { migrate } = require('../scripts/migrate-partner-agents-v2');
  const raw = mongoose.connection.db.collection('partneragents'); const t = tag();
  await raw.insertOne({ agentCode: `LEG-${t}`, name: 'Legacy', email: `legacy${t}@example.test`, status: 'active', access: { loginId: `legacy${t}`, username: 'legacy.user', status: 'enabled', inviteTokenHash: 'abc', inviteExpiresAt: new Date() },
    documents: [{ _id: new mongoose.Types.ObjectId(), category: 'idp', title: 'IDP letter', notes: 'orig' }, { _id: new mongoose.Types.ObjectId(), category: 'kyc', title: 'PAN' }] });
  const quiet = () => {};
  const dry = await migrate({ apply: false, log: quiet });
  assert.equal(dry.accessRemoved >= 1, true); assert.ok((await raw.findOne({ email: `legacy${t}@example.test` })).access, 'a dry run changes nothing');
  await migrate({ apply: true, log: quiet });
  const moved = await raw.findOne({ email: `legacy${t}@example.test` });
  assert.equal(moved.access, undefined, 'access and the invitation hash are gone'); assert.equal(moved.loginRecord.loginId, `legacy${t}`); assert.equal(moved.loginRecord.username, 'legacy.user');
  assert.equal(moved.documents[0].category, 'other'); assert.match(moved.documents[0].notes, /Previously categorised as IDP\. orig/); assert.equal(moved.documents[1].category, 'kyc');
  assert.deepEqual((await PartnerConsultancy.find().lean()).map((c) => c.code).sort().filter((c) => ['IDP', 'PTE'].includes(c)), ['IDP', 'PTE']);
  const again = await migrate({ apply: true, log: quiet });
  assert.equal(again.accessRemoved, 0); assert.equal(again.documentsRecategorised, 0);
  assert.equal((await raw.findOne({ email: `legacy${t}@example.test` })).loginRecord.loginId, `legacy${t}`, 'running it twice changes nothing more');
});

test('import: the row limit and corrupt-file checks also apply to .xlsx', async () => {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Agents'); ws.addRow(['Name', 'Email']);
  for (let i = 0; i <= importSvc.LIMITS.maxRows; i += 1) ws.addRow([`N${i}`, `n${i}@example.test`]);
  const big = Buffer.from(await wb.xlsx.writeBuffer());
  await assert.rejects(() => importSvc.preview(big, 'big.xlsx', actor()), (e) => e.statusCode === 413 && /more than 5,000/.test(e.message));
  await assert.rejects(() => importSvc.preview(Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.alloc(200, 7)]), 'bad.xlsx', actor()), (e) => e.statusCode === 400);
});
