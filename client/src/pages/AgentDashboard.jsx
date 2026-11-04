import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Chip,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import AutorenewIcon from '@mui/icons-material/Autorenew';
import ContactsIcon from '@mui/icons-material/Contacts';
import EventAvailableIcon from '@mui/icons-material/EventAvailable';
import LocalFireDepartmentIcon from '@mui/icons-material/LocalFireDepartment';
import PhoneInTalkIcon from '@mui/icons-material/PhoneInTalk';
import PhoneMissedIcon from '@mui/icons-material/PhoneMissed';
import PhoneDisabledIcon from '@mui/icons-material/PhoneDisabled';
import PersonOffIcon from '@mui/icons-material/PersonOff';
import SendIcon from '@mui/icons-material/Send';
import VerifiedIcon from '@mui/icons-material/Verified';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { useToast } from '../context/ToastContext.jsx';
import { CALL_ACTIVE, useAgent } from '../context/AgentContext.jsx';
import { useCachedFetch } from '../context/CacheContext.jsx';
import { registerAgentRefresh } from '../components/Layout.jsx';
import AssignedLeadsDrawer from '../components/workqueue/AssignedLeadsDrawer.jsx';
import PerformanceSummaryTable from '../components/dashboard/PerformanceSummaryTable.jsx';
import PerformanceDrilldownDrawer from '../components/dashboard/PerformanceDrilldownDrawer.jsx';
import NextBestActionCard from '../components/dashboard/NextBestActionCard.jsx';
import { buildDashboardPerformance } from '../utils/performance.js';
import { PrimaryButton, SecondaryButton, StatusChip } from '../ui/mui/index.js';
import {
  fetchSummary,
  fetchCallbacks,
  fetchReadyToCall,
  fetchNextAction,
  fetchReport,
  fetchAssignedLeads,
} from '../api/dashboard.js';


// Approved color system — each KPI carries a distinct identity; primary
// workflow buttons use brand indigo; secondary/utility actions are neutral.
const BRAND = '#0f766e';
const BRAND_HOVER = '#115e59';
const GRAY_LINE = '#e5e7eb';

// Brand filled primary overrides (Resume / Next Best Action workflow CTAs).
const primaryBrandSx = {
  bgcolor: BRAND,
  color: '#ffffff',
  boxShadow: 'none',
  '&:hover': { bgcolor: BRAND_HOVER, boxShadow: 'none' },
};

// Neutral white/gray "outlined secondary" overrides (View / Clear / utility).
const secondaryNeutralSx = {
  color: 'text.secondary',
  bgcolor: '#ffffff',
  borderColor: GRAY_LINE,
  '&:hover': { borderColor: '#cbd5e1', bgcolor: '#f9fafb', color: 'text.primary' },
};

// Work Queue: the Resume action inherits the row's work type identity —
// Callback → Deep Orange, RNR → Deep Purple. Never a universal blue.
const WORK_TYPE_RESUME = {
  Callback: { bgcolor: '#C2410C', color: '#ffffff', '&:hover': { bgcolor: '#9A3412' }, '&:focus-visible': { outlineColor: '#C2410C' } },
  RNR:      { bgcolor: '#475569', color: '#ffffff', '&:hover': { bgcolor: '#334155' }, '&:focus-visible': { outlineColor: '#475569' } },
  'Not Reachable': { bgcolor: '#7C3AED', color: '#ffffff', '&:hover': { bgcolor: '#6D28D9' }, '&:focus-visible': { outlineColor: '#7C3AED' } },
};

// KPI tone roles — theme tokens, so this page rides the app's actual palette
// (and any future theme change) instead of a disconnected hardcoded set.
const KPI_TONE = {
  primary: { color: 'primary.main', tint: 'primary.soft' },     // Total Assigned
  info:    { color: 'info.main',    tint: 'info.soft' },        // Ready to Call
  warning: { color: 'warning.main', tint: 'warning.soft' },     // Pending Callbacks
  danger:  { color: 'error.main',   tint: 'error.soft' },       // Hot Leads / P1
  success: { color: 'success.main', tint: 'success.soft' },    // Qualified Leads
  violet:  { color: 'secondary.main', tint: 'secondary.soft' }, // Ready for Registration
  // No theme equivalent for this one — kept as a distinct 7th identity.
  maroon:  { color: '#881337', tint: '#fdf2f8' },               // Dropped Leads
  // RNR family — the dashboard's existing RNR identity (Callbacks & RNR
  // badges, RNR Resume buttons) is slate #475569. RNRs uses it verbatim.
  rnr:     { color: '#475569', tint: 'rgba(71, 85, 105, 0.10)' }, // RNRs
  // Not Reachable is its OWN queue, so it gets its own identity (violet) rather
  // than borrowing RNR's slate — the two must never read as the same thing.
  notreachable: { color: '#7C3AED', tint: 'rgba(124, 58, 237, 0.10)' }, // Not Reachable
  neutral: { color: 'text.secondary', tint: 'action.hover' },
};

/* ── P1/P2/P3 priority chip — shared StatusChip, matching every other
   status/priority pill in the app instead of a page-local raw Chip. ── */
