const mongoose = require('mongoose');
const PartnerAgent = require('../models/PartnerAgent');
const PartnerConsultancy = require('../models/PartnerConsultancy');
const University = require('../models/University');
const Counter = require('../models/Counter');
const ApiError = require('../utils/ApiError');
const rules = require('./partnerAgent.rules');
const files = require('./partnerAgentFiles.service');

const HISTORY_LIMIT = 200;
// IDP and PTE are the two consultancies known today. They are ensured as ordinary records on first use;
// any other consultancy is added through the same master list, with no code or schema change.
const DEFAULT_CONSULTANCIES = [{ code: 'IDP', name: 'IDP' }, { code: 'PTE', name: 'PTE' }];
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const actorOf = (user) => ({
  userId: user?._id,
  name: [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() || user?.email || 'Supervisor',
});
const isId = (value) => mongoose.Types.ObjectId.isValid(String(value));

const nextAgentCode = async () => {
  const counter = await Counter.findOneAndUpdate({ _id: 'partnerAgent' }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return `AGT-${String(counter.seq).padStart(4, '0')}`;
};

const record = (agent, actor, action, summary) => {
  agent.history.push({ at: new Date(), by: actorOf(actor), action, summary });
  if (agent.history.length > HISTORY_LIMIT) agent.history.splice(0, agent.history.length - HISTORY_LIMIT);
  agent.updatedBy = actor?._id;
};

const load = async (id) => {
  if (!isId(id)) throw new ApiError(404, 'Agent not found');
  const agent = await PartnerAgent.findById(id);
  if (!agent) throw new ApiError(404, 'Agent not found');
  return agent;
};

/** Everything the UI needs, with derived fields. Stored-file internals (ids, hashes) are never included. */
const present = (agent) => {
  const o = agent.toObject ? agent.toObject() : agent;
  const now = new Date();
  return {
    ...o,
    documents: (o.documents || []).map((d) => ({
      ...d,
      file: d.file ? { filename: d.file.filename, contentType: d.file.contentType, size: d.file.size, uploadedAt: d.file.uploadedAt } : null,
      hasFile: !!d.file,
      isExpired: rules.isDocumentExpired(d, now),
    })),
    documentCounts: (o.documents || []).reduce((acc, d) => ({ ...acc, [d.category]: (acc[d.category] || 0) + 1 }), {}),
    agreements: (o.agreements || []).map((a) => ({ ...a, effectiveStatus: rules.effectiveAgreementStatus(a, now) })),
    commissionRules: (o.commissionRules || []).map((r) => ({ ...r, isCurrent: rules.isRuleCurrent(r, now), summary: rules.describeRule(r) })),
    commissionSummary: rules.summarizeCommission(o.commissionRules, now),
    history: [...(o.history || [])].reverse(),
  };
};

const getPopulated = async (id) => {
  const agent = await PartnerAgent.findById(id)
    .populate({ path: 'universities.university', select: 'institutionName city stateRegion country isActive', populate: { path: 'country', select: 'name code' } })
    .populate({ path: 'commissionRules.university', select: 'institutionName' })
    .populate({ path: 'consultancies.consultancy', select: 'name code isActive' });
  if (!agent) throw new ApiError(404, 'Agent not found');
  return present(agent);
};

const activeUniversityIds = (agent) => agent.universities.filter((u) => u.status === 'active').map((u) => u.university);

/* ── Consultancy master list ───────────────────────────────────────── */
const ensureDefaultConsultancies = async () => {
  await Promise.all(DEFAULT_CONSULTANCIES.map((c) => PartnerConsultancy.updateOne({ code: c.code }, { $setOnInsert: { name: c.name, isActive: true } }, { upsert: true })));
};

const listConsultancies = async () => {
  await ensureDefaultConsultancies();
  const [items, usage] = await Promise.all([
    PartnerConsultancy.find().sort({ name: 1 }).lean(),
    PartnerAgent.aggregate([{ $unwind: '$consultancies' }, { $match: { 'consultancies.status': 'active' } }, { $group: { _id: '$consultancies.consultancy', agents: { $sum: 1 } } }]),
  ]);
  const counts = new Map(usage.map((u) => [String(u._id), u.agents]));
  return items.map((c) => ({ ...c, agentCount: counts.get(String(c._id)) || 0 }));
};

const codeFrom = (name) => String(name || '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);

const createConsultancy = async (payload) => {
  const name = String(payload.name || '').trim();
  if (!name) throw new ApiError(422, 'Consultancy name is required');
  const code = String(payload.code || codeFrom(name)).trim().toUpperCase();
  if (!code) throw new ApiError(422, 'A short code is required');
  if (await PartnerConsultancy.exists({ code })) throw new ApiError(409, `A consultancy with code ${code} already exists`);
  if (await PartnerConsultancy.exists({ name: new RegExp(`^${escapeRegex(name)}$`, 'i') })) throw new ApiError(409, `A consultancy named ${name} already exists`);
  return (await PartnerConsultancy.create({ name, code, description: String(payload.description || '').trim() })).toObject();
};

const updateConsultancy = async (id, payload) => {
  if (!isId(id)) throw new ApiError(404, 'Consultancy not found');
  const consultancy = await PartnerConsultancy.findById(id);
  if (!consultancy) throw new ApiError(404, 'Consultancy not found');
  if (payload.name !== undefined) {
    const name = String(payload.name).trim();
    if (!name) throw new ApiError(422, 'Consultancy name cannot be empty');
    if (await PartnerConsultancy.exists({ _id: { $ne: consultancy._id }, name: new RegExp(`^${escapeRegex(name)}$`, 'i') })) throw new ApiError(409, `A consultancy named ${name} already exists`);
    consultancy.name = name;
  }
  if (payload.description !== undefined) consultancy.description = String(payload.description || '').trim();
  if (payload.isActive !== undefined) consultancy.isActive = payload.isActive === true;
  await consultancy.save();
  return consultancy.toObject();
};

/* ── Listing ────────────────────────────────────────────────────────── */
const list = async (query = {}) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 10, 1), 100);
  const filter = {};
  const search = String(query.search || '').trim();
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: rx }, { agentCode: rx }, { email: rx }, { phone: rx }, { companyName: rx }];
  }
  if (['active', 'inactive'].includes(query.status)) filter.status = query.status;
  if (query.university && isId(query.university)) filter['universities.university'] = new mongoose.Types.ObjectId(String(query.university));
  if (query.consultancy && isId(query.consultancy)) filter['consultancies.consultancy'] = new mongoose.Types.ObjectId(String(query.consultancy));

  const [docs, total] = await Promise.all([
    PartnerAgent.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
      .populate({ path: 'universities.university', select: 'institutionName' })
      .populate({ path: 'consultancies.consultancy', select: 'name code' }).lean(),
    PartnerAgent.countDocuments(filter),
  ]);
  const now = new Date();
  const agents = docs.map((a) => ({
    _id: a._id, agentCode: a.agentCode, name: a.name, companyName: a.companyName, email: a.email, phone: a.phone,
    status: a.status, onboardedAt: a.onboardedAt,
    universities: (a.universities || []).filter((u) => u.status === 'active' && u.university).map((u) => ({ _id: u.university._id, institutionName: u.university.institutionName, isDirect: !!u.isDirect })),
    consultancies: (a.consultancies || []).filter((c) => c.status === 'active' && c.consultancy).map((c) => ({ _id: c.consultancy._id, code: c.consultancy.code, name: c.consultancy.name })),
    commissionSummary: rules.summarizeCommission(a.commissionRules, now),
  }));
  return { agents, total, page, pages: Math.max(Math.ceil(total / limit), 1), limit };
};

