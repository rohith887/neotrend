const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const controller = require('../controllers/websiteLead.controller');
const { validate } = require('../middleware/validate');
const { websiteLeadSubmitRules } = require('../validation/websiteLead.validation');

const publicSubmitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many submissions. Please try again later.' },
});

/* ── Public website enquiry form submission (no auth) ──────────── */
router.post('/', publicSubmitLimiter, websiteLeadSubmitRules, validate, controller.submitWebsiteLead);

module.exports = router;
