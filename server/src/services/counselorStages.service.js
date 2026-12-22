const ApiError = require('../utils/ApiError');
const ENUMS = {
  counselingStatus: ['not-started', 'in-progress', 'completed'],
  registrationStatus: ['not-started', 'registration-pending', 'agreement-pending', 'fee-pending', 'fee-received', 'submitted', 'completed', 'failed', 'cancelled'],
  agreementStatus: ['not-started', 'pending', 'signed'], feeStatus: ['not-applicable', 'pending', 'received'],
  documentStatus: ['pending', 'gathering', 'submitted', 'verified'],
  applicationStatus: ['not-started', 'draft', 'submitted', 'under-review', 'offer-received', 'accepted', 'rejected'],
  visaStatus: ['not-started', 'gathering', 'filed', 'interview', 'received', 'denied'],
};
const REG_ACTIVE = ['registration-pending', 'agreement-pending', 'fee-pending', 'fee-received', 'submitted'];
const VISA_ACTIVE = ['gathering', 'filed', 'interview'];
const registrationEligible = lead => lead.counselingStatus === 'completed' &&
  !['failed', 'cancelled'].includes(lead.registrationStatus) && !['offer-received', 'accepted', 'rejected'].includes(lead.applicationStatus) &&
  (!lead.visaStatus || lead.visaStatus === 'not-started');
const registrationStarted = lead => lead.counselingStatus === 'completed' &&
  [...REG_ACTIVE, 'completed'].includes(lead.registrationStatus);
const documentsEligible = lead => registrationStarted(lead) ||
  ['draft', 'submitted', 'under-review', 'offer-received', 'accepted'].includes(lead.applicationStatus) ||
  (lead.applications || []).some(app => ['draft', 'submitted', 'under-review', 'offer-received', 'accepted'].includes(app.status)) ||
  (lead.visaStatus && lead.visaStatus !== 'not-started');
const applicationsEligible = lead => documentsEligible(lead) || (lead.applications || []).length > 0 ||
  (lead.applicationStatus && lead.applicationStatus !== 'not-started');
const visaEligible = lead => ['offer-received', 'accepted'].includes(lead.applicationStatus) ||
  (lead.applications || []).some(app => ['offer-received', 'accepted'].includes(app.status)) ||
  (lead.visaStatus && lead.visaStatus !== 'not-started');

// Read-only progress, using the existing independent records. Eligibility is
// intentionally overlapping: a queue is a work view, not an exclusive stage.
const progress = async lead => {
  const [applications, documents, payments] = await Promise.all([
    require('../models/Application').find({ lead: lead._id }).select('status').lean(),
    require('../models/Document').find({ lead: lead._id }).select('required status').lean(),
    require('../models/Payment').find({ lead: lead._id }).select('status').lean(),
  ]);
  const required = documents.filter(doc => doc.required);
  const unverified = required.filter(doc => doc.status !== 'verified').length;
  const state = (eligible, complete, reason = '') => ({ eligible: Boolean(eligible), complete: Boolean(complete), reason: eligible ? '' : reason });
  return {
    registration: state(registrationEligible(lead), lead.registrationStatus === 'completed', lead.counselingStatus !== 'completed'
      ? 'Complete counseling before progressing registration.' : 'Registration is unavailable for the current application, registration or visa state.'),
    applications: { ...state(applicationsEligible(lead), applications.length > 0 && applications.every(app => ['Offer Received', 'Rejected', 'Withdrawn', 'Deferred'].includes(app.status)), 'Start registration before creating an application.'), total: applications.length },
    documents: { ...state(documentsEligible(lead), lead.documentStatus === 'verified' && unverified === 0, 'Start registration before progressing documents.'), required: required.length, unverified,
      completionReason: unverified ? `${unverified} required document(s) still need verification.` : '' },
    // Payment entry is permitted independently (including registration fees).
    // A settled ledger describes completion; it is not a visa prerequisite.
    payments: { ...state(true, payments.length > 0 && payments.every(pay => pay.status === 'paid')), total: payments.length, outstanding: payments.filter(pay => pay.status !== 'paid').length },
    visa: state(visaEligible(lead), lead.visaStatus === 'received', 'An offer is required before progressing visa.'),
  };
};

const validateRecords = async (lead, body) => {
  if (body.documentStatus === 'verified') {
    const pending = await require('../models/Document').exists({ lead: lead._id, required: true, status: { $ne: 'verified' } });
    if (pending) throw new ApiError(409, 'Verify all required documents before completing document collection');
  }
};

