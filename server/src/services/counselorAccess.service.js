const mongoose = require('mongoose');
const Lead = require('../models/Lead');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const { isNotInterested, isQualified } = require('../utils/agentLeadBucketRules');

const roleCode = req => String(req.role?.code || req.role?.name || '').toLowerCase();
const assignedCounselor = lead => String(lead.counselorAssigned?._id || lead.counselorAssigned || '');
const claimLive = lead => !lead.counselorClaimExpiresAt || new Date(lead.counselorClaimExpiresAt) > new Date() || Boolean(lead._liveCall);
const owns = (lead, userId) => assignedCounselor(lead) === String(userId) && claimLive(lead);
// Processing ownership is the existing assignment, independent of the
// temporary communication lease. Never grant another counselor ownership
// merely because a communication claim expired.
const processingOwns = (lead, userId) => assignedCounselor(lead) === String(userId);
const processingInfo = (lead, userId) => ({ canAct: processingOwns(lead, userId) && !closed(lead) });
const PROCESSING_FIELDS = ['registrationStatus', 'registrationDate', 'agreementStatus', 'feeStatus', 'documentStatus', 'applicationStatus', 'visaStatus', 'visaDetails', 'expectedDocumentStatus'];
const processingPatch = body => Object.keys(body || {}).length > 0 && Object.keys(body).every(key => PROCESSING_FIELDS.includes(key));
const closed = lead => isNotInterested(lead) || ['lost', 'dropped', 'submitted'].includes(lead.status) ||
  ['NOT_INTERESTED', 'LOST', 'REJECTED', 'ENROLLED', 'ON_HOLD', 'DEFERRED'].includes(lead.lifecycleStage) ||
  ['dropped', 'drop-requested'].includes(lead.dropStatus) || lead.applicationStatus === 'rejected';
const eligible = lead => !closed(lead) && Boolean(lead.assignedTo || assignedCounselor(lead)) && Boolean(
  lead.counselorEligibleAt || assignedCounselor(lead) || lead._firstQualification ||
  (lead.dispositionHistory || []).some(item => item.dispositionName === 'Interested') || isQualified(lead) ||
  ['in-progress', 'completed'].includes(lead.counselingStatus) ||
  ['INTERESTED', 'PREFERENCES', 'UNIVERSITY_SHORTLIST', 'APPLICATION', 'SUBMITTED', 'OFFER_RECEIVED', 'DEPOSIT_PAYMENT', 'VISA'].includes(lead.lifecycleStage));
const available = lead => eligible(lead) && !lead._liveCall && (!assignedCounselor(lead) || !claimLive(lead));
const eligibleAt = lead => {
  if (lead.counselorEligibleAt) return new Date(lead.counselorEligibleAt);
  const dates = [lead._firstQualification?.calledAt, ...(lead.dispositionHistory || [])
    .filter(item => item.dispositionName === 'Interested').map(item => item.changedAt)].filter(Boolean).map(date => new Date(date));
  return dates.length ? new Date(Math.min(...dates)) : new Date(lead.counselorAssignedAt || lead.counselingCompletedAt || lead.lifecycleUpdatedAt || lead.lastCallAt || lead.assignedAt || lead.createdAt);
};
const queueInfo = (lead, userId) => ({ state: closed(lead) ? 'closed' : owns(lead, userId) ? 'claimed' : 'available',
  canAct: owns(lead, userId) && !closed(lead), canResume: eligible(lead) && require('./counselorFetchRules').handled(lead),
  eligibleAt: eligibleAt(lead), expiresAt: lead.counselorClaimExpiresAt || null });
