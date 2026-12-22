const { body } = require('express-validator');

const requiredText = (field, label, max = 200) =>
  body(field)
    .isString().withMessage(`${label} is required`).bail()
    .trim()
    .notEmpty().withMessage(`${label} is required`).bail()
    .isLength({ max }).withMessage(`${label} must be at most ${max} characters`);

/* Optional fields never fail a submission: anything unusable (not text, too long, an impossible date or
   time) is replaced with an empty string, and control characters are stripped from what is kept. */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const asText = (value, max) => {
  if (typeof value !== 'string') return '';
  const text = value.replace(CONTROL_CHARS, '').trim();
  return text.length > max ? '' : text;
};
const optionalText = (field, max = 200) => body(field).customSanitizer((value) => asText(value, max));

const TIME_12H = /^(0?[1-9]|1[0-2]):[0-5]\d\s?(AM|PM)$/i;
const TIME_24H = /^([01]?\d|2[0-3]):[0-5]\d$/;
const isRealDate = (text) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const [y, m, d] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};

const websiteLeadSubmitRules = [
  requiredText('fullName', 'Full name').bail()
    .isLength({ min: 2 }).withMessage('Full name must be between 2 and 200 characters'),
  requiredText('email', 'Email', 254).bail()
    .isEmail().withMessage('Please enter a valid email address'),
  requiredText('phone', 'Phone number', 30).bail()
    .matches(/^\+?[\d\s()-]+$/).withMessage('Phone number may only contain digits, spaces, +, - and brackets').bail()
    .custom((value) => { const digits = value.replace(/\D/g, '').length; return digits >= 7 && digits <= 15; })
    .withMessage('Phone number must have 7 to 15 digits'),
  requiredText('preferredDestination', 'Preferred destination'),
  requiredText('studyLevel', 'Study level'),
  requiredText('preferredIntake', 'Preferred intake'),

  optionalText('counsellingMode'),
  optionalText('preferredBranch'),
  body('preferredDate').customSanitizer((value) => { const text = asText(value, 10); return isRealDate(text) ? text : ''; }),
  body('preferredTime').customSanitizer((value) => { const text = asText(value, 8); return TIME_12H.test(text) || TIME_24H.test(text) ? text : ''; }),
  optionalText('notes', 2000),
];

module.exports = { websiteLeadSubmitRules };
