import { useCallback, useEffect, useState } from 'react';
import { Box, Button, DialogActions, MenuItem, TextField, Typography } from '@mui/material';
import { useToast } from '../../context/ToastContext.jsx';
import { AppDialog, PrimaryButton, SecondaryButton, StatusChip } from '../../ui/mui';
import {
  addPartnerAgentConsultancy, createPartnerConsultancy, fetchPartnerConsultancies, removePartnerAgentConsultancy,
  updatePartnerAgentConsultancy, updatePartnerConsultancy,
} from '../../api/partnerAgents.js';
import { EmptyNote, Section, errorText, fmtDate } from './agentUi.jsx';

function AssociateDialog({ agent, consultancies, onClose, onSaved }) {
  const { push } = useToast();
  const linked = new Set((agent.consultancies || []).filter((c) => c.status === 'active').map((c) => c.consultancy?._id));
  const options = consultancies.filter((c) => c.isActive && !linked.has(c._id));
  const [consultancyId, setConsultancyId] = useState(options[0]?._id || '');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try { onSaved(await addPartnerAgentConsultancy(agent._id, { consultancyId, referenceNo, notes })); push('Consultancy associated', 'success'); onClose(); }
    catch (err) { push(errorText(err, 'Could not associate consultancy'), 'danger'); setSaving(false); }
  };
  return (
    <AppDialog open onClose={onClose} size="sm" title="Associate a consultancy"
      footer={<DialogActions><SecondaryButton size="small" onClick={onClose}>Cancel</SecondaryButton><PrimaryButton size="small" loading={saving} disabled={!consultancyId} onClick={save}>Associate</PrimaryButton></DialogActions>}>
      {options.length === 0 ? <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>This agent is already associated with every active consultancy. Add a new consultancy from "Manage consultancy list".</Typography> : (
        <Box sx={{ display: 'grid', gap: 1.75, pt: 1.25 }}>
          <TextField select size="small" label="Consultancy" value={consultancyId} onChange={(e) => setConsultancyId(e.target.value)}>
            {options.map((c) => <MenuItem key={c._id} value={c._id}>{c.name === c.code ? c.name : `${c.name} (${c.code})`}</MenuItem>)}
          </TextField>
          <TextField size="small" label="Agent's reference with this consultancy (optional)" value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} />
          <TextField size="small" multiline minRows={2} label="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Box>
      )}
    </AppDialog>
  );
}

/* The master list: add a consultancy (IDP and PTE exist; others need no code change) or deactivate one. */
function ManageListDialog({ onClose, onChanged }) {
  const { push } = useToast();
  const [items, setItems] = useState([]);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => { try { setItems(await fetchPartnerConsultancies()); } catch (err) { push(errorText(err, 'Could not load consultancies'), 'danger'); } }, [push]);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    setBusy('add');
    try { await createPartnerConsultancy({ name, code: code || undefined }); setName(''); setCode(''); await load(); onChanged(); push('Consultancy added', 'success'); }
    catch (err) { push(errorText(err, 'Could not add consultancy'), 'danger'); }
    finally { setBusy(''); }
  };
  const toggle = async (item) => {
    setBusy(item._id);
    try { await updatePartnerConsultancy(item._id, { isActive: !item.isActive }); await load(); onChanged(); }
    catch (err) { push(errorText(err, 'Could not update consultancy'), 'danger'); }
    finally { setBusy(''); }
  };
  return (
    <AppDialog open onClose={onClose} size="sm" title="Consultancy list" subtitle="Consultancies an agent can be associated with. A deactivated one keeps its existing associations."
      footer={<DialogActions><PrimaryButton size="small" onClick={onClose}>Done</PrimaryButton></DialogActions>}>
      <Box sx={{ display: 'grid', gap: 0.75, mb: 2, pt: 0.5 }}>
        {items.map((c) => (
          <Box key={c._id} sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 1, border: 1, borderColor: 'divider', borderRadius: 1.5, opacity: c.isActive ? 1 : 0.6 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}><Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>{c.name}{c.name !== c.code && <Typography component="span" sx={{ fontSize: 12, color: 'text.secondary' }}> ({c.code})</Typography>}</Typography>
              <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{c.agentCount} active agent{c.agentCount === 1 ? '' : 's'}</Typography></Box>
            <Button size="small" disabled={busy === c._id} onClick={() => toggle(c)}>{c.isActive ? 'Deactivate' : 'Activate'}</Button>
          </Box>
        ))}
      </Box>
      <Typography sx={{ fontSize: 12, fontWeight: 700, color: 'text.secondary', mb: 0.75 }}>Add a consultancy</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: '2fr 1fr auto', gap: 1 }}>
        <TextField size="small" label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <TextField size="small" label="Code (optional)" value={code} onChange={(e) => setCode(e.target.value)} />
        <PrimaryButton size="small" loading={busy === 'add'} disabled={!name.trim()} onClick={add}>Add</PrimaryButton>
      </Box>
    </AppDialog>
  );
}

