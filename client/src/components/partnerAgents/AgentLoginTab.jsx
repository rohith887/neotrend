import { useEffect, useState } from 'react';
import { Alert, Box, TextField } from '@mui/material';
import { useToast } from '../../context/ToastContext.jsx';
import { PrimaryButton, SecondaryButton } from '../../ui/mui';
import { updatePartnerAgentLoginRecord } from '../../api/partnerAgents.js';
import { Section, errorText } from './agentUi.jsx';

/* Username and login ID are kept for administrative reference only. Partner agents do not sign in to TASA,
   so there is no password, no access switch and no invitation anywhere on this screen. */
export default function AgentLoginTab({ agent, onSaved }) {
  const { push } = useToast();
  const record = agent.loginRecord || {};
  const [loginId, setLoginId] = useState(record.loginId || '');
  const [username, setUsername] = useState(record.username || '');
  const [saving, setSaving] = useState(false);
  useEffect(() => { setLoginId(record.loginId || ''); setUsername(record.username || ''); }, [record.loginId, record.username]);
  const dirty = loginId !== (record.loginId || '') || username !== (record.username || '');

  const save = async () => {
    const payload = {};
    if (loginId !== (record.loginId || '')) payload.loginId = loginId;
    if (username !== (record.username || '')) payload.username = username;
    setSaving(true);
    try { onSaved(await updatePartnerAgentLoginRecord(agent._id, payload)); push('Login details saved', 'success'); }
    catch (err) { push(errorText(err, 'Could not save login details'), 'danger'); }
    finally { setSaving(false); }
  };

  return (
    <Box>
      <Alert severity="info" sx={{ mb: 1.5 }}>
        These are reference records only. Partner agents do not have access to TASA: nothing here creates a login, and no password or credential is stored.
      </Alert>
      <Section title="Login details (reference)" hint="The username and login ID this agent uses elsewhere, kept for the team's records.">
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.75, mb: 1.5 }}>
          <TextField size="small" fullWidth label="Login ID" value={loginId} onChange={(e) => setLoginId(e.target.value)} helperText="Unique across all agents" />
          <TextField size="small" fullWidth label="Username" value={username} onChange={(e) => setUsername(e.target.value)} />
        </Box>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <PrimaryButton size="small" loading={saving} disabled={!dirty} onClick={save}>Save login details</PrimaryButton>
          <SecondaryButton size="small" disabled={!dirty || saving} onClick={() => { setLoginId(record.loginId || ''); setUsername(record.username || ''); }}>Reset</SecondaryButton>
        </Box>
      </Section>
    </Box>
  );
}
