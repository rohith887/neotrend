import { useCallback, useState } from 'react';
import CounselorAssessments from '../../features/assessment/CounselorAssessments.jsx';
import UniversityFinderPanel from '../university/UniversityFinderPanel.jsx';
import ShortlistPanel from '../university/ShortlistPanel.jsx';
import { JourneyRegistration, JourneyPayments, JourneyVisa } from '../CounselorWorkspace.jsx';
import ApplicationsStage from './ApplicationsStage.jsx';
import DocumentsStage from './DocumentsStage.jsx';
import { isStageReadOnly } from './StageNotices.jsx';
import ReadOnlyStage from './ReadOnlyStage.jsx';
import { isAssessmentEnabled } from '../../utils/featureFlags.js';

/* The shortlist panel reports in-flight / unresolved application actions so the
   Applications stage can refuse to save over them. Held by the journey parent
   because the two stages are separate screens. */
export function useShortlistGuard() {
  const [guard, setGuard] = useState({ busy: false, unresolved: false });
  const onMutationStateChange = useCallback(({ busy, unresolved }) => setGuard({ busy: Boolean(busy), unresolved: Boolean(unresolved) }), []);
  return { ...guard, onMutationStateChange };
}

/* One implementation of every per-student working stage after Counseling.
   Used by the student page, the call workspace and any queue that opens a
   student, so a stage never has a second, competing form. Overview and
   Counseling stay with their parents. */
const STAGE_LABEL = { universities: 'Universities', shortlist: 'Shortlist', registration: 'Registration', applications: 'Applications', documents: 'Documents', payments: 'Payments', visa: 'Visa' };

/* `readOnly` renders the same screens view-only (their mutation controls are not
   rendered at all), framed with a way to continue in My Students. */
export default function JourneyStage({ id, lead, apps, saveProfile, profileSaving, onLeadUpdated, onOpenStage, shortlistGuard, readOnly = false, onOpenInMyStudents, onAssessmentsChanged }) {
  if (readOnly && STAGE_LABEL[id]) {
    return (
      <ReadOnlyStage stage={id} label={STAGE_LABEL[id]} onOpenInMyStudents={onOpenInMyStudents}>
        <JourneyStageBody id={id} lead={lead} apps={apps} saveProfile={saveProfile} profileSaving={profileSaving}
          onLeadUpdated={onLeadUpdated} onOpenStage={onOpenStage} shortlistGuard={shortlistGuard} readOnly />
      </ReadOnlyStage>
    );
  }
  return (
    <JourneyStageBody id={id} lead={lead} apps={apps} saveProfile={saveProfile} profileSaving={profileSaving}
      onLeadUpdated={onLeadUpdated} onOpenStage={onOpenStage} shortlistGuard={shortlistGuard} onAssessmentsChanged={onAssessmentsChanged} />
  );
}

function JourneyStageBody({ id, lead, apps, saveProfile, profileSaving, onLeadUpdated, onOpenStage, shortlistGuard, readOnly = false, onAssessmentsChanged }) {
  switch (id) {
    case 'assessments':
      return isAssessmentEnabled() ? <CounselorAssessments lead={lead} onChanged={onAssessmentsChanged} /> : null;
    case 'universities':
      return <UniversityFinderPanel lead={lead} readOnly={readOnly} />;
    case 'shortlist':
      return <ShortlistPanel lead={lead} onLeadUpdated={onLeadUpdated} onApplicationStarted={() => apps.refetch()}
        disabled={readOnly || isStageReadOnly(lead)} readOnly={readOnly} onMutationStateChange={shortlistGuard?.onMutationStateChange} />;
    case 'registration':
      return <JourneyRegistration lead={lead} onSave={saveProfile} saving={profileSaving} onLeadUpdated={onLeadUpdated} readOnly={readOnly}
        onContinue={readOnly ? undefined : () => onOpenStage('applications')} />;
    case 'applications':
      return <ApplicationsStage lead={lead} apps={apps} shortlistGuard={shortlistGuard} onLeadUpdated={onLeadUpdated} readOnly={readOnly}
        onOpenStage={onOpenStage} onContinue={readOnly ? undefined : () => onOpenStage('documents')} />;
    case 'documents':
      return <DocumentsStage lead={lead} onLeadUpdated={onLeadUpdated} readOnly={readOnly} onContinue={readOnly ? undefined : () => onOpenStage('payments')} />;
    case 'payments':
      return <JourneyPayments lead={lead} onLeadUpdated={onLeadUpdated} readOnly={readOnly} onContinue={readOnly ? undefined : () => onOpenStage('visa')} />;
    case 'visa':
      return <JourneyVisa lead={lead} onSave={saveProfile} saving={profileSaving} readOnly={readOnly} />;
    default:
      return null;
  }
}