/* ── Create / profile ───────────────────────────────────────────────── */
const PROFILE_FIELDS = ['name', 'companyName', 'email', 'phone', 'alternatePhone', 'notes'];
const ADDRESS_FIELDS = ['line1', 'line2', 'city', 'state', 'country', 'postalCode'];

const applyProfile = (agent, payload) => {
  for (const key of PROFILE_FIELDS) {
    if (payload[key] !== undefined) agent[key] = String(payload[key] ?? '').trim();
  }
  if (payload.email !== undefined) agent.email = String(payload.email).trim().toLowerCase();
  if (payload.address && typeof payload.address === 'object') {
    for (const key of ADDRESS_FIELDS) {
      if (payload.address[key] !== undefined) agent.address[key] = String(payload.address[key] ?? '').trim();
    }
  }
};

const create = async (payload, actor) => {
  const email = String(payload.email || '').trim().toLowerCase();
  if (await PartnerAgent.exists({ email })) throw new ApiError(409, 'An agent with this email already exists');
  const agent = new PartnerAgent({ agentCode: await nextAgentCode(), name: String(payload.name || '').trim(), email, createdBy: actor?._id });
  applyProfile(agent, payload);
  if (payload.onboardedAt) {
    const when = rules.toDate(payload.onboardedAt);
    if (!when) throw new ApiError(422, 'Onboarding date is not valid');
    agent.onboardedAt = when;
  }
  record(agent, actor, 'created', `Agent ${agent.agentCode} created`);
  await agent.save();
  return getPopulated(agent._id);
};

