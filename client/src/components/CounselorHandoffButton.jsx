import { useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField } from '@mui/material';
import SupportAgentIcon from '@mui/icons-material/SupportAgent';
import SecondaryButton from '../ui/mui/SecondaryButton.jsx';
import MoveToP1Button from './MoveToP1Button.jsx';
import client from '../api/client.js';
import { useAgent, CALL_ACTIVE } from '../context/AgentContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

export default function CounselorHandoffButton() {
  const { lead, callStatus } = useAgent();
  const { push } = useToast();
  const [open, setOpen] = useState(false), [options, setOptions] = useState([]), [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const show = async () => {
    setOpen(true); setError(''); setBusy(true);
    try { const { data } = await client.get('/lookups/counselors'); setOptions(data.data); }
    catch (err) { setError(err.response?.data?.message || err.message); }
    finally { setBusy(false); }
  };
  const handoff = async () => {
    setBusy(true); setError('');
    try {
      await client.patch(`/leads/${lead._id || lead.id}`, { counselorAssigned: selected });
      push('Student handed off. Your Agent ownership is retained.', 'success'); setOpen(false);
    } catch (err) { setError(err.response?.data?.message || err.message); }
    finally { setBusy(false); }
  };
  return <>
    <Box sx={{ mt: 3, display: 'flex', flexWrap: 'wrap', gap: 1 }}>
      <MoveToP1Button />
      <SecondaryButton
        size="small"
        startIcon={<SupportAgentIcon sx={{ fontSize: 15 }} />}
        onClick={show}
        disabled={!lead || CALL_ACTIVE.has(callStatus)}
        title={CALL_ACTIVE.has(callStatus) ? 'Available once the call has ended' : 'Assign a counselor to this student. You keep ownership as the Agent.'}
      >
        Hand off to counselor
      </SecondaryButton>
    </Box>
    <Dialog open={open} onClose={() => !busy && setOpen(false)} fullWidth maxWidth="xs">
      <DialogTitle>Hand off student to counselor</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <TextField select fullWidth label="Counselor" value={selected} onChange={event => setSelected(event.target.value)} disabled={busy} sx={{ mt: 1 }}>
          {options.map(option => <MenuItem key={option.id} value={option.id}>{option.name}</MenuItem>)}
        </TextField>
      </DialogContent>
      <DialogActions><Button onClick={() => setOpen(false)} disabled={busy}>Cancel</Button><Button variant="contained" onClick={handoff} disabled={busy || !selected}>Confirm handoff</Button></DialogActions>
    </Dialog>
  </>;
}
