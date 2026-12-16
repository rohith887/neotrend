const { body, param } = require('express-validator');

/*
 * Type checks only. "Missing" is left to the service, which already answers with its own message
 * ("leadId is required", "Callback date and time are required"), so what agents see does not change.
 * These rules stop a present-but-wrong value (an array, an object, a number, a malformed id) from
 * travelling further into the service and the database.
 */

const leadIdBody = body('leadId')
  .optional({ values: 'falsy' })
  .isString().withMessage('leadId must be text')
  .bail()
  .isMongoId().withMessage('leadId is not a valid lead id');

const textField = (name, label) => body(name)
  .optional({ values: 'falsy' })
  .isString().withMessage(`${label} must be text`)
  .bail()
  .isLength({ max: 40 }).withMessage(`${label} is too long`);

const rescheduleCallbackRules = [
  leadIdBody,
  textField('callbackDate', 'Callback date'),
  textField('callbackTime', 'Callback time'),
];

const completeCallbackRules = [leadIdBody];

const applicationIdParam = param('applicationId')
  .isMongoId().withMessage('applicationId is not a valid application id');

module.exports = { rescheduleCallbackRules, completeCallbackRules, applicationIdParam };
