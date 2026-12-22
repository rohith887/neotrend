/**
 * Bulk import of partner agents (xlsx / csv), built for larger files (limits: see LIMITS).
 *
 *   1. preview(): the file is streamed and parsed, every row is validated against bulk-loaded
 *      universities, consultancies and existing agents (no per-row queries), and the result is staged as
 *      an import job with one staged row each. Nothing is written to agents.
 *   2. start(): after the supervisor confirms, the job runs in the background in small batches, so no
 *      request waits for the whole file. Progress is read from the job; the browser can be closed.
 *   3. resume(): a job interrupted by a restart or failure continues with only the rows still pending.
 *
 * Duplicate safety: an agent is identified by email. A row's email is checked again when the row is
 * processed, so a retried or resumed run cannot create the same agent twice, and a row that already
 * exists only ever gains missing university / consultancy associations. Existing agents' profiles and
 * commission details are never overwritten; ignored columns are reported as warnings.
 */
const crypto = require('crypto');
const { Readable } = require('stream');
const ExcelJS = require('exceljs');
const PartnerAgent = require('../models/PartnerAgent');
const PartnerConsultancy = require('../models/PartnerConsultancy');
const University = require('../models/University');
const Import = require('../models/PartnerAgentImport');
const { ImportRow } = Import;
const ApiError = require('../utils/ApiError');
const rules = require('./partnerAgent.rules');
const agents = require('./partnerAgent.service');

const LIMITS = { maxRows: 5000, maxFileMb: 10, batchSize: 25, previewHours: 24, historyDays: 90, staleSeconds: 60 };
const ALIASES = {
  name: 'name', 'agent name': 'name', 'full name': 'name',
  email: 'email', 'email address': 'email',
  phone: 'phone', mobile: 'phone', 'phone number': 'phone',
  company: 'companyName', 'company name': 'companyName', agency: 'companyName',
  'onboarding date': 'onboardedAt', 'onboarded on': 'onboardedAt', onboarded: 'onboardedAt',
  status: 'status',
  universities: 'universities', 'partner universities': 'universities', university: 'universities',
  'direct universities': 'directUniversities', 'direct university': 'directUniversities',
  consultancies: 'consultancies', consultancy: 'consultancies', 'partner consultancies': 'consultancies',
  'commission type': 'commissionType', 'commission rate': 'commissionRate', 'commission rate (%)': 'commissionRate', 'commission %': 'commissionRate',
  'flat amount': 'flatAmount', 'commission amount': 'flatAmount', currency: 'currency',
  'commission effective from': 'commissionFrom', 'commission from': 'commissionFrom',
  'commission effective to': 'commissionTo', 'commission to': 'commissionTo',
  'commission conditions': 'conditions', conditions: 'conditions', 'payment terms': 'paymentTerms',
};
const colKey = (raw) => ALIASES[String(raw ?? '').trim().toLowerCase().replace(/[\s_]+/g, ' ')] || String(raw ?? '').trim().toLowerCase();
const EMAIL = /^\S+@\S+\.\S+$/;
const lc = (v) => String(v || '').trim().toLowerCase();

const cellText = (value) => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if (Array.isArray(value.richText)) return value.richText.map((p) => p.text).join('').trim();
    if (value.text !== undefined) return String(value.text).trim();
    if (value.result !== undefined) return cellText(value.result);
    return '';
  }
  return String(value).trim();
};

const parseDate = (text, label) => {
  if (!text) return { value: null };
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  let y; let mo; let d;
  if (m) [y, mo, d] = [m[1], m[2], m[3]];
  else if ((m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text))) [d, mo, y] = [m[1], m[2], m[3]];
  else return { error: `${label} "${text}" is not valid (use YYYY-MM-DD or DD/MM/YYYY)` };
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(mo) - 1 || date.getUTCDate() !== Number(d)) return { error: `${label} "${text}" is not a real date` };
  return { value: date };
};

/* ── Parsing (streamed for xlsx) ───────────────────────────────────── */
const tooMany = () => new ApiError(413, `The file has more than ${LIMITS.maxRows.toLocaleString('en-IN')} data rows. Split it into files of at most ${LIMITS.maxRows.toLocaleString('en-IN')} rows.`);

