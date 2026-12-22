import { useState } from 'react';
import LocalFireDepartmentIcon from '@mui/icons-material/LocalFireDepartment';
import SecondaryButton from '../ui/mui/SecondaryButton.jsx';
import client from '../api/client.js';
import { useAgent, CALL_ACTIVE } from '../context/AgentContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

// Lets the agent flag the current lead as P1 (hot) straight from the workspace,
// without having to log a call outcome first.
export default function MoveToP1Button() {
  const { lead, callStatus } = useAgent();
  const { push } = useToast();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // lead id already moved in this session
  const id = lead?._id || lead?.id;
  const isP1 = !!id && (done === id || lead?.interestLevel === 'P1');

  const move = async () => {
    setBusy(true);
    try {
      await client.patch(`/leads/${id}`, { priority: 'P1' });
      setDone(id);
      push('Moved to P1 (hot lead).', 'success');
    } catch (err) {
      push(err.response?.data?.message || err.message || 'Could not move to P1', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SecondaryButton
      size="small"
      startIcon={<LocalFireDepartmentIcon sx={{ fontSize: 15 }} />}
      onClick={move}
      disabled={!lead || busy || isP1 || CALL_ACTIVE.has(callStatus)}
      title={isP1 ? 'This lead is already P1' : CALL_ACTIVE.has(callStatus) ? 'Available once the call has ended' : 'Flag this lead as P1 (hot)'}
    >
      {isP1 ? 'P1 – Hot lead' : 'Move to P1'}
    </SecondaryButton>
  );
}