const PRIO_CHIP = {
  P1: { tone: 'danger',  label: 'P1 HOT' },
  P2: { tone: 'warning', label: 'P2 WARM' },
  P3: { tone: 'info',    label: 'P3 COLD' },
};

const PriorityChip = ({ priority }) => {
  const key = String(priority || '').trim().toUpperCase();
  const meta = PRIO_CHIP[key];
  return meta ? (
    <StatusChip status={meta.label} tone={meta.tone} size="small" sx={{ height: 20, fontSize: 11 }} />
  ) : (
    <StatusChip status="No Priority" tone="neutral" dot={false} variant="outlined" size="small" sx={{ height: 20, fontSize: 11 }} />
  );
};

/* ── Workload KPIs — every tile opens the Assigned Leads drawer ── */
// All workload shortcuts are visible without horizontal scrolling.
// Order is deliberate: the two phone-outcome queues (RNRs, Not Reachable) sit
// side by side because they are sibling queues the agent triages in the same
// pass, and the pipeline stages follow in order.
//
// Each preset names the server bucket used by the KPI count. Drawer filters
// narrow that population; they cannot replace its eligibility rules.
//
// The RNR KPI and the RNR table are two DIFFERENT server-side filters
// (rnr.service):
//   RNR KPI   → summary.rnrLeads, opened with preset { rnr: 'escalated' }:
//               lifetime RNR attempts BY this agent >= 6. THIS tile IS the 6+
//               bucket — there is no separate "RNR 6+" KPI anymore.
//   RNR table → the table card's 'RNR' tab, fetched with rnr:'current': the
//               agent's CURRENT daily RNR workload (latest disposition is RNR
//               AND today's RNR count < 3). The KPI and the table never share
//               a count or a list.
//   notReachableLeads → rnr:'not-reachable' — latest disposition is
//               "Switched Off / Not Reachable", with its own independent
//               daily cap. Never merged with RNR.
const KPI_DEFS = [
  { key: 'totalAssignedLeads',   label: 'Total Assigned',    icon: <ContactsIcon sx={{ fontSize: 16 }} />,             tone: 'primary', preset: { bucket: 'totalAssignedLeads' } },
  { key: 'readyToCall',          label: 'Ready to Call',     icon: <PhoneInTalkIcon sx={{ fontSize: 16 }} />,          tone: 'info',    preset: { bucket: 'readyToCall' } },
  { key: 'pendingCallbacks',     label: 'Pending Callbacks', icon: <EventAvailableIcon sx={{ fontSize: 16 }} />,       tone: 'warning', preset: { bucket: 'pendingCallbacks' } },
  // RNRs — RNR KPI: leads with >= 6 LIFETIME RNR attempts BY this agent.
  // (The current daily RNR workload lives in the table's RNR tab, not here.)
  { key: 'rnrLeads',             label: 'RNRs',             icon: <PhoneMissedIcon sx={{ fontSize: 16 }} />,            tone: 'rnr',     preset: { bucket: 'rnrLeads', rnr: 'escalated' } },
  // Not Reachable — latest disposition is "Switched Off / Not Reachable".
  // A SEPARATE queue from RNRs, with its own independent daily cap.
  { key: 'notReachableLeads',    label: 'Not Reachable',  icon: <PhoneDisabledIcon sx={{ fontSize: 16 }} />,               tone: 'notreachable', preset: { bucket: 'notReachableLeads', rnr: 'not-reachable' } },
  { key: 'p1Leads',              label: 'Hot Leads (P1)',    icon: <LocalFireDepartmentIcon sx={{ fontSize: 16 }} />,  tone: 'danger',  preset: { bucket: 'p1Leads' } },
  { key: 'qualifiedLeads',       label: 'Qualified Leads',   icon: <VerifiedIcon sx={{ fontSize: 16 }} />,             tone: 'success', preset: { bucket: 'qualifiedLeads' } },
  { key: 'readyForRegistration', label: 'Ready for Registration', icon: <SendIcon sx={{ fontSize: 16 }} />,            tone: 'violet',  preset: { bucket: 'readyForRegistration' } },
  // Dropped Leads — filtered by the lead's drop marker (dropStatus: 'dropped'),
  // the same condition the Assigned Leads drawer applies for this preset.
  { key: 'droppedLeads',        label: 'Dropped Leads',  icon: <PersonOffIcon sx={{ fontSize: 16 }} />,             tone: 'maroon',  preset: { bucket: 'droppedLeads', dropStatus: 'dropped' } },
];

// All shortcuts fit in one desktop row and wrap on smaller screens.
const KPI_STRIP_SX = { width: '100%', minWidth: 0 };
const KPI_TRACK_SX = {
  display: 'grid',
  gridTemplateColumns: {
    xs: 'repeat(3, minmax(0, 1fr))',
    sm: 'repeat(5, minmax(0, 1fr))',
    lg: `repeat(${KPI_DEFS.length}, minmax(0, 1fr))`,
  },
  gap: 0.75,
};

