const { body } = require('express-validator');
const ApiError = require('../utils/ApiError');

const STUDENT_NAME_MAX = 200;
const COUNSELOR_NOTE_MAX = 5000;

// PATCH /api/leads/:id — only checks studentName when it is sent; every other field is handled by the controller.
const updateProfileRules = [
  body('studentName')
    .optional({ values: 'null' })
    .isString().withMessage('Student name must be text').bail()
    .trim()
    .isLength({ max: STUDENT_NAME_MAX }).withMessage(`Student name must be at most ${STUDENT_NAME_MAX} characters`),
];

// POST /api/leads/:id/counselor-notes — a missing/blank note is still answered by the controller (400).
const counselorNoteRules = [
  body('text')
    .optional({ values: 'falsy' })
    .custom((value) => String(value).trim().length <= COUNSELOR_NOTE_MAX)
    .withMessage(`Note must be at most ${COUNSELOR_NOTE_MAX} characters`),
];

// PATCH /api/leads/:id/lifecycle — only fields present in the request are checked, so values already stored
// longer than these caps never block other edits. Stage / waitingOn allow-lists and the date stay in the controller.
const LIFECYCLE_FIELDS = ['stage', 'subStatus', 'waitingOn', 'nextAction', 'nextActionDue', 'note'];
const NEXT_ACTION_MAX = 500;
const LIFECYCLE_NOTE_MAX = 2000;
const SUB_STATUS_MAX = 100; // free text in the UI ("e.g. Documents Pending"); there is no allow-list
const cappedText = (field, label, max) => body(field)
  .optional({ values: 'null' })
  .isString().withMessage(`${label} must be text`).bail()
  .custom((value) => value.trim().length <= max).withMessage(`${label} must be at most ${max} characters`);

const lifecycleRules = [
  cappedText('nextAction', 'Next action', NEXT_ACTION_MAX),
  cappedText('note', 'Note', LIFECYCLE_NOTE_MAX),
  cappedText('subStatus', 'Sub-status', SUB_STATUS_MAX),
  body('waitingOn')
    .optional({ values: 'null' })
    .custom((value) => typeof value !== 'object').withMessage('Waiting on must be a single value, not a list or object'),
];

// 400 when the body names none of the known lifecycle fields (empty body, array body, only unknown keys).
const requireLifecycleField = (req, res, next) => {
  const bodyObj = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  if (LIFECYCLE_FIELDS.some((field) => bodyObj[field] !== undefined)) return next();
  return next(new ApiError(400, `Nothing to update: send at least one of ${LIFECYCLE_FIELDS.join(', ')}`));
};

module.exports = {
  updateProfileRules, counselorNoteRules, lifecycleRules, requireLifecycleField,
  STUDENT_NAME_MAX, COUNSELOR_NOTE_MAX, NEXT_ACTION_MAX, LIFECYCLE_NOTE_MAX, SUB_STATUS_MAX,
};
