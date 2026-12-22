const applicationService = require('../services/application.service');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/ApiResponse');

/* Application workflow — all access is enforced inside the service
   (supervisor or the assigned/fetching user of the owning lead). */

const listApplications = asyncHandler(async (req, res) => {
  const result = await applicationService.listForLead({
    leadId: req.params.id,
    query: req.query ?? {},
    req,
  });
  return success(res, result, 'Applications fetched');
});

const createApplication = asyncHandler(async (req, res) => {
  const { application, lead, propagation, warning } = await applicationService.create({
    leadId: req.params.id,
    shortlistId: req.body?.shortlistId,
    body: req.body ?? {},
    req,
  });
  return success(res, { application, lead, propagation, ...(warning ? { warning } : {}) }, propagation?.status === 'pending' ? 'Application saved; downstream propagation pending' : 'Application created', propagation?.status === 'pending' ? 202 : 201);
});

const getApplication = asyncHandler(async (req, res) => {
  const application = await applicationService.getById({
    applicationId: req.params.applicationId,
    req,
  });
  return success(res, { application }, 'Application fetched');
});

const updateApplication = asyncHandler(async (req, res) => {
  const { application, lead, propagation } = await applicationService.updateStatus({
    applicationId: req.params.applicationId,
    payload: req.body ?? {},
    req,
  });
  return success(res, { application, lead, propagation }, propagation?.status === 'pending' ? 'Application saved; downstream propagation pending' : 'Application updated', propagation?.status === 'pending' ? 202 : 200);
});

const submitApplication = asyncHandler(async (req, res) => {
  const { application, lead, propagation } = await applicationService.submit({
    applicationId: req.params.applicationId,
    req,
  });
  return success(res, { application, lead, propagation }, propagation?.status === 'pending' ? 'Application saved; downstream propagation pending' : 'Application submitted', propagation?.status === 'pending' ? 202 : 200);
});

const withdrawApplication = asyncHandler(async (req, res) => {
  const { application, lead, propagation } = await applicationService.withdraw({
    applicationId: req.params.applicationId,
    payload: req.body ?? {},
    req,
  });
  return success(res, { application, lead, propagation }, propagation?.status === 'pending' ? 'Application saved; downstream propagation pending' : 'Application withdrawn', propagation?.status === 'pending' ? 202 : 200);
});

const deferApplication = asyncHandler(async (req, res) => {
  const { application, lead, propagation } = await applicationService.defer({
    applicationId: req.params.applicationId,
    payload: req.body ?? {},
    req,
  });
  return success(res, { application, lead, propagation }, propagation?.status === 'pending' ? 'Deferral saved; the successor application is being created' : 'Application deferred', propagation?.status === 'pending' ? 202 : 200);
});

const recordApplicationIdentity = asyncHandler(async (req, res) => {
  const { application, lead, propagation } = await applicationService.recordIdentity({
    applicationId: req.params.applicationId,
    body: req.body ?? {},
    req,
  });
  return success(res, { application, lead, propagation }, 'Application identity recorded');
});

const getApplicationTimeline = asyncHandler(async (req, res) => {
  const result = await applicationService.getTimeline({
    applicationId: req.params.applicationId,
    req,
  });
  return success(res, result, 'Application timeline fetched');
});

const getApplicationsOverview = asyncHandler(async (req, res) => {
  const result = await applicationService.overview({
    query: req.query ?? {},
    req,
  });
  return success(res, result, 'Applications overview fetched');
});

module.exports = {
  listApplications,
  createApplication,
  getApplication,
  updateApplication,
  submitApplication,
  withdrawApplication,
  deferApplication,
  recordApplicationIdentity,
  getApplicationTimeline,
  getApplicationsOverview,
};
