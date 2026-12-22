const Document = require('../models/Document');
const Lead = require('../models/Lead');
const ApiError = require('../utils/ApiError');
const operations = require('./workflowOperation.service');
const { assertDocumentVerifiable } = require('./stageGuards');
const { activeLeadsFilter } = require('./leadDrop.service');

const getDocumentsByLead = async (leadId) => {
  const docs = await Document.find({ lead: leadId }).sort({ createdAt: 1 }).lean();
  return docs;
};

const getDocumentSummary = async (leadId) => {
  const docs = await Document.find({ lead: leadId }).lean();
  const total = docs.length;
  const verified = docs.filter(d => d.status === 'verified').length;
  const missing = docs.filter(d => d.status === 'missing').length;
  const underReview = docs.filter(d => d.status === 'under-review').length;
  const rejected = docs.filter(d => d.status === 'rejected').length;
  const received = docs.filter(d => d.status === 'received').length;
  const requiredDocs = docs.filter(d => d.required);
  const requiredVerified = requiredDocs.filter(d => d.status === 'verified').length;
  const completionPct = requiredDocs.length > 0 ? Math.round((requiredVerified / requiredDocs.length) * 100) : 0;
  const missingNames = docs.filter(d => d.status === 'missing' || d.status === 'rejected').map(d => d.documentType);

  return {
    total,
    verified,
    missing,
    underReview,
    rejected,
    received,
    completionPct,
    missingNames,
  };
};

const AUDIT_FIELDS = ['documentType', 'category', 'required', 'status', 'uploadedAt', 'verifiedAt', 'verifiedBy'];
const snapshot = doc => Object.fromEntries(AUDIT_FIELDS.filter(k => doc[k] !== undefined).map(k => [k, doc[k]]));
const documentValues = (lead, payload, userId) => ({
  lead: lead._id, studentName: lead.studentName, referenceId: lead.referenceId,
  documentType: payload.documentType, documentName: payload.documentName || '',
  category: payload.category || 'other', required: payload.required !== false,
  status: payload.status || 'missing', remarks: payload.remarks || '', createdBy: userId,
  ...(payload.status === 'verified' ? { verifiedAt: new Date(), verifiedBy: userId } : {}),
});
const createDocument = async (payload, userId, key = operations.keyFrom()) => {
  const lead = await Lead.findById(payload.lead).lean();
  if (!lead) throw new ApiError(404, 'Lead not found');
  const result = await operations.run({ actor: userId, key, scope: `document:create:${lead._id}`,
    payload, model: 'Document', lead: lead._id, action: 'created', prepare: async id => {
      const doc = new Document({ _id: id, ...documentValues(lead, payload, userId) });
      return { doc, effects: { after: snapshot(doc), changedFields: Object.keys(payload).filter(k => k !== 'lead') } };
    } });
  return { ...await Document.findById(result.id).lean(), propagation: result.propagation };
};

const updateDocument = async (docId, payload, userId, key = operations.keyFrom()) => {
  const current = await Document.findById(docId).lean();
  if (!current) throw new ApiError(404, 'Document not found');
  assertDocumentVerifiable(current.status, payload.status);
  const fields = ['status', 'documentType', 'documentName', 'category', 'required', 'rejectionReason', 'remarks'];
  const accepted = Object.fromEntries(fields.filter(k => payload[k] !== undefined).map(k => [k, payload[k]]));
  const result = await operations.run({ actor: userId, key, scope: `document:update:${docId}`,
    payload: accepted, entity: docId, model: 'Document', lead: current.lead, action: 'updated', prepare: async () => {
      const doc = await Document.findById(docId);
      if (!doc) throw new ApiError(404, 'Document not found');
      const before = snapshot(doc);
      Object.assign(doc, accepted);
      if (payload.status === 'verified') { doc.verifiedAt = new Date(); doc.verifiedBy = userId; }
      if (payload.status === 'received' && !doc.uploadedAt) doc.uploadedAt = new Date();
      return { doc, effects: { before, after: snapshot(doc), changedFields: Object.keys(accepted) } };
    } });
  return { ...await Document.findById(result.id).lean(), propagation: result.propagation };
};

const deleteDocument = async (docId, userId, key, leadId) => {
  const result = await operations.run({ actor: userId, key, scope: `document:delete:${docId}`,
    payload: {}, entity: docId, model: 'Document', lead: leadId, action: 'deleted', prepare: async () => {
      const doc = await Document.findById(docId);
      if (!doc) throw new ApiError(404, 'Document not found');
      return { doc, effects: { before: snapshot(doc) } };
    } });
  return result.propagation;
};

