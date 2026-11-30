import { useCallback, useState } from 'react';
import client from '../../api/client.js';
import { fetchLeadById } from '../../api/leads.js';
import { useApplications } from '../../hooks/useApplications.js';
import { useCache } from '../../context/CacheContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import StudentJourney from './StudentJourney.jsx';
import JourneyStageHost from './JourneyStageHost.jsx';
import JourneyStage, { useShortlistGuard } from './JourneyStage.jsx';
import useJourneyStages from './useJourneyStages.js';

/* The one implementation of "a student's journey" for every screen that shows
   it (My Students, the Home call workspace, and any queue that opens a
   student). It owns everything the journey needs: stage derivation, the shared
   application / shortlist state, profile saves, lead refresh, the connected
   stage bar and the stage screens that stay mounted while hidden.

   A screen supplies only what differs around it:
     lead / onLeadChange   its copy of the student and how to replace it
     stage / onStageChange the current stage (so the screen can read it too)
     renderOverview / renderCounseling   the two stages that are screen-specific
     extraStages           extra screens keyed by id (for example Home's History tab)
     readOnlyStages / onOpenInMyStudents   stages this screen shows view-only, and how
                                           to continue them where they can be edited

   and places `bar` and `content` wherever its layout wants them. */
/* Some save responses carry people/source as bare ids. Keep the names we
   already have for the same id, so the header never shows a raw id. */
const POPULATED_REFS = ['counselorAssigned', 'assignedTo', 'source', 'createdBy'];
const refId = (value) => (value && typeof value === 'object' ? value._id ?? value.id : value);
export function keepPopulatedRefs(previous, fresh) {
  if (!previous || !fresh) return fresh;
  const merged = { ...fresh };
  for (const key of POPULATED_REFS) {
    const before = previous[key];
    const after = fresh[key];
    if (after && typeof after !== 'object' && before && typeof before === 'object' && String(refId(before)) === String(after)) merged[key] = before;
  }
  return merged;
}

export default function useStudentJourney({ lead, onLeadChange, stage, onStageChange, renderOverview, renderCounseling, extraStages = {}, readOnlyStages = [], onOpenInMyStudents }) {
  const { invalidate } = useCache();
  const { push } = useToast();
  const leadId = lead?._id ?? lead?.id;
  const [assessmentVersion, setAssessmentVersion] = useState(0);
  const stages = useJourneyStages(lead, `${stage}:${assessmentVersion}`);
  const onAssessmentsChanged = useCallback(() => setAssessmentVersion((version) => version + 1), []);
  const shortlistGuard = useShortlistGuard();
  const apps = useApplications(leadId, { enabled: stage === 'shortlist' || stage === 'applications' });
  const [profileSaving, setProfileSaving] = useState(false);

  /* Re-read the student from the server and hand it to the screen. */
  const refresh = useCallback(async () => {
    if (!leadId) return null;
    const fresh = await fetchLeadById(leadId);
    if (fresh) onLeadChange(fresh);
    return fresh;
  }, [leadId, onLeadChange]);

  /* A stage reports a changed student, or asks for a reload when it has none. */
  const handleLeadUpdated = useCallback(async (fresh) => {
    if (fresh) onLeadChange(keepPopulatedRefs(lead, fresh));
    else { try { await refresh(); } catch { /* keep the current copy */ } }
  }, [lead, onLeadChange, refresh]);

  /* PATCH /leads/:id, then re-read: the response omits access and eligibility. */
  const saveProfile = useCallback(async (payload) => {
    if (!leadId) return false;
    setProfileSaving(true);
    try {
      const { data } = await client.patch(`/leads/${leadId}`, payload);
      invalidate(key => key.startsWith('counselor-'));
      const fresh = await fetchLeadById(leadId).catch(() => null);
      const updated = fresh || data.data?.lead || data.data;
      if (updated) onLeadChange(updated);
      push('Student profile updated', 'success');
      return true;
    } catch (err) {
      push(err?.response?.data?.message ?? 'Could not update profile', 'danger');
      return false;
    } finally { setProfileSaving(false); }
  }, [leadId, invalidate, onLeadChange, push]);

  const renderStage = (id) => {
    if (!lead || !leadId) return null;
    if (id === 'overview') return renderOverview?.({ lead, stages, saveProfile, profileSaving, openStage: onStageChange }) ?? null;
    if (extraStages[id]) return extraStages[id]({ lead, stages }) ?? null;
    if (id === 'counseling') return renderCounseling?.({ lead, refresh, stages, openStage: onStageChange }) ?? null;
    return (
      <JourneyStage id={id} lead={lead} apps={apps} saveProfile={saveProfile} profileSaving={profileSaving}
        onLeadUpdated={handleLeadUpdated} onOpenStage={onStageChange} shortlistGuard={shortlistGuard}
        readOnly={readOnlyStages.includes(id)} onOpenInMyStudents={onOpenInMyStudents} onAssessmentsChanged={onAssessmentsChanged} />
    );
  };

  return {
    stages, apps, refresh, saveProfile, profileSaving, handleLeadUpdated,
    bar: <StudentJourney stages={stages} active={stage} onOpenStage={onStageChange} />,
    content: <JourneyStageHost key={leadId} active={stage} renderStage={renderStage} />,
  };
}
