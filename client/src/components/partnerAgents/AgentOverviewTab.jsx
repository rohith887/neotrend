import { Box, Typography } from '@mui/material';
import { AgentStatusChip, Field, Section, dash, fmtDate } from './agentUi.jsx';

const ACTION_LABEL = {
  created: 'Created', 'profile-updated': 'Profile updated', activated: 'Activated', deactivated: 'Deactivated',
  'login-record-updated': 'Login details updated', 'commission-updated': 'Commission updated',
  'consultancy-added': 'Consultancy added', 'consultancy-updated': 'Consultancy updated', 'consultancy-removed': 'Consultancy removed',
  'university-added': 'University added', 'university-updated': 'University updated', 'university-removed': 'University removed',
  'document-added': 'Document added', 'document-updated': 'Document updated', 'document-removed': 'Document removed', imported: 'Bulk import',
  'agreement-added': 'Agreement added', 'agreement-updated': 'Agreement updated', 'agreement-removed': 'Agreement removed',
};

export default function AgentOverviewTab({ agent }) {
  const activeUniversities = (agent.universities || []).filter((u) => u.status === 'active');
  const activeAgreements = (agent.agreements || []).filter((a) => a.effectiveStatus === 'active');
  return (
    <Box>
      <Section title="Summary">
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 2 }}>
          <Field label="Agent ID">{agent.agentCode}</Field>
          <Field label="Agent status"><AgentStatusChip status={agent.status} /></Field>
          <Field label="Consultancies">{(agent.consultancies || []).filter((c) => c.status === 'active' && c.consultancy).map((c) => c.consultancy.code).join(', ') || '—'}</Field>
          <Field label="Onboarded">{fmtDate(agent.onboardedAt)}</Field>
          <Field label="Email">{dash(agent.email)}</Field>
          <Field label="Phone">{dash(agent.phone)}</Field>
          <Field label="Partner universities">{activeUniversities.length}</Field>
          <Field label="Commission (reference)">{agent.commissionSummary?.label || 'Not set'}</Field>
          <Field label="Active agreements">{activeAgreements.length}</Field>
          <Field label="Company">{dash(agent.companyName)}</Field>
          <Field label="Document records">{(agent.documents || []).length}</Field>
        </Box>
      </Section>
      <Section title="Recent changes" hint="Newest first. Sensitive changes are also written to the system log.">
        {(agent.history || []).length === 0 ? <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>No recorded changes yet.</Typography> : (
          <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 0.75 }}>
            {agent.history.slice(0, 8).map((h, i) => (
              <Box component="li" key={i} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '150px 160px 1fr' }, gap: { xs: 0, sm: 1.5 }, fontSize: 12.5 }}>
                <Box sx={{ color: 'text.secondary' }}>{new Date(h.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Box>
                <Box sx={{ fontWeight: 600 }}>{ACTION_LABEL[h.action] || h.action}</Box>
                <Box sx={{ color: 'text.secondary' }}>{h.summary}{h.by?.name ? ` · ${h.by.name}` : ''}</Box>
              </Box>
            ))}
          </Box>
        )}
      </Section>
    </Box>
  );
}