const collect = (headerValues, rowValues, rowNumber) => {
  const record = {}; let hasData = false;
  for (let i = 1; i < headerValues.length; i += 1) {
    const key = headerValues[i]; if (!key) continue;
    const text = cellText(rowValues[i]);
    if (text) hasData = true;
    record[key] = text;
  }
  return hasData ? { rowNumber, ...record } : null;
};
const checkHeaders = (headers) => {
  if (!headers.includes('name') || !headers.includes('email')) throw new ApiError(400, 'The file must have "Name" and "Email" columns. Download the template for the expected layout.');
};

/** Refuses a workbook whose parts would expand to an unreasonable size (a zip bomb), before anything is unpacked. */
const MAX_UNCOMPRESSED = 200 * 1024 * 1024;
const assertSafeZip = (buffer) => {
  const bad = () => new ApiError(400, 'The file is not a valid .xlsx workbook.');
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i -= 1) { if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; } }
  if (eocd < 0) throw bad();
  const entries = buffer.readUInt16LE(eocd + 10); let offset = buffer.readUInt32LE(eocd + 16); let total = 0;
  for (let n = 0; n < entries; n += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) throw bad();
    total += buffer.readUInt32LE(offset + 24);
    offset += 46 + buffer.readUInt16LE(offset + 28) + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
  }
  if (total > MAX_UNCOMPRESSED) throw new ApiError(413, 'The workbook is too large once unpacked. Split it into smaller files.');
};

const parseFile = async (buffer, filename) => {
  const ext = String(filename || '').split('.').pop()?.toLowerCase();
  if (ext === 'xls') throw new ApiError(400, 'Legacy .xls format is not supported. Please re-save as .xlsx or .csv.');
  if (!['xlsx', 'csv'].includes(ext)) throw new ApiError(400, 'Upload a .xlsx or .csv file.');
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new ApiError(400, 'The uploaded file is empty.');
  const rows = []; let headers = null;
  try {
    if (ext === 'xlsx') {
      if (buffer.slice(0, 2).toString('latin1') !== 'PK') throw new ApiError(400, 'The file is not a valid .xlsx workbook.');
      assertSafeZip(buffer);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer);
      const sheet = workbook.worksheets[0];
      if (sheet) {
        if (sheet.rowCount > LIMITS.maxRows * 4 + 1) throw tooMany(); // far beyond the limit even allowing for blank rows
        sheet.eachRow({ includeEmpty: false }, (row, number) => {
          if (!headers) { const h = []; row.values.forEach((v, i) => { h[i] = colKey(cellText(v)); }); headers = h; checkHeaders(headers); return; }
          const record = collect(headers, row.values, number);
          if (record) { rows.push(record); if (rows.length > LIMITS.maxRows) throw tooMany(); }
        });
      }
    } else {
      const workbook = new ExcelJS.Workbook();
      await workbook.csv.read(Readable.from([buffer]));
      const sheet = workbook.getWorksheet(1);
      if (sheet) {
        sheet.eachRow({ includeEmpty: false }, (row, number) => {
          if (!headers) { const h = []; row.values.forEach((v, i) => { h[i] = colKey(cellText(v)); }); headers = h; checkHeaders(headers); return; }
          const record = collect(headers, row.values, number);
          if (record) { rows.push(record); if (rows.length > LIMITS.maxRows) throw tooMany(); }
        });
      }
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(400, 'The file could not be read. Upload a valid .xlsx or .csv file.');
  }
  if (!headers) throw new ApiError(400, 'The uploaded file is empty or has no header row.');
  if (!rows.length) throw new ApiError(400, 'The uploaded file has no data rows.');
  return rows;
};

/* ── Validation (bulk lookups, no per-row queries) ─────────────────── */
const splitNames = (text) => String(text || '').split(/[;|\n]/).map((s) => s.trim()).filter(Boolean);
const splitCountry = (entry) => {
  const m = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(entry);
  return m ? { name: m[1].trim(), country: m[2].trim() } : { name: entry, country: '' };
};

