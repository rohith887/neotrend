/* Student Journey model: one pure function that turns a lead (plus its real
   assessment records) into the nine journey stages shown by <StudentJourney>.

   Nothing here is persisted or invented. Every state is read from data the
   existing modules already own:
     - lead status fields (counselingStatus, registrationStatus, ...)
     - lead.processingStages, the server's own eligibility/progress summary
       (GET /leads/:id for counselors); when it is absent the same rules are
       mirrored from server/src/services/counselorStages.service.js
     - assessment assignments (GET /assessments/leads/:id)
   Stage states: completed | in-progress | available | locked | attention. */

import { isAssessmentEnabled } from '../../utils/featureFlags.js';

const ALL_STAGES = [
  { id: 'counseling', label: 'Counseling' },
  { id: 'assessments', label: 'Assessments' },
  { id: 'registration', label: 'Registration' },
  { id: 'universities', label: 'Universities' },
  { id: 'shortlist', label: 'Shortlist' },
  { id: 'applications', label: 'Applications' },
  { id: 'documents', label: 'Documents' },
  { id: 'payments', label: 'Payments' },
  { id: 'visa', label: 'Visa' },
];
// With the assessment feature switched off, the Assessments stage is not part of the journey.
export const JOURNEY_ORDER = isAssessmentEnabled() ? ALL_STAGES : ALL_STAGES.filter((stage) => stage.id !== 'assessments');

export const STATE_LABEL = {
  completed: 'Completed',
  'in-progress': 'In progress',
  available: 'Ready',
  locked: 'Locked',
  attention: 'Needs attention',
};

const REG_ORDER = ['registration-pending', 'agreement-pending', 'fee-pending', 'fee-received', 'submitted', 'completed'];
const VISA_ORDER = ['gathering', 'filed', 'interview', 'received'];
const APP_ACTIVE = ['draft', 'submitted', 'under-review', 'offer-received', 'accepted'];
const OFFER = ['offer-received', 'accepted'];
const BLOCKED = new Set(['rejected', 'denied', 'failed', 'cancelled', 'expired', 'non-compliance', 'on-hold', 'lost', 'overdue']);

const pretty = raw => String(raw || '').replace(/-/g, ' ').replace(/^\w/, c => c.toUpperCase());
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/* Mirrors of the server rules, used only when lead.processingStages is missing. */
const registrationStarted = lead => lead.counselingStatus === 'completed' &&
  [...REG_ORDER.slice(0, 5), 'completed'].includes(lead.registrationStatus);
const hasActiveApplication = lead => APP_ACTIVE.includes(lead.applicationStatus) ||
  (lead.applications || []).some(app => APP_ACTIVE.includes(app.status));
const documentsEligible = lead => registrationStarted(lead) || hasActiveApplication(lead) ||
  Boolean(lead.visaStatus && lead.visaStatus !== 'not-started');
const MIRROR = {
  registration: lead => lead.counselingStatus === 'completed' && !['failed', 'cancelled'].includes(lead.registrationStatus) &&
    !['offer-received', 'accepted', 'rejected'].includes(lead.applicationStatus) && (!lead.visaStatus || lead.visaStatus === 'not-started'),
  applications: lead => documentsEligible(lead) || (lead.applications || []).length > 0 ||
    Boolean(lead.applicationStatus && lead.applicationStatus !== 'not-started'),
  documents: documentsEligible,
  payments: () => true,
  visa: lead => OFFER.includes(lead.applicationStatus) || (lead.applications || []).some(app => OFFER.includes(app.status)) ||
    Boolean(lead.visaStatus && lead.visaStatus !== 'not-started'),
};
const REASON = {
  registration: 'Registration is unavailable for the current application, registration or visa state.',
  applications: 'Start registration before creating an application.',
  documents: 'Start registration before progressing documents.',
  visa: 'An offer is required before progressing visa.',
};
const eligibility = (lead, key) => {
  const server = lead.processingStages?.[key];
  const eligible = server ? server.eligible : MIRROR[key](lead);
  const reason = server?.reason || (key === 'registration' && lead.counselingStatus !== 'completed'
    ? 'Complete counseling before progressing registration.' : REASON[key]);
  return { eligible, reason, server };
};

