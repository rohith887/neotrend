import { useEffect, useMemo, useState } from 'react';
import client from '../../api/client.js';
import { deriveJourney } from './journeyModel.js';
import { isAssessmentEnabled } from '../../utils/featureFlags.js';

/* Journey stages for one lead. Assessment state comes from the real assessment
   records (GET /assessments/leads/:id); if that request fails, the stage is
   reported as "status unavailable", never as completed. `refreshKey` re-reads
   the records when the viewer changes stage, so a report that became ready
   while elsewhere shows up on return. */
export default function useJourneyStages(lead, refreshKey) {
  const leadId = lead?._id ?? lead?.id;
  const [loaded, setLoaded] = useState({ leadId: null, list: null });
  useEffect(() => {
    if (!leadId || !isAssessmentEnabled()) return undefined; // feature off: no /assessments request
    let cancelled = false;
    client.get(`/assessments/leads/${leadId}`)
      .then(({ data }) => { if (!cancelled) setLoaded({ leadId, list: data?.data?.assignments ?? [] }); })
      .catch(() => { if (!cancelled) setLoaded({ leadId, list: null }); });
    return () => { cancelled = true; };
  }, [leadId, refreshKey]);
  const assessments = loaded.leadId === leadId ? loaded.list : null;
  return useMemo(() => deriveJourney(lead, { assessments }), [lead, assessments]);
}