const loadLookups = async (rows) => {
  await agents.ensureDefaultConsultancies();
  const consultancies = await PartnerConsultancy.find({ isActive: true }).lean();
  const byCode = new Map(); const byName = new Map();
  consultancies.forEach((c) => { byCode.set(lc(c.code), c); byName.set(lc(c.name), c); });

  const wanted = new Set();
  rows.forEach((r) => splitNames(r.universities).forEach((e) => wanted.add(splitCountry(e).name)));
  const universities = new Map();
  if (wanted.size) {
    const found = await University.find({ institutionName: { $in: [...wanted] }, isActive: true }).collation({ locale: 'en', strength: 2 })
      .populate('country', 'name').select('institutionName country city').lean();
    found.forEach((u) => { const k = lc(u.institutionName); universities.set(k, [...(universities.get(k) || []), u]); });
  }

  const emails = [...new Set(rows.map((r) => lc(r.email)).filter((e) => EMAIL.test(e)))];
  const existing = new Map();
  for (let i = 0; i < emails.length; i += 1000) {
    const chunk = await PartnerAgent.find({ email: { $in: emails.slice(i, i + 1000) } }).select('agentCode email universities consultancies').lean();
    chunk.forEach((a) => existing.set(a.email, a));
  }
  return { byCode, byName, universities, existing };
};

const resolveUniversity = (entry, lookups) => {
  const { name, country } = splitCountry(entry);
  const found = lookups.universities.get(lc(name)) || [];
  const matches = country ? found.filter((u) => lc(u.country?.name) === lc(country)) : found;
  if (!matches.length) return { error: `University "${entry}" was not found among active universities` };
  if (matches.length > 1) return { error: `University "${entry}" matches ${matches.length} records (${matches.map((u) => u.country?.name || u.city || '?').join(', ')}); add the country, e.g. "${name} (${matches[0].country?.name || 'Country'})"` };
  return { university: matches[0] };
};

