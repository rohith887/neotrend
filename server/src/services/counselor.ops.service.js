const Lead = require('../models/Lead');
const Payment = require('../models/Payment');
const Document = require('../models/Document');
const Activity = require('../models/Activity');
const access = require('./counselorAccess.service');
const stages = require('./counselorStages.service');
const { assertRegistrationCompletable } = require('./stageGuards');
const lifecycle = require('./lifecycle.service');
const { getWorkQueue } = require('./workqueue.service');
const { getRnrCounts, getNotReachableCounts, RNR_MAX_PER_DAY } = require('./rnr.service');
const { startOfDayInTz, endOfDayInTz } = require('../utils/dateTime');
const ApiError = require('../utils/ApiError');
const { syncReferralStatus } = require('./referral.service');
const attention = require('./counselorAttention.service');

const searchMatch = (lead, raw) => {
  const text = String(raw || '').trim().toLowerCase();
  if (!text) return true;
  if ([lead.studentName, lead.referenceId, lead.email].some(value => String(value || '').toLowerCase().includes(text))) return true;
  return /^[+\d\s().-]+$/.test(text) && /\d/.test(text) &&
    String(lead.mobile || '').replace(/\D/g, '').includes(text.replace(/\D/g, ''));
};
const appActive = lead => ['draft', 'submitted', 'under-review'].includes(lead.applicationStatus) ||
  (lead.applications || []).some(app => ['draft', 'submitted', 'under-review'].includes(app.status));
const docState = docs => !docs.length ? 'pending' : docs.some(doc => doc.status === 'rejected') ? 'rejected' :
  docs.some(doc => doc.status === 'under-review') ? 'underReview' : docs.every(doc => doc.status === 'verified') ? 'verified' : 'pending';
const resources = async rows => {
  const ids = rows.map(row => row._id);
  const [documents, payments] = await Promise.all([Document.find({ lead: { $in: ids } }).lean(), Payment.find({ lead: { $in: ids } }).lean()]);
  const docsByLead = new Map(); const payByLead = new Map();
  for (const doc of documents) { const id = String(doc.lead); if (!docsByLead.has(id)) docsByLead.set(id, []); docsByLead.get(id).push(doc); }
  for (const pay of payments) { const id = String(pay.lead); if (!payByLead.has(id)) payByLead.set(id, []); payByLead.get(id).push(pay); }
  return { documents, payments, docsByLead, payByLead };
};
const callbacksForRows = async (userId, rows) => {
  const queue = await getWorkQueue(userId, { leadIds: rows.map(row => row._id) });
  const all = [...queue.callbacksOverdue, ...queue.callbacksToday, ...queue.callbacksTomorrow, ...queue.callbacksLater];
  // Preserve stored legacy callbacks only when there is no newer interaction
  // to supersede them. No Callback records are rewritten or copied.
  for (const row of rows) if (!row._latestInteraction && row._legacyCallback && !all.some(item => String(item.id) === String(row._id))) {
    all.push({ id: row._id, studentName: row.studentName, mobile: row.mobile, referenceId: row.referenceId,
      dueAt: row._legacyCallback.scheduledAt.toISOString(), remark: row._legacyCallback.note || null, dispositionName: 'Callback' });
  }
  const now = new Date(), start = startOfDayInTz(now), end = endOfDayInTz(now);
  return {
    dueNow: all.filter(row => !row.dueAt || new Date(row.dueAt) <= now),
    overdue: all.filter(row => row.dueAt && new Date(row.dueAt) < start),
    today: all.filter(row => row.dueAt && new Date(row.dueAt) >= start && new Date(row.dueAt) <= end),
    upcoming: all.filter(row => row.dueAt && new Date(row.dueAt) > now), pendingCount: all.length,
  };
};
const dueDate = lead => lead._latestInteraction && lead._latestInteraction.dispositionName !== 'RNR' ?
  lead._latestInteraction.callbackDateTime : !lead._latestInteraction ? lead._legacyCallback?.scheduledAt : null;
// Agent fetchedBy/fetchedAt are a separate workspace lock, not a Counselor
// claim. Do not clear or depend on them here; live calls protect active work.
const fetchable = lead => !lead._liveCall && !(dueDate(lead) && new Date(dueDate(lead)) > new Date());
const fetchRows = async (userId, rows) => {
  const leadIds = rows.map(row => row._id);
  const [rnr, unreachable] = await Promise.all([getRnrCounts(leadIds), getNotReachableCounts(leadIds)]);
  return rows.filter(row => {
    if (!access.eligible(row)) return false;
    if (!require('./counselorFetchRules').needsFetch(row)) return false;
    const name = row._latestInteraction?.dispositionName || row._disposition?.name;
    if (name === 'RNR' && (rnr.get(String(row._id))?.used || 0) >= RNR_MAX_PER_DAY) return false;
    if (name === 'Switched Off / Not Reachable' && (unreachable.get(String(row._id)) || 0) >= RNR_MAX_PER_DAY) return false;
    return fetchable(row);
  });
};