const QueueSkeleton = ({ rows = 3 }) => (
  <Box role="status" aria-label="Loading">
    {Array.from({ length: rows }).map((_, i) => (
      <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1 }}>
        <Skeleton variant="text" width="18%" />
        <Skeleton variant="text" width="22%" />
        <Skeleton variant="text" width="16%" />
        <Skeleton variant="text" width="20%" />
        <Skeleton variant="text" width="12%" />
      </Box>
    ))}
  </Box>
);

const QueueError = ({ message, onRetry }) => (
  <Alert
    severity="error"
    sx={{ py: 0.5, px: 1, fontSize: 12.5 }}
    action={
      <SecondaryButton size="small" onClick={onRetry} sx={{ ml: 1 }}>
        Retry
      </SecondaryButton>
    }
  >
    {message}
  </Alert>
);

// Callbacks and RNR are two DISTINCT work queues, each with its own table
// below — never merged into one list or one count. A lead can legitimately
// appear in both: the Callbacks table is every lead with a pending scheduled
// callback (workqueue.service), and the RNR table is every lead CURRENTLY in
// RNR workload (rnr.service's 'current' set — latest disposition is RNR and
// today's 3-per-day allowance isn't used up yet). Membership in one queue is
// never derived from the other, and a lead's lifetime RNR history never
// promotes it into the RNR queue — only its current disposition does.

