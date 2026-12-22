// Dashboard eligibility is independent of legacy raw status: disposition saves
// intentionally preserve the existing counselor workflow's status vocabulary.
const CLOSED_STAGES = new Set(['NOT_INTERESTED', 'LOST', 'REJECTED', 'ON_HOLD', 'DEFERRED', 'ENROLLED']);
const TERMINAL_STATUSES = new Set(['submitted', 'lost', 'callback-completed', 'dropped']);
const EARLY_REGISTRATION = new Set(['not-started', 'registration-pending', 'agreement-pending', 'fee-pending']);
const DOWNSTREAM_STAGES = new Set(['APPLICATION', 'DEPOSIT_PAYMENT', 'SUBMITTED', 'OFFER_RECEIVED', 'VISA']);
const ACTIVE_APPLICATION = new Set(['draft', 'submitted', 'under-review', 'offer-received', 'accepted', 'rejected']);
const normalized = value => String(value || '').trim().toLowerCase();
const outcomeNames = (lead, latest = lead._latestInteraction) => [
  lead._disposition?.name, lead.currentDisposition?.name, latest?.dispositionName,
].map(normalized).filter(Boolean);

const isNotInterested = (lead, latest) => lead.lifecycleStage === 'NOT_INTERESTED' ||
  outcomeNames(lead, latest).includes('not interested');
const isActive = lead => !['dropped', 'drop-requested'].includes(lead.dropStatus) && lead.status !== 'dropped';
const isOpen = lead => isActive(lead) && !TERMINAL_STATUSES.has(lead.status) &&
  !CLOSED_STAGES.has(lead.lifecycleStage) && !isNotInterested(lead);

const isQualified = lead => isOpen(lead) && ['in-progress', 'callback', 'follow-up'].includes(lead.status) &&
  (!(lead._latestInteraction?.dispositionCode || lead._disposition?.code || lead.currentDisposition?.code) ||
    lead._latestInteraction?.qualificationDecision || lead.counselorEligibleAt ||
    (lead.dispositionHistory || []).some(item => item.dispositionName === 'Interested')) &&
  !outcomeNames(lead).some(name => ['rnr', 'switched off / not reachable', 'no answer', 'na', 'unreachable'].includes(name));

// Match the existing counselor registration queue's completed-counseling gate.
// A raw `completed` status is neither a handoff nor proof of registration readiness.
const isRegistrationReady = lead => isOpen(lead) && lead.counselingStatus === 'completed' &&
  EARLY_REGISTRATION.has(lead.registrationStatus || 'not-started') &&
  !['documents-pending', 'offer-received', 'visa-process'].includes(lead.status) &&
  !DOWNSTREAM_STAGES.has(lead.lifecycleStage) && lead.feeStatus !== 'received' &&
  !ACTIVE_APPLICATION.has(lead.applicationStatus) &&
  (!lead.visaStatus || lead.visaStatus === 'not-started') &&
  (!lead.visaDetails?.stage || lead.visaDetails.stage === 'not-started') &&
  !(lead.applications || []).some(application => ACTIVE_APPLICATION.has(application.status));

const isHot = lead => isOpen(lead) &&
  (lead._disposition?.priority === 'P1' || lead.currentDisposition?.priority === 'P1' || lead.interestLevel === 'P1');

module.exports = { isNotInterested, isActive, isOpen, isQualified, isRegistrationReady, isHot };