const validateRow = (raw, lookups, seenEmails) => {
  const errors = []; const warnings = [];
  const name = raw.name || ''; const email = lc(raw.email);
  if (!name) errors.push('Name is required'); else if (name.length > 150) errors.push('Name is longer than 150 characters');
  if (!email) errors.push('Email is required'); else if (!EMAIL.test(email)) errors.push(`Email "${raw.email}" is not valid`);
  if (EMAIL.test(email)) {
    if (seenEmails.has(email)) errors.push(`Duplicate of row ${seenEmails.get(email)} in this file`); else seenEmails.set(email, raw.rowNumber);
  }
  if ((raw.phone || '').length > 30) errors.push('Phone is longer than 30 characters');
  if ((raw.companyName || '').length > 150) errors.push('Company is longer than 150 characters');
  const status = lc(raw.status) || 'active';
  if (!['active', 'inactive'].includes(status)) errors.push(`Status "${raw.status}" must be active or inactive`);
  const onboarded = parseDate(raw.onboardedAt, 'Onboarding date'); if (onboarded.error) errors.push(onboarded.error);

  // Universities (+ direct marker)
  const universities = []; const seenUni = new Set();
  for (const entry of splitNames(raw.universities)) {
    const resolved = resolveUniversity(entry, lookups);
    if (resolved.error) { errors.push(resolved.error); continue; }
    const id = String(resolved.university._id);
    if (seenUni.has(id)) { warnings.push(`"${entry}" is listed more than once in this row`); continue; }
    seenUni.add(id);
    universities.push({ _id: id, name: resolved.university.institutionName, country: resolved.university.country?.name || '', isDirect: false });
  }
  for (const entry of splitNames(raw.directUniversities)) {
    const target = universities.find((u) => lc(u.name) === lc(splitCountry(entry).name));
    if (target) target.isDirect = true; else errors.push(`Direct university "${entry}" is not in the Universities column`);
  }

  // Consultancies (by code or name; must already exist and be active)
  const consultancies = []; const seenCons = new Set();
  for (const entry of splitNames(raw.consultancies)) {
    const found = lookups.byCode.get(lc(entry)) || lookups.byName.get(lc(entry));
    if (!found) { errors.push(`Consultancy "${entry}" was not found among active consultancies`); continue; }
    if (seenCons.has(String(found._id))) { warnings.push(`Consultancy "${entry}" is listed more than once in this row`); continue; }
    seenCons.add(String(found._id));
    consultancies.push({ _id: String(found._id), code: found.code, name: found.name });
  }

  // Commission reference fields (validated with the same rules as the profile editor)
  let commission = null;
  const hasCommission = ['commissionType', 'commissionRate', 'flatAmount', 'conditions', 'commissionFrom', 'commissionTo'].some((k) => raw[k]);
  if (hasCommission) {
    const type = lc(raw.commissionType) || (raw.flatAmount && !raw.commissionRate ? 'flat' : 'percentage');
    if (type === 'slab') errors.push('Slab commissions cannot be imported; add them in the agent profile');
    else if (!['percentage', 'flat'].includes(type)) errors.push(`Commission type "${raw.commissionType}" must be percentage or flat`);
    else if (raw.commissionRate && raw.flatAmount) errors.push('Give either a commission rate or a flat amount, not both');
    else {
      const from = parseDate(raw.commissionFrom, 'Commission effective-from date'); const to = parseDate(raw.commissionTo, 'Commission effective-to date');
      if (from.error) errors.push(from.error); if (to.error) errors.push(to.error);
      if (!from.error && !to.error) {
        try {
          commission = rules.normalizeRule({
            type, rate: String(raw.commissionRate || '').replace('%', ''), flatAmount: raw.flatAmount, currency: raw.currency || 'INR', label: 'Imported (reference)',
            effectiveFrom: from.value || onboarded.value || new Date(), effectiveTo: to.value, conditions: raw.conditions, paymentTerms: raw.paymentTerms,
          });
          commission.effectiveFromGiven = !!from.value;
        } catch (err) { errors.push(err.message.replace(/^Commission rule 1: /, 'Commission: ')); }
      }
    }
  }
  if ((raw.paymentTerms || '').length > 300) errors.push('Payment terms are longer than 300 characters');

  let action = 'error'; let existing = null; let newUniversities = universities; let newConsultancies = consultancies;
  if (!errors.length) {
    existing = lookups.existing.get(email) || null;
    if (!existing) action = 'create';
    else {
      const haveU = new Set((existing.universities || []).filter((u) => u.status === 'active').map((u) => String(u.university)));
      const haveC = new Set((existing.consultancies || []).filter((c) => c.status === 'active').map((c) => String(c.consultancy)));
      newUniversities = universities.filter((u) => !haveU.has(u._id)); newConsultancies = consultancies.filter((c) => !haveC.has(c._id));
      const skipped = (universities.length - newUniversities.length) + (consultancies.length - newConsultancies.length);
      if (skipped) warnings.push(`${skipped} association(s) already exist and will be skipped`);
      if (newUniversities.length || newConsultancies.length) {
        action = 'update';
        warnings.push(`Agent ${existing.agentCode} already exists: profile and commission stay unchanged; ${newUniversities.length} new university and ${newConsultancies.length} new consultancy association(s) will be added`);
      } else { action = 'skip'; warnings.push(`Agent ${existing.agentCode} already exists and nothing new would be added`); }
      if (commission || raw.paymentTerms || raw.phone || raw.companyName) warnings.push('Profile and commission columns are ignored for an existing agent');
    }
  }
  return {
    rowNumber: raw.rowNumber, name, email, action, errors, warnings, existingAgentId: existing?._id || null,
    plan: errors.length ? null : {
      status, phone: raw.phone || '', companyName: raw.companyName || '', onboardedAt: onboarded.value || null,
      universities: newUniversities, consultancies: newConsultancies, commission, paymentTerms: raw.paymentTerms || '',
    },
  };
};

/* ── Preview ───────────────────────────────────────────────────────── */
const jobView = (job, extra = {}) => {
  const o = job.toObject ? job.toObject() : job;
  return { ...o, ...extra, limits: LIMITS };
};

