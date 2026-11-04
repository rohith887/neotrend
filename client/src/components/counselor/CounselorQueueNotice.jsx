import { useState } from 'react';
import { Alert, Button } from '@mui/material';
import client from '../../api/client.js';
import { claimNextStudent } from '../../api/counselor.js';
import { CALL_ACTIVE, useCounselor } from '../../context/CounselorContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';

export default function CounselorQueueNotice({ student, onClaimed }) {
  const { setActiveStudent, callStatus } = useCounselor();
  const { push } = useToast();
  const [busy, setBusy] = useState(false);
  if (student?.counselorQueue?.canAct !== false) return null;
  const fetch = async () => {
    setBusy(true);
    try {
      const { lead } = await claimNextStudent(student.counselorQueue.canResume ? { leadId: student._id || student.id } : {});
      if (!lead) { push('No eligible students are available in the shared queue', 'info'); return; }
      const { data } = await client.get(`/leads/${lead._id}`);
      setActiveStudent(data.data.lead);
      onClaimed?.(data.data.lead);
    } catch (err) { push(err.response?.data?.message || 'Could not fetch student', 'danger'); }
    finally { setBusy(false); }
  };
  return <Alert severity="info" action={<Button onClick={fetch} disabled={busy || CALL_ACTIVE.has(callStatus)}>{student.counselorQueue.canResume ? 'Resume student' : 'Fetch Student'}</Button>}>
    {student.counselorQueue.canResume ? 'Read only. Resume this student to continue their counseling or next stage.' : 'Read only. Fetch Student claims the oldest available new student before you can call or edit.'}
  </Alert>;
}