const assignmentState = item => ['submitted', 'reviewed', 'revoked'].includes(item.status) ? item.status
  : item.expiresAt && new Date(item.expiresAt) <= new Date() ? 'expired' : item.status;

function assessmentStage(assessments) {
  if (!Array.isArray(assessments)) return { state: 'available', detail: 'Status unavailable', action: 'Open to assign or review' };
  const states = assessments.map(assignmentState);
  const ready = states.filter(s => s === 'submitted' || s === 'reviewed').length;
  const waiting = states.filter(s => s === 'assigned' || s === 'in-progress');
  if (ready) return { state: 'completed', detail: `${plural(ready, 'report')} ready to review`, progress: { done: ready, total: states.filter(s => s !== 'revoked').length } };
  if (waiting.length) return {
    state: 'in-progress', detail: waiting.some(s => s === 'in-progress') ? 'Student is answering' : 'Awaiting student',
    action: 'Follow up with the student', progress: { done: 0, total: waiting.length },
  };
  if (states.includes('expired')) return { state: 'attention', detail: 'Assessment expired', action: 'Assign a new assessment' };
  return { state: 'available', detail: states.length ? 'No active assessment' : 'No assessment assigned', action: 'Assign an assessment' };
}

export function deriveJourney(lead, { assessments = null } = {}) {
  if (!lead) return JOURNEY_ORDER.map((stage, index) => ({ ...stage, index, state: 'locked', detail: '', accessible: false }));
  const out = {};

  const counseling = lead.counselingStatus || 'not-started';
  out.counseling = counseling === 'completed' ? { state: 'completed', detail: 'Counseling complete' }
    : counseling === 'in-progress' ? { state: 'in-progress', detail: 'Counseling under way', action: 'Mark counseling complete when finished' }
      : { state: 'available', detail: 'Not started', action: 'Start counseling' };

  out.assessments = assessmentStage(assessments);

  const reg = eligibility(lead, 'registration');
  const regRaw = lead.registrationStatus || 'not-started';
  const regIndex = REG_ORDER.indexOf(regRaw);
  out.registration = regRaw === 'completed' ? { state: 'completed', detail: 'Registration complete', progress: { done: 6, total: 6 } }
    : ['failed', 'cancelled'].includes(regRaw) ? { state: 'attention', detail: `Registration ${regRaw}`, action: 'Review and restart registration' }
      : regIndex >= 0 ? { state: 'in-progress', detail: pretty(regRaw), progress: { done: regIndex + 1, total: 6 }, action: 'Continue registration' }
        : reg.eligible ? { state: 'available', detail: 'Ready to start', action: 'Start registration' }
          : { state: 'locked', detail: 'Locked', reason: reg.reason };

  const prefs = (lead.preferredCountries?.length ?? 0) + (lead.preferredUniversities?.length ?? 0);
  const moved = hasActiveApplication(lead);
  out.universities = moved ? { state: 'completed', detail: 'Moved on to applications' }
    : prefs ? { state: 'in-progress', detail: `${plural(prefs, 'preference')} saved`, action: 'Search universities' }
      : { state: 'available', detail: 'No preferences yet', action: 'Set study preferences' };
  out.shortlist = moved ? { state: 'completed', detail: 'Application started' }
    : { state: 'available', detail: 'Build the shortlist', action: 'Shortlist universities' };

  const appElig = eligibility(lead, 'applications');
  const appTotal = appElig.server?.total ?? (lead.applications || []).length;
  out.applications = OFFER.includes(lead.applicationStatus) ? { state: 'completed', detail: 'Offer received' }
    : lead.applicationStatus === 'rejected' ? { state: 'attention', detail: 'Application rejected', action: 'Review next steps' }
      : appElig.server?.complete && appTotal ? { state: 'completed', detail: `${plural(appTotal, 'application')} settled` }
        : (moved || appTotal) ? { state: 'in-progress', detail: appTotal ? plural(appTotal, 'application') : pretty(lead.applicationStatus), action: 'Track application status' }
          : appElig.eligible ? { state: 'available', detail: 'Ready to create', action: 'Create an application' }
            : { state: 'locked', detail: 'Locked', reason: appElig.reason };

  const docElig = eligibility(lead, 'documents');
  const docs = docElig.server;
  const docProgress = docs?.required ? { done: docs.required - docs.unverified, total: docs.required } : null;
  out.documents = (docs ? docs.complete : lead.documentStatus === 'verified') ? { state: 'completed', detail: 'All documents verified', progress: docProgress }
    : (docs?.required || ['gathering', 'submitted'].includes(lead.documentStatus))
      ? { state: 'in-progress', detail: docs?.required ? `${docProgress.done} of ${docs.required} required verified` : pretty(lead.documentStatus),
        progress: docProgress, action: docs?.unverified ? `${plural(docs.unverified, 'document')} to verify` : 'Continue document collection' }
      : docElig.eligible ? { state: 'available', detail: 'Ready to collect', action: 'Collect documents' }
        : { state: 'locked', detail: 'Locked', reason: docElig.reason };

  const pay = lead.processingStages?.payments;
  const payRaw = String(lead.paymentStatus || '').toLowerCase();
  out.payments = BLOCKED.has(payRaw) ? { state: 'attention', detail: pretty(payRaw), action: 'Resolve payment issue' }
    : pay?.complete ? { state: 'completed', detail: 'All payments settled', progress: { done: pay.total, total: pay.total } }
      : pay?.total ? { state: 'in-progress', detail: `${pay.total - pay.outstanding} of ${pay.total} paid`, progress: { done: pay.total - pay.outstanding, total: pay.total },
        action: `${plural(pay.outstanding, 'payment')} outstanding` }
        : lead.paymentStatus === 'paid' ? { state: 'completed', detail: 'Paid' }
          : { state: 'available', detail: 'No payments recorded', action: 'Record a payment' };

  const visaElig = eligibility(lead, 'visa');
  const visaRaw = lead.visaStatus || 'not-started';
  const visaIndex = VISA_ORDER.indexOf(visaRaw);
  out.visa = visaRaw === 'received' ? { state: 'completed', detail: 'Visa received', progress: { done: 4, total: 4 } }
    : visaRaw === 'denied' ? { state: 'attention', detail: 'Visa denied', action: 'Review next steps' }
      : visaIndex >= 0 ? { state: 'in-progress', detail: pretty(visaRaw), progress: { done: visaIndex + 1, total: 4 }, action: 'Continue visa process' }
        : visaElig.eligible ? { state: 'available', detail: 'Offer in hand, ready', action: 'Start visa process' }
          : { state: 'locked', detail: 'Locked', reason: visaElig.reason };

  return JOURNEY_ORDER.map((stage, index) => ({
    ...stage, index, reason: '', action: '', progress: null, ...out[stage.id], accessible: out[stage.id].state !== 'locked',
  }));
}

/* Navigation sequence: Overview (home) followed by the nine stages. */
export const SEQUENCE = ['overview', ...JOURNEY_ORDER.map(s => s.id)];

export function neighbour(stages, activeId, direction) {
  const at = SEQUENCE.indexOf(activeId);
  const id = SEQUENCE[at + direction];
  if (at < 0 || !id) return null;
  if (id === 'overview') return { id, label: 'Overview', accessible: true };
  return stages.find(stage => stage.id === id) || null;
}
