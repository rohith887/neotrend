const router = require('express').Router();
const controller = require('../controllers/application.controller');
const { protect } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { applicationIdParam } = require('../validation/workqueue.validation');

/* Canonical application workflow (Phase 4).
   Lead-scoped routes live in lead.routes.js (/leads/:id/applications);
   application-scoped routes are mounted here at /api/applications. */

router.get('/',                          protect, controller.getApplicationsOverview);
router.get('/:applicationId/timeline',   protect, controller.getApplicationTimeline);
router.get('/:applicationId',          protect, controller.getApplication);
router.patch('/:applicationId',        protect, applicationIdParam, validate, controller.updateApplication);
router.post('/:applicationId/submit',  protect, applicationIdParam, validate, controller.submitApplication);
router.post('/:applicationId/withdraw', protect, applicationIdParam, validate, controller.withdrawApplication);
router.post('/:applicationId/defer',   protect, applicationIdParam, validate, controller.deferApplication);
router.patch('/:applicationId/identity', protect, applicationIdParam, validate, controller.recordApplicationIdentity);

module.exports = router;