const getMyStudents = async (userId, query = {}) => {
  let rows = await access.owned(userId, { history: query.scope === 'history' });
  const countingRows = rows.filter(row => searchMatch(row, query.search));
  const counselingCounts = { all: countingRows.length, ...Object.fromEntries(['not-started', 'in-progress', 'completed'].map(value => [value, countingRows.filter(row => (row.counselingStatus || 'not-started') === value).length])) };
  const extra = await resources(rows);
  const finance = row => {
    const payments = extra.payByLead.get(String(row._id)) || [];
    return !payments.length ? 'none' : payments.every(pay => pay.status === 'paid') ? 'paid' : 'pending';
  };
  const portalStage = row => access.closed(row) ?
    require('../utils/agentLeadBucketRules').isNotInterested(row) ? 'not-interested' :
      row.dropStatus === 'drop-requested' ? 'drop-pending' : row.dropStatus === 'dropped' ? 'dropped' : String(row.lifecycleStage || row.status).toLowerCase().replace(/_/g, '-') :
    stages.phase({ ...row, paymentStatus: finance(row) });
  rows = rows.filter(lead => {
    if (!searchMatch(lead, query.search)) return false;
    if (query.status && lead.status !== query.status) return false;
    if (query.priority && lead.interestLevel !== query.priority) return false;
    if (query.journeyStage && (lead.counselingStatus || 'not-started') !== query.journeyStage) return false;
    if (query.registrationStatus && !stages.registrationEligible(lead)) return false;
    if (query.registrationStatus === 'active' && !stages.REG_ACTIVE.includes(lead.registrationStatus)) return false;
    if (query.registrationStatus && query.registrationStatus !== 'active' && (lead.registrationStatus || 'not-started') !== query.registrationStatus) return false;
    if (query.visaStatus === 'active' && !stages.VISA_ACTIVE.includes(lead.visaStatus)) return false;
    if (query.visaStatus && query.visaStatus !== 'active' && (lead.visaStatus || 'not-started') !== query.visaStatus) return false;
    if (query.documentStatus && lead.documentStatus !== query.documentStatus) return false;
    if (query.applicationStatus && lead.applicationStatus !== query.applicationStatus) return false;
    if (query.area === 'applications' && !stages.applicationsEligible(lead)) return false;
    if (query.area === 'visa' && !stages.visaEligible(lead)) return false;
    if (query.bucket === 'applications-active' && !appActive(lead)) return false;
    if (query.bucket === 'documents-pending' && (!stages.documentsEligible(lead) || docState(extra.docsByLead.get(String(lead._id)) || []) !== 'pending')) return false;
    return true;
  });
  if (query.next === 'true' || query.next === true) {
    rows = await fetchRows(userId, rows);
    require('./counselorQueue.service').ordered(rows);
  } else if (!query.sort && query.scope !== 'history') {
    require('./counselorQueue.service').ordered(rows);
  } else {
    const [key, direction] = String(query.sort || 'createdAt:desc').split(':');
    const sortKey = ['createdAt', 'lastCallAt', 'studentName', 'status', 'counselorStage', 'interestLevel', 'counselingCompletedAt'].includes(key) ? key : 'createdAt';
    rows.sort((a, b) => {
      const av = sortKey === 'counselorStage' ? portalStage(a) : sortKey === 'lastCallAt' ? a._latestInteraction?.calledAt : a[sortKey];
      const bv = sortKey === 'counselorStage' ? portalStage(b) : sortKey === 'lastCallAt' ? b._latestInteraction?.calledAt : b[sortKey];
      return ((av > bv ? 1 : av < bv ? -1 : 0) || String(a._id).localeCompare(String(b._id))) * (direction === 'asc' ? 1 : -1);
    });
  }
  const total = rows.length;
  const summary = { draft: rows.filter(row => row.applicationStatus === 'draft').length,
    submitted: rows.filter(row => row.applicationStatus === 'submitted').length, underReview: rows.filter(row => row.applicationStatus === 'under-review').length,
    offersReceived: rows.filter(row => row.applicationStatus === 'offer-received').length, rejected: rows.filter(row => row.applicationStatus === 'rejected').length };
  const page = Math.max(1, parseInt(query.page) || 1), limit = query.next === 'true' || query.next === true ? 1 : Math.min(100, Math.max(1, parseInt(query.limit) || 25));
  const selected = rows.slice((page - 1) * limit, page * limit);
  const hydrated = await Lead.find({ _id: { $in: selected.map(row => row._id) } }).populate('countryPreferred', 'name code').populate('counselorAssigned', 'firstName lastName').lean();
  const byId = new Map(hydrated.map(row => [String(row._id), row]));
  const students = selected.map(row => {
    const docs = extra.docsByLead.get(String(row._id)) || [], payments = extra.payByLead.get(String(row._id)) || [];
    return { ...byId.get(String(row._id)), counselingStatus: row.counselingStatus || 'not-started', counselorQueue: access.queueInfo(row, userId), counselorStage: portalStage(row), lastCallAt: row._latestInteraction?.calledAt || row.lastCallAt || null,
      paymentStatus: !payments.length ? 'none' : payments.every(pay => pay.status === 'paid') ? 'paid' : 'pending',
      documentCompletionPct: docs.filter(doc => doc.required).length ? Math.round(100 * docs.filter(doc => doc.required && doc.status === 'verified').length / docs.filter(doc => doc.required).length) : 0 };
  });
  return { students, total, page, pages: Math.ceil(total / limit), summary, counselingCounts };
};
const getCallbacks = async userId => callbacksForRows(userId, await access.owned(userId));
const getCounselorDashboard = async (userId, query = {}) => {
  const pagination = attention.parseQuery(query);
  const rows = await access.owned(userId), extra = await resources(rows);
  const { payments, docsByLead } = extra;
  const registrationRows = rows.filter(stages.registrationEligible);
  const [callbacks, ready, actionItems] = await Promise.all([callbacksForRows(userId, rows), fetchRows(userId, rows),
    attention.getAttention({ userId, rows, ...extra, pagination })]);
  return {
    totalAssignedStudents: rows.length,
    attention: actionItems,
    readyToFetchStudents: ready.length,
    counseling: { notStarted: rows.filter(row => !row.counselingStatus || row.counselingStatus === 'not-started').length,
      inProgress: rows.filter(row => row.counselingStatus === 'in-progress').length, completed: rows.filter(row => row.counselingStatus === 'completed').length },
    registration: { notStarted: registrationRows.filter(row => !row.registrationStatus || row.registrationStatus === 'not-started').length,
      inProgress: registrationRows.filter(row => stages.REG_ACTIVE.includes(row.registrationStatus)).length,
      completed: registrationRows.filter(row => row.registrationStatus === 'completed').length, failed: registrationRows.filter(row => row.registrationStatus === 'failed').length },
    documents: Object.fromEntries(['pending', 'underReview', 'verified', 'rejected'].map(state => [state, rows.filter(stages.documentsEligible).filter(row => docState(docsByLead.get(String(row._id)) || []) === state).length])),
    payments: { pending: payments.filter(pay => pay.status === 'pending').length, linkSent: payments.filter(pay => pay.status === 'link-sent').length, partiallyPaid: payments.filter(pay => pay.status === 'partially-paid').length,
      paid: payments.filter(pay => pay.status === 'paid').length, totalCollected: payments.filter(pay => pay.status === 'paid').reduce((sum, pay) => sum + pay.amount, 0) },
    applications: { total: rows.filter(row => (row.applications || []).length || row.applicationStatus && row.applicationStatus !== 'not-started').length,
      inProgress: rows.filter(appActive).length, offersReceived: rows.filter(row => row.applicationStatus === 'offer-received').length,
      accepted: rows.filter(row => row.applicationStatus === 'accepted').length },
    visa: { inProgress: rows.filter(row => stages.VISA_ACTIVE.includes(row.visaStatus)).length,
      received: rows.filter(row => row.visaStatus === 'received').length, denied: rows.filter(row => row.visaStatus === 'denied').length },
    followUps: { overdue: callbacks.overdue.length, dueToday: callbacks.today.length, upcoming: callbacks.upcoming.length }, pendingCallbacks: callbacks.pendingCount,
  };
};
const getReportSummary = async userId => {
  const rows = await access.owned(userId), callbacks = await callbacksForRows(userId, rows);
  return { totalAssignedLeads: rows.length, activeStudents: rows.length, readyToCall: (await fetchRows(userId, rows)).length,
    pendingCallbacks: callbacks.pendingCount, p1Leads: rows.filter(row => row._disposition?.priority === 'P1' || row.interestLevel === 'P1').length };
};
const saveStageFields = async (leadId, body, userId) => {
  const processing = access.processingPatch(body);
  const assertAccess = processing ? access.assertProcessingStudent : access.assertStudent;
  const lead = await assertAccess(userId, leadId);
  // Optional precondition for the Applications -> Documents handoff only.
  // A retry acknowledges an already-started collection; it never resets it.
  const startingDocuments = Object.prototype.hasOwnProperty.call(body, 'expectedDocumentStatus');
  if (startingDocuments) {
    if (body.documentStatus !== 'gathering' || Object.keys(body).some(key => !['documentStatus', 'expectedDocumentStatus'].includes(key)) ||
        ![null, 'pending', 'gathering', 'submitted', 'verified'].includes(body.expectedDocumentStatus)) {
      throw new ApiError(422, 'Invalid document collection precondition');
    }
    if (['gathering', 'submitted', 'verified'].includes(lead.documentStatus)) return lead;
    if ((lead.documentStatus || null) !== body.expectedDocumentStatus) throw new ApiError(409, 'Document status changed; reload before continuing');
  }
  const patch = stages.validatePatch(lead, body);
  assertRegistrationCompletable(lead, body);
  await stages.validateRecords(lead, body);
  if (!Object.keys(patch).length) throw new ApiError(400, 'No supported stage fields supplied');
  // Replaying an acknowledged/lost-response stage save is a no-op, including
  // its best-effort lifecycle event. Access and validation still run first.
  const valueOf = value => value instanceof Date ? value.toISOString() : String(value ?? '');
  if (Object.entries(patch).every(([key, value]) => valueOf(value) === valueOf(lead[key]))) return lead;
  Object.assign(patch, stages.transitionPatch(lead, patch, userId));
  const updated = await Lead.findOneAndUpdate({ _id: lead._id, counselorAssigned: userId, updatedAt: lead.updatedAt,
    ...(!processing ? { counselorAssignedAt: lead.counselorAssignedAt || null } : {}),
    ...(startingDocuments ? { documentStatus: lead.documentStatus || null } : {}),
    ...(!processing && lead.counselorClaimExpiresAt ? { counselorClaimExpiresAt: { $gt: new Date() } } : {}),
    status: lead.status, currentDisposition: lead.currentDisposition || null, dropStatus: lead.dropStatus }, { $set: patch }, { new: true, runValidators: true });
  if (!updated) {
    if (startingDocuments) {
      const current = await assertAccess(userId, leadId);
      if (['gathering', 'submitted', 'verified'].includes(current.documentStatus)) return current;
    }
    throw new ApiError(409, 'Student changed while saving; reload and retry');
  }
  Activity.create({ user: userId, lead: lead._id, type: 'LIFECYCLE_CHANGED', metadata: new Map([['source', 'counselor-fields'], ['fromStage', lead.lifecycleStage], ['toStage', updated.lifecycleStage]]) }).catch(() => {});
  syncReferralStatus(lead._id, userId).catch(() => {});
  return updated.toObject();
};
const getRegistrationDetail = async (leadId, userId) => {
  const lead = await access.assertProcessingStudent(userId, leadId, { active: false });
  lead.processingStages = await stages.progress(lead);
  return { lead, registration: { status: lead.registrationStatus || 'not-started', registrationDate: lead.registrationDate,
    agreementStatus: lead.agreementStatus, feeStatus: lead.feeStatus, payments: await Payment.find({ lead: lead._id, paymentType: 'Registration Fee' }).lean() } };
};
const updateRegistration = async (leadId, body, userId) => {
  const lead = await saveStageFields(leadId, body, userId);
  return { lead, registration: { status: lead.registrationStatus, registrationDate: lead.registrationDate, agreementStatus: lead.agreementStatus, feeStatus: lead.feeStatus } };
};
const completeCounseling = async (leadId, userId) => ({ lead: await saveStageFields(leadId, { counselingStatus: 'completed' }, userId) });
const getRegistrationQueue = async (query = {}, userId) => {
  const rows = (await access.owned(userId)).filter(stages.registrationEligible).filter(row => searchMatch(row, query.search) &&
    (!query.registrationStatus || row.registrationStatus === query.registrationStatus));
  require('./counselorQueue.service').ordered(rows);
  const page = Math.max(1, parseInt(query.page) || 1), limit = Math.min(100, Math.max(1, parseInt(query.limit) || 25));
  return { students: rows.slice((page - 1) * limit, page * limit).map(row => ({ ...row, counselorQueue: access.queueInfo(row, userId) })), total: rows.length, page, pages: Math.ceil(rows.length / limit) };
};
module.exports = { getMyStudents, getCounselorDashboard, getRegistrationDetail, updateRegistration, completeCounseling,
  getRegistrationQueue, saveStageFields, getCallbacks, getReportSummary, docState, appActive, searchMatch, fetchRows };
