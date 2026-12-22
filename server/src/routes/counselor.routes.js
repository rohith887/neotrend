/**
 * Counselor routes — profile management + lifecycle operational endpoints.
 * Protected by auth; supervisor-level operations require user:manage,
 * self-service reads are gated by role.
 */
const router = require('express').Router();
const controller = require('../controllers/counselor.controller');
const { protect } = require('../middleware/auth');
const { allowPermissions, allowRoles } = require('../middleware/rbac');
const { validate } = require('../middleware/validate');
const {
  createCounselorRules,
  counselorIdParamRules,
  userIdParamRules,
  updateCounselorRules,
} = require('../validation/counselor.validation');

// ── Lifecycle operational endpoints (must come before /:id) ────────────
router.get('/my-students', protect, allowRoles('COUNSELOR'), controller.getMyStudents);
router.get('/payment-queue', protect, allowRoles('COUNSELOR'), controller.getPaymentQueue);
router.post('/fetch-student', protect, allowRoles('COUNSELOR'), controller.fetchStudent);
router.post('/claims/:leadId/renew', protect, allowRoles('COUNSELOR'), controller.renewClaim);
router.post('/claims/:leadId/release', protect, allowRoles('COUNSELOR'), controller.releaseClaim);
router.get('/dashboard', protect, allowRoles('COUNSELOR'), controller.getCounselorDashboard);
router.get('/registration/queue', protect, allowRoles('COUNSELOR'), controller.getRegistrationQueue);
router.get('/registration/:leadId', protect, allowRoles('COUNSELOR'), controller.getRegistrationDetail);
router.patch('/registration/:leadId', protect, allowRoles('COUNSELOR'), controller.updateRegistration);
router.post('/counseling/:leadId/complete', protect, allowRoles('COUNSELOR'), controller.completeCounseling);

// ── Counselor profile CRUD ─────────────────────────────────────────────
router.post('/', protect, createCounselorRules, validate, allowPermissions('user:manage'), controller.createCounselor);
router.get('/', protect, allowPermissions('user:manage'), controller.listCounselors);
router.get('/user/:userId', protect, userIdParamRules, validate, allowRoles('SUPERVISOR', 'COUNSELOR'), controller.getCounselorByUser);
router.get('/:id', protect, counselorIdParamRules, validate, allowRoles('SUPERVISOR', 'COUNSELOR'), controller.getCounselor);
router.patch('/:id', protect, counselorIdParamRules, validate, allowPermissions('user:manage'), controller.updateCounselor);

module.exports = router;