const get = (id) => getPopulated(id);

const updateProfile = async (id, payload, actor) => {
  const agent = await load(id);
  if (payload.email !== undefined) {
    const email = String(payload.email).trim().toLowerCase();
    if (email !== agent.email && await PartnerAgent.exists({ email, _id: { $ne: agent._id } })) {
      throw new ApiError(409, 'An agent with this email already exists');
    }
  }
  if (payload.onboardedAt !== undefined) {
    const when = rules.toDate(payload.onboardedAt);
    if (!when) throw new ApiError(422, 'Onboarding date is not valid');
    agent.onboardedAt = when;
  }
  const changed = [...PROFILE_FIELDS, 'address', 'onboardedAt'].filter((key) => payload[key] !== undefined);
  applyProfile(agent, payload);
  record(agent, actor, 'profile-updated', `Updated ${changed.join(', ') || 'profile'}`);
  await agent.save();
  return getPopulated(agent._id);
};

/** Administrative record state only. It has no effect on any login, because partner agents have none. */
const setStatus = async (id, status, actor) => {
  const agent = await load(id);
  if (agent.status === status) return getPopulated(agent._id);
  agent.status = status;
  record(agent, actor, status === 'active' ? 'activated' : 'deactivated', `Agent record ${status === 'active' ? 'activated' : 'deactivated'}`);
  await agent.save();
  return getPopulated(agent._id);
};

/** Username and login ID are informational records for administrative reference; no credential is kept. */
const updateLoginRecord = async (id, payload, actor) => {
  const agent = await load(id);
  const steps = [];
  if (payload.loginId !== undefined) {
    const loginId = String(payload.loginId || '').trim().toLowerCase();
    if (loginId && loginId !== agent.loginRecord.loginId && await PartnerAgent.exists({ 'loginRecord.loginId': loginId, _id: { $ne: agent._id } })) {
      throw new ApiError(409, 'This login ID is already recorded for another agent');
    }
    agent.loginRecord.loginId = loginId || undefined;
    steps.push('login ID');
  }
  if (payload.username !== undefined) { agent.loginRecord.username = String(payload.username || '').trim(); steps.push('username'); }
  if (!steps.length) throw new ApiError(422, 'Nothing to update');
  record(agent, actor, 'login-record-updated', `Updated ${steps.join(' and ')} (reference record)`);
  await agent.save();
  return getPopulated(agent._id);
};

/* ── Commission (reference terms only) ──────────────────────────────── */
const setCommission = async (id, payload, actor) => {
  const agent = await load(id);
  if (payload.commissionTerms) {
    const terms = payload.commissionTerms;
    if (terms.paymentTerms !== undefined) agent.commissionTerms.paymentTerms = String(terms.paymentTerms || '').trim();
    if (terms.currency !== undefined) agent.commissionTerms.currency = String(terms.currency || 'INR').trim().toUpperCase().slice(0, 3);
    if (terms.notes !== undefined) agent.commissionTerms.notes = String(terms.notes || '').trim();
  }
  if (payload.commissionRules !== undefined) {
    agent.commissionRules = rules.normalizeRuleSet(payload.commissionRules, activeUniversityIds(agent));
  }
  record(agent, actor, 'commission-updated', `Commission reference terms saved (${agent.commissionRules.length} rule${agent.commissionRules.length === 1 ? '' : 's'})`);
  await agent.save();
  return getPopulated(agent._id);
};