export default function AgentConsultanciesTab({ agent, onSaved }) {
  const { push } = useToast();
  const [consultancies, setConsultancies] = useState([]);
  const [associating, setAssociating] = useState(false);
  const [managing, setManaging] = useState(false);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => fetchPartnerConsultancies().then(setConsultancies).catch(() => setConsultancies([])), []);
  useEffect(() => { load(); }, [load]);
  const links = (agent.consultancies || []).filter((l) => l.consultancy);

  const act = async (id, fn, message) => {
    setBusy(id);
    try { onSaved(await fn()); push(message, 'success'); }
    catch (err) { push(errorText(err, 'Could not update consultancy'), 'danger'); }
    finally { setBusy(''); }
  };

  return (
    <Section title="Partner consultancies" hint="IDP, PTE and any other consultancy this agent works with. An agent can have several."
      actions={<Box sx={{ display: 'flex', gap: 1 }}><SecondaryButton size="small" onClick={() => setManaging(true)}>Manage consultancy list</SecondaryButton><PrimaryButton size="small" onClick={() => setAssociating(true)}>Associate consultancy</PrimaryButton></Box>}>
      {links.length === 0 ? <EmptyNote>No consultancy associations yet.</EmptyNote> : (
        <Box sx={{ display: 'grid', gap: 1 }}>
          {links.map((link) => (
            <Box key={link._id} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1.2fr auto' }, gap: 1, alignItems: 'center', p: 1.25, border: 1, borderColor: 'divider', borderRadius: 1.5, opacity: link.status === 'active' ? 1 : 0.65 }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>{link.consultancy.name}{link.consultancy.name !== link.consultancy.code && <Typography component="span" sx={{ fontSize: 12, color: 'text.secondary' }}> ({link.consultancy.code})</Typography>}</Typography>
                <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{link.referenceNo ? `Ref ${link.referenceNo}` : 'No reference'}{link.notes ? ` · ${link.notes}` : ''}</Typography>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <StatusChip status={link.status === 'active' ? 'Active' : 'Inactive'} tone={link.status === 'active' ? 'success' : 'neutral'} />
                {!link.consultancy.isActive && <StatusChip status="Consultancy inactive" tone="warning" dot={false} />}
                <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>since {fmtDate(link.associatedAt)}</Typography>
              </Box>
              <Box sx={{ display: 'flex', gap: 0.5, justifyContent: 'flex-end' }}>
                <Button size="small" disabled={busy === link._id} onClick={() => act(link._id, () => updatePartnerAgentConsultancy(agent._id, link._id, { status: link.status === 'active' ? 'inactive' : 'active' }), link.status === 'active' ? 'Association deactivated' : 'Association reactivated')}>{link.status === 'active' ? 'Deactivate' : 'Reactivate'}</Button>
                <Button size="small" color="error" disabled={busy === link._id}
                  onClick={() => { if (window.confirm(`Remove ${link.consultancy.name} from this agent?`)) act(link._id, () => removePartnerAgentConsultancy(agent._id, link._id), 'Association removed'); }}>Remove</Button>
              </Box>
            </Box>
          ))}
        </Box>
      )}
      {associating && <AssociateDialog agent={agent} consultancies={consultancies} onClose={() => setAssociating(false)} onSaved={onSaved} />}
      {managing && <ManageListDialog onClose={() => setManaging(false)} onChanged={load} />}
    </Section>
  );
}
