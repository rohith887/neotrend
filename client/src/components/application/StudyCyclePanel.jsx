import { useState } from 'react';
import { Alert, Box, Button, DialogActions, MenuItem, TextField, Typography } from '@mui/material';
import AppDialog from '../../ui/mui/AppDialog.jsx';
import PrimaryButton from '../../ui/mui/PrimaryButton.jsx';
import SecondaryButton from '../../ui/mui/SecondaryButton.jsx';

/* ==========================================================================
   STUDY CYCLES — one admission journey per target intake.
   A cycle has no owner of its own: whoever owns the student owns every cycle.
   The first cycle also turns a temporary queue claim into a durable
   assignment, so the panel says so before the counselor confirms.
   ========================================================================== */

const KINDS = [
  ['initial', 'Initial application'],
  ['reapplication', 'Reapplication'],
  ['returning', 'Returning student'],
  ['deferral', 'Deferral (continues another cycle)'],
];
const STATUS_COLOR = { Open: 'success.main', OnHold: 'warning.main', Completed: 'info.main', Closed: 'text.disabled', Deferred: 'text.secondary' };
const fmt = (c) => `${c.target?.term || ''} ${c.target?.year || ''}`.trim();
const label = (c) => (c.label ? `${c.label} · ${fmt(c)}` : fmt(c));
const messageOf = (error) => error?.response?.data?.message || error?.message || 'Request failed';