/* ── Partner universities ──────────────────────────────────────────── */
const addUniversity = async (id, payload, actor) => {
  const agent = await load(id);
  if (!isId(payload.universityId)) throw new ApiError(422, 'Choose a university');
  const university = await University.findById(payload.universityId).select('institutionName isActive');
  if (!university) throw new ApiError(404, 'University not found');
  if (!university.isActive) throw new ApiError(422, 'This university is inactive');
  const existing = agent.universities.find((link) => String(link.university) === String(university._id));
  if (existing && existing.status === 'active') throw new ApiError(409, 'This university is already associated with the agent');
  if (existing) { existing.status = 'active'; existing.associatedAt = new Date(); if (payload.notes !== undefined) existing.notes = String(payload.notes).trim(); }
  else agent.universities.push({ university: university._id, notes: String(payload.notes || '').trim(), isDirect: payload.isDirect === true });
  if (existing && payload.isDirect !== undefined) existing.isDirect = payload.isDirect === true;
  record(agent, actor, 'university-added', `Associated ${university.institutionName}`);
  await agent.save();
  return getPopulated(agent._id);
};

const updateUniversity = async (id, linkId, payload, actor) => {
  const agent = await load(id);
  const link = agent.universities.id(linkId);
  if (!link) throw new ApiError(404, 'University association not found');
  if (payload.notes !== undefined) link.notes = String(payload.notes || '').trim();
  if (payload.isDirect !== undefined) link.isDirect = payload.isDirect === true;
  if (payload.status !== undefined) {
    if (payload.status === 'inactive' && agent.commissionRules.some((r) => r.isActive && String(r.university) === String(link.university))) {
      throw new ApiError(409, 'This university has an active commission rule. Deactivate that rule first.');
    }
    link.status = payload.status;
  }
  record(agent, actor, 'university-updated', `Updated university association${payload.status ? ` (${payload.status})` : ''}`);
  await agent.save();
  return getPopulated(agent._id);
};

const removeUniversity = async (id, linkId, actor) => {
  const agent = await load(id);
  const link = agent.universities.id(linkId);
  if (!link) throw new ApiError(404, 'University association not found');
  if (agent.commissionRules.some((r) => String(r.university) === String(link.university))) {
    throw new ApiError(409, 'A commission rule refers to this university. Remove that rule first.');
  }
  agent.universities.pull(link._id);
  record(agent, actor, 'university-removed', 'Removed a partner university');
  await agent.save();
  return getPopulated(agent._id);
};

/* ── Consultancy associations ──────────────────────────────────────── */
const addConsultancy = async (id, payload, actor) => {
  const agent = await load(id);
  if (!isId(payload.consultancyId)) throw new ApiError(422, 'Choose a consultancy');
  const consultancy = await PartnerConsultancy.findById(payload.consultancyId);
  if (!consultancy) throw new ApiError(404, 'Consultancy not found');
  if (!consultancy.isActive) throw new ApiError(422, 'This consultancy is inactive');
  const existing = agent.consultancies.find((link) => String(link.consultancy) === String(consultancy._id));
  if (existing && existing.status === 'active') throw new ApiError(409, `The agent is already associated with ${consultancy.name}`);
  if (existing) { existing.status = 'active'; existing.associatedAt = new Date(); if (payload.referenceNo !== undefined) existing.referenceNo = String(payload.referenceNo).trim(); if (payload.notes !== undefined) existing.notes = String(payload.notes).trim(); }
  else agent.consultancies.push({ consultancy: consultancy._id, referenceNo: String(payload.referenceNo || '').trim(), notes: String(payload.notes || '').trim() });
  record(agent, actor, 'consultancy-added', `Associated with ${consultancy.name}`);
  await agent.save();
  return getPopulated(agent._id);
};

const updateConsultancyLink = async (id, linkId, payload, actor) => {
  const agent = await load(id);
  const link = agent.consultancies.id(linkId);
  if (!link) throw new ApiError(404, 'Consultancy association not found');
  if (payload.referenceNo !== undefined) link.referenceNo = String(payload.referenceNo || '').trim();
  if (payload.notes !== undefined) link.notes = String(payload.notes || '').trim();
  if (payload.status !== undefined) link.status = payload.status;
  record(agent, actor, 'consultancy-updated', `Updated consultancy association${payload.status ? ` (${payload.status})` : ''}`);
  await agent.save();
  return getPopulated(agent._id);
};

const removeConsultancyLink = async (id, linkId, actor) => {
  const agent = await load(id);
  const link = agent.consultancies.id(linkId);
  if (!link) throw new ApiError(404, 'Consultancy association not found');
  agent.consultancies.pull(link._id);
  record(agent, actor, 'consultancy-removed', 'Removed a consultancy association');
  await agent.save();
  return getPopulated(agent._id);
};

