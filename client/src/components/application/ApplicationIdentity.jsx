import { useRef, useState } from 'react';
import { Alert, Box, Button, DialogActions, MenuItem, TextField, Typography } from '@mui/material';
import AppDialog from '../../ui/mui/AppDialog.jsx';
import PrimaryButton from '../../ui/mui/PrimaryButton.jsx';
import SecondaryButton from '../../ui/mui/SecondaryButton.jsx';
import { deferApplication, recordApplicationIdentity } from '../../api/applications.js';

/* Study-cycle identity of one application: cycle, programme, campus, intake.
   Legacy applications show "Identity not recorded" and can be completed once
   (the server never overwrites or guesses it). A submitted application can be
   deferred into a deferral cycle, which creates a linked successor. */

const DEFERRABLE = ['Submitted', 'Under Review', 'Offer Received'];
const cycleText = (c) => `${c?.label ? `${c.label} · ` : ''}${c?.target?.term || ''} ${c?.target?.year || ''}`.trim();
const messageOf = (error) => error?.response?.data?.message || error?.message || 'Request failed';

export default function ApplicationIdentity({ application, cycles, onChange, disabled = false }) {
  const [mode, setMode] = useState(null); // 'identity' | 'defer'
  const [form, setForm] = useState({ cycleId: '', programme: '', campus: '', term: '', year: '', override: '' });
  const [successorId, setSuccessorId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const receipt = useRef(null);
  if (!cycles || cycles.status === 'disabled') return null;

  const recorded = Boolean(application.cycle);
  const cycle = application.cycle && typeof application.cycle === 'object' ? application.cycle : null;
  const selected = cycles.cycles.find(c => c._id === form.cycleId);
  const mismatch = selected && form.term && form.year &&
    (selected.target.term.trim().toLowerCase() !== form.term.trim().toLowerCase() || Number(selected.target.year) !== Number(form.year));
  const successors = cycles.cycles.filter(c => c.kind === 'deferral' && String(c.predecessor) === String(cycle?._id || application.cycle) && ['Open', 'OnHold'].includes(c.status));

  const open = (next) => {
    setError(''); setMode(next); receipt.current = null;
    if (next === 'identity') setForm({ cycleId: cycles.openCycles[0]?._id || '', programme: '', campus: '', term: cycles.openCycles[0]?.target.term || '', year: String(cycles.openCycles[0]?.target.year || ''), override: '' });
  };
  const send = async (intent, payload, call) => {
    const signature = JSON.stringify(payload);
    if (!receipt.current || receipt.current.signature !== signature) receipt.current = { signature, key: crypto.randomUUID() };
    setBusy(true); setError('');
    try { const result = await call(receipt.current.key); receipt.current = null; setMode(null); await cycles.refetch(); onChange?.(result); }
    catch (err) { setError(messageOf(err)); }
    finally { setBusy(false); }
  };
  const submitIdentity = () => {
    const payload = { cycleId: form.cycleId, programme: form.programme, campus: form.campus, intake: { term: form.term, year: Number(form.year) },
      ...(mismatch ? { intakeOverride: { reason: form.override } } : {}) };
    return send('identity', payload, key => recordApplicationIdentity(application._id, payload, key));
  };
  const submitDefer = () => {
    const payload = { successorCycleId: successorId, reason };
    return send('defer', payload, key => deferApplication(application._id, payload, key));
  };

  return (
    <Box sx={{ py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
      {recorded ? (
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>
          Cycle <strong>{cycle ? cycleText(cycle) : '—'}</strong> · Programme <strong>{application.programme?.name || '—'}</strong> · Campus{' '}
          <strong>{application.campus?.name || '—'}</strong> · Intake <strong>{application.intake ? `${application.intake.term} ${application.intake.year}` : '—'}</strong>
          {application.intakeOverride?.reason ? ` · intake confirmed despite mismatch: ${application.intakeOverride.reason}` : ''}
        </Typography>
      ) : (
        <Alert severity="warning" sx={{ fontSize: 12.5 }}
          action={cycles.canWrite && cycles.openCycles.length > 0 && (
            <Button size="small" color="inherit" disabled={disabled} onClick={() => open('identity')} sx={{ textTransform: 'none' }}>Complete details</Button>)}>
          Identity not recorded: this application has no study cycle, programme, campus or intake yet.
        </Alert>
      )}
      {application.status === 'Deferred' && application.successor && (
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.5 }}>Deferred: continues as a linked application in the successor cycle.</Typography>
      )}
      {application.deferredFrom && (
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.5 }}>Continues an application deferred from an earlier cycle.</Typography>
      )}
      {recorded && DEFERRABLE.includes(application.status) && cycles.canWrite && (
        <Button size="small" color="inherit" disabled={disabled} onClick={() => open('defer')} sx={{ textTransform: 'none', fontSize: 12, mt: 0.5 }}>Defer to a later intake…</Button>
      )}

      <AppDialog open={mode === 'identity'} onClose={() => { if (!busy) setMode(null); }} size="sm" title="Record application details">
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mb: 1.5 }}>Recorded once; it cannot be overwritten afterwards.</Typography>
        {error && <Alert severity="error" sx={{ fontSize: 12.5, mb: 1.5 }}>{error}</Alert>}
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
          <TextField select size="small" label="Study cycle" value={form.cycleId} sx={{ gridColumn: '1 / -1' }}
            onChange={e => { const c = cycles.openCycles.find(x => x._id === e.target.value); setForm({ ...form, cycleId: e.target.value, term: c?.target.term || form.term, year: String(c?.target.year || form.year) }); }}>
            {cycles.openCycles.map(c => <MenuItem key={c._id} value={c._id}>{cycleText(c)}</MenuItem>)}
          </TextField>
          <TextField size="small" label="Programme" value={form.programme} onChange={e => setForm({ ...form, programme: e.target.value })} />
          <TextField size="small" label="Campus" value={form.campus} onChange={e => setForm({ ...form, campus: e.target.value })} />
          <TextField size="small" label="Intake" value={form.term} onChange={e => setForm({ ...form, term: e.target.value })} />
          <TextField size="small" label="Year" type="number" value={form.year} onChange={e => setForm({ ...form, year: e.target.value })} />
          {mismatch && <TextField size="small" label="Why does the intake differ from the cycle?" value={form.override} onChange={e => setForm({ ...form, override: e.target.value })} sx={{ gridColumn: '1 / -1' }} />}
        </Box>
        <DialogActions sx={{ px: 0, pt: 2 }}>
          <SecondaryButton size="small" disabled={busy} onClick={() => setMode(null)}>Cancel</SecondaryButton>
          <PrimaryButton size="small" loading={busy} onClick={submitIdentity}
            disabled={!form.cycleId || form.programme.trim().length < 2 || !form.campus.trim() || !form.term.trim() || !form.year || (mismatch && form.override.trim().length < 5)}>Save details</PrimaryButton>
        </DialogActions>
      </AppDialog>

      <AppDialog open={mode === 'defer'} onClose={() => { if (!busy) setMode(null); }} size="sm" title="Defer application">
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mb: 1.5, lineHeight: 1.6 }}>
          The university moved this application to a later intake. It is marked Deferred and a linked application continues in the successor cycle
          with the same programme and campus.
        </Typography>
        {error && <Alert severity="error" sx={{ fontSize: 12.5, mb: 1.5 }}>{error}</Alert>}
        <TextField select fullWidth size="small" label="Successor cycle" value={successorId} onChange={e => setSuccessorId(e.target.value)}
          helperText={successors.length ? '' : 'Create an open deferral cycle that continues this application’s cycle first.'}>
          {successors.map(c => <MenuItem key={c._id} value={c._id}>{cycleText(c)}</MenuItem>)}
        </TextField>
        <TextField fullWidth size="small" label="Note (optional)" value={reason} onChange={e => setReason(e.target.value)} sx={{ mt: 1.5 }} />
        <DialogActions sx={{ px: 0, pt: 2 }}>
          <SecondaryButton size="small" disabled={busy} onClick={() => setMode(null)}>Cancel</SecondaryButton>
          <PrimaryButton size="small" loading={busy} disabled={!successorId} onClick={submitDefer}>Defer application</PrimaryButton>
        </DialogActions>
      </AppDialog>
    </Box>
  );
}
