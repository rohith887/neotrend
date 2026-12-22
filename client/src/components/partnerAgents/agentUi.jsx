import { Box, Typography } from '@mui/material';
import { StatusChip } from '../../ui/mui';

/* Small shared helpers for the Manage Agents screens. */

export const errorText = (err, fallback) => err?.response?.data?.message || fallback;
export const fmtDate = (value) => (value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (value) => (value ? new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export const toInputDate = (value) => (value ? new Date(value).toISOString().slice(0, 10) : '');
export const dash = (value) => String(value ?? '').trim() || '—';
export const fmtBytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);

// Administrative record state only. It is not a login permission: partner agents do not sign in to TASA.
export const AgentStatusChip = ({ status }) => <StatusChip status={status === 'active' ? 'Active' : 'Inactive'} tone={status === 'active' ? 'success' : 'neutral'} />;

export const Field = ({ label, children }) => (
  <Box sx={{ minWidth: 0 }}>
    <Box sx={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'text.disabled', mb: 0.375 }}>{label}</Box>
    <Box sx={{ fontSize: 13.5, fontWeight: 500, color: 'text.primary', overflowWrap: 'anywhere' }}>{children}</Box>
  </Box>
);

export const Section = ({ title, hint, actions, children }) => (
  <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper', mb: 1.5, overflow: 'hidden' }}>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1.25, borderBottom: 1, borderColor: 'divider', flexWrap: 'wrap' }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: 14, fontWeight: 700 }}>{title}</Typography>
        {hint && <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{hint}</Typography>}
      </Box>
      {actions}
    </Box>
    <Box sx={{ p: 2 }}>{children}</Box>
  </Box>
);

export const EmptyNote = ({ children }) => (
  <Box sx={{ py: 3, textAlign: 'center', fontSize: 13, color: 'text.secondary' }}>{children}</Box>
);
