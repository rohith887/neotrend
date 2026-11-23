const { body } = require('express-validator');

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

module.exports = { updateProfileRules, counselorNoteRules, STUDENT_NAME_MAX, COUNSELOR_NOTE_MAX };
