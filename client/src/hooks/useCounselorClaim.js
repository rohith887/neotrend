import { useCallback, useEffect } from 'react';
import { renewStudentClaim, releaseStudentClaim } from '../api/counselor.js';
import { CALL_ACTIVE, useCounselor } from '../context/CounselorContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

export default function useCounselorClaim(lead, onBack) {
  const { callStatus, setActiveStudent } = useCounselor();
  const { push } = useToast();
  useEffect(() => {
    if (!lead?.counselorClaimExpiresAt || lead.counselorQueue?.canAct === false) return undefined;
    let lastUsed = Date.now();
    const touched = () => { lastUsed = Date.now(); };
    window.addEventListener('pointerdown', touched); window.addEventListener('keydown', touched);
    const timer = setInterval(() => {
      if (!CALL_ACTIVE.has(callStatus) && (document.hidden || Date.now() - lastUsed > 5 * 60_000)) return;
      renewStudentClaim(lead).catch(err => {
        if ([403, 409].includes(err.response?.status)) {
          clearInterval(timer);
          setActiveStudent(previous => previous?._id === lead._id ? { ...previous, counselorQueue: { ...previous.counselorQueue, canAct: false } } : previous);
          push('Your student claim ended. Use Fetch Student to continue.', 'info');
        }
      });
    }, 60_000);
    return () => { clearInterval(timer); window.removeEventListener('pointerdown', touched); window.removeEventListener('keydown', touched); };
  }, [lead?._id, lead?.counselorAssignedAt, lead?.counselorClaimExpiresAt, lead?.counselorQueue?.canAct, callStatus, push, setActiveStudent]);
  return useCallback(async () => {
    if (CALL_ACTIVE.has(callStatus)) return;
    if (lead?.counselorClaimExpiresAt && lead.counselorQueue?.canAct !== false) {
      try { await releaseStudentClaim(lead); }
      catch (err) { push(err.response?.data?.message || 'Could not release student', 'danger'); return; }
    }
    setActiveStudent(null); onBack?.();
  }, [lead, callStatus, setActiveStudent, onBack, push]);
}