const preview = async (buffer, filename, actor) => {
  const rawRows = await parseFile(buffer, filename);
  const lookups = await loadLookups(rawRows);
  const seen = new Map();
  const staged = rawRows.map((raw) => validateRow(raw, lookups, seen));

  const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');
  const previous = await Import.findOne({ fileHash, status: 'completed' }).sort({ finishedAt: -1 }).select('_id finishedAt').lean();
  const count = (a) => staged.filter((r) => r.action === a).length;
  const job = await Import.create({
    fileName: filename, fileSize: buffer.length, fileHash, status: 'previewed',
    createdBy: { userId: actor?._id, name: [actor?.firstName, actor?.lastName].filter(Boolean).join(' ') || actor?.email || 'Supervisor' },
    totals: { rows: staged.length, create: count('create'), update: count('update'), skip: count('skip'), errors: count('error'), warnings: staged.filter((r) => r.warnings.length).length },
    previousImport: previous?._id || null,
    expiresAt: new Date(Date.now() + LIMITS.previewHours * 3600e3),
  });
  try {
    for (let i = 0; i < staged.length; i += 500) {
      await ImportRow.insertMany(staged.slice(i, i + 500).map(({ errors, warnings, ...r }) => ({ ...r, errorList: errors, warningList: warnings, importId: job._id, state: 'pending', expiresAt: job.expiresAt })), { ordered: true });
    }
  } catch (err) {
    await ImportRow.deleteMany({ importId: job._id }); await Import.deleteOne({ _id: job._id });
    throw err;
  }
  return { import: jobView(job, { previouslyImportedAt: previous?.finishedAt || null }), rows: await listRows(job._id, { filter: 'issues', page: 1, limit: 100 }) };
};

/* ── Rows ──────────────────────────────────────────────────────────── */
const rowFilter = (importId, filter) => {
  const q = { importId };
  if (filter === 'errors') q.action = 'error';
  else if (filter === 'warnings') q['warningList.0'] = { $exists: true };
  else if (filter === 'issues') q.$or = [{ action: 'error' }, { 'warningList.0': { $exists: true } }];
  else if (filter === 'failed') q.state = 'failed';
  else if (filter === 'skipped') q.state = 'skipped';
  else if (filter === 'create' || filter === 'update') q.action = filter;
  return q;
};

const presentRow = (r) => ({
  rowNumber: r.rowNumber, name: r.name, email: r.email, action: r.action, state: r.state, errors: r.errorList, warnings: r.warningList,
  universities: (r.plan?.universities || []).map((u) => ({ name: u.name, isDirect: u.isDirect })),
  consultancies: (r.plan?.consultancies || []).map((c) => c.code),
  hasCommission: !!r.plan?.commission, result: r.result?.message ? { agentCode: r.result.agentCode, message: r.result.message } : null,
});

const listRows = async (importId, { filter = 'all', page = 1, limit = 100 } = {}) => {
  if (!importId || !(await Import.exists({ _id: importId }))) throw new ApiError(404, 'Import not found');
  const p = Math.max(parseInt(page, 10) || 1, 1); const l = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 200);
  const q = rowFilter(importId, filter);
  const [docs, total] = await Promise.all([ImportRow.find(q).sort({ rowNumber: 1 }).skip((p - 1) * l).limit(l).lean(), ImportRow.countDocuments(q)]);
  return { rows: docs.map(presentRow), total, page: p, pages: Math.max(Math.ceil(total / l), 1), limit: l, filter };
};

/* ── Run (batches, in the background) ──────────────────────────────── */
const active = new Set(); // jobs being processed by THIS server process

const processRow = async (row, actor) => {
  const plan = row.plan; const out = { agentId: null, agentCode: '', message: '', created: false, updated: false, mappings: 0, consultancies: 0 };
  // Re-check by email now: a retry, or another run, may already have created this agent.
  let agent = await PartnerAgent.findOne({ email: row.email }).select('_id agentCode universities consultancies').lean();
  let recovered = false;
  if (!agent) {
    if (row.action === 'update') throw new Error('The agent no longer exists');
    const created = await agents.create({ name: row.name, email: row.email, phone: plan.phone, companyName: plan.companyName, onboardedAt: plan.onboardedAt }, actor);
    agent = { _id: created._id, agentCode: created.agentCode, universities: [], consultancies: [] }; out.created = true;
    if (plan.commission || plan.paymentTerms) {
      await agents.setCommission(agent._id, {
        commissionTerms: { paymentTerms: plan.paymentTerms },
        commissionRules: plan.commission ? [{ ...plan.commission, effectiveFrom: plan.commission.effectiveFrom }] : undefined,
      }, actor);
    }
    if (plan.status === 'inactive') await agents.setStatus(agent._id, 'inactive', actor);
  } else if (row.action === 'create') recovered = true; // created earlier (retry): only add missing associations
  out.agentId = agent._id; out.agentCode = agent.agentCode;
  const haveU = new Set((agent.universities || []).filter((u) => u.status === 'active').map((u) => String(u.university)));
  const haveC = new Set((agent.consultancies || []).filter((c) => c.status === 'active').map((c) => String(c.consultancy)));
  for (const u of plan.universities) {
    if (haveU.has(u._id)) continue;
    try { await agents.addUniversity(agent._id, { universityId: u._id, isDirect: u.isDirect }, actor); out.mappings += 1; } catch (err) { if (err.statusCode !== 409) throw err; }
  }
  for (const c of plan.consultancies) {
    if (haveC.has(c._id)) continue;
    try { await agents.addConsultancy(agent._id, { consultancyId: c._id }, actor); out.consultancies += 1; } catch (err) { if (err.statusCode !== 409) throw err; }
  }
  if (!out.created) out.updated = out.mappings + out.consultancies > 0;
  await agents.note(agent._id, actor, 'imported', `Bulk import, row ${row.rowNumber}${recovered ? ' (resumed)' : ''}`);
  out.message = out.created ? 'Agent created' : recovered ? 'Agent already existed; associations completed' : out.updated ? 'Associations added' : 'No change';
  return out;
};