const bulkCreateDocuments = async (leadId, documents, userId, key = operations.keyFrom()) => {
  const lead = await Lead.findById(leadId).lean();
  if (!lead) throw new ApiError(404, 'Lead not found');
  // Validate the whole batch before the first primary write, as insertMany did.
  for (const payload of documents) await new Document(documentValues(lead, payload, userId)).validate();
  const created = [];
  for (let index = 0; index < documents.length; index++) {
    try {
      created.push(await createDocument({ ...documents[index], lead: leadId, _batchHash: operations.hash(documents), _batchIndex: index },
        userId, operations.hash({ key, index })));
    } catch (error) {
      if (!created.length) throw error;
      throw new ApiError(error.statusCode || 503, 'Document batch incomplete; some records committed. Retry the unchanged batch with the same Idempotency-Key.',
        [{ committedIds: created.map(doc => String(doc._id)), failedIndex: index }]);
    }
  }
  return created;
};

const getDocumentQueue = async (counselorUserId, rawQuery = {}) => {
  const counselor = await require('./counselorAccess.service').counselorUser(counselorUserId);
  const leads = counselor ? (await require('./counselorAccess.service').owned(counselorUserId)).filter(require('./counselorStages.service').documentsEligible) : await Lead.find({ assignedTo: counselorUserId, ...activeLeadsFilter() }).lean();
  const leadIds = leads.map(l => l._id);

  if (leadIds.length === 0) {
    return {
      students: [],
      summary: { totalStudents: 0, pending: 0, underReview: 0, verified: 0, rejected: 0 },
    };
  }

  const docs = await Document.find({ lead: { $in: leadIds } }).lean();

  const docsByLead = new Map();
  for (const doc of docs) {
    const key = String(doc.lead);
    if (!docsByLead.has(key)) docsByLead.set(key, []);
    docsByLead.get(key).push(doc);
  }

  const leadMap = new Map(leads.map(l => [String(l._id), l]));

  const students = leadIds.map(leadId => {
    const lead = leadMap.get(String(leadId));
    const leadDocs = docsByLead.get(String(leadId)) || [];
    const total = leadDocs.length;
    const verified = leadDocs.filter(d => d.status === 'verified').length;
    const missing = leadDocs.filter(d => d.status === 'missing').length;
    const underReview = leadDocs.filter(d => d.status === 'under-review').length;
    const rejected = leadDocs.filter(d => d.status === 'rejected').length;
    const requiredDocs = leadDocs.filter(d => d.required);
    const requiredVerified = requiredDocs.filter(d => d.status === 'verified').length;
    const completionPct = requiredDocs.length > 0 ? Math.round((requiredVerified / requiredDocs.length) * 100) : (total === 0 ? 0 : 100);
    const lastUpdated = leadDocs.length > 0
      ? leadDocs.reduce((latest, d) => d.updatedAt > latest ? d.updatedAt : latest, leadDocs[0].updatedAt)
      : null;

    return {
      lead: {
        _id: lead._id,
        studentName: lead.studentName,
        referenceId: lead.referenceId,
        mobile: lead.mobile,
        email: lead.email,
        intake: lead.intake,
        countryPreferred: lead.countryPreferred,
      },
      totalDocuments: total,
      verifiedDocuments: verified,
      missingDocuments: missing,
      underReviewDocuments: underReview,
      rejectedDocuments: rejected,
      completionPct,
      lastUpdated,
    };
  });

  const search = rawQuery.search || '';
  const filtered = search
    ? students.filter(s =>
        s.lead.studentName.toLowerCase().includes(search.toLowerCase()) ||
        s.lead.referenceId.toLowerCase().includes(search.toLowerCase())
      )
    : students;

  const statusFilter = rawQuery.status || '';
  if (counselor) {
    const state = row => require('./counselor.ops.service').docState(docsByLead.get(String(row.lead._id)) || []);
    const status = rawQuery.status === 'under-review' ? 'underReview' : rawQuery.status;
    return { students: filtered.filter(row => !status || state(row) === status),
      summary: { totalStudents: filtered.length, ...Object.fromEntries(['pending','underReview','verified','rejected'].map(key => [key, filtered.filter(row => state(row) === key).length])) } };
  }
  const statusFiltered = statusFilter
    ? filtered.filter(s => {
        if (statusFilter === 'pending') return s.missingDocuments > 0 || s.totalDocuments === 0;
        if (statusFilter === 'under-review') return s.underReviewDocuments > 0;
        if (statusFilter === 'verified') return s.verifiedDocuments === s.totalDocuments && s.totalDocuments > 0;
        if (statusFilter === 'rejected') return s.rejectedDocuments > 0;
        return true;
      })
    : filtered;

  const summary = {
    totalStudents: students.length,
    pending: students.filter(s => s.missingDocuments > 0 || s.totalDocuments === 0).length,
    underReview: students.filter(s => s.underReviewDocuments > 0).length,
    verified: students.filter(s => s.verifiedDocuments === s.totalDocuments && s.totalDocuments > 0).length,
    rejected: students.filter(s => s.rejectedDocuments > 0).length,
  };

  return { students: statusFiltered, summary };
};

module.exports = {
  getDocumentsByLead,
  getDocumentSummary,
  createDocument,
  updateDocument,
  deleteDocument,
  bulkCreateDocuments,
  getDocumentQueue,
};