const validId = id => {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, 'Invalid student ID');
  return new mongoose.Types.ObjectId(String(id));
};
const snapshot = async match => Lead.aggregate([
  { $match: match },
  { $lookup: { from: 'dispositions', localField: 'currentDisposition', foreignField: '_id', as: '_disp' } },
  { $lookup: { from: 'interactions', let: { studentId: '$_id' }, pipeline: [
    { $match: { $expr: { $eq: ['$lead', '$$studentId'] } } },
    { $sort: { calledAt: -1, createdAt: -1, _id: -1 } }, { $limit: 1 },
  ], as: '_last' } },
  { $lookup: { from: 'interactions', let: { studentId: '$_id' }, pipeline: [
    { $match: { $expr: { $eq: ['$lead', '$$studentId'] }, $or: [{ qualificationDecision: true }, { dispositionName: { $in: ['Interested', 'Callback'] } },
      { dispositionPriority: { $in: ['P1', 'P2', 'P3'] } }] } },
    { $sort: { calledAt: 1, createdAt: 1, _id: 1 } }, { $limit: 1 }, { $project: { calledAt: 1 } },
  ], as: '_first' } },
  // Legacy Interested saves did not set counselingStatus. Use genuine Counselor
  // work as read-only evidence; an Agent's qualification must not skip intake.
  { $lookup: { from: 'interactions', let: { studentId: '$_id' }, pipeline: [
    { $match: { $expr: { $eq: ['$lead', '$$studentId'] }, dispositionName: { $nin: ['Not Interested', 'Drop Lead', 'RNR', 'Switched Off / Not Reachable'] },
      $or: [{ dispositionName: 'Interested' }, { dispositionPriority: { $in: ['P1', 'P2', 'P3'] } }] } },
    { $sort: { calledAt: -1, createdAt: -1, _id: -1 } },
    { $lookup: { from: 'users', localField: 'agent', foreignField: '_id', as: '_actor' } },
    { $lookup: { from: 'roles', localField: '_actor.role', foreignField: '_id', as: '_role' } },
    { $match: { '_role.code': 'counselor' } }, { $limit: 1 }, { $project: { calledAt: 1, agent: 1 } },
  ], as: '_counselorWork' } },
  // A recent live call temporarily protects even an expired claim. Stale calls
  // lose this protection after two hours; no call/history record is rewritten.
  { $lookup: { from: 'calls', let: { studentId: '$_id' }, pipeline: [
    { $match: { $expr: { $eq: ['$lead', '$$studentId'] }, status: { $in: ['initiated', 'ringing', 'answered', 'connected'] },
      startedAt: { $gt: new Date(Date.now() - 2 * 60 * 60 * 1000) } } }, { $limit: 1 }, { $project: { _id: 1 } },
  ], as: '_live' } },
  { $lookup: { from: 'callbacks', let: { studentId: '$_id' }, pipeline: [
    { $match: { $expr: { $eq: ['$lead', '$$studentId'] }, status: 'pending' } },
    { $sort: { scheduledAt: 1, _id: 1 } }, { $limit: 1 },
  ], as: '_legacy' } },
  { $addFields: { _disposition: { $arrayElemAt: ['$_disp', 0] }, _latestInteraction: { $arrayElemAt: ['$_last', 0] },
    _legacyCallback: { $arrayElemAt: ['$_legacy', 0] }, _firstQualification: { $arrayElemAt: ['$_first', 0] },
    _lastCounselorWork: { $arrayElemAt: ['$_counselorWork', 0] }, _storedCounselingStatus: '$counselingStatus', _liveCall: { $arrayElemAt: ['$_live', 0] } } },
  { $addFields: { counselingStatus: { $cond: [{ $and: [{ $in: [{ $ifNull: ['$counselingStatus', 'not-started'] }, ['not-started', '']] },
    { $gt: [{ $size: '$_counselorWork' }, 0] }] }, 'in-progress', '$counselingStatus'] } } },
]);
const owned = async (userId, { history = false, actionable = false } = {}) => {
  // Retain the existing callers' name, but active reads now include the shared
  // available queue. Mutations must use assertStudent or actionable:true.
  const rows = await snapshot(history ? { counselorAssigned: validId(userId) } : { $or: [
    { counselorAssigned: validId(userId) }, { counselorAssigned: null }, { counselorClaimExpiresAt: { $lte: new Date() } },
  ] });
  return history ? rows : rows.filter(lead => eligible(lead) && (owns(lead, userId) || !actionable && available(lead)));
};
const ids = async (userId, opts) => (await owned(userId, opts)).map(lead => lead._id);
const assertStudent = async (userId, leadId, { active = true } = {}) => {
  const [lead] = await snapshot({ _id: validId(leadId) });
  if (!lead) throw new ApiError(404, 'Student not found');
  const readable = !active && (available(lead) || assignedCounselor(lead) === String(userId));
  if (!owns(lead, userId) && !readable) throw new ApiError(403, 'Fetch Student to claim this student before taking action');
  if (active && closed(lead)) throw new ApiError(409, 'This student is closed or paused and cannot enter an active workflow');
  return lead;
};
const assertProcessingStudent = async (userId, leadId, { active = true } = {}) => {
  const [lead] = await snapshot({ _id: validId(leadId) });
  if (!lead) throw new ApiError(404, 'Student not found');
  const sharedRead = !active && !assignedCounselor(lead) && available(lead);
  if (!processingOwns(lead, userId) && !sharedRead) throw new ApiError(403, 'This student is not assigned to you for processing');
  if (active && closed(lead)) throw new ApiError(409, 'This student is closed or paused and cannot enter an active workflow');
  return { ...lead, processingAccess: processingInfo(lead, userId) };
};
const processingIds = async (userId, { history = false } = {}) => (await snapshot({ counselorAssigned: validId(userId) }))
  .filter(lead => history || eligible(lead)).map(lead => lead._id);
const assertForReq = async (req, leadId, opts) => {
  if (roleCode(req) === 'counselor') return opts?.processing ? assertProcessingStudent(req.user._id, leadId, opts) : assertStudent(req.user._id, leadId, opts);
  if (roleCode(req) === 'agent') {
    const lead = await Lead.findById(validId(leadId)).select('assignedTo fetchedBy').lean();
    if (!lead) throw new ApiError(404, 'Student not found');
    if (![lead.assignedTo, lead.fetchedBy].some(owner => String(owner || '') === String(req.user._id))) {
      throw new ApiError(403, 'Forbidden: you are not assigned to this student');
    }
  }
  // Keep the return contract: a non-null result denotes a Counselor snapshot
  // to callers applying Counselor stage prerequisites.
  return null;
};
const counselorUser = async userId => {
  const user = await User.findById(userId).populate('role', 'code').lean();
  return user?.role?.code === 'counselor';
};
const restrictLinked = async (userId, filter, field = 'lead', { history = false } = {}) => {
  if (await counselorUser(userId)) {
    (filter.$and ||= []).push({ $or: [{ [field]: null }, { [field]: { $in: await ids(userId, { history }) } }] });
  }
  return filter;
};

const notificationFilter = async (userId, filter) => {
  await restrictLinked(userId, filter, 'lead', { history: true });
  if (await counselorUser(userId)) {
    const leadIds = await ids(userId, { history: true });
    const tasks = await require('../models/Task').find({ $or: [{ lead: null }, { lead: { $in: leadIds } }] }).select('_id').lean();
    (filter.$and ||= []).push({ $or: [{ taskId: null }, { taskId: { $in: tasks.map(task => task._id) } }] });
  }
  return filter;
};

module.exports = { roleCode, owns, closed, eligible, available, eligibleAt, queueInfo, assignedCounselor, validId, snapshot, owned, ids, assertStudent, assertForReq, counselorUser, restrictLinked, notificationFilter,
  processingOwns, processingInfo, processingPatch, assertProcessingStudent, processingIds };
