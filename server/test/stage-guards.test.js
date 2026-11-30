const test = require('node:test');
const assert = require('node:assert/strict');
const { assertRegistrationCompletable, assertDocumentVerifiable } = require('../src/services/stageGuards');

const rejects = (fn, pattern) => assert.throws(fn, (err) => err.statusCode === 422 && pattern.test(err.message));

test('registration: Completed with nothing filled in is rejected and lists what is missing', () => {
  rejects(() => assertRegistrationCompletable({}, { registrationStatus: 'completed', agreementStatus: 'pending', feeStatus: 'pending', registrationDate: null }),
    /signed agreement.*registration date.*fee received/);
});

test('registration: Completed with signed agreement, date and received fee is allowed', () => {
  assert.doesNotThrow(() => assertRegistrationCompletable({}, { registrationStatus: 'completed', agreementStatus: 'signed', feeStatus: 'received', registrationDate: '2026-11-30' }));
});

test('registration: fee "not-applicable" counts as settled', () => {
  assert.doesNotThrow(() => assertRegistrationCompletable({}, { registrationStatus: 'completed', agreementStatus: 'signed', feeStatus: 'not-applicable', registrationDate: '2026-11-30' }));
});

test('registration: missing values are read from the stored record', () => {
  const stored = { registrationStatus: 'fee-received', agreementStatus: 'signed', registrationDate: new Date('2026-11-01'), feeStatus: 'received' };
  assert.doesNotThrow(() => assertRegistrationCompletable(stored, { registrationStatus: 'completed' }));
  rejects(() => assertRegistrationCompletable({ ...stored, agreementStatus: 'pending' }, { registrationStatus: 'completed' }), /signed agreement/);
});

test('registration: unrelated saves on an old incomplete record are not blocked', () => {
  const legacy = { registrationStatus: 'completed', agreementStatus: 'not-started' };
  assert.doesNotThrow(() => assertRegistrationCompletable(legacy, { documentStatus: 'gathering' }));
});

test('registration: non-completed statuses are not checked', () => {
  assert.doesNotThrow(() => assertRegistrationCompletable({}, { registrationStatus: 'agreement-pending' }));
});

test('documents: Missing or Rejected cannot jump to Verified', () => {
  rejects(() => assertDocumentVerifiable('missing', 'verified'), /Received or Under Review/);
  rejects(() => assertDocumentVerifiable(undefined, 'verified'), /Received or Under Review/);
  rejects(() => assertDocumentVerifiable('rejected', 'verified'), /Received or Under Review/);
});

test('documents: Received or Under Review can be verified; other moves are untouched', () => {
  assert.doesNotThrow(() => assertDocumentVerifiable('received', 'verified'));
  assert.doesNotThrow(() => assertDocumentVerifiable('under-review', 'verified'));
  assert.doesNotThrow(() => assertDocumentVerifiable('verified', 'verified'));
  assert.doesNotThrow(() => assertDocumentVerifiable('missing', 'received'));
});
