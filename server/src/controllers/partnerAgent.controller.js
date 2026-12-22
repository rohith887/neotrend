const service = require('../services/partnerAgent.service');
const importService = require('../services/partnerAgentImport.service');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/ApiResponse');
const { logEvent } = require('../services/systemLog.service');

// Audit trail in the shared system log. Only ids and short descriptions are logged: never file contents
// or free-text contact details.
const audit = (req, action, agent, message, extra = {}) => logEvent({
  module: 'crud',
  action,
  username: req.user.email,
  userId: String(req.user._id),
  role: String(req.role.name || '').toUpperCase(),
  message: `${message}${agent ? `: ${agent.agentCode || ''} ${agent.name || ''}` : ''}`.trim(),
  apiPath: req.originalUrl,
  statusCode: 200,
  ipAddress: req.ip,
  requestId: String(req._tasaRequestId || ''),
  metadata: { partnerAgentId: String(agent?._id || ''), agentCode: agent?.agentCode || '', ...extra },
});

const list = asyncHandler(async (req, res) => success(res, await service.list(req.query), 'Agents fetched'));
const get = asyncHandler(async (req, res) => success(res, await service.get(req.params.id), 'Agent fetched'));

const create = asyncHandler(async (req, res) => {
  const agent = await service.create(req.body, req.user);
  audit(req, 'PARTNER_AGENT_CREATED', agent, 'Partner agent created');
  return success(res, agent, 'Agent created', 201);
});

const updateProfile = asyncHandler(async (req, res) => {
  const agent = await service.updateProfile(req.params.id, req.body, req.user);
  audit(req, 'PARTNER_AGENT_UPDATED', agent, 'Partner agent profile updated');
  return success(res, agent, 'Agent updated');
});

const setStatus = asyncHandler(async (req, res) => {
  const agent = await service.setStatus(req.params.id, req.body.status, req.user);
  audit(req, agent.status === 'active' ? 'PARTNER_AGENT_ACTIVATED' : 'PARTNER_AGENT_DEACTIVATED', agent, `Partner agent record ${agent.status === 'active' ? 'activated' : 'deactivated'}`);
  return success(res, agent, 'Agent status updated');
});

const updateLoginRecord = asyncHandler(async (req, res) => {
  const agent = await service.updateLoginRecord(req.params.id, req.body, req.user);
  audit(req, 'PARTNER_AGENT_LOGIN_RECORD_UPDATED', agent, 'Partner agent login record updated');
  return success(res, agent, 'Login record updated');
});

const setCommission = asyncHandler(async (req, res) => {
  const agent = await service.setCommission(req.params.id, req.body, req.user);
  audit(req, 'PARTNER_AGENT_COMMISSION_UPDATED', agent, 'Partner agent commission reference updated', { rules: agent.commissionRules.length });
  return success(res, agent, 'Commission saved');
});

const addUniversity = asyncHandler(async (req, res) => {
  const agent = await service.addUniversity(req.params.id, req.body, req.user);
  audit(req, 'PARTNER_AGENT_UNIVERSITY_ADDED', agent, 'Partner university associated', { universityId: String(req.body.universityId) });
  return success(res, agent, 'University associated', 201);
});
const updateUniversity = asyncHandler(async (req, res) => {
  const agent = await service.updateUniversity(req.params.id, req.params.linkId, req.body, req.user);
  audit(req, 'PARTNER_AGENT_UNIVERSITY_UPDATED', agent, 'Partner university updated');
  return success(res, agent, 'University updated');
});
const removeUniversity = asyncHandler(async (req, res) => {
  const agent = await service.removeUniversity(req.params.id, req.params.linkId, req.user);
  audit(req, 'PARTNER_AGENT_UNIVERSITY_REMOVED', agent, 'Partner university removed');
  return success(res, agent, 'University removed');
});

const listConsultancies = asyncHandler(async (req, res) => success(res, await service.listConsultancies(), 'Consultancies fetched'));
const createConsultancy = asyncHandler(async (req, res) => {
  const item = await service.createConsultancy(req.body);
  audit(req, 'PARTNER_CONSULTANCY_CREATED', null, `Consultancy ${item.code} created`, { consultancyId: String(item._id) });
  return success(res, item, 'Consultancy created', 201);
});
const updateConsultancy = asyncHandler(async (req, res) => {
  const item = await service.updateConsultancy(req.params.consultancyId, req.body);
  audit(req, 'PARTNER_CONSULTANCY_UPDATED', null, `Consultancy ${item.code} updated`, { consultancyId: String(item._id), isActive: item.isActive });
  return success(res, item, 'Consultancy updated');
});
const addConsultancy = asyncHandler(async (req, res) => {
  const agent = await service.addConsultancy(req.params.id, req.body, req.user);
  audit(req, 'PARTNER_AGENT_CONSULTANCY_ADDED', agent, 'Partner consultancy associated', { consultancyId: String(req.body.consultancyId) });
  return success(res, agent, 'Consultancy associated', 201);
});
const updateConsultancyLink = asyncHandler(async (req, res) => {
  const agent = await service.updateConsultancyLink(req.params.id, req.params.linkId, req.body, req.user);
  audit(req, 'PARTNER_AGENT_CONSULTANCY_UPDATED', agent, 'Partner consultancy association updated');
  return success(res, agent, 'Consultancy association updated');
});
const removeConsultancyLink = asyncHandler(async (req, res) => {
  const agent = await service.removeConsultancyLink(req.params.id, req.params.linkId, req.user);
  audit(req, 'PARTNER_AGENT_CONSULTANCY_REMOVED', agent, 'Partner consultancy association removed');
  return success(res, agent, 'Consultancy association removed');
});