/* ── Documents (metadata + private file or optional external link) ─── */
const addDocument = async (id, payload, file, actor) => {
  const agent = await load(id);
  const data = rules.normalizeDocument(payload);
  const stored = file ? await files.store(file, actor?._id) : null;
  agent.documents.push({ ...data, file: stored });
  record(agent, actor, 'document-added', `${data.category.toUpperCase()} record "${data.title}" added${stored ? ' with an uploaded file' : ''}`);
  try { await agent.save(); } catch (err) { if (stored) await files.remove(stored.fileId).catch(() => {}); throw err; }
  return getPopulated(agent._id);
};

const updateDocument = async (id, documentId, payload, file, actor) => {
  const agent = await load(id);
  const doc = agent.documents.id(documentId);
  if (!doc) throw new ApiError(404, 'Document not found');
  const data = rules.normalizeDocument({ ...doc.toObject(), ...payload });
  const statusChange = data.status !== doc.status ? ` (status ${doc.status} to ${data.status})` : '';
  const previous = doc.file?.fileId;
  const stored = file ? await files.store(file, actor?._id) : null;
  doc.set(data);
  if (stored) doc.file = stored;
  record(agent, actor, 'document-updated', `${data.category.toUpperCase()} record "${data.title}" updated${statusChange}${stored ? (previous ? ', file replaced' : ', file uploaded') : ''}`);
  try { await agent.save(); } catch (err) { if (stored) await files.remove(stored.fileId).catch(() => {}); throw err; }
  if (stored && previous) await files.remove(previous).catch(() => {}); // old file is only deleted once the new one is saved
  return getPopulated(agent._id);
};

const removeDocument = async (id, documentId, actor) => {
  const agent = await load(id);
  const doc = agent.documents.id(documentId);
  if (!doc) throw new ApiError(404, 'Document not found');
  const title = doc.title; const fileId = doc.file?.fileId;
  agent.documents.pull(doc._id);
  record(agent, actor, 'document-removed', `Document "${title}" removed${fileId ? ' and its file deleted' : ''}`);
  await agent.save();
  if (fileId) await files.remove(fileId);
  return getPopulated(agent._id);
};

/** Opens a stored document file for an authenticated download. */
const openDocumentFile = async (id, documentId) => {
  const agent = await load(id);
  const doc = agent.documents.id(documentId);
  if (!doc) throw new ApiError(404, 'Document not found');
  if (!doc.file?.fileId) throw new ApiError(404, 'This record has no uploaded file');
  return { agent, doc, file: doc.file, stream: files.open(doc.file.fileId) };
};

/** Adds an audit-history line without changing anything else (used by bulk import). */
const note = async (id, actor, action, summary) => {
  const agent = await load(id);
  record(agent, actor, action, summary);
  await agent.save();
};

/* ── Agreements ────────────────────────────────────────────────────── */
const addAgreement = async (id, payload, actor) => {
  const agent = await load(id);
  const data = rules.normalizeAgreement(payload);
  agent.agreements.push(data);
  record(agent, actor, 'agreement-added', `Agreement "${data.title}" added`);
  await agent.save();
  return getPopulated(agent._id);
};

const updateAgreement = async (id, agreementId, payload, actor) => {
  const agent = await load(id);
  const agreement = agent.agreements.id(agreementId);
  if (!agreement) throw new ApiError(404, 'Agreement not found');
  const data = rules.normalizeAgreement({ ...agreement.toObject(), ...payload });
  agreement.set(data);
  record(agent, actor, 'agreement-updated', `Agreement "${data.title}" updated`);
  await agent.save();
  return getPopulated(agent._id);
};

const removeAgreement = async (id, agreementId, actor) => {
  const agent = await load(id);
  const agreement = agent.agreements.id(agreementId);
  if (!agreement) throw new ApiError(404, 'Agreement not found');
  const title = agreement.title;
  agent.agreements.pull(agreement._id);
  record(agent, actor, 'agreement-removed', `Agreement "${title}" removed`);
  await agent.save();
  return getPopulated(agent._id);
};

module.exports = {
  list, create, get, updateProfile, setStatus, updateLoginRecord, setCommission,
  addUniversity, updateUniversity, removeUniversity,
  addConsultancy, updateConsultancyLink, removeConsultancyLink,
  listConsultancies, createConsultancy, updateConsultancy, ensureDefaultConsultancies, DEFAULT_CONSULTANCIES,
  addDocument, updateDocument, removeDocument, openDocumentFile,
  addAgreement, updateAgreement, removeAgreement, note,
};
