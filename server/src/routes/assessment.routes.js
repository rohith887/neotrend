const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const service = require('../services/assessment.service');
const { protect } = require('../middleware/auth');
const { allowRoles } = require('../middleware/rbac');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/ApiResponse');
const { logEvent } = require('../services/systemLog.service');

const respond = (handler, auditAction) => asyncHandler(async (req, res) => {
  const data = await handler(req);
  if (auditAction) logEvent({ module: 'assessment', action: auditAction,
    role: req.role.name, userId: String(req.user._id), username: req.user.email,
    leadId: req.params.leadId || '', message: 'Counselor assessment action completed',
    metadata: { assignmentId: req.params.id || String(data.assignment?._id || '') },
  });
  return success(res, data, 'Assessment request completed');
});
router.post('/invitations/redeem', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false }),
  respond(req => service.redeem(req.body.token)));

router.use('/student', protect, allowRoles('STUDENT'));
router.get('/student', respond(async req => service.studentPayload(await service.studentAssignment(req))));
router.put('/student/draft', respond(req => service.saveOrSubmit(req.body, req, false)));
router.post('/student/submit', respond(req => service.saveOrSubmit(req.body, req, true)));

router.use(protect, allowRoles('COUNSELOR'));
router.get('/leads/:leadId', respond(req => service.list(req.params.leadId, req)));
router.post('/leads/:leadId', respond(req => service.assign(req.params.leadId, req.body, req), 'ASSESSMENT_ASSIGNED'));
router.get('/:id/report', respond(req => service.report(req.params.id, req), 'ASSESSMENT_REPORT_VIEWED'));
router.post('/:id/invitation', respond(req => service.regenerate(req.params.id, req), 'ASSESSMENT_INVITATION_REGENERATED'));
router.post('/:id/revoke', respond(req => service.revoke(req.params.id, req), 'ASSESSMENT_REVOKED'));
router.put('/:id/review', respond(req => service.review(req.params.id, req.body, req), 'ASSESSMENT_REVIEWED'));
router.post('/:id/ai', rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false }),
  respond(req => service.retryAi(req.params.id, req)));

module.exports = router;
