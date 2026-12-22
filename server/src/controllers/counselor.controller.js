const counselorService = require('../services/counselor.service');
const counselorOpsService = require('../services/counselor.ops.service');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { success } = require('../utils/ApiResponse');

const isSupervisor = (req) => req.role && String(req.role.name).toUpperCase() === 'SUPERVISOR';

const ensureOwnProfile = (req, userId) => {
  if (isSupervisor(req)) return;
  if (String(userId) !== String(req.user._id)) {
    throw new ApiError(403, 'Forbidden: you can only access your own counselor profile');
  }
};

const createCounselor = asyncHandler(async (req, res) => {
  const data = await counselorService.createCounselorProfile(req.body.userId, req.body);
  return success(res, data, 'Counselor profile created', 201);
});

const getCounselor = asyncHandler(async (req, res) => {
  const data = await counselorService.getCounselorById(req.params.id);
  ensureOwnProfile(req, data.user ? data.user._id : data.user);
  return success(res, data, 'Counselor profile fetched');
});

const getCounselorByUser = asyncHandler(async (req, res) => {
  ensureOwnProfile(req, req.params.userId);
  const data = await counselorService.getCounselorByUserId(req.params.userId);
  return success(res, data, 'Counselor profile fetched');
});

const listCounselors = asyncHandler(async (req, res) => {
  const data = await counselorService.listCounselors(req.query);
  return success(res, data.docs, 'Counselors fetched', 200, data.meta);
});

const updateCounselor = asyncHandler(async (req, res) => {
  const data = await counselorService.updateCounselorProfile(req.params.id, req.body);
  return success(res, data, 'Counselor profile updated');
});

const getMyStudents = asyncHandler(async (req, res) => {
  const data = await counselorOpsService.getMyStudents(req.user._id, req.query);
  return success(res, data, 'Students fetched');
});

const getPaymentQueue = asyncHandler(async (req, res) => {
  const data = await require('../services/counselorPaymentQueue.service').getPaymentQueue(req.user._id, req.query);
  return success(res, data, 'Payment queue fetched');
});

const getCounselorDashboard = asyncHandler(async (req, res) => {
  const data = await counselorOpsService.getCounselorDashboard(req.user._id, req.query);
  return success(res, data, 'Dashboard data fetched');
});

const getRegistrationDetail = asyncHandler(async (req, res) => {
  const data = await counselorOpsService.getRegistrationDetail(req.params.leadId, req.user._id);
  return success(res, data, 'Registration detail fetched');
});

const updateRegistration = asyncHandler(async (req, res) => {
  const data = await counselorOpsService.updateRegistration(req.params.leadId, req.body, req.user._id);
  return success(res, data, 'Registration updated');
});

const completeCounseling = asyncHandler(async (req, res) => {
  const data = await counselorOpsService.completeCounseling(req.params.leadId, req.user._id);
  return success(res, data, 'Counseling completed');
});

const getRegistrationQueue = asyncHandler(async (req, res) => {
  const data = await counselorOpsService.getRegistrationQueue(req.query, req.user._id);
  return success(res, data, 'Registration queue fetched');
});

const fetchStudent = asyncHandler(async (req, res) => success(res,
  { lead: await require('../services/counselorQueue.service').fetchStudent(req.user._id, { leadId: req.body?.leadId }) }, 'Counselor queue checked'));
const renewClaim = asyncHandler(async (req, res) => success(res, { lead: await require('../services/counselorQueue.service')
  .renewClaim(req.user._id, req.params.leadId, req.body.counselorAssignedAt) }, 'Claim renewed'));
const releaseClaim = asyncHandler(async (req, res) => success(res, { lead: await require('../services/counselorQueue.service')
  .releaseClaim(req.user._id, req.params.leadId, req.body.counselorAssignedAt) }, 'Student returned to queue'));

module.exports = {
  fetchStudent, renewClaim, releaseClaim,
  createCounselor, getCounselor, getCounselorByUser, listCounselors, updateCounselor,
  getMyStudents, getPaymentQueue, getCounselorDashboard, getRegistrationDetail, updateRegistration,
  completeCounseling, getRegistrationQueue,
};
