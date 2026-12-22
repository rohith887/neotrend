import { useEffect, useState } from 'react';
import { Box, TextField } from '@mui/material';
import { useToast } from '../../context/ToastContext.jsx';
import { PrimaryButton, SecondaryButton } from '../../ui/mui';
import { updatePartnerAgent } from '../../api/partnerAgents.js';
import { Section, errorText, toInputDate } from './agentUi.jsx';

const build = (agent) => ({
  name: agent.name || '', companyName: agent.companyName || '', email: agent.email || '', phone: agent.phone || '',
  alternatePhone: agent.alternatePhone || '', notes: agent.notes || '', onboardedAt: toInputDate(agent.onboardedAt),
  address: { line1: '', line2: '', city: '', state: '', country: '', postalCode: '', ...(agent.address || {}) },
});

export default function AgentPersonalTab({ agent, onSaved }) {
  const { push } = useToast();
  const [form, setForm] = useState(() => build(agent));
  const [saving, setSaving] = useState(false);
  useEffect(() => { setForm(build(agent)); }, [agent]);

  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const setAddress = (key) => (event) => setForm((f) => ({ ...f, address: { ...f.address, [key]: event.target.value } }));
  const dirty = JSON.stringify(form) !== JSON.stringify(build(agent));
  const valid = form.name.trim() && /^\S+@\S+\.\S+$/.test(form.email.trim());

  const save = async () => {
    setSaving(true);
    try { onSaved(await updatePartnerAgent(agent._id, form)); push('Agent details saved', 'success'); }
    catch (err) { push(errorText(err, 'Could not save agent'), 'danger'); }
    finally { setSaving(false); }
  };

  const field = (label, key, extra = {}) => <TextField size="small" fullWidth label={label} value={form[key]} onChange={set(key)} {...extra} />;
  return (
    <Box>
      <Section title="Personal & contact details">
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.75 }}>
          {field('Full name', 'name', { required: true })}
          {field('Company / agency', 'companyName')}
          {field('Email', 'email', { required: true, type: 'email', error: !!form.email && !/^\S+@\S+\.\S+$/.test(form.email.trim()), helperText: 'Changing the email does not change the login ID' })}
          {field('Onboarding date', 'onboardedAt', { type: 'date', slotProps: { inputLabel: { shrink: true } } })}
          {field('Phone', 'phone')}
          {field('Alternate phone', 'alternatePhone')}
        </Box>
      </Section>
      <Section title="Address">
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.75 }}>
          <TextField size="small" fullWidth label="Address line 1" value={form.address.line1} onChange={setAddress('line1')} />
          <TextField size="small" fullWidth label="Address line 2" value={form.address.line2} onChange={setAddress('line2')} />
          <TextField size="small" fullWidth label="City" value={form.address.city} onChange={setAddress('city')} />
          <TextField size="small" fullWidth label="State / region" value={form.address.state} onChange={setAddress('state')} />
          <TextField size="small" fullWidth label="Country" value={form.address.country} onChange={setAddress('country')} />
          <TextField size="small" fullWidth label="Postal code" value={form.address.postalCode} onChange={setAddress('postalCode')} />
        </Box>
      </Section>
      <Section title="Internal notes" hint="Visible to supervisors only.">
        <TextField size="small" fullWidth multiline minRows={3} value={form.notes} onChange={set('notes')} slotProps={{ htmlInput: { maxLength: 2000 } }} />
      </Section>
      <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
        <SecondaryButton size="small" disabled={!dirty || saving} onClick={() => setForm(build(agent))}>Reset</SecondaryButton>
        <PrimaryButton size="small" loading={saving} disabled={!dirty || !valid} onClick={save}>Save changes</PrimaryButton>
      </Box>
    </Box>
  );
}
