import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, CircularProgress, Tab, Tabs, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useToast } from '../../context/ToastContext.jsx';
import { SecondaryButton } from '../../ui/mui';
import { fetchPartnerAgent, setPartnerAgentStatus } from '../../api/partnerAgents.js';
import { AgentStatusChip, errorText } from './agentUi.jsx';
import AgentOverviewTab from './AgentOverviewTab.jsx';
import AgentPersonalTab from './AgentPersonalTab.jsx';
import AgentLoginTab from './AgentLoginTab.jsx';
import AgentConsultanciesTab from './AgentConsultanciesTab.jsx';
import AgentCommissionTab from './AgentCommissionTab.jsx';
import AgentUniversitiesTab from './AgentUniversitiesTab.jsx';
import AgentAgreementsTab from './AgentAgreementsTab.jsx';
import AgentDocumentsTab from './AgentDocumentsTab.jsx';

export const PROFILE_TABS = [
  ['overview', 'Overview'], ['personal', 'Personal & Contact'], ['login', 'Login Details'],
  ['commission', 'Commission'], ['universities', 'Partner Universities'], ['consultancies', 'Consultancies'], ['documents', 'Documents'], ['agreements', 'Agreements'],
];

export default function AgentProfile({ agentId, initialTab = 'overview', onBack, onChanged }) {
  const { push } = useToast();
  const [agent, setAgent] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(PROFILE_TABS.some(([id]) => id === initialTab) ? initialTab : 'overview');
  const [statusBusy, setStatusBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setAgent(null); setError('');
    fetchPartnerAgent(agentId).then((data) => { if (live) setAgent(data); }).catch((err) => { if (live) setError(errorText(err, 'Could not load agent')); });
    return () => { live = false; };
  }, [agentId]);

  // Every mutation returns the full agent: keep it, and let the list refresh its summary row.
  const saved = useCallback((next) => { setAgent(next); onChanged?.(); }, [onChanged]);

  const toggleStatus = async () => {
    const next = agent.status === 'active' ? 'inactive' : 'active';
    if (next === 'inactive' && !window.confirm('Mark this agent record as inactive? This is an administrative status only.')) return;
    setStatusBusy(true);
    try { saved(await setPartnerAgentStatus(agent._id, next)); push(next === 'active' ? 'Agent activated' : 'Agent deactivated', 'success'); }
    catch (err) { push(errorText(err, 'Could not change status'), 'danger'); }
    finally { setStatusBusy(false); }
  };

  const body = {
    overview: AgentOverviewTab, personal: AgentPersonalTab, login: AgentLoginTab,
    commission: AgentCommissionTab, universities: AgentUniversitiesTab, consultancies: AgentConsultanciesTab, documents: AgentDocumentsTab, agreements: AgentAgreementsTab,
  }[tab];
  const Body = body;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <Box sx={{ flexShrink: 0, mb: 1.5 }}>
        <SecondaryButton size="small" startIcon={<ArrowBackIcon sx={{ fontSize: 15 }} />} onClick={onBack}>Back to agents</SecondaryButton>
      </Box>
      {error && <Alert severity="error">{error}</Alert>}
      {!agent && !error && <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress size={24} /></Box>}
      {agent && (
        <>
          <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: 1 }}>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography sx={{ fontSize: 20, fontWeight: 700, lineHeight: 1.25 }}>{agent.name}</Typography>
              <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>{agent.agentCode}{agent.companyName ? ` · ${agent.companyName}` : ''}</Typography>
            </Box>
            <AgentStatusChip status={agent.status} />
            <SecondaryButton size="small" disabled={statusBusy} onClick={toggleStatus}>{agent.status === 'active' ? 'Mark inactive' : 'Mark active'}</SecondaryButton>
          </Box>
          <Tabs value={tab} onChange={(_, value) => setTab(value)} variant="scrollable" scrollButtons="auto" aria-label="Agent profile sections" sx={{ flexShrink: 0, borderBottom: 1, borderColor: 'divider', mb: 1.5 }}>
            {PROFILE_TABS.map(([id, label]) => <Tab key={id} value={id} label={label} sx={{ textTransform: 'none', fontWeight: 600 }} />)}
          </Tabs>
          <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', pr: 0.5 }}>
            <Body agent={agent} onSaved={saved} />
          </Box>
        </>
      )}
    </Box>
  );
}