const fmtDue = (c) => {
  if (c.callbackDate) return `${c.callbackDate}${c.callbackTime ? ` ${c.callbackTime}` : ''}`;
  if (c.dueAt) {
    const d = new Date(c.dueAt);
    if (!Number.isNaN(d.getTime())) {
      const now = new Date();
      const sameDay = d.toDateString() === now.toDateString();
      if (sameDay) return `Today ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
      return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    }
  }
  return 'Retry ready';
};

// Last RNR attempt — the RNR table's due/retry equivalent (RNR has no
// scheduled datetime; it just shows when the last attempt happened).
const fmtLastAttempt = (r) => {
  if (!r.lastCallAt) return 'Ready to retry';
  const d = new Date(r.lastCallAt);
  if (Number.isNaN(d.getTime())) return 'Ready to retry';
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const stamp = sameDay
    ? `Today ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `Last tried ${stamp}`;
};

export default function AgentDashboard({ onGoToWorkspace }) {
  const { push } = useToast();
  const { availability, lead, callStatus, fetchCall, fetchingLead, restoringCall } = useAgent();

  const [assignedOpen, setAssignedOpen] = useState(false);
  const [assignedPreset, setAssignedPreset] = useState(null);
  const [assignedKey, setAssignedKey] = useState(null);

  const [drilldownOpen, setDrilldownOpen] = useState(false);
  const [drilldownCtx, setDrilldownCtx] = useState(null);

  // Which work queue is showing in the tabbed card
  // — 'callbacks' | 'rnr' | 'not-reachable'.
  // Purely a display toggle: switching tabs never merges the queues'
  // underlying data or counts. Each tab has its OWN backend filter.
  const [queueTab, setQueueTab] = useState('callbacks');

  const fetchSummaryCb = useCallback(async () => fetchSummary(), []);
  const fetchNextActionCb = useCallback(async () => fetchNextAction(), []);
  const fetchCallbacksCb = useCallback(async () => fetchCallbacks(), []);
  // Separate RNR queue fetch — the agent's CURRENT RNR workload (rnr.service's
  // 'current' set: latest disposition is RNR), resolved through the same
  // assigned-leads endpoint and filter the "RNR Leads" KPI/drawer already use,
  // so this list and that count can never drift apart.
  const fetchRnrQueueCb = useCallback(
    async () => fetchAssignedLeads({ rnr: 'current', pageSize: 20 }),
    []
  );
  // Separate Not Reachable queue fetch — a genuinely DIFFERENT backend filter
  // (rnr:'not-reachable'). NOT derived by filtering the RNR result in React.
  const fetchNotReachableQueueCb = useCallback(
    async () => fetchAssignedLeads({ rnr: 'not-reachable', pageSize: 20 }),
    []
  );
  const fetchReadyToCallCb = useCallback(async () => fetchReadyToCall(), []);
  const fetchReportCb = useCallback(async () => {
    const r = await fetchReport();
    return buildDashboardPerformance(r);
  }, []);

  /* ── Auto-refresh ───────────────────────────────────────────────────────
     Every panel on this page polls off the SAME 30s cadence, so the KPI tiles,
     work queue, Callbacks, RNRs, Not Reachable and the performance table can
     never disagree with each other by more than one tick. useCachedFetch
     skips the tick while the tab is hidden and refetches the moment it comes
     back, so a backgrounded dashboard costs nothing and returns current.
     Polling only re-runs these fetchers — no reload, no filter reset, and no
     interaction with call state, so an in-progress call is never disturbed. */
const { data: summary, error: summaryError, loading: summaryLoading, refetch: refetchSummary } = useCachedFetch('agent-dashboard-summary', fetchSummaryCb, { refetchInterval: 30000 });
  const { data: nextAction, refetch: refetchNextAction } = useCachedFetch('agent-dashboard-next-action', fetchNextActionCb, { refetchInterval: 30000 });
  const { data: callbacks, error: callbacksError, refetch: refetchCallbacks } = useCachedFetch('agent-dashboard-callbacks', fetchCallbacksCb, { refetchInterval: 30000 });
  const { data: rnrQueue, error: rnrError, refetch: refetchRnrQueue } = useCachedFetch('agent-dashboard-rnr-queue', fetchRnrQueueCb, { refetchInterval: 30000 });
  const { data: notReachableQueue, error: notReachableError, refetch: refetchNotReachableQueue } = useCachedFetch('agent-dashboard-not-reachable-queue', fetchNotReachableQueueCb, { refetchInterval: 30000 });
  const { data: readyLeads, refetch: refetchReady } = useCachedFetch('agent-dashboard-ready-to-call', fetchReadyToCallCb, { refetchInterval: 30000 });
  const { data: performance, refetch: refetchPerformance } = useCachedFetch('agent-dashboard-report', fetchReportCb, { refetchInterval: 30000 });

  const refresh = () => {
    Promise.all([refetchSummary(), refetchNextAction(), refetchCallbacks(), refetchRnrQueue(), refetchNotReachableQueue(), refetchReady(), refetchPerformance()]).then(() =>
      push('Dashboard refreshed', 'success')
    );
  };

  // Unregister on unmount. Without the cleanup the module-level bridge in
  // Layout.jsx keeps pointing at the previous session's refresh closure after
  // logout, so the next agent's Refresh button would fire the old fetches.
  useEffect(() => {
    registerAgentRefresh(refresh);
    return () => registerAgentRefresh(null);
  }, [refresh]);

  const handleKpiClick = (kpi) => {
    setAssignedKey(kpi.key);
    setAssignedPreset(kpi.preset || null);
    setAssignedOpen(true);
  };

  const handlePerformanceCellClick = (ctx) => {
    setDrilldownCtx(ctx);
    setDrilldownOpen(true);
  };

  const openDrilldownLead = useCallback(
    async (leadId) => {
      setDrilldownOpen(false);
      const ok = await fetchCall(leadId);
      if (ok) onGoToWorkspace();
    },
    [fetchCall, onGoToWorkspace]
  );

  const openAssignedLead = useCallback(
    async (lk) => {
      setAssignedOpen(false);
      const ok = await fetchCall(lk.id);
      if (ok) onGoToWorkspace();
    },
    [fetchCall, onGoToWorkspace]
  );

  const openLead = useCallback(
    async (leadId) => {
      const ok = await fetchCall(leadId);
      if (ok) onGoToWorkspace();
    },
    [fetchCall, onGoToWorkspace]
  );

  const runNextAction = useCallback(async () => {
    const na = nextAction;
    if (!na) return;
    if (na.action === 'clear') { onGoToWorkspace(); return; }
    const ok = na.leadId ? await fetchCall(na.leadId) : await fetchCall();
    if (ok) onGoToWorkspace();
  }, [nextAction, fetchCall, onGoToWorkspace]);

  const onBreak = availability === 'break';
  const callActive = CALL_ACTIVE.has(callStatus);

  /* ── Callbacks queue — leads with a pending/scheduled callback ── */
  const cbOverdue = callbacks?.overdue || [];
  const cbToday = callbacks?.today || [];
  const cbDueNow = callbacks?.dueNow || [];
  const cbUpcomingRaw = callbacks?.upcoming || [];
  const cbOverdueIds = new Set(cbOverdue.map((e) => e.id));
  const cbTodayIds = new Set(cbToday.map((e) => e.id));
  const cbUnscheduled = cbDueNow.filter((e) => !e.dueAt && !cbOverdueIds.has(e.id) && !cbTodayIds.has(e.id));
  const cbUpcoming = cbUpcomingRaw.filter((e) => !cbOverdueIds.has(e.id) && !cbTodayIds.has(e.id));

  const allCallbacks = [
    ...cbOverdue.map((c) => ({ ...c, _status: 'Overdue', _tone: 'error' })),
    ...cbUnscheduled.map((c) => ({ ...c, _status: 'Overdue', _tone: 'error' })),
    ...cbToday.map((c) => ({ ...c, _status: 'Due Today', _tone: 'warning' })),
    ...cbUpcoming.map((c) => ({ ...c, _status: 'Upcoming', _tone: 'info' })),
  ];

  const overdueCount = cbOverdue.length + cbUnscheduled.length;
  const todayCount = cbToday.length;
  const cbTotal = allCallbacks.length;

  /* ── RNR queue — leads whose latest disposition is RNR (separate surface,
     separate count; never derived from Callback data or Not Reachable) ── */
  const rnrRows = rnrQueue?.rows || [];
  const rnrTotal = rnrQueue?.total ?? rnrRows.length;

  /* ── Not Reachable queue — leads whose latest disposition is
     "Switched Off / Not Reachable". Its own backend filter and its own
     count; never derived from the RNR result. ── */
  const notReachableRows = notReachableQueue?.rows || [];
  const notReachableTotal = notReachableQueue?.total ?? notReachableRows.length;

  return (
    <Box sx={{ height: '100%', minHeight: 0, overflowY: 'auto', p: '12px 18px 20px', display: 'flex', flexDirection: 'column' }}>

      {/* ── 1 · Compact top action bar ── */}
      {summaryError && (
        <Alert severity="error" sx={{ mb: 1.25, flexShrink: 0 }} action={<SecondaryButton size="small" onClick={refresh}>Retry</SecondaryButton>}>
          {summaryError}
        </Alert>
      )}

      {/* ── 2 · Next Best Action — compact strip ── */}
      <Box sx={{ mb: 1.25, flexShrink: 0 }}>
        <NextBestActionCard
          action={nextAction}
          student={lead}
          callActive={callActive}
          disabled={fetchingLead || restoringCall}
          onAction={runNextAction}
          onReturnToCall={onGoToWorkspace}
        />
      </Box>

      {/* Compact workload shortcuts: all cards visible, no carousel. */}
      <Box sx={{ ...KPI_STRIP_SX, mb: 1.25, flexShrink: 0 }} aria-label="Workload shortcuts">
        <Box sx={KPI_TRACK_SX}>
          {KPI_DEFS.map((kpi) => {
            const value = summary?.[kpi.key] ?? 0;
            const tone = KPI_TONE[kpi.tone];
            return (
              <Box
                key={kpi.key}
                role="button"
                tabIndex={0}
                onClick={() => handleKpiClick(kpi)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleKpiClick(kpi); } }}
                title={`Open ${kpi.label.toLowerCase()} in Assigned Leads`}
                sx={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.75,
                  px: 0.875,
                  py: 0.75,
                  minWidth: 0,
                  height: 60,
                  cursor: 'pointer',
                  bgcolor: 'background.paper',
                  border: '1px solid',
                  borderColor: 'divider',
                  borderRadius: 1.25,
                  transition: 'border-color 150ms ease, background-color 150ms ease',
                  '&:hover': { bgcolor: 'action.hover', borderColor: 'text.disabled' },
                  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 0 },
                }}
              >
                <Box
                  aria-hidden="true"
                  sx={{
                    width: 26,
                    height: 26,
                    borderRadius: '7px',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    bgcolor: tone.tint,
                    color: tone.color,
                  }}
                >
                  {kpi.icon}
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Box sx={{ fontSize: 20, fontWeight: 700, lineHeight: 1.02, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}>
                    {summaryLoading ? '…' : value}
                  </Box>
                  <Box sx={{ mt: 0.25, fontSize: 10.5, lineHeight: 1.15, fontWeight: 500, color: 'text.secondary', whiteSpace: 'normal' }}>
                    {kpi.label}
                  </Box>
                </Box>
              </Box>
            );
          })}
        </Box>

      </Box>

      {/* ── 4 · Main content: Callbacks + RNR (two separate queues) | Performance (compact) ── */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', lg: '11fr 9fr' },
          gap: 1.25,
          alignItems: 'stretch',
          flex: '1 1 auto',
          minHeight: 0,
          maxHeight: 'calc(100vh - 260px)',
          overflow: 'hidden',
        }}
        aria-label="Work queues and performance"
      >
        {/* ── Left column: Callbacks queue + RNR queue — two distinct
               surfaces (different data, different counts), switched by tab
               instead of stacked, so the active queue gets full table height.
               A lead can appear in both — switching tabs never merges them. ── */}
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            minWidth: 0,
            minHeight: 0,
            border: 1,
            borderColor: 'divider',
            borderRadius: 1.5,
            bgcolor: 'background.paper',
            overflow: 'hidden',
          }}
        >
          <Box sx={{ px: 1, pt: 1, borderBottom: '1px solid', borderColor: 'divider', flexShrink: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 0.5 }}>
              <Box
                role="tab"
                aria-selected={queueTab === 'callbacks'}
                tabIndex={0}
                onClick={() => setQueueTab('callbacks')}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setQueueTab('callbacks'); } }}
                sx={{
                  display: 'flex', alignItems: 'center', gap: 0.625, cursor: 'pointer',
                  px: 1.25, py: 0.875, borderRadius: '8px 8px 0 0',
                  borderBottom: '2px solid', borderBottomColor: queueTab === 'callbacks' ? '#C2410C' : 'transparent',
                  bgcolor: queueTab === 'callbacks' ? 'action.hover' : 'transparent',
                  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
                }}
              >
                <EventAvailableIcon sx={{ fontSize: 15, color: '#C2410C' }} />
                <Typography component="span" sx={{ fontSize: 13.5, fontWeight: 700, color: queueTab === 'callbacks' ? 'text.primary' : 'text.secondary' }}>
                  Callbacks
                </Typography>
                <Chip
                  size="small"
                  label={callbacks ? cbTotal : '…'}
                  sx={{ height: 17, minWidth: 22, borderRadius: '8px', fontSize: 10, fontWeight: 700, bgcolor: '#FFEDD5', color: '#C2410C' }}
                />
              </Box>
              <Box
                role="tab"
                aria-selected={queueTab === 'rnr'}
                tabIndex={0}
                onClick={() => setQueueTab('rnr')}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setQueueTab('rnr'); } }}
                sx={{
                  display: 'flex', alignItems: 'center', gap: 0.625, cursor: 'pointer',
                  px: 1.25, py: 0.875, borderRadius: '8px 8px 0 0',
                  borderBottom: '2px solid', borderBottomColor: queueTab === 'rnr' ? '#475569' : 'transparent',
                  bgcolor: queueTab === 'rnr' ? 'action.hover' : 'transparent',
                  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
                }}
              >
                <PhoneMissedIcon sx={{ fontSize: 15, color: '#475569' }} />
                <Typography component="span" sx={{ fontSize: 13.5, fontWeight: 700, color: queueTab === 'rnr' ? 'text.primary' : 'text.secondary' }}>
                  RNRs
                </Typography>
                <Chip
                  size="small"
                  label={rnrQueue ? rnrTotal : '…'}
                  sx={{ height: 17, minWidth: 22, borderRadius: '8px', fontSize: 10, fontWeight: 700, bgcolor: 'rgba(71, 85, 105, 0.10)', color: '#475569' }}
                />
              </Box>
              {/* ── Not Reachable tab — its OWN queue, count and backend filter ── */}
              <Box
                role="tab"
                aria-selected={queueTab === 'not-reachable'}
                tabIndex={0}
                onClick={() => setQueueTab('not-reachable')}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setQueueTab('not-reachable'); } }}
                sx={{
                  display: 'flex', alignItems: 'center', gap: 0.625, cursor: 'pointer',
                  px: 1.25, py: 0.875, borderRadius: '8px 8px 0 0',
                  borderBottom: '2px solid', borderBottomColor: queueTab === 'not-reachable' ? '#7C3AED' : 'transparent',
                  bgcolor: queueTab === 'not-reachable' ? 'action.hover' : 'transparent',
                  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
                }}
              >
                <PhoneDisabledIcon sx={{ fontSize: 15, color: '#7C3AED' }} />
                <Typography component="span" sx={{ fontSize: 13.5, fontWeight: 700, color: queueTab === 'not-reachable' ? 'text.primary' : 'text.secondary' }}>
                  Not Reachable
                </Typography>
                <Chip
                  size="small"
                  label={notReachableQueue ? notReachableTotal : '…'}
                  sx={{ height: 17, minWidth: 22, borderRadius: '8px', fontSize: 10, fontWeight: 700, bgcolor: 'rgba(124, 58, 237, 0.10)', color: '#7C3AED' }}
                />
              </Box>
              {queueTab === 'callbacks' && (overdueCount > 0 || todayCount > 0) && (
                <Box sx={{ ml: 'auto', mb: 0.875, display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
                  {overdueCount > 0 && (
                    <Chip
                      size="small"
                      label={`${overdueCount} overdue`}
                      sx={{ height: 18, borderRadius: '8px', fontSize: 10.5, fontWeight: 600, bgcolor: '#FEF2F2', color: '#B91C1C' }}
                    />
                  )}
                  {todayCount > 0 && (
                    <Chip
                      size="small"
                      label={`${todayCount} today`}
                      sx={{ height: 18, borderRadius: '8px', fontSize: 10.5, fontWeight: 600, bgcolor: '#FFFBEB', color: '#B45309' }}
                    />
                  )}
                </Box>
              )}
            </Box>
          </Box>

          {queueTab === 'callbacks' && (
            <TableContainer sx={{ flex: 1, minHeight: 0, maxHeight: 'none', overflowX: 'auto', overflowY: 'auto', scrollbarWidth: 'thin' }}>
              {callbacksError ? (
                <Box sx={{ p: 2 }}><QueueError message={callbacksError} onRetry={refetchCallbacks} /></Box>
              ) : !callbacks ? (
                <Box sx={{ p: 2 }}><QueueSkeleton /></Box>
              ) : cbTotal === 0 ? (
                <Box sx={{ color: 'text.secondary', fontSize: 13, py: 4, textAlign: 'center', px: 2 }}>
                  No callbacks — nothing to resume right now.
                </Box>
              ) : (
                <Table stickyHeader aria-label="Callbacks">
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Type</TableCell>
                      <TableCell sx={{ py: 0.5, px: 1 }}>Student</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Lead ID</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Due / Retry</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Status</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1, width: '1%' }} align="right">Action</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {allCallbacks.map((c) => {
                      const statusSx =
                        c._tone === 'error'
                          ? { color: '#B91C1C', bgcolor: '#FEF2F2', borderColor: '#FECACA' }
                          : c._tone === 'warning'
                            ? { color: '#B45309', bgcolor: '#FFFBEB', borderColor: '#FDE68A' }
                            : { color: '#374151', bgcolor: 'action.hover', borderColor: '#e5e7eb' };
                      return (
                        <TableRow key={c.id} hover sx={{ '&:last-child td': { border: 0 } }}>
                          <TableCell sx={{ py: 0.625, px: 1 }}>
                            <Box
                              component="span"
                              sx={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                height: 20,
                                px: 1,
                                borderRadius: '8px',
                                fontSize: 11,
                                fontWeight: 700,
                                letterSpacing: '0.02em',
                                color: '#C2410C',
                                bgcolor: '#FFEDD5',
                                border: '1px solid rgba(194, 65, 12, 0.2)',
                              }}
                            >
                              Callback
                            </Box>
                          </TableCell>
                          <TableCell sx={{ maxWidth: 220, py: 0.625, px: 1 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                              <Typography
                                component="span"
                                title={c.studentName}
                                sx={{ fontSize: 14, fontWeight: 700, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                              >
                                {c.studentName}
                              </Typography>
                              {c.priority && <PriorityChip priority={c.priority} />}
                            </Box>
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap', py: 0.625, px: 1 }}>
                            <Typography
                              component="span"
                              sx={{ fontSize: 12, color: 'text.disabled', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing: '0.02em' }}
                            >
                              {c.referenceId}
                            </Typography>
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap', py: 0.625, px: 1 }}>
                            <Typography
                              component="span"
                              sx={{ fontSize: 13, fontWeight: c._tone === 'error' ? 600 : 400, color: c._tone === 'error' ? 'error.main' : 'text.secondary' }}
                            >
                              {fmtDue(c)}
                            </Typography>
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap', py: 0.625, px: 1 }}>
                            <Box
                              component="span"
                              sx={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                height: 20,
                                px: 1,
                                borderRadius: '8px',
                                border: '1px solid',
                                fontSize: 11,
                                fontWeight: 600,
                                ...statusSx,
                              }}
                            >
                              {c._status}
                            </Box>
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap', py: 0.625, px: 1, width: '1%' }} align="right">
                            <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 0.5 }}>
                              <SecondaryButton
                                size="small"
                                startIcon={<VisibilityIcon sx={{ fontSize: 12 }} />}
                                onClick={() => openLead(c.id)}
                                disabled={fetchingLead}
                                sx={{ minHeight: 30, fontSize: 12, px: 1.25, ...secondaryNeutralSx }}
                              >
                                View
                              </SecondaryButton>
                              <PrimaryButton
                                size="small"
                                startIcon={<AutorenewIcon sx={{ fontSize: 12 }} />}
                                onClick={() => openLead(c.id)}
                                disabled={fetchingLead}
                                sx={{ minHeight: 30, fontSize: 12, px: 1.25, ...primaryBrandSx }}
                              >
                                Resume
                              </PrimaryButton>
                            </Box>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </TableContainer>
          )}

          {/* ── RNR table — a SEPARATE queue: leads currently in RNR
                 workload (rnr.service 'current' set). Never merged with the
                 Callback table; a lead can appear in both, one tab at a time. ── */}
          {queueTab === 'rnr' && (
            <TableContainer sx={{ flex: 1, minHeight: 0, maxHeight: 'none', overflowX: 'auto', overflowY: 'auto', scrollbarWidth: 'thin' }}>
              {rnrError ? (
                <Box sx={{ p: 2 }}><QueueError message={rnrError} onRetry={refetchRnrQueue} /></Box>
              ) : !rnrQueue ? (
                <Box sx={{ p: 2 }}><QueueSkeleton rows={2} /></Box>
              ) : rnrRows.length === 0 ? (
                <Box sx={{ color: 'text.secondary', fontSize: 13, py: 4, textAlign: 'center', px: 2 }}>
                  No RNR leads — nothing to retry right now.
                </Box>
              ) : (
                <Table stickyHeader aria-label="RNR">
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Type</TableCell>
                      <TableCell sx={{ py: 0.5, px: 1 }}>Student</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Lead ID</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Last Attempt</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1, width: '1%' }} align="right">Action</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rnrRows.map((r) => (
                      <TableRow key={r.id} hover sx={{ '&:last-child td': { border: 0 } }}>
                        <TableCell sx={{ py: 0.625, px: 1 }}>
                          <Box
                            component="span"
                            sx={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              height: 20,
                              px: 1,
                              borderRadius: '8px',
                              fontSize: 11,
                              fontWeight: 700,
                              letterSpacing: '0.02em',
                              color: '#475569',
                              bgcolor: 'rgba(71, 85, 105, 0.10)',
                              border: '1px solid rgba(71, 85, 105, 0.2)',
                            }}
                          >
                            RNR
                          </Box>
                        </TableCell>
                        <TableCell sx={{ maxWidth: 220, py: 0.625, px: 1 }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                            <Typography
                              component="span"
                              title={r.studentName}
                              sx={{ fontSize: 14, fontWeight: 700, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                            >
                              {r.studentName}
                            </Typography>
                            {r.priority && <PriorityChip priority={r.priority} />}
                          </Box>
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap', py: 0.625, px: 1 }}>
                          <Typography
                            component="span"
                            sx={{ fontSize: 12, color: 'text.disabled', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing: '0.02em' }}
                          >
                            {r.referenceId}
                          </Typography>
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap', py: 0.625, px: 1 }}>
                          <Typography component="span" sx={{ fontSize: 13, color: 'text.secondary' }}>
                            {fmtLastAttempt(r)}
                          </Typography>
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap', py: 0.625, px: 1, width: '1%' }} align="right">
                          <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 0.5 }}>
                            <SecondaryButton
                              size="small"
                              startIcon={<VisibilityIcon sx={{ fontSize: 12 }} />}
                              onClick={() => openLead(r.id)}
                              disabled={fetchingLead}
                              sx={{ minHeight: 30, fontSize: 12, px: 1.25, ...secondaryNeutralSx }}
                            >
                              View
                            </SecondaryButton>
                            <PrimaryButton
                              size="small"
                              startIcon={<AutorenewIcon sx={{ fontSize: 12 }} />}
                              onClick={() => openLead(r.id)}
                              disabled={fetchingLead}
                              sx={{ minHeight: 30, fontSize: 12, px: 1.25, ...WORK_TYPE_RESUME.RNR }}
                            >
                              Resume
                            </PrimaryButton>
                          </Box>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </TableContainer>
          )}

          {/* ── Not Reachable table — a SEPARATE queue: leads whose latest
                 disposition is "Switched Off / Not Reachable" (rnr.service
                 'not-reachable' set). Resolved by its own backend filter, never
                 by filtering the RNR result, and never merged with Callbacks. ── */}
          {queueTab === 'not-reachable' && (
            <TableContainer sx={{ flex: 1, minHeight: 0, maxHeight: 'none', overflowX: 'auto', overflowY: 'auto', scrollbarWidth: 'thin' }}>
              {notReachableError ? (
                <Box sx={{ p: 2 }}><QueueError message={notReachableError} onRetry={refetchNotReachableQueue} /></Box>
              ) : !notReachableQueue ? (
                <Box sx={{ p: 2 }}><QueueSkeleton rows={2} /></Box>
              ) : notReachableRows.length === 0 ? (
                <Box sx={{ color: 'text.secondary', fontSize: 13, py: 4, textAlign: 'center', px: 2 }}>
                  No Not Reachable leads — nothing to retry right now.
                </Box>
              ) : (
                <Table stickyHeader aria-label="Not Reachable">
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Type</TableCell>
                      <TableCell sx={{ py: 0.5, px: 1 }}>Student</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Lead ID</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1 }}>Last Attempt</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', py: 0.5, px: 1, width: '1%' }} align="right">Action</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {notReachableRows.map((r) => (
                      <TableRow key={r.id} hover sx={{ '&:last-child td': { border: 0 } }}>
                        <TableCell sx={{ py: 0.625, px: 1 }}>
                          <Box
                            component="span"
                            sx={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              height: 20,
                              px: 1,
                              borderRadius: '8px',
                              fontSize: 11,
                              fontWeight: 700,
                              letterSpacing: '0.02em',
                              color: '#7C3AED',
                              bgcolor: 'rgba(124, 58, 237, 0.10)',
                              border: '1px solid rgba(124, 58, 237, 0.2)',
                            }}
                          >
                            Not Reachable
                          </Box>
                        </TableCell>
                        <TableCell sx={{ maxWidth: 220, py: 0.625, px: 1 }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                            <Typography
                              component="span"
                              title={r.studentName}
                              sx={{ fontSize: 14, fontWeight: 700, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                            >
                              {r.studentName}
                            </Typography>
                            {r.priority && <PriorityChip priority={r.priority} />}
                          </Box>
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap', py: 0.625, px: 1 }}>
                          <Typography
                            component="span"
                            sx={{ fontSize: 12, color: 'text.disabled', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing: '0.02em' }}
                          >
                            {r.referenceId}
                          </Typography>
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap', py: 0.625, px: 1 }}>
                          <Typography component="span" sx={{ fontSize: 13, color: 'text.secondary' }}>
                            {fmtLastAttempt(r)}
                          </Typography>
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap', py: 0.625, px: 1, width: '1%' }} align="right">
                          <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 0.5 }}>
                            <SecondaryButton
                              size="small"
                              startIcon={<VisibilityIcon sx={{ fontSize: 12 }} />}
                              onClick={() => openLead(r.id)}
                              disabled={fetchingLead}
                              sx={{ minHeight: 30, fontSize: 12, px: 1.25, ...secondaryNeutralSx }}
                            >
                              View
                            </SecondaryButton>
                            <PrimaryButton
                              size="small"
                              startIcon={<AutorenewIcon sx={{ fontSize: 12 }} />}
                              onClick={() => openLead(r.id)}
                              disabled={fetchingLead}
                              sx={{ minHeight: 30, fontSize: 12, px: 1.25, ...WORK_TYPE_RESUME['Not Reachable'] }}
                            >
                              Resume
                            </PrimaryButton>
                          </Box>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </TableContainer>
          )}
        </Box>

        {/* ── Performance Summary ── */}
        <Box sx={{ minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <PerformanceSummaryTable data={performance} loading={!performance} subtitle={null} tableMaxHeight={400} onCellClick={handlePerformanceCellClick} />
        </Box>
      </Box>

      {/* ── Assigned Leads drawer ── */}
      <AssignedLeadsDrawer
        open={assignedOpen}
        onClose={() => setAssignedOpen(false)}
        preset={assignedPreset}
        onOpenLead={openAssignedLead}
        fetchingLead={fetchingLead}
      />

      {/* ── Performance Summary drilldown ── */}
      <PerformanceDrilldownDrawer
        open={drilldownOpen}
        onClose={() => setDrilldownOpen(false)}
        periodLabel={drilldownCtx?.periodLabel}
        metricLabel={drilldownCtx?.metricLabel}
        period={drilldownCtx?.period}
        metric={drilldownCtx?.metric}
        onOpenLead={openDrilldownLead}
      />
    </Box>
  );
}
