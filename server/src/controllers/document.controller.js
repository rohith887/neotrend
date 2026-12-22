const operations = require('../services/workflowOperation.service');
const access = require('../services/counselorAccess.service');
const Document = require('../models/Document');
const Lead = require('../models/Lead');
const documentService = require('../services/document.service');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { success } = require('../utils/ApiResponse');

// Use the same assigned/fetching Agent and Supervisor contract as other
// student workflows. Counselor reads/writes retain the shared queue guards.
const assertDocumentAccess = async (req, leadId, { active = true } = {}) => {
  if (['counselor', 'agent'].includes(access.roleCode(req))) return access.assertForReq(req, leadId, { active, processing: true });
  const lead = await Lead.findById(leadId).select('assignedTo fetchedBy').lean();
  if (!lead) throw new ApiError(404, 'Student not found');
  if (['supervisor', 'admin'].includes(access.roleCode(req))) return lead;
  throw new ApiError(403, 'Forbidden: you are not assigned to this student');
};

const getDocumentsByLead = asyncHandler(async (req, res) => {
  const { leadId } = req.params;
  if (!leadId) throw new ApiError(400, 'leadId is required');
  await assertDocumentAccess(req, leadId, { active: false });
  const docs = await documentService.getDocumentsByLead(leadId);
  return success(res, { documents: docs }, 'Documents fetched');
});

const getDocumentSummary = asyncHandler(async (req, res) => {
  const { leadId } = req.params;
  if (!leadId) throw new ApiError(400, 'leadId is required');
  await assertDocumentAccess(req, leadId, { active: false });
  const summary = await documentService.getDocumentSummary(leadId);
  return success(res, summary, 'Document summary fetched');
});

const createDocument = asyncHandler(async (req, res) => {
  const { lead, documentType, documentName, category, required, status, remarks } = req.body;
  if (!lead || !documentType) throw new ApiError(400, 'lead and documentType are required');
  await assertDocumentAccess(req, lead);
  const doc = await documentService.createDocument({ lead, documentType, documentName, category, required, status, remarks }, req.user._id, operations.keyFrom(req));
  const { propagation, ...document } = doc;
  return success(res, { document, propagation }, propagation.status === 'pending' ? 'Document saved; audit pending' : 'Document created', propagation.status === 'pending' ? 202 : 201);
});

const updateDocument = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!id) throw new ApiError(400, 'Document id is required');
  const target = await Document.findById(id); if (!target) throw new ApiError(404, 'Document not found');
  await assertDocumentAccess(req, target.lead);
  const doc = await documentService.updateDocument(id, req.body, req.user._id, operations.keyFrom(req));
  const { propagation, ...document } = doc;
  return success(res, { document, propagation }, propagation.status === 'pending' ? 'Document saved; audit pending' : 'Document updated', propagation.status === 'pending' ? 202 : 200);
});

const deleteDocument = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!id) throw new ApiError(400, 'Document id is required');
  const target = await Document.findById(id) || await operations.deletedTarget(req, 'Document', id);
  if (!target) throw new ApiError(404, 'Document not found');
  await assertDocumentAccess(req, target.lead);
  const propagation = await documentService.deleteDocument(id, req.user._id, operations.keyFrom(req), target.lead);
  return success(res, { propagation }, propagation.status === 'pending' ? 'Document deletion pending' : 'Document deleted', propagation.status === 'pending' ? 202 : 200);
});

const bulkCreateDocuments = asyncHandler(async (req, res) => {
  const { leadId, documents } = req.body;
  if (!leadId || !Array.isArray(documents)) throw new ApiError(400, 'leadId and documents array are required');
  await assertDocumentAccess(req, leadId);
  const docs = await documentService.bulkCreateDocuments(leadId, documents, req.user._id, operations.keyFrom(req));
  const pending = docs.some(doc => doc.propagation.status === 'pending');
  return success(res, { documents: docs, count: docs.length }, pending ? 'Documents saved; audit pending' : 'Documents created', pending ? 202 : 201);
});

const getDocumentQueue = asyncHandler(async (req, res) => {
  const data = await documentService.getDocumentQueue(req.user._id, req.query);
  return success(res, data, 'Document queue fetched');
});

module.exports = {
  getDocumentsByLead,
  getDocumentSummary,
  createDocument,
  updateDocument,
  deleteDocument,
  bulkCreateDocuments,
  getDocumentQueue,
};
