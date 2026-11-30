const ApiError = require('../utils/ApiError');

/* Rules that stop a counselor stage being marked done before its evidence
   exists. Pure functions so both the stage save and the tests can use them. */

const REGISTRATION_FIELDS = ['registrationStatus', 'agreementStatus', 'feeStatus', 'registrationDate'];

// Completing registration needs a signed agreement, a registration date and a
// fee that is not still pending. Checked only when the request touches the
// registration fields, so unrelated saves on older records are not blocked.
const assertRegistrationCompletable = (current = {}, payload = {}) => {
  if (!REGISTRATION_FIELDS.some((key) => payload[key] !== undefined)) return;
  const pick = (key) => (payload[key] !== undefined ? payload[key] : current[key]);
  if (pick('registrationStatus') !== 'completed') return;
  const missing = [
    pick('agreementStatus') !== 'signed' && 'a signed agreement',
    !pick('registrationDate') && 'a registration date',
    pick('feeStatus') === 'pending' && 'the fee received (or marked not applicable)',
  ].filter(Boolean);
  if (missing.length) throw new ApiError(422, `To mark registration Completed, add ${missing.join(', ')}.`);
};

// A document must be received (or under review) before it can be verified.
const VERIFIABLE_FROM = ['received', 'under-review', 'verified'];
const assertDocumentVerifiable = (currentStatus, nextStatus) => {
  if (nextStatus !== 'verified') return;
  if (!VERIFIABLE_FROM.includes(currentStatus || 'missing')) {
    throw new ApiError(422, 'Mark the document Received or Under Review before verifying it.');
  }
};

module.exports = { assertRegistrationCompletable, assertDocumentVerifiable };