const addDocument = asyncHandler(async (req, res) => {
  const agent = await service.addDocument(req.params.id, req.body, req.file, req.user);
  audit(req, 'PARTNER_AGENT_DOCUMENT_ADDED', agent, 'Partner agent document record added', { category: req.body.category, withFile: !!req.file });
  return success(res, agent, 'Document added', 201);
});
const updateDocument = asyncHandler(async (req, res) => {
  const agent = await service.updateDocument(req.params.id, req.params.documentId, req.body, req.file, req.user);
  audit(req, 'PARTNER_AGENT_DOCUMENT_UPDATED', agent, 'Partner agent document record updated', { fileReplaced: !!req.file });
  return success(res, agent, 'Document updated');
});
const removeDocument = asyncHandler(async (req, res) => {
  const agent = await service.removeDocument(req.params.id, req.params.documentId, req.user);
  audit(req, 'PARTNER_AGENT_DOCUMENT_REMOVED', agent, 'Partner agent document record removed');
  return success(res, agent, 'Document removed');
});

// Streams a stored file to an authenticated supervisor. Never cached, never sniffed, never public.
const downloadDocument = asyncHandler(async (req, res) => {
  const { agent, doc, file, stream } = await service.openDocumentFile(req.params.id, req.params.documentId);
  const inline = req.query.inline === '1';
  const asciiName = String(file.filename || 'document').replace(/[^\w.\- ()]/g, '_');
  res.setHeader('Content-Type', file.contentType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(file.filename || asciiName)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  if (file.size) res.setHeader('Content-Length', String(file.size));
  audit(req, 'PARTNER_AGENT_DOCUMENT_ACCESSED', agent, `Partner agent document ${inline ? 'viewed' : 'downloaded'}`, { documentId: String(doc._id), category: doc.category });
  stream.on('error', () => { if (!res.headersSent) res.status(404).end(); else res.destroy(); });
  stream.pipe(res);
});

const addAgreement = asyncHandler(async (req, res) => {
  const agent = await service.addAgreement(req.params.id, req.body, req.user);
  audit(req, 'PARTNER_AGENT_AGREEMENT_ADDED', agent, 'Partner agreement added');
  return success(res, agent, 'Agreement added', 201);
});
const updateAgreement = asyncHandler(async (req, res) => {
  const agent = await service.updateAgreement(req.params.id, req.params.agreementId, req.body, req.user);
  audit(req, 'PARTNER_AGENT_AGREEMENT_UPDATED', agent, 'Partner agreement updated');
  return success(res, agent, 'Agreement updated');
});
const removeAgreement = asyncHandler(async (req, res) => {
  const agent = await service.removeAgreement(req.params.id, req.params.agreementId, req.user);
  audit(req, 'PARTNER_AGENT_AGREEMENT_REMOVED', agent, 'Partner agreement removed');
  return success(res, agent, 'Agreement removed');
});

/* ── Bulk import ───────────────────────────────────────────────────── */
const importTemplate = asyncHandler(async (req, res) => {
  const buffer = await importService.template();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="partner-agents-import-template.xlsx"');
  return res.send(buffer);
});
const importPreview = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'No file uploaded');
  const result = await importService.preview(req.file.buffer, req.file.originalname, req.user);
  audit(req, 'PARTNER_AGENT_IMPORT_PREVIEWED', null, `Partner agent import previewed (${result.import.totals.rows} rows)`, { importId: String(result.import._id), rows: result.import.totals.rows, errors: result.import.totals.errors });
  return success(res, result, 'Import preview ready');
});
const importRows = asyncHandler(async (req, res) => success(res, await importService.listRows(req.params.importId, req.query), 'Import rows fetched'));
const importGet = asyncHandler(async (req, res) => success(res, await importService.get(req.params.importId), 'Import fetched'));
const importHistory = asyncHandler(async (req, res) => success(res, await importService.history(req.query), 'Import history fetched'));
const importStart = asyncHandler(async (req, res) => {
  const job = await importService.start(req.params.importId, { skipInvalid: req.body?.skipInvalid === true || req.body?.skipInvalid === 'true' }, req.user);
  audit(req, 'PARTNER_AGENT_IMPORT_STARTED', null, `Partner agent import started (${job.totals.rows} rows)`, { importId: String(job._id), rows: job.totals.rows });
  return success(res, job, 'Import started', 202);
});

module.exports = {
  list, get, create, updateProfile, setStatus, updateLoginRecord, setCommission,
  addUniversity, updateUniversity, removeUniversity,
  listConsultancies, createConsultancy, updateConsultancy, addConsultancy, updateConsultancyLink, removeConsultancyLink,
  addDocument, updateDocument, removeDocument, downloadDocument,
  addAgreement, updateAgreement, removeAgreement,
  importTemplate, importPreview, importRows, importGet, importHistory, importStart,
};
