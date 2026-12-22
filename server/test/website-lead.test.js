'use strict';
/* Website enquiry form -> Lead (POST /api/leads/website).

   Safety: MongoMemoryServer only (127.0.0.1); MONGODB_URI is set before the app config loads and the run
   refuses to continue if the connection is anything else. Requests go through the real Express app on an
   ephemeral local port. No real database is touched.

   Run:  node --test test/website-lead.test.js  */

const test = require('node:test');
const assert = require('node:assert/strict');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mem; let mongoose; let server; let base; let Lead; let LeadSource; let Country;

const payload = (over = {}) => ({
  fullName: 'ryan',
  email: 'ryan@george.com',
  phone: '7894321512',
  preferredDestination: 'United States',
  studyLevel: 'Diploma / Pathway',
  preferredIntake: 'Spring 2027 (Jan/Feb)',
  counsellingMode: 'Online Video',
  preferredBranch: 'Mumbai - BKC Head Office',
  preferredDate: '2026-08-10',
  preferredTime: '11:00 AM',
  notes: '',
  ...over,
});
const post = async (body, headers = {}) => {
  const res = await fetch(`${base}/api/leads/website`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: res.status, headers: res.headers, body: await res.json() };
};

test.before(async () => {
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri('website_lead');
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(uri)) throw new Error('refusing: not a local in-memory database');
  process.env.MONGODB_URI = uri; process.env.NODE_ENV = 'test';
  mongoose = require('mongoose');
  await mongoose.connect(uri);
  Lead = require('../src/models/Lead'); LeadSource = require('../src/models/LeadSource'); Country = require('../src/models/Country');
  const app = require('../src/app');
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.closeAllConnections(); server.close(); await mongoose.disconnect(); await mem.stop(); });
test.beforeEach(async () => {
  await Promise.all([Lead.deleteMany({}), LeadSource.deleteMany({}), Country.deleteMany({}), mongoose.connection.collection('counters').deleteMany({})]);
});

test('a new submission creates a Website / new / unassigned lead and returns its id and reference', async () => {
  const usa = await Country.create({ name: 'United States', code: 'US' });
  const res = await post(payload());
  assert.equal(res.status, 201);
  assert.deepEqual(Object.keys(res.body).sort(), ['data', 'message', 'success']);
  assert.equal(res.body.success, true);
  assert.equal(res.body.message, 'Website lead submitted successfully');
  assert.deepEqual(Object.keys(res.body.data).sort(), ['leadId', 'leadReference']);
  assert.match(res.body.data.leadReference, /^GR-\d{6}$/);

  const lead = await Lead.findById(res.body.data.leadId).populate('source').lean();
  assert.equal(lead.referenceId, res.body.data.leadReference);
  assert.equal(lead.source.name, 'Website');
  assert.equal(lead.status, 'new');
  assert.equal(lead.assignedTo, undefined); assert.equal(lead.counselorAssigned, undefined);
  assert.equal(lead.studentName, 'ryan'); assert.equal(lead.mobile, '7894321512'); assert.equal(lead.email, 'ryan@george.com');
  assert.equal(lead.intake, 'Spring 2027 (Jan/Feb)');
  assert.equal(String(lead.countryPreferred), String(usa._id));
  assert.equal(String(lead.preferredCountries[0].country), String(usa._id));
  const [entry] = lead.dispositionHistory;
  assert.equal(entry.dispositionName, 'Website Enquiry');
  for (const text of ['Preferred destination: United States.', 'Study level: Diploma / Pathway.', 'Preferred intake: Spring 2027 (Jan/Feb).',
    'Counselling mode: Online Video.', 'Preferred branch: Mumbai - BKC Head Office.', 'Preferred date: 2026-08-10.', 'Preferred time: 11:00 AM.']) {
    assert.ok(entry.note.includes(text), `note must keep "${text}"`);
  }
  assert.ok(!entry.note.includes('Notes:'), 'an empty notes field adds nothing');
  assert.ok(!(await LeadSource.exists({ name: 'WhatsApp' })), 'no WhatsApp source is involved');
});

test('an unknown destination still creates the lead and keeps the destination in the enquiry note', async () => {
  const res = await post(payload({ preferredDestination: 'Atlantis', notes: 'Call after 6pm' }));
  assert.equal(res.status, 201);
  const lead = await Lead.findById(res.body.data.leadId).lean();
  assert.equal(lead.countryPreferred, undefined);
  assert.deepEqual(lead.preferredCountries, []);
  assert.ok(lead.dispositionHistory[0].note.includes('Preferred destination: Atlantis.'));
  assert.ok(lead.dispositionHistory[0].note.endsWith('Notes: Call after 6pm'));
});

test('an existing lead with the same phone is reused: nothing of it is overwritten, the enquiry is added to its history', async () => {
  const source = await LeadSource.create({ name: 'Referral' });
  const owner = new mongoose.Types.ObjectId();
  const existing = await Lead.create({ referenceId: 'GR-000777', studentName: 'Ryan George', mobile: '+91 78943 21512', email: 'old@example.test', status: 'in-progress', intake: 'Fall 2026', source: source._id, assignedTo: owner });
  const before = await Lead.findById(existing._id).lean();
  const res = await post(payload());
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, { leadId: String(existing._id), leadReference: 'GR-000777' });
  assert.equal(await Lead.countDocuments(), 1);
  const after = await Lead.findById(existing._id).lean();
  const strip = ({ dispositionHistory, ...rest }) => rest;
  assert.deepEqual(strip(after), strip(before), 'no field of the existing lead changes (updatedAt included)');
  assert.equal(after.dispositionHistory.length, before.dispositionHistory.length + 1);
  assert.equal(after.dispositionHistory.at(-1).dispositionName, 'Website Enquiry');
  assert.ok(after.dispositionHistory.at(-1).note.includes('Preferred branch: Mumbai - BKC Head Office.'));
  assert.ok(!(await LeadSource.exists({ name: 'Website' })), 'reusing a lead does not need the Website source');
});