// Existing portal sections, derived from the existing record; not new persisted stages.
const phase = lead => visaEligible(lead) ? 'visa' :
  lead.applicationStatus && lead.applicationStatus !== 'not-started' || (lead.applications || []).length ? 'applications' :
  lead.documentStatus === 'verified' && lead.paymentStatus === 'pending' ? 'payments' :
  ['gathering', 'submitted', 'verified'].includes(lead.documentStatus) || lead.registrationStatus === 'completed' ? 'documents' :
  lead.counselingStatus === 'completed' || lead.registrationStatus && lead.registrationStatus !== 'not-started' ? 'registration' : 'counseling';

// Validate all fields and prerequisite transitions before the single Lead update.
const validatePatch = (lead, body) => {
  const patch = {};
  for (const [field, allowed] of Object.entries(ENUMS)) {
    if (body[field] === undefined) continue;
    const value = body[field] === '' || body[field] === null ?
      (field === 'documentStatus' ? 'pending' : field === 'feeStatus' ? 'not-applicable' : 'not-started') : body[field];
    if (!allowed.includes(value)) throw new ApiError(422, `Invalid ${field}`);
    patch[field] = value;
  }
  if (body.registrationDate !== undefined) {
    patch.registrationDate = body.registrationDate ? new Date(body.registrationDate) : null;
    if (patch.registrationDate && !Number.isFinite(patch.registrationDate.getTime())) throw new ApiError(422, 'Invalid registration date');
  }
  const next = { ...lead, ...patch };
  // The Visa form also persists an embedded stage through PATCH /leads/:id.
  // Enforce the same existing enum/offer prerequisite as visaStatus; changing
  // only that field must not bypass the gate. Keep both fields independent.
  const visaDetailStage = body.visaDetails?.stage;
  if (visaDetailStage !== undefined) {
    if (!ENUMS.visaStatus.includes(visaDetailStage)) throw new ApiError(422, 'Invalid visa detail stage');
    if (visaDetailStage !== (lead.visaDetails?.stage || 'not-started') && visaDetailStage !== 'not-started' && !visaEligible(lead)) {
      throw new ApiError(409, 'An offer is required before progressing visa');
    }
  }
  if (Object.keys(patch).some(key => ['registrationStatus', 'agreementStatus', 'feeStatus', 'registrationDate'].includes(key) &&
      String(patch[key] ?? '') !== String(lead[key] ?? '')) &&
      next.counselingStatus !== 'completed') throw new ApiError(409, 'Complete counseling before progressing registration');
  if (patch.documentStatus && patch.documentStatus !== lead.documentStatus && patch.documentStatus !== 'pending' && !registrationStarted(next) && !documentsEligible(lead)) throw new ApiError(409, 'Start registration before progressing documents');
  if (patch.applicationStatus && patch.applicationStatus !== lead.applicationStatus && patch.applicationStatus !== 'not-started' && !registrationStarted(next) && !applicationsEligible(lead)) throw new ApiError(409, 'Start registration before progressing applications');
  if (patch.visaStatus && patch.visaStatus !== lead.visaStatus && patch.visaStatus !== 'not-started' && !visaEligible(lead)) throw new ApiError(409, 'An offer is required before progressing visa');
  // Registration completion is not enrollment; do not falsely close the student.
  // The canonical Application workflow remains responsible for application stages.
  return patch;
};
const transitionPatch = (lead, patch, userId) => {
  const lifecycle = require('./lifecycle.service');
  const changes = {};
  if (patch.counselingStatus === 'completed' && lead.counselingStatus !== 'completed') Object.assign(changes, { counselingCompletedAt: new Date(), counselingCompletedBy: userId });
  let target;
  if (patch.visaStatus && patch.visaStatus !== 'not-started') target = 'VISA';
  else if (['offer-received', 'accepted'].includes(patch.applicationStatus)) target = 'OFFER_RECEIVED';
  else if (patch.applicationStatus === 'rejected') target = 'REJECTED';
  else if (['submitted', 'under-review'].includes(patch.applicationStatus)) target = 'SUBMITTED';
  else if (patch.applicationStatus === 'draft' || patch.documentStatus && patch.documentStatus !== 'pending') target = 'APPLICATION';
  else if (['in-progress', 'completed'].includes(patch.counselingStatus)) target = 'COUNSELLING';
  if (target && (target === 'REJECTED' || lifecycle.rankOf(target) >= lifecycle.rankOf(lead.lifecycleStage))) Object.assign(changes, { lifecycleStage: target, lifecycleUpdatedAt: new Date() });
  return changes;
};
module.exports = { ENUMS, REG_ACTIVE, VISA_ACTIVE, registrationEligible, documentsEligible, applicationsEligible, visaEligible, phase, validatePatch, validateRecords, progress, transitionPatch };
