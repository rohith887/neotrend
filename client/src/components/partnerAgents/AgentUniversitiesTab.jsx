import { useEffect, useState } from 'react';
import { Autocomplete, Box, Button, Checkbox, DialogActions, FormControlLabel, TextField, Typography } from '@mui/material';
import { useToast } from '../../context/ToastContext.jsx';
import { AppDialog, PrimaryButton, SecondaryButton, StatusChip } from '../../ui/mui';
import { fetchUniversities } from '../../api/universities';
import { addPartnerAgentUniversity, removePartnerAgentUniversity, updatePartnerAgentUniversity } from '../../api/partnerAgents.js';
import { EmptyNote, Section, errorText, fmtDate } from './agentUi.jsx';

const place = (u) => [u.city, typeof u.country === 'object' ? u.country?.name : u.country].filter(Boolean).join(', ');

function AddDialog({ agent, onClose, onSaved }) {
  const { push } = useToast();
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState([]);
  const [picked, setPicked] = useState(null);
  const [notes, setNotes] = useState('');
  const [isDirect, setIsDirect] = useState(false);
  const [saving, setSaving] = useState(false);
  const linked = new Set((agent.universities || []).filter((u) => u.status === 'active').map((u) => u.university?._id));

  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      try { const data = await fetchUniversities({ search: query, limit: 20, isActive: true }); if (live) setOptions((data.universities || []).filter((u) => !linked.has(u._id))); }
      catch { if (live) setOptions([]); }
    }, 250);
    return () => { live = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const save = async () => {
    setSaving(true);
    try { onSaved(await addPartnerAgentUniversity(agent._id, { universityId: picked._id, notes, isDirect })); push(`${picked.institutionName} associated`, 'success'); onClose(); }
    catch (err) { push(errorText(err, 'Could not associate university'), 'danger'); setSaving(false); }
  };
  return (
    <AppDialog open onClose={onClose} size="sm" title="Associate a university"
      footer={<DialogActions><SecondaryButton size="small" onClick={onClose}>Cancel</SecondaryButton><PrimaryButton size="small" loading={saving} disabled={!picked} onClick={save}>Associate</PrimaryButton></DialogActions>}>
      <Box sx={{ display: 'grid', gap: 1.75, pt: 1.25 }}>
        <Autocomplete size="small" options={options} value={picked} onChange={(_, v) => setPicked(v)} onInputChange={(_, v) => setQuery(v)} filterOptions={(x) => x}
          getOptionLabel={(u) => u.institutionName || ''} isOptionEqualToValue={(a, b) => a._id === b._id}
          renderOption={(props, u) => <li {...props} key={u._id}><Box><Typography sx={{ fontSize: 13.5 }}>{u.institutionName}</Typography><Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>{place(u) || '—'}</Typography></Box></li>}
          renderInput={(params) => <TextField {...params} label="Search active universities" />} noOptionsText="No matching university" />
        <FormControlLabel control={<Checkbox size="small" checked={isDirect} onChange={(e) => setIsDirect(e.target.checked)} />} label="Direct university (the agent has a direct tie-up)" />
        <TextField size="small" label="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} multiline minRows={2} slotProps={{ htmlInput: { maxLength: 500 } }} />
      </Box>
    </AppDialog>
  );
}

export default function AgentUniversitiesTab({ agent, onSaved }) {
  const { push } = useToast();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState('');
  const links = (agent.universities || []).filter((l) => l.university);

  const act = async (id, fn, message) => {
    setBusy(id);
    try { onSaved(await fn()); push(message, 'success'); }
    catch (err) { push(errorText(err, 'Could not update university'), 'danger'); }
    finally { setBusy(''); }
  };

  return (
    <Section title="Partner universities" hint="Universities this agent can send students to. They come from the existing university list."
      actions={<PrimaryButton size="small" onClick={() => setAdding(true)}>Associate university</PrimaryButton>}>
      {links.length === 0 ? <EmptyNote>No universities associated yet.</EmptyNote> : (
        <Box sx={{ display: 'grid', gap: 1 }}>
          {links.map((link) => (
            <Box key={link._id} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1fr auto' }, gap: 1, alignItems: 'center', p: 1.25, border: 1, borderColor: 'divider', borderRadius: 1.5, opacity: link.status === 'active' ? 1 : 0.65 }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>{link.university.institutionName}</Typography>
                <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{place(link.university) || '—'}{link.notes ? ` · ${link.notes}` : ''}</Typography>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <StatusChip status={link.status === 'active' ? 'Active' : 'Inactive'} tone={link.status === 'active' ? 'success' : 'neutral'} />
                {link.isDirect && <StatusChip status="Direct" tone="info" dot={false} />}
                <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>since {fmtDate(link.associatedAt)}</Typography>
              </Box>
              <Box sx={{ display: 'flex', gap: 0.5, justifyContent: 'flex-end' }}>
                <Button size="small" disabled={busy === link._id}
                  onClick={() => act(link._id, () => updatePartnerAgentUniversity(agent._id, link._id, { isDirect: !link.isDirect }), link.isDirect ? 'Marked as not direct' : 'Marked as direct')}>
                  {link.isDirect ? 'Not direct' : 'Mark direct'}
                </Button>
                <Button size="small" disabled={busy === link._id}
                  onClick={() => act(link._id, () => updatePartnerAgentUniversity(agent._id, link._id, { status: link.status === 'active' ? 'inactive' : 'active' }), link.status === 'active' ? 'University deactivated' : 'University reactivated')}>
                  {link.status === 'active' ? 'Deactivate' : 'Reactivate'}
                </Button>
                <Button size="small" color="error" disabled={busy === link._id}
                  onClick={() => { if (window.confirm(`Remove ${link.university.institutionName} from this agent?`)) act(link._id, () => removePartnerAgentUniversity(agent._id, link._id), 'University removed'); }}>Remove</Button>
              </Box>
            </Box>
          ))}
        </Box>
      )}
      {adding && <AddDialog agent={agent} onClose={() => setAdding(false)} onSaved={onSaved} />}
    </Section>
  );
}