test('an existing lead with the same email (any letter case) is reused', async () => {
  const existing = await Lead.create({ referenceId: 'GR-000778', studentName: 'Ryan', mobile: '9000000001', email: 'ryan@george.com' });
  const res = await post(payload({ phone: '9111111111', email: 'Ryan@George.COM' }));
  assert.equal(res.status, 200);
  assert.equal(res.body.data.leadId, String(existing._id));
  assert.equal(await Lead.countDocuments(), 1);
});

test('simultaneous identical submissions create exactly one lead', async () => {
  const results = await Promise.all(Array.from({ length: 6 }, () => post(payload())));
  assert.equal(await Lead.countDocuments(), 1);
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(new Set(results.map((r) => r.body.data.leadId)).size, 1);
  assert.equal(await mongoose.connection.collection('leadintakelocks').countDocuments(), 0);
});

test('a missing or invalid mandatory field is rejected with 422 naming that field, and creates nothing', async () => {
  const cases = [
    [{ fullName: '' }, 'fullName'], [{ fullName: { $ne: 1 } }, 'fullName'], [{ email: 'not-an-email' }, 'email'],
    [{ email: undefined }, 'email'], [{ phone: '12345' }, 'phone'], [{ phone: '78943abc12' }, 'phone'],
    [{ preferredDestination: undefined }, 'preferredDestination'], [{ preferredDestination: '   ' }, 'preferredDestination'],
    [{ studyLevel: ['a'] }, 'studyLevel'], [{ studyLevel: '' }, 'studyLevel'],
    [{ preferredIntake: null }, 'preferredIntake'], [{ preferredIntake: 'x'.repeat(201) }, 'preferredIntake'],
  ];
  for (const [over, field] of cases) {
    const res = await post(payload(over));
    assert.equal(res.status, 422, `${field}: ${JSON.stringify(over).slice(0, 60)}`);
    assert.equal(res.body.success, false);
    assert.deepEqual(res.body.errors.map((e) => e.field), [field], `only ${field} is reported, once`);
  }
  assert.equal(await Lead.countDocuments(), 0);
});

test('optional fields may be left out entirely', async () => {
  const res = await post({ fullName: 'Asha Rao', email: 'asha@example.test', phone: '+91 98765 00001', preferredDestination: 'Canada', studyLevel: 'Masters', preferredIntake: 'Fall 2027' });
  assert.equal(res.status, 201);
  const lead = await Lead.findById(res.body.data.leadId).lean();
  assert.equal(lead.dispositionHistory[0].note,
    'Submitted through the website enquiry form. Preferred destination: Canada. Study level: Masters. Preferred intake: Fall 2027.');
});

test('gibberish in optional fields is treated as empty and never fails the submission', async () => {
  const res = await post(payload({
    counsellingMode: { $gt: '' }, preferredBranch: ['Mumbai', 'Pune'], preferredDate: '2026-02-30', preferredTime: '25:99 XM',
    notes: 'x'.repeat(2001),
  }));
  assert.equal(res.status, 201);
  const note = (await Lead.findById(res.body.data.leadId).lean()).dispositionHistory[0].note;
  for (const label of ['Counselling mode', 'Preferred branch', 'Preferred date', 'Preferred time', 'Notes']) {
    assert.ok(!note.includes(`${label}:`), `${label} must be dropped`);
  }
  assert.ok(note.includes('Study level: Diploma / Pathway.'), 'mandatory fields are still kept');

  const more = await post(payload({ email: 'other@example.test', phone: '9000012345', preferredDate: '10/08/2026', preferredTime: 1100, counsellingMode: 12, notes: 'ok\u0000\u0007 call me' }));
  assert.equal(more.status, 201);
  const kept = (await Lead.findById(more.body.data.leadId).lean()).dispositionHistory[0].note;
  assert.ok(!kept.includes('Preferred date:') && !kept.includes('Preferred time:') && !kept.includes('Counselling mode:'));
  assert.ok(kept.endsWith('Notes: ok call me'), 'control characters are stripped from kept text');
});

test('valid optional values are kept, including 24-hour time', async () => {
  const res = await post(payload({ preferredTime: '14:30', preferredDate: '2028-02-29' }));
  assert.equal(res.status, 201);
  const note = (await Lead.findById(res.body.data.leadId).lean()).dispositionHistory[0].note;
  assert.ok(note.includes('Preferred time: 14:30.') && note.includes('Preferred date: 2028-02-29.'));
});

test('the endpoint accepts browser requests from the public website origin, without credentials', async () => {
  const res = await fetch(`${base}/api/leads/website`, { method: 'OPTIONS', headers: { Origin: 'https://www.grstudyabroad.com', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(res.headers.get('access-control-allow-credentials'), null);
  const other = await fetch(`${base}/api/leads`, { method: 'OPTIONS', headers: { Origin: 'https://www.grstudyabroad.com', 'Access-Control-Request-Method': 'GET' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null, 'the rest of /api/leads stays restricted');
});

test('repeated submissions from one address are rate limited', async () => {
  let limited = null;
  for (let i = 0; i < 40 && !limited; i += 1) {
    const res = await post(payload({ phone: `98${String(10000000 + i)}`, email: `rl${i}@example.test` }));
    if (res.status === 429) limited = res;
  }
  assert.ok(limited, 'expected a 429 within 40 requests');
  assert.equal(limited.body.success, false);
});
