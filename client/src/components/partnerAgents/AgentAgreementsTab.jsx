import { useState } from 'react';
import { Box, Button, DialogActions, MenuItem, TextField, Typography } from '@mui/material';
import { useToast } from '../../context/ToastContext.jsx';
import { AppDialog, PrimaryButton, SecondaryButton, StatusChip } from '../../ui/mui';
import { addPartnerAgentAgreement, removePartnerAgentAgreement, updatePartnerAgentAgreement } from '../../api/partnerAgents.js';
import { EmptyNote, Section, errorText, fmtDate, toInputDate } from './agentUi.jsx';

const TYPES = { partnership: 'Partnership', commission: 'Commission', nda: 'NDA', other: 'Other' };
const STATUSES = { draft: 'Draft', active: 'Active', expired: 'Expired', terminated: 'Terminated' };
const TONE = { draft: 'neutral', active: 'success', expired: 'warning', terminated: 'danger' };
const blank = () => ({ title: '', type: 'partnership', referenceNo: '', status: 'draft', signedDate: '', startDate: '', endDate: '', documentUrl: '', notes: '' });
const fromAgreement = (a) => ({ ...blank(), ...a, signedDate: toInputDate(a.signedDate), startDate: toInputDate(a.startDate), endDate: toInputDate(a.endDate) });

function AgreementDialog({ initial, onClose, onSave, saving }) {
  const [a, setA] = useState(initial);
  const set = (key) => (event) => setA((s) => ({ ...s, [key]: event.target.value }));
  const date = (label, key) => <TextField size="small" type="date" label={label} value={a[key]} onChange={set(key)} slotProps={{ inputLabel: { shrink: true } }} />;
  return (
    <AppDialog open onClose={onClose} size="md" title={initial._id ? 'Edit agreement' : 'Add agreement'}
      footer={<DialogActions><SecondaryButton size="small" onClick={onClose}>Cancel</SecondaryButton><PrimaryButton size="small" loading={saving} disabled={!a.title.trim()} onClick={() => onSave(a)}>Save</PrimaryButton></DialogActions>}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.75, pt: 1.25 }}>
        <TextField size="small" label="Title" value={a.title} onChange={set('title')} required sx={{ gridColumn: { md: '1 / -1' } }} />
        <TextField select size="small" label="Type" value={a.type} onChange={set('type')}>{Object.entries(TYPES).map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField>
        <TextField select size="small" label="Status" value={a.status} onChange={set('status')} helperText="An active agreement past its end date shows as expired">{Object.entries(STATUSES).map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}</TextField>
        <TextField size="small" label="Reference number" value={a.referenceNo} onChange={set('referenceNo')} />
        {date('Signed on', 'signedDate')}
        {date('Start date', 'startDate')}
        {date('End date', 'endDate')}
        <TextField size="small" label="Document link (optional)" value={a.documentUrl} onChange={set('documentUrl')} placeholder="https://…" sx={{ gridColumn: { md: '1 / -1' } }} />
        <TextField size="small" multiline minRows={2} label="Notes" value={a.notes} onChange={set('notes')} sx={{ gridColumn: { md: '1 / -1' } }} />
      </Box>
    </AppDialog>
  );
}

export default function AgentAgreementsTab({ agent, onSaved }) {
  const { push } = useToast();
  const [dialog, setDialog] = useState(null);
  const [saving, setSaving] = useState(false);
  const agreements = agent.agreements || [];

  const save = async (a) => {
    setSaving(true);
    const payload = { ...a };
    for (const key of ['signedDate', 'startDate', 'endDate']) if (!payload[key]) payload[key] = null;
    try {
      onSaved(a._id ? await updatePartnerAgentAgreement(agent._id, a._id, payload) : await addPartnerAgentAgreement(agent._id, payload));
      push(a._id ? 'Agreement updated' : 'Agreement added', 'success'); setDialog(null);
    } catch (err) { push(errorText(err, 'Could not save agreement'), 'danger'); }
    finally { setSaving(false); }
  };
  const remove = async (a) => {
    if (!window.confirm(`Remove agreement "${a.title}"?`)) return;
    try { onSaved(await removePartnerAgentAgreement(agent._id, a._id)); push('Agreement removed', 'success'); }
    catch (err) { push(errorText(err, 'Could not remove agreement'), 'danger'); }
  };

  return (
    <Section title="Agreements" hint="Contracts and terms with this agent. Dates and status are kept for reference; a link can point to the signed document."
      actions={<PrimaryButton size="small" onClick={() => setDialog(blank())}>Add agreement</PrimaryButton>}>
      {agreements.length === 0 ? <EmptyNote>No agreements recorded.</EmptyNote> : (
        <Box sx={{ display: 'grid', gap: 1 }}>
          {agreements.map((a) => (
            <Box key={a._id} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1.2fr auto' }, gap: 1, alignItems: 'center', p: 1.25, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>{a.title}</Typography>
                <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{TYPES[a.type]}{a.referenceNo ? ` · ${a.referenceNo}` : ''}{a.notes ? ` · ${a.notes}` : ''}</Typography>
              </Box>
              <Box>
                <StatusChip status={STATUSES[a.effectiveStatus] || a.effectiveStatus} tone={TONE[a.effectiveStatus] || 'neutral'} />
                <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 0.5 }}>{a.startDate || a.endDate ? `${fmtDate(a.startDate)} – ${a.endDate ? fmtDate(a.endDate) : 'open'}` : 'No dates'}{a.signedDate ? ` · signed ${fmtDate(a.signedDate)}` : ''}</Typography>
              </Box>
              <Box sx={{ display: 'flex', gap: 0.5, justifyContent: 'flex-end' }}>
                {a.documentUrl && <Button size="small" component="a" href={a.documentUrl} target="_blank" rel="noopener noreferrer">Open</Button>}
                <Button size="small" onClick={() => setDialog(fromAgreement(a))}>Edit</Button>
                <Button size="small" color="error" onClick={() => remove(a)}>Remove</Button>
              </Box>
            </Box>
          ))}
        </Box>
      )}
      {dialog && <AgreementDialog initial={dialog} saving={saving} onClose={() => setDialog(null)} onSave={save} />}
    </Section>
  );
}