export default function StudyCyclePanel({ lead, cycles, onLeadUpdated, readOnly = false }) {
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ term: 'Fall', year: String(new Date().getFullYear() + 1), kind: 'initial', predecessor: '', label: '' });
  const [reasonFor, setReasonFor] = useState(null); // { cycle, action }
  const [reason, setReason] = useState('');
  const [deferFor, setDeferFor] = useState(null);
  const [successorId, setSuccessorId] = useState('');
  const [notesOpen, setNotesOpen] = useState({}); // cycleId -> notes section expanded
  const [noteDraft, setNoteDraft] = useState({}); // cycleId -> unsent note text
  const [editFor, setEditFor] = useState(null);
  const [editForm, setEditForm] = useState({ label: '', term: '', year: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (cycles.status === 'disabled' || (cycles.status === 'loading' && !cycles.cycles.length)) return null;
  const canWrite = cycles.canWrite && !readOnly;
  const leased = Boolean(cycles.ownership?.leased);

  const run = async (fn) => {
    setBusy(true); setError('');
    try { const result = await fn(); if (result?.lead) onLeadUpdated?.(result.lead); return result; }
    catch (err) { setError(messageOf(err)); return null; }
    finally { setBusy(false); }
  };
  const submitCreate = async () => {
    const body = { target: { term: form.term, year: Number(form.year) }, kind: form.kind, label: form.label,
      ...(form.predecessor ? { predecessor: form.predecessor } : {}) };
    if (await run(() => cycles.create(body))) setCreateOpen(false);
  };
  const act = (cycle, action, body) => run(() => cycles.act(cycle._id, action, body));
  const draftOf = (cycle) => noteDraft[cycle._id] || '';
  const submitNote = async (cycle) => {
    const text = draftOf(cycle).trim();
    if (!text) return;
    if (await run(() => cycles.addNote(cycle._id, text))) setNoteDraft(previous => ({ ...previous, [cycle._id]: '' }));
  };
  // The target intake is editable only while the cycle is Open/OnHold with no applications (server rule);
  // the label is always editable. Only the fields that changed are sent.
  const targetEditable = (cycle) => ['Open', 'OnHold'].includes(cycle.status) && !(cycle.applications?.total > 0);
  const openEdit = (cycle) => {
    setError('');
    setEditFor(cycle);
    setEditForm({ label: cycle.label || '', term: cycle.target?.term || '', year: String(cycle.target?.year || '') });
  };
  const editBody = () => {
    if (!editFor) return {};
    const body = {};
    if (editForm.label.trim() !== (editFor.label || '')) body.label = editForm.label;
    if (targetEditable(editFor) && (editForm.term.trim() !== editFor.target?.term || Number(editForm.year) !== Number(editFor.target?.year))) {
      body.target = { term: editForm.term, year: Number(editForm.year) };
    }
    return body;
  };
  const submitEdit = async () => {
    const body = editBody();
    if (!Object.keys(body).length) { setEditFor(null); return; }
    if (await run(() => cycles.update(editFor._id, body))) setEditFor(null);
  };
  const predecessors = cycles.cycles.filter(c => form.kind === 'deferral' ? ['Open', 'OnHold'].includes(c.status) : true);
  const successors = deferFor ? cycles.cycles.filter(c => c.kind === 'deferral' && String(c.predecessor) === String(deferFor._id) && ['Open', 'OnHold'].includes(c.status)) : [];

  return (
    <Box sx={{ mb: 2 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 1 }}>
        <Typography sx={{ fontSize: 14, fontWeight: 700 }}>Study cycles</Typography>
        <SecondaryButton size="small" disabled={!canWrite || busy} onClick={() => { setError(''); setCreateOpen(true); }}>New study cycle</SecondaryButton>
      </Box>
      {!cycles.cycles.length && (
        <Alert severity="info" sx={{ fontSize: 12.5, mb: 1 }}>
          Create a study cycle for this student&apos;s target intake before adding applications.
          {!cycles.canWrite && ' Only the student’s Counselor owner, or a Supervisor once a Counselor has been assigned, can create one.'}
        </Alert>
      )}
      {cycles.error && <Alert severity="warning" sx={{ fontSize: 12.5, mb: 1 }}>{cycles.error}</Alert>}
      {error && <Alert severity="error" sx={{ fontSize: 12.5, mb: 1 }} onClose={() => setError('')}>{error}</Alert>}
      {cycles.cycles.map((cycle) => (
        <Box key={cycle._id} sx={{ borderTop: 1, borderColor: 'divider' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', py: 0.9 }}>
          <Typography sx={{ fontSize: 13, fontWeight: 600, minWidth: 150 }}>{label(cycle)}</Typography>
          <Typography sx={{ fontSize: 12, fontWeight: 700, color: STATUS_COLOR[cycle.status] || 'text.secondary' }}>{cycle.status}</Typography>
          <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
            {cycle.applications?.active || 0} active / {cycle.applications?.total || 0} applications
            {cycle.propagation?.status === 'pending' ? ' · saving…' : ''}
          </Typography>
          {cycle.status === 'Deferred' && cycle.successorCycle && (
            <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
              → continues in {label(cycles.cycles.find(c => String(c._id) === String(cycle.successorCycle)) || { target: {} })}
            </Typography>
          )}
          {cycle.kind === 'deferral' && cycle.predecessor && (
            <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
              ← deferred from {label(cycles.cycles.find(c => String(c._id) === String(cycle.predecessor)) || { target: {} })}
            </Typography>
          )}
          <Box sx={{ ml: 'auto', display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
            <Button size="small" color="inherit" aria-expanded={Boolean(notesOpen[cycle._id])} onClick={() => setNotesOpen(previous => ({ ...previous, [cycle._id]: !previous[cycle._id] }))} sx={{ textTransform: 'none', fontSize: 12 }}>
              Notes{cycle.notes?.length ? ` (${cycle.notes.length})` : ''}
            </Button>
            <Button size="small" color="inherit" disabled={!canWrite || busy} onClick={() => openEdit(cycle)} sx={{ textTransform: 'none', fontSize: 12 }}>Edit…</Button>
            {cycle.status === 'Open' &&<Button size="small" color="inherit" disabled={!canWrite || busy} onClick={() => act(cycle, 'hold')} sx={{ textTransform: 'none', fontSize: 12 }}>Hold</Button>}
            {cycle.status === 'OnHold' && <Button size="small" color="inherit" disabled={!canWrite || busy} onClick={() => act(cycle, 'resume')} sx={{ textTransform: 'none', fontSize: 12 }}>Resume</Button>}
            {cycle.status === 'Open' && <Button size="small" color="inherit" disabled={!canWrite || busy} onClick={() => act(cycle, 'complete')} sx={{ textTransform: 'none', fontSize: 12 }}>Complete</Button>}
            {['Open', 'OnHold'].includes(cycle.status) && <Button size="small" color="inherit" disabled={!canWrite || busy} onClick={() => { setReasonFor({ cycle, action: 'close' }); setReason(''); setError(''); }} sx={{ textTransform: 'none', fontSize: 12 }}>Close…</Button>}
            {['Open', 'OnHold'].includes(cycle.status) && <Button size="small" color="inherit" disabled={!canWrite || busy} onClick={() => { setDeferFor(cycle); setSuccessorId(''); setError(''); }} sx={{ textTransform: 'none', fontSize: 12 }}>Defer…</Button>}
            {['Completed', 'Closed'].includes(cycle.status) && <Button size="small" color="inherit" disabled={!canWrite || busy} onClick={() => act(cycle, 'reopen')} sx={{ textTransform: 'none', fontSize: 12 }}>Reopen (Supervisor)</Button>}
          </Box>
        </Box>
        {notesOpen[cycle._id] && (
          <Box sx={{ pb: 1.25, pl: 1 }}>
            {!cycle.notes?.length && <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mb: 1 }}>No notes yet. Notes are append-only and cannot be edited or deleted.</Typography>}
            {(cycle.notes || []).map((note) => (
              <Box key={note._id} sx={{ mb: 0.75 }}>
                <Typography sx={{ fontSize: 12.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{note.text}</Typography>
                <Typography sx={{ fontSize: 11.5, color: 'text.disabled' }}>{note.createdAt ? new Date(note.createdAt).toLocaleString() : ''}</Typography>
              </Box>
            ))}
            {canWrite && (
              <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', mt: 1 }}>
                <TextField size="small" fullWidth multiline maxRows={4} placeholder="Add a note to this cycle" value={draftOf(cycle)} disabled={busy}
                  onChange={e => setNoteDraft(previous => ({ ...previous, [cycle._id]: e.target.value }))} inputProps={{ maxLength: 1000, 'aria-label': 'Cycle note' }} />
                <SecondaryButton size="small" disabled={busy || !draftOf(cycle).trim()} onClick={() => submitNote(cycle)}>Add note</SecondaryButton>
              </Box>
            )}
          </Box>
        )}
        </Box>
      ))}

      <AppDialog open={Boolean(editFor)} onClose={() => { if (!busy) setEditFor(null); }} size="sm" title="Edit study cycle">
        {error && <Alert severity="error" sx={{ fontSize: 12.5, mb: 1.5 }}>{error}</Alert>}
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
          <TextField size="small" label="Label (optional)" value={editForm.label} onChange={e => setEditForm({ ...editForm, label: e.target.value })} inputProps={{ maxLength: 80 }} sx={{ gridColumn: '1 / -1' }} />
          <TextField size="small" label="Target intake" value={editForm.term} disabled={!editFor || !targetEditable(editFor)} onChange={e => setEditForm({ ...editForm, term: e.target.value })} />
          <TextField size="small" label="Year" type="number" value={editForm.year} disabled={!editFor || !targetEditable(editFor)} onChange={e => setEditForm({ ...editForm, year: e.target.value })} />
        </Box>
        {editFor && !targetEditable(editFor) && (
          <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 1.25 }}>
            The target intake can only change while a cycle is Open or On hold and has no applications.
          </Typography>
        )}
        <DialogActions sx={{ px: 0, pt: 2 }}>
          <SecondaryButton size="small" disabled={busy} onClick={() => setEditFor(null)}>Cancel</SecondaryButton>
          <PrimaryButton size="small" loading={busy} onClick={submitEdit}
            disabled={!editFor || (targetEditable(editFor) && (!editForm.term.trim() || !editForm.year)) || !Object.keys(editBody()).length}>Save changes</PrimaryButton>
        </DialogActions>
      </AppDialog>

      <AppDialog open={createOpen} onClose={() => { if (!busy) setCreateOpen(false); }} size="sm" title="New study cycle">
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mb: 1.5, lineHeight: 1.6 }}>
          A cycle is one admission journey for {lead?.studentName || 'this student'} and has no owner of its own: it follows the student&apos;s owner.
          {leased && ' Creating the first cycle makes you the student’s permanent owner. A temporary queue claim can no longer expire or be taken by another Counselor; only a handover or Supervisor reassignment changes it.'}
        </Typography>
        {error && <Alert severity="error" sx={{ fontSize: 12.5, mb: 1.5 }}>{error}</Alert>}
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
          <TextField size="small" label="Target intake" value={form.term} onChange={e => setForm({ ...form, term: e.target.value })} helperText="e.g. Fall, Spring, January" />
          <TextField size="small" label="Year" type="number" value={form.year} onChange={e => setForm({ ...form, year: e.target.value })} />
          <TextField select size="small" label="Kind" value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value, predecessor: '' })} sx={{ gridColumn: '1 / -1' }}>
            {KINDS.map(([value, text]) => <MenuItem key={value} value={value}>{text}</MenuItem>)}
          </TextField>
          {form.kind !== 'initial' && (
            <TextField select size="small" label={form.kind === 'deferral' ? 'Continues cycle' : 'Previous cycle (optional)'} value={form.predecessor}
              onChange={e => setForm({ ...form, predecessor: e.target.value })} sx={{ gridColumn: '1 / -1' }}>
              {form.kind !== 'deferral' && <MenuItem value="">None</MenuItem>}
              {predecessors.map(c => <MenuItem key={c._id} value={c._id}>{label(c)} ({c.status})</MenuItem>)}
            </TextField>
          )}
          <TextField size="small" label="Label (optional)" value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} inputProps={{ maxLength: 80 }} sx={{ gridColumn: '1 / -1' }} />
        </Box>
        <DialogActions sx={{ px: 0, pt: 2 }}>
          <SecondaryButton size="small" disabled={busy} onClick={() => setCreateOpen(false)}>Cancel</SecondaryButton>
          <PrimaryButton size="small" loading={busy} disabled={!form.term.trim() || !form.year || (form.kind === 'deferral' && !form.predecessor)} onClick={submitCreate}>Create cycle</PrimaryButton>
        </DialogActions>
      </AppDialog>

      <AppDialog open={Boolean(reasonFor)} onClose={() => { if (!busy) setReasonFor(null); }} size="sm" title="Close study cycle">
        {error && <Alert severity="error" sx={{ fontSize: 12.5, mb: 1.5 }}>{error}</Alert>}
        <TextField autoFocus fullWidth size="small" label="Reason" value={reason} onChange={e => setReason(e.target.value)} />
        <DialogActions sx={{ px: 0, pt: 2 }}>
          <SecondaryButton size="small" disabled={busy} onClick={() => setReasonFor(null)}>Cancel</SecondaryButton>
          <PrimaryButton size="small" loading={busy} disabled={reason.trim().length < 3}
            onClick={async () => { if (await act(reasonFor.cycle, 'close', { reason })) setReasonFor(null); }}>Close cycle</PrimaryButton>
        </DialogActions>
      </AppDialog>

      <AppDialog open={Boolean(deferFor)} onClose={() => { if (!busy) setDeferFor(null); }} size="sm" title="Defer study cycle">
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mb: 1.5, lineHeight: 1.6 }}>
          Defer or withdraw every active application in this cycle first. Then choose the deferral cycle it continues into
          (create it with kind &ldquo;Deferral&rdquo; if it does not exist yet).
        </Typography>
        {error && <Alert severity="error" sx={{ fontSize: 12.5, mb: 1.5 }}>{error}</Alert>}
        <TextField select fullWidth size="small" label="Successor cycle" value={successorId} onChange={e => setSuccessorId(e.target.value)}
          helperText={successors.length ? '' : 'No open deferral cycle continues this cycle yet.'}>
          {successors.map(c => <MenuItem key={c._id} value={c._id}>{label(c)}</MenuItem>)}
        </TextField>
        <DialogActions sx={{ px: 0, pt: 2 }}>
          <SecondaryButton size="small" disabled={busy} onClick={() => setDeferFor(null)}>Cancel</SecondaryButton>
          <PrimaryButton size="small" loading={busy} disabled={!successorId}
            onClick={async () => { if (await act(deferFor, 'defer', { successorCycleId: successorId })) setDeferFor(null); }}>Defer cycle</PrimaryButton>
        </DialogActions>
      </AppDialog>
    </Box>
  );
}
