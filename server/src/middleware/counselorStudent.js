const asyncHandler = require('../utils/asyncHandler');
const access = require('../services/counselorAccess.service');
module.exports = asyncHandler(async (req, res, next) => {
  if (access.roleCode(req) === 'agent') await access.assertForReq(req, req.params.id);
  if (access.roleCode(req) === 'counselor') {
    const active = req.method !== 'GET' && !req.path.endsWith('/revive');
    const processing = /^\/(applications|shortlist|study-cycles)(\/|$)/.test(req.path) ||
      (req.method === 'PATCH' && ['/', '/counselor-status'].includes(req.path) && access.processingPatch(req.body));
    if (processing) {
      await access.assertForReq(req, req.params.id, { active, processing: true });
      req.counselorProcessing = true;
      return next();
    }
    if (req.method === 'PATCH' && req.path.endsWith('/lifecycle')) {
      const lead = await access.assertForReq(req, req.params.id, { active: false });
      if (!access.owns(lead, req.user._id)) throw new (require('../utils/ApiError'))(403, 'Fetch Student before changing this student');
      const paused = ['ON_HOLD', 'DEFERRED'].includes(lead.lifecycleStage) &&
        !require('../utils/agentLeadBucketRules').isNotInterested(lead) &&
        !['lost', 'dropped', 'submitted'].includes(lead.status) && !['dropped', 'drop-requested'].includes(lead.dropStatus);
      if (!paused && access.closed(lead)) await access.assertForReq(req, req.params.id);
    } else await access.assertForReq(req, req.params.id, { active });
  }
  next();
});
