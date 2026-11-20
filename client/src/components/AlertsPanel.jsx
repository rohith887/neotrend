import { useCallback, useEffect, useState } from 'react';
import {
  Box, Button, Chip, CircularProgress, Table, TableBody, TableCell, TableContainer, TableHead,
  TablePagination, TableRow, Tooltip, Typography,
} from '@mui/material';
import NotificationsActiveIcon from '@mui/icons-material/NotificationsActive';
import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useToast } from '../context/ToastContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import StatusChip from '../ui/mui/StatusChip.jsx';
import SecondaryButton from '../ui/mui/SecondaryButton.jsx';
import { useAgent } from '../context/AgentContext.jsx';
import {
  fetchNotifications,
  markNotificationRead,
  markAllNotificationsRead,
} from '../api/notifications.js';
import { approveLogoutOverride } from '../api/logoutGate.js';
import { isAgentAlert, notifyAlertsChanged } from '../utils/alertTypes.js';
import { approveDropRequest, denyDropRequest } from '../api/notifications.js';

// Alert types relevant to each role. The Agent keeps the existing
// supervisor-mention behavior; the Counselor sees the broader set of
// workflow alerts relevant to their role. Both read from the same shared
// per-user Notification collection — nothing new is created.
const COUNSELOR_ALERT_TYPES = new Set([
  'supervisor-mention',
  'task-sla-breach',
  'task-overdue',
  'task-assigned',
  'task-reassigned',
  'info',
]);

const timeAgo = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? '' : 's'} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
};

const PAGE_SIZE = 20;

const TYPE_LABEL = {
  'supervisor-mention': 'Mention',
  'task-assigned': 'Task',
  'task-reassigned': 'Task',
  'task-overdue': 'Task',
  'task-sla-breach': 'Task',
  'drop-request': 'Drop request',
  'logout-blocked': 'Logout',
  'logout-overridden': 'Logout',
  'break-exceeded': 'Break',
  'contact-viewed': 'Contact view',
  info: 'Info',
};
const TYPE_TONE = {
  'supervisor-mention': 'primary',
  'task-assigned': 'info', 'task-reassigned': 'info', 'task-overdue': 'warning', 'task-sla-breach': 'danger',
  'drop-request': 'warning', 'logout-blocked': 'warning', 'logout-overridden': 'neutral',
  'break-exceeded': 'warning', 'contact-viewed': 'neutral', info: 'neutral',
};
const typeLabel = (t) => TYPE_LABEL[t] || String(t || 'Alert').replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

const fmtExact = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

// The comment text after the @mention of the signed-in user ("@Vinay please call…" → "please call…").
const stripMention = (body, user) => {
  const text = String(body || '').trim();
  const names = [
    [user?.firstName, user?.lastName].filter(Boolean).join(' '),
    user?.name,
    user?.firstName,
  ].filter(Boolean);
  for (const nm of names) {
    const lower = text.toLowerCase();
    const tag = `@${String(nm).toLowerCase()}`;
    if (lower.startsWith(tag)) return text.slice(tag.length).replace(/^[\s:,\-–—]+/, '') || text;
  }
  return text;
};

// Same tab look as the dashboard queue tabs (Callbacks / RNRs / Not Reachable).
function QueueTab({ label, count, active, onClick }) {
  const color = '#0f766e';
  return (
    <Box
      role="tab"
      aria-selected={active}
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }}
      sx={{
        display: 'flex', alignItems: 'center', gap: 0.625, cursor: 'pointer',
        px: 1.25, py: 0.875, borderRadius: '8px 8px 0 0',
        borderBottom: '2px solid', borderBottomColor: active ? color : 'transparent',
        bgcolor: active ? 'action.hover' : 'transparent',
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
      }}
    >
      <Typography component="span" sx={{ fontSize: 13.5, fontWeight: 700, color: active ? 'text.primary' : 'text.secondary' }}>{label}</Typography>
      <Chip size="small" label={count} sx={{ height: 17, minWidth: 22, borderRadius: '8px', fontSize: 10, fontWeight: 700, bgcolor: 'primary.soft', color }} />
    </Box>
  );
}