const run = async (jobId, actor) => {
  if (active.has(String(jobId))) return;
  active.add(String(jobId));
  try {
    for (;;) {
      const batch = await ImportRow.find({ importId: jobId, state: 'pending', action: { $in: ['create', 'update'] } }).sort({ rowNumber: 1 }).limit(LIMITS.batchSize);
      if (!batch.length) break;
      const inc = { 'progress.processed': 0, 'progress.created': 0, 'progress.updated': 0, 'progress.failed': 0, 'progress.mappingsAdded': 0, 'progress.consultanciesAdded': 0 };
      for (const row of batch) {
        try {
          const r = await processRow(row, actor);
          row.state = 'done'; row.result = { agentId: r.agentId, agentCode: r.agentCode, message: r.message };
          if (r.created) inc['progress.created'] += 1; else if (r.updated) inc['progress.updated'] += 1;
          inc['progress.mappingsAdded'] += r.mappings; inc['progress.consultanciesAdded'] += r.consultancies;
        } catch (err) {
          row.state = 'failed'; row.result = { message: String(err.message || 'Import failed').slice(0, 300) }; inc['progress.failed'] += 1;
        }
        inc['progress.processed'] += 1;
        await row.save();
      }
      await Import.updateOne({ _id: jobId }, { $inc: inc, $set: { heartbeatAt: new Date() } });
      await new Promise((resolve) => setImmediate(resolve)); // let other requests run between batches
    }
    // Rows that were never meant to be written (errors, "no change") are closed as skipped.
    const closed = await ImportRow.updateMany({ importId: jobId, state: 'pending', action: { $in: ['skip', 'error'] } }, { $set: { state: 'skipped' } });
    const job = await Import.findById(jobId);
    const skipped = await ImportRow.countDocuments({ importId: jobId, state: 'skipped' });
    job.progress.skipped = skipped; job.progress.processed = job.totals.rows - await ImportRow.countDocuments({ importId: jobId, state: 'pending' });
    job.status = 'completed'; job.finishedAt = new Date(); job.heartbeatAt = new Date(); job.error = '';
    await job.save();
    void closed;
  } catch (err) {
    await Import.updateOne({ _id: jobId }, { $set: { status: 'failed', error: String(err.message || err).slice(0, 300), heartbeatAt: new Date() } });
  } finally {
    active.delete(String(jobId));
  }
};

const isStale = (job) => job.status === 'running' && !active.has(String(job._id)) && (!job.heartbeatAt || Date.now() - new Date(job.heartbeatAt).getTime() > LIMITS.staleSeconds * 1000);

const get = async (id) => {
  const job = await Import.findById(id);
  if (!job) throw new ApiError(404, 'Import not found');
  if (isStale(job)) { job.status = 'interrupted'; await job.save(); }
  return jobView(job, { running: active.has(String(job._id)) });
};