export default function AlertsPanel({ onGoToWorkspace, onOpenLead, alertTypes = null, canOverrideLogout = false, canApproveDrop = false }) {
  const [pane, setPane] = useState('all');
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [openingId, setOpeningId] = useState(null);
  const [overridingId, setOverridingId] = useState(null);
  const [decidingDropId, setDecidingDropId] = useState(null);
  const { push } = useToast();
  const { user } = useAuth();
  const { fetchCall, fetchingLead } = useAgent();
  const [page, setPage] = useState(0);
  useEffect(() => { setPage(0); }, [pane]);

  const load = useCallback(async () => {
    setError(null);
    try {
      setItems(await fetchNotifications({ limit: 50 }));
    } catch (e) {
      setError(e?.response?.data?.message || 'Could not load alerts');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleOpen = async (n) => {
    if (openingId) return;
    setOpeningId(n.id);
    // Mark read (best effort) first so the unread state is updated immediately.
    try { await markNotificationRead(n.id); } catch (_) { /* noop */ }
    setItems((prev) => (prev || []).map((x) => (x.id === n.id ? { ...x, read: true, readAt: new Date().toISOString() } : x)));
    notifyAlertsChanged();

    if (n.lead) {
      // Counselor passes its own loader (loadStudent), which switches the
      // workspace into CounselorWorkspaceShell for that student. The Agent
      // falls back to the legacy fetchCall + navigation behavior.
      if (typeof onOpenLead === 'function') {
        const opened = await onOpenLead(n.lead);
        if (!opened) push('Could not open this student', 'info');
      } else if (onGoToWorkspace) {
        const opened = await fetchCall(n.lead);
        if (opened) onGoToWorkspace();
        else push('You do not have this lead assigned to open it', 'info');
      }
    }
    setOpeningId(null);
  };

  const handleMarkAll = async () => {
    try {
      await markAllNotificationsRead();
      setItems((prev) => (prev || []).map((x) => ({ ...x, read: true, readAt: new Date().toISOString() })));
      notifyAlertsChanged();
    } catch (_) { /* noop */ }
  };

  // Supervisor grants a one-shot logout override for a blocked sign-out
  // attempt. The server validates ownership + pending status, records the
  // override in the System Log audit trail, and confirms with an alert.
  const handleOverrideLogout = async (n) => {
    if (overridingId) return;
    const reason = window.prompt('Reason for overriding this logout (optional):', '') ?? '';
    setOverridingId(n.id);
    try {
      await approveLogoutOverride(n.id, reason.trim());
      push('Logout override granted', 'success');
      await load();
    } catch (err) {
      push(err?.response?.data?.message || 'Could not grant the logout override', 'danger');
    } finally {
      setOverridingId(null);
    }
  };

  // Supervisor approves a pending Drop Lead request → lead becomes dropped
  // (revivable). One click, no reason required — the approval itself is
  // recorded in the lead's disposition + activity history.
  const handleApproveDrop = async (n) => {
    if (decidingDropId) return;
    setDecidingDropId(n.id);
    try {
      await approveDropRequest(n.id, '');
      push('Drop approved — lead moved to Dropped', 'success');
      await load();
    } catch (err) {
      push(err?.response?.data?.message || 'Could not approve the drop', 'danger');
    } finally {
      setDecidingDropId(null);
    }
  };

  // Supervisor denies a pending Drop Lead request → lead returns to active.
  // One click, no reason required.
  const handleDenyDrop = async (n) => {
    if (decidingDropId) return;
    setDecidingDropId(n.id);
    try {
      await denyDropRequest(n.id, '');
      push('Drop denied — lead returned to the active queue', 'success');
      await load();
    } catch (err) {
      push(err?.response?.data?.message || 'Could not deny the drop', 'danger');
    } finally {
      setDecidingDropId(null);
    }
  };

  // Filter to the alert types relevant for this role. Default (Agent) keeps
  // the existing supervisor-mention behavior; the Counselor passes its own set.
  const typeSet = alertTypes ? new Set(alertTypes) : null;
  const visibleItems = (items || [])
    .filter((n) => (typeSet ? typeSet.has(n.type) : isAgentAlert(n)));
  const unreadItems = visibleItems.filter((n) => !n.read);
  const readItems = visibleItems.filter((n) => n.read);
  // Count only alerts this page shows, so the heading matches the list and the header badge.
  const unread = unreadItems.length;
  const paneItems = pane === 'unread' ? unreadItems : pane === 'read' ? readItems : visibleItems;

  // Decision / override actions for the alert types that carry them (drop-request, logout-blocked).
  // Agents only receive mentions today; the controls are kept so those types still work if shown here.
  const renderActions = (n) => (
    <>
      {n.type === 'drop-request' && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.25, flexWrap: 'wrap' }}>
          <Chip
            size="small"
            label={`State: ${n.meta?.currentState || 'Drop Pending'}`}
            sx={{ height: 18, fontSize: 10.5, bgcolor: '#FDF2F8', color: '#881337', '& .MuiChip-label': { px: 0.75 } }}
          />
          {n.meta?.dropReason && (
            <Typography sx={{ fontSize: 11.5, color: 'text.secondary', fontStyle: 'italic' }}>
              Reason: {n.meta.dropReason}
            </Typography>
          )}
        </Box>
      )}
      {n.type === 'drop-request' && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.25, flexWrap: 'wrap' }}>
          {n.dropDecision === 'pending' && canApproveDrop ? (
            <>
              <Button
                size="small"
                variant="contained"
                color="success"
                disabled={decidingDropId === n.id}
                onClick={(e) => { e.stopPropagation(); handleApproveDrop(n); }}
                sx={{ textTransform: 'none', fontSize: 11.5 }}
              >
                {decidingDropId === n.id ? 'Approving…' : 'Approve Drop'}
              </Button>
              <Button
                size="small"
                variant="outlined"
                color="error"
                disabled={decidingDropId === n.id}
                onClick={(e) => { e.stopPropagation(); handleDenyDrop(n); }}
                sx={{ textTransform: 'none', fontSize: 11.5 }}
              >
                {decidingDropId === n.id ? 'Deciding…' : 'Deny Drop'}
              </Button>
            </>
          ) : n.dropDecision === 'approved' ? (
            <Typography sx={{ fontSize: 11.5, fontWeight: 600, color: 'success.main' }}>
              Drop approved{n.dropDecisionByName ? ` by ${n.dropDecisionByName}` : ''}
              {n.dropDecisionReason ? ` — ${n.dropDecisionReason}` : ''}
            </Typography>
          ) : n.dropDecision === 'denied' ? (
            <Typography sx={{ fontSize: 11.5, fontWeight: 600, color: 'error.main' }}>
              Drop denied{n.dropDecisionByName ? ` by ${n.dropDecisionByName}` : ''}
              {n.dropDecisionReason ? ` — ${n.dropDecisionReason}` : ''}
            </Typography>
          ) : null}
        </Box>
      )}
      {n.type === 'logout-blocked' && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.25, flexWrap: 'wrap' }}>
          {n.overrideStatus === 'pending' && canOverrideLogout ? (
            <Button
              size="small"
              variant="outlined"
              color="warning"
              disabled={overridingId === n.id}
              onClick={(e) => { e.stopPropagation(); handleOverrideLogout(n); }}
              sx={{ textTransform: 'none', fontSize: 11.5 }}
            >
              {overridingId === n.id ? 'Granting…' : 'Override Logout'}
            </Button>
          ) : n.overrideStatus === 'approved' ? (
            <Typography sx={{ fontSize: 11.5, fontWeight: 600, color: 'warning.main' }}>
              Override granted{n.overrideByName ? ` by ${n.overrideByName}` : ''}
              {n.overrideReason ? ` — ${n.overrideReason}` : ''}
            </Typography>
          ) : n.overrideStatus === 'used' ? (
            <Typography sx={{ fontSize: 11.5, fontWeight: 600, color: 'success.main' }}>
              Override used — user signed out
            </Typography>
          ) : n.overrideStatus === 'superseded' ? (
            <Typography sx={{ fontSize: 11.5, color: 'text.disabled' }}>
              Superseded by a newer sign-out attempt
            </Typography>
          ) : null}
        </Box>
      )}
    </>
  );
  const hasActions = (n) => n.type === 'drop-request' || n.type === 'logout-blocked';

  const sortedPane = [...paneItems].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  const pageRows = sortedPane.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);

  const renderRow = (n) => {
    const message = n.type === 'supervisor-mention' ? stripMention(n.body, user) : (n.body || n.title || '');
    const student = n.leadStudent || '';
    const exact = fmtExact(n.createdAt);
    const weight = n.read ? 400 : 600;
    return (
      <TableRow
        key={n.id}
        hover
        tabIndex={0}
        onClick={() => handleOpen(n)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleOpen(n); } }}
        title="Click to open this lead"
        sx={{
          cursor: 'pointer',
          '&:last-child td': { border: 0 },
          '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
        }}
      >
        <TableCell sx={{ py: 0.625, px: 1, width: 44 }}>
          <Box
            component="span"
            role="img"
            aria-label={n.read ? 'Read' : 'Unread'}
            sx={{ display: 'block', width: 8, height: 8, borderRadius: '50%', mx: 'auto', bgcolor: n.read ? 'transparent' : 'primary.main' }}
          />
        </TableCell>
        <TableCell sx={{ py: 0.625, px: 1, whiteSpace: 'nowrap', maxWidth: 160 }}>
          <Typography component="span" title={n.senderName || ''} sx={{ display: 'block', fontSize: 13.5, fontWeight: weight, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {n.senderName || '—'}
          </Typography>
        </TableCell>
        <TableCell sx={{ py: 0.625, px: 1, whiteSpace: 'nowrap' }}>
          <StatusChip status={typeLabel(n.type)} tone={TYPE_TONE[n.type] || 'neutral'} dot={false} sx={{ height: 20, fontSize: 11, fontWeight: 700, borderRadius: '8px' }} />
        </TableCell>
        <TableCell sx={{ py: 0.625, px: 1, width: '40%', maxWidth: 0 }}>
          <Tooltip title={n.body || n.title || ''} placement="top-start" enterDelay={400}>
            <Typography component="span" sx={{ display: 'block', fontSize: 13.5, fontWeight: weight, color: n.read ? 'text.secondary' : 'text.primary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {message || '—'}
            </Typography>
          </Tooltip>
          {hasActions(n) && <Box onClick={(e) => e.stopPropagation()} sx={{ mt: 0.5 }}>{renderActions(n)}</Box>}
        </TableCell>
        <TableCell sx={{ py: 0.625, px: 1, maxWidth: 200 }}>
          <Typography component="span" title={student} sx={{ display: 'block', fontSize: 13.5, fontWeight: weight, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {student || '—'}
          </Typography>
        </TableCell>
        <TableCell sx={{ py: 0.625, px: 1, whiteSpace: 'nowrap' }}>
          <Typography component="span" sx={{ fontSize: 12, color: 'text.disabled', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing: '0.02em' }}>
            {n.leadRef || '—'}
          </Typography>
        </TableCell>
        <TableCell sx={{ py: 0.625, px: 1, whiteSpace: 'nowrap' }}>
          <Tooltip title={exact} placement="top" enterDelay={300}>
            <Typography component="span" sx={{ fontSize: 13, fontWeight: weight, color: 'text.secondary' }}>{timeAgo(n.createdAt)}</Typography>
          </Tooltip>
        </TableCell>
      </TableRow>
    );
  };

  return (
    <Box sx={{ p: '12px 18px 24px', display: 'flex', flexDirection: 'column', minHeight: 0, overflowY: 'auto' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5, flexShrink: 0 }}>
        <NotificationsActiveIcon sx={{ fontSize: 18, color: 'primary.main' }} />
        <Typography variant="subtitle1" sx={{ fontSize: 15, fontWeight: 700 }}>Alerts</Typography>
        {unread > 0 && <Chip size="small" color="primary" label={`${unread} unread`} sx={{ height: 20, fontSize: 11 }} />}
        <Box sx={{ flex: 1 }} />
        <SecondaryButton size="small" startIcon={<RefreshIcon sx={{ fontSize: 14 }} />} onClick={load}>
          Refresh
        </SecondaryButton>
        <SecondaryButton size="small" onClick={handleMarkAll} disabled={unread === 0} title={unread === 0 ? 'No unread alerts' : 'Mark every alert as read'}>
          Mark all read
        </SecondaryButton>
      </Box>

      {error && (
        <Box sx={{ mb: 1.5 }}>
          <Typography sx={{ fontSize: 12.5, color: 'error.main' }}>{error}</Typography>
        </Box>
      )}

      <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0, border: 1, borderColor: 'divider', borderRadius: 1.5, bgcolor: 'background.paper', overflow: 'hidden' }}>
        <Box sx={{ px: 1, pt: 1, borderBottom: '1px solid', borderColor: 'divider', flexShrink: 0 }}>
          <Box role="tablist" aria-label="Alert filters" sx={{ display: 'flex', alignItems: 'flex-end', gap: 0.5 }}>
            <QueueTab label="All" count={visibleItems.length} active={pane === 'all'} onClick={() => setPane('all')} />
            <QueueTab label="Unread" count={unreadItems.length} active={pane === 'unread'} onClick={() => setPane('unread')} />
            <QueueTab label="Read" count={readItems.length} active={pane === 'read'} onClick={() => setPane('read')} />
          </Box>
        </Box>

        {items === null ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 3 }}>
            <CircularProgress size={16} />
            <Typography sx={{ fontSize: 12.5, color: 'text.disabled' }}>Loading alerts…</Typography>
          </Box>
        ) : paneItems.length === 0 ? (
          <Box sx={{ py: 5, textAlign: 'center' }}>
            <NotificationsNoneIcon sx={{ fontSize: 34, color: 'text.disabled', mb: 1 }} />
            <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>No alerts here</Typography>
            <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>Click a row to open its lead.</Typography>
          </Box>
        ) : (
          <>
            <TableContainer sx={{ overflowX: 'auto', scrollbarWidth: 'thin' }}>
              <Table stickyHeader aria-label="Alerts">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1, width: 44 }}>Status</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>From</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Type</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Message</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Student</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Lead ID</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Time</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>{pageRows.map(renderRow)}</TableBody>
              </Table>
            </TableContainer>
            {sortedPane.length > PAGE_SIZE && (
              <TablePagination
                component="div"
                count={sortedPane.length}
                page={page}
                onPageChange={(_, next) => setPage(next)}
                rowsPerPage={PAGE_SIZE}
                rowsPerPageOptions={[]}
              />
            )}
          </>
        )}
      </Box>

      {fetchingLead && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 1, flexShrink: 0 }}>
          <CircularProgress size={14} />
          <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>Opening lead…</Typography>
        </Box>
      )}
    </Box>
  );
}