const start = async (id, { skipInvalid = false } = {}, actor) => {
  const job = await Import.findById(id);
  if (!job) throw new ApiError(404, 'Import not found or the preview has expired. Upload the file again.');
  if (isStale(job)) { job.status = 'interrupted'; }
  if (job.status === 'completed') throw new ApiError(409, 'This import has already been completed. Upload the file again to check for anything new.');
  if (job.status === 'running' && active.has(String(job._id))) return jobView(job, { running: true });
  if (job.status === 'previewed') {
    if (job.totals.errors && !skipInvalid) throw new ApiError(422, `${job.totals.errors} row(s) have errors. Fix them, or choose to import the valid rows only.`);
    job.skipInvalid = !!skipInvalid;
  }
  if (!['previewed', 'interrupted', 'failed', 'running'].includes(job.status)) throw new ApiError(409, 'This import cannot be started');
  const keepUntil = new Date(Date.now() + LIMITS.historyDays * 86400e3);
  job.status = 'running'; job.startedAt = job.startedAt || new Date(); job.heartbeatAt = new Date(); job.finishedAt = null; job.error = ''; job.expiresAt = keepUntil;
  await job.save();
  await ImportRow.updateMany({ importId: job._id }, { $set: { expiresAt: keepUntil } });
  setImmediate(() => { run(job._id, actor).catch(() => {}); }); // not awaited: the request returns at once
  return jobView(job, { running: true });
};

const history = async ({ page = 1, limit = 20 } = {}) => {
  const p = Math.max(parseInt(page, 10) || 1, 1); const l = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const q = { status: { $ne: 'previewed' } };
  const [docs, total] = await Promise.all([Import.find(q).sort({ createdAt: -1 }).skip((p - 1) * l).limit(l), Import.countDocuments(q)]);
  const items = [];
  for (const job of docs) { if (isStale(job)) { job.status = 'interrupted'; await job.save(); } items.push(jobView(job, { running: active.has(String(job._id)) })); }
  return { imports: items, total, page: p, pages: Math.max(Math.ceil(total / l), 1), limit: l };
};

/* ── Template ──────────────────────────────────────────────────────── */
const template = async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Agents');
  sheet.columns = [
    { header: 'Name', width: 26 }, { header: 'Email', width: 30 }, { header: 'Phone', width: 16 }, { header: 'Company', width: 24 },
    { header: 'Onboarding Date', width: 16 }, { header: 'Status', width: 10 },
    { header: 'Universities', width: 48 }, { header: 'Direct Universities', width: 36 }, { header: 'Consultancies', width: 18 },
    { header: 'Commission Type', width: 16 }, { header: 'Commission Rate (%)', width: 18 }, { header: 'Flat Amount', width: 12 }, { header: 'Currency', width: 9 },
    { header: 'Commission Effective From', width: 22 }, { header: 'Commission Effective To', width: 22 }, { header: 'Commission Conditions', width: 30 }, { header: 'Payment Terms', width: 32 },
  ];
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF087F78' } };
  sheet.addRow(['Example Partner', 'partner@example.com', '9876543210', 'Example Education', '2026-01-15', 'active',
    'University of Leeds; University of Manchester', 'University of Leeds', 'IDP; PTE', 'percentage', 10, '', 'INR', '2026-01-15', '', 'Intake after January', 'Paid within 45 days of enrolment']);
  const notes = workbook.addWorksheet('Notes');
  notes.addRows([
    [`Limits: up to ${LIMITS.maxRows.toLocaleString('en-IN')} agent rows and ${LIMITS.maxFileMb} MB per file, .xlsx or .csv. Split larger lists into several files.`],
    ['Only Name and Email are required.'],
    ['Separate several universities or consultancies with ; or |. Use the exact name of an active university; add the country in brackets if the name exists in more than one country, e.g. "Name (Country)".'],
    ['Consultancies are matched by code or name (for example IDP, PTE) and must already exist in the consultancy list.'],
    ['Direct Universities must also appear in the Universities column.'],
    ['An email that already exists never creates a second agent: only new university and consultancy associations are added; the profile and commission are left unchanged.'],
    ['Commission columns record agreed terms for reference only. Nothing is calculated or paid from them. Give a rate (percentage) or a flat amount, not both. Slabs are added in the agent profile.'],
    ['Dates: YYYY-MM-DD or DD/MM/YYYY. Status: active or inactive (default active).'],
    ['Importing the same file again is safe: agents that already exist are never duplicated.'],
  ]);
  notes.getColumn(1).width = 140;
  return workbook.xlsx.writeBuffer();
};

module.exports = { preview, listRows, start, get, history, template, LIMITS, _active: active };
