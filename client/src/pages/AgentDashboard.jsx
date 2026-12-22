import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Skeleton,
  Tooltip,
  Typography,
} from '@mui/material';
import { darken } from '@mui/material/styles';
import ContactsIcon from '@mui/icons-material/Contacts';
import EventAvailableIcon from '@mui/icons-material/EventAvailable';
import LocalFireDepartmentIcon from '@mui/icons-material/LocalFireDepartment';
import PhoneInTalkIcon from '@mui/icons-material/PhoneInTalk';
import PhoneMissedIcon from '@mui/icons-material/PhoneMissed';
import PhoneDisabledIcon from '@mui/icons-material/PhoneDisabled';
import PersonOffIcon from '@mui/icons-material/PersonOff';
import SendIcon from '@mui/icons-material/Send';
import VerifiedIcon from '@mui/icons-material/Verified';
import { useToast } from '../context/ToastContext.jsx';
import { CALL_ACTIVE, useAgent } from '../context/AgentContext.jsx';
import { useCachedFetch } from '../context/CacheContext.jsx';
import { registerAgentRefresh } from '../components/Layout.jsx';
import AssignedLeadsDrawer from '../components/workqueue/AssignedLeadsDrawer.jsx';
import PerformanceSummaryTable from '../components/dashboard/PerformanceSummaryTable.jsx';
import PerformanceDrilldownDrawer from '../components/dashboard/PerformanceDrilldownDrawer.jsx';
import NextBestActionCard from '../components/dashboard/NextBestActionCard.jsx';
import QueueTable, { QueueResumeButton, QueueTabButton } from '../components/dashboard/QueueTable.jsx';
import { fmtExact, timeAgo } from '../utils/relativeTime.js';
import { buildDashboardPerformance } from '../utils/performance.js';
import { SecondaryButton, StatusChip } from '../ui/mui/index.js';
import {
  fetchSummary,
  fetchCallbacks,
  fetchReadyToCall,
  fetchNextAction,
  fetchReport,
  fetchAssignedLeads,
} from '../api/dashboard.js';


// Work Queue: each row has one action, Resume, which takes the colour of its
// queue tab: Callbacks → deep orange, RNR → slate, Not Reachable → violet. It is a
// light tonal button that fills with that colour on row hover.
const QUEUE_COLOR = { Callback: '#C2410C', RNR: '#475569', 'Not Reachable': '#7C3AED' };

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
  ) : null;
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
  { key: 'rnrLeads',             label: 'RNR 6+',           icon: <PhoneMissedIcon sx={{ fontSize: 16 }} />,            tone: 'rnr',     preset: { bucket: 'rnrLeads', rnr: 'escalated' },
    hint: 'Your leads with more than 6 RNRs in total (any agent). They are called from here; Fetch Call no longer offers them.' },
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
    // From 1366px up every column is at least as wide as its one-line label (the rest is shared equally),
    // so no label wraps and all numbers sit on one baseline.
    '@media (min-width:1366px)': { gridTemplateColumns: `repeat(${KPI_DEFS.length}, minmax(max-content, 1fr))` },
  },
  gap: '12px',
};

// Client-side sorts over the rows already loaded. "Stalest first" puts the lead that has waited
// longest on top (oldest due time / oldest last attempt, never-attempted first).
const ts = (v) => {
  const t = v ? new Date(v).getTime() : NaN;
  return Number.isNaN(t) ? 0 : t;
};
const callbackTime = (c) => ts(c.dueAt) || ts(`${c.callbackDate || ''} ${c.callbackTime || ''}`.trim());
const CALLBACK_SORTS = [
  { value: 'stalest', label: 'Stalest first', compare: (a, b) => callbackTime(a) - callbackTime(b) },
  { value: 'recent', label: 'Most recent first', compare: (a, b) => callbackTime(b) - callbackTime(a) },
];
const ATTEMPT_SORTS = [
  { value: 'stalest', label: 'Stalest first', compare: (a, b) => ts(a.lastCallAt) - ts(b.lastCallAt) },
  { value: 'recent', label: 'Most recent first', compare: (a, b) => ts(b.lastCallAt) - ts(a.lastCallAt) },
];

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
    async () => fetchAssignedLeads({ rnr: 'bucket-1', pageSize: 50 }),
    []
  );
  // RNR Bucket 2: the lead's first RNR day is over (6 or fewer RNRs).
  const fetchRnr2QueueCb = useCallback(
    async () => fetchAssignedLeads({ rnr: 'bucket-2', pageSize: 50 }),
    []
  );
  // Separate Not Reachable queue fetch — a genuinely DIFFERENT backend filter
  // (rnr:'not-reachable'). NOT derived by filtering the RNR result in React.
  const fetchNotReachableQueueCb = useCallback(
    async () => fetchAssignedLeads({ rnr: 'not-reachable', pageSize: 50 }),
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
  const { data: rnr2Queue, error: rnr2Error, refetch: refetchRnr2Queue } = useCachedFetch('agent-dashboard-rnr2-queue', fetchRnr2QueueCb, { refetchInterval: 30000 });
  const { data: notReachableQueue, error: notReachableError, refetch: refetchNotReachableQueue } = useCachedFetch('agent-dashboard-not-reachable-queue', fetchNotReachableQueueCb, { refetchInterval: 30000 });
  const { data: readyLeads, refetch: refetchReady } = useCachedFetch('agent-dashboard-ready-to-call', fetchReadyToCallCb, { refetchInterval: 30000 });
  const { data: performance, error: performanceError, refetch: refetchPerformance } = useCachedFetch('agent-dashboard-report', fetchReportCb, { refetchInterval: 30000 });

  const refresh = () => {
    // The refetchers reject when their request fails; without this catch the click ended in an unhandled
    // rejection and no feedback. Each panel also shows its own error state.
    Promise.all([refetchSummary(), refetchNextAction(), refetchCallbacks(), refetchRnrQueue(), refetchRnr2Queue(), refetchNotReachableQueue(), refetchReady(), refetchPerformance()]).then(
      () => push('Dashboard refreshed', 'success'),
      () => push('Could not refresh the dashboard. Please try again.', 'danger')
    );
  };

  // Unregister on unmount. Without the cleanup the module-level bridge in
  // Layout.jsx keeps pointing at the previous session's refresh closure after
  // logout, so the next agent's Refresh button would fire the old fetches.
  useEffect(() => {
    registerAgentRefresh(refresh);
    return () => registerAgentRefresh(null);
  }, [refresh]);

  // The drawer reports the live total of the bucket it was opened for. If the KPI tile shows
  // something else, the dashboard data is stale: refetch every panel once (the signature guard
  // stops a loop if the two keep disagreeing for a real reason).
  const driftRef = useRef('');
  const handleDrawerTotal = useCallback((total) => {
    const shown = summary?.[assignedKey];
    if (typeof shown !== 'number' || shown === total) { driftRef.current = ''; return; }
    const sig = `${assignedKey}:${shown}:${total}`;
    if (driftRef.current === sig) return;
    driftRef.current = sig;
    refetchSummary(); refetchCallbacks(); refetchRnrQueue(); refetchRnr2Queue(); refetchNotReachableQueue(); refetchReady();
  }, [summary, assignedKey, refetchSummary, refetchCallbacks, refetchRnrQueue, refetchRnr2Queue, refetchNotReachableQueue, refetchReady]);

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

  // Fetch Next on the banner: always the next fresh ready lead, never a specific callback.
  const fetchNextReady = useCallback(async () => {
    const ok = await fetchCall();
    if (ok) onGoToWorkspace();
  }, [fetchCall, onGoToWorkspace]);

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

  // ── Queue table columns (shared QueueTable: fixed widths, sticky header, row click) ──
  const nameCell = (r) => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
      <Typography component="span" title={r.studentName} sx={{ fontSize: 14, fontWeight: 700, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {r.studentName}
      </Typography>
      {r.priority && <PriorityChip priority={r.priority} />}
    </Box>
  );
  const idCell = (r) => (
    <Typography component="span" sx={{ fontSize: 12, color: 'text.disabled', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing: '0.02em' }}>
      {r.referenceId}
    </Typography>
  );
  const actionCell = (color) => (r) => (
    <QueueResumeButton color={color} onClick={() => openLead(r.id)} disabled={fetchingLead} />
  );
  const lastAttemptCell = (r) => (
    r.lastCallAt ? (
      <Tooltip title={fmtExact(r.lastCallAt)} placement="top" enterDelay={300}>
        <Typography component="span" sx={{ fontSize: 13, color: 'text.secondary' }}>{timeAgo(r.lastCallAt)}</Typography>
      </Tooltip>
    ) : (
      <Typography component="span" sx={{ fontSize: 13, color: 'text.disabled' }}>Ready to retry</Typography>
    )
  );
  // Every row in a tab is the tab's own type (Callback / RNR / Not Reachable), so there is no Type column.
  const callbackColumns = [
    { key: 'student', label: 'Student', width: '30%', render: nameCell },
    { key: 'lead', label: 'Lead ID', width: '16%', render: idCell },
    { key: 'due', label: 'Due / Retry', width: '20%', render: (c) => (
      <Typography component="span" sx={{ fontSize: 13, fontWeight: c._tone === 'error' ? 600 : 400, color: c._tone === 'error' ? 'error.main' : 'text.secondary' }}>
        {fmtDue(c)}
      </Typography>
    ) },
    { key: 'status', label: 'Status', width: '16%', render: (c) => {
      const statusSx = c._tone === 'error'
        ? { color: '#B91C1C', bgcolor: '#FEF2F2', borderColor: '#FECACA' }
        : c._tone === 'warning'
          ? { color: '#B45309', bgcolor: '#FFFBEB', borderColor: '#FDE68A' }
          : { color: '#374151', bgcolor: 'action.hover', borderColor: '#e5e7eb' };
      return (
        <Box component="span" sx={{ display: 'inline-flex', verticalAlign: '1px' }}>
          <StatusChip
            status={c._status}
            tone={c._tone === 'error' ? 'danger' : c._tone === 'warning' ? 'warning' : 'neutral'}
            dot={false}
            sx={{ height: 20, borderRadius: '8px', border: '1px solid', fontSize: 11, fontWeight: 600, '& .MuiChip-label': { px: 1, position: 'relative', top: '1px' }, ...statusSx }}
          />
        </Box>
      );
    } },
    { key: 'action', label: 'Action', width: '18%', align: 'right', render: actionCell(QUEUE_COLOR.Callback) },
  ];
  const attemptColumns = (color) => [
    { key: 'student', label: 'Student', width: '36%', render: nameCell },
    { key: 'lead', label: 'Lead ID', width: '18%', render: idCell },
    { key: 'last', label: 'Last attempt', width: '26%', render: lastAttemptCell },
    { key: 'action', label: 'Action', width: '20%', align: 'right', render: actionCell(color) },
  ];
  const noteFor = (rows, total) => (total > rows.length ? `${rows.length} of ${total} loaded` : null);

  const overdueCount = cbOverdue.length + cbUnscheduled.length;
  const todayCount = cbToday.length;
  const cbTotal = allCallbacks.length;

  /* ── RNR queue — leads whose latest disposition is RNR (separate surface,
     separate count; never derived from Callback data or Not Reachable) ── */
  const rnrRows = rnrQueue?.rows || [];
  const rnrTotal = rnrQueue?.total ?? rnrRows.length;
  const rnr2Rows = rnr2Queue?.rows || [];
  const rnr2Total = rnr2Queue?.total ?? rnr2Rows.length;

  /* ── Not Reachable queue — leads whose latest disposition is
     "Switched Off / Not Reachable". Its own backend filter and its own
     count; never derived from the RNR result. ── */
  const notReachableRows = notReachableQueue?.rows || [];
  const notReachableTotal = notReachableQueue?.total ?? notReachableRows.length;

  return (
    <Box sx={(t) => ({ height: '100%', minHeight: 0, overflowY: 'auto', p: '16px 24px 24px', display: 'flex', flexDirection: 'column', gap: '16px', bgcolor: darken(t.palette.background.default, t.palette.mode === 'dark' ? 0 : 0.025) })}>

      {/* ── 1 · Compact top action bar ── */}
      {summaryError && (
        <Alert severity="error" sx={{ flexShrink: 0 }} action={<SecondaryButton size="small" onClick={refresh}>Retry</SecondaryButton>}>
          {summaryError}
        </Alert>
      )}

      {/* ── 2 · Next Best Action — compact strip ── */}
      <Box sx={{ flexShrink: 0 }}>
        <NextBestActionCard
          action={nextAction}
          student={lead}
          callActive={callActive}
          disabled={fetchingLead || restoringCall}
          readyCount={summary?.readyToCall}
          onAction={runNextAction}
          onFetchNext={fetchNextReady}
          onReturnToCall={onGoToWorkspace}
        />
      </Box>

      {/* Compact workload shortcuts: all cards visible, no carousel. */}
      <Box sx={{ ...KPI_STRIP_SX, flexShrink: 0 }} aria-label="Workload shortcuts">
        <Box sx={KPI_TRACK_SX}>
          {KPI_DEFS.map((kpi) => {
            const value = summary?.[kpi.key] ?? 0;
            const tone = KPI_TONE[kpi.tone];
            const active = assignedOpen && assignedKey === kpi.key; // the tile whose drawer is open
            return (
              <Box
                key={kpi.key}
                role="button"
                tabIndex={0}
                aria-pressed={active}
                onClick={() => handleKpiClick(kpi)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleKpiClick(kpi); } }}
                title={kpi.hint ? `${kpi.hint}\nClick to open them in Assigned Leads.` : `Open ${kpi.label.toLowerCase()} in Assigned Leads`}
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
                  borderColor: active ? 'text.disabled' : 'divider',
                  borderRadius: '12px',
                  boxShadow: (t) => t.shadows[1],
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
                  <Box sx={{ mt: 0.25, fontSize: 10.5, lineHeight: 1.15, fontWeight: 500, color: 'text.secondary', whiteSpace: 'normal', minHeight: '2.3em', '@media (min-width:1366px)': { whiteSpace: 'nowrap', minHeight: 0 } }}>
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
          gap: '16px',
          alignItems: 'stretch',
          flex: '0 0 auto',
          minHeight: 420, // height follows the Performance card's content; the queue card stretches to match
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
            borderRadius: '12px',
            bgcolor: 'background.paper',
            boxShadow: (t) => t.shadows[1],
            overflow: 'hidden',
          }}
        >
          {/* Queue switcher: button-style tabs. Purely a display toggle; each queue keeps its own data and count. */}
          <Box sx={{ height: 48, px: 2, display: 'flex', alignItems: 'center', borderBottom: 1, borderColor: 'divider', flexShrink: 0 }}>
            <Box role="tablist" aria-label="Work queues" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'nowrap', width: '100%' }}>
              <QueueTabButton
                label="Callbacks"
                icon={<EventAvailableIcon />}
                color={QUEUE_COLOR.Callback}
                count={callbacks ? cbTotal : '…'}
                active={queueTab === 'callbacks'}
                onClick={() => setQueueTab('callbacks')}
              />
              <QueueTabButton
                label="RNR 1"
                icon={<PhoneMissedIcon />}
                color={QUEUE_COLOR.RNR}
                count={rnrQueue ? rnrTotal : '…'}
                active={queueTab === 'rnr'}
                onClick={() => setQueueTab('rnr')}
              />
              <QueueTabButton
                label="RNR 2"
                icon={<PhoneMissedIcon />}
                color={QUEUE_COLOR.RNR}
                count={rnr2Queue ? rnr2Total : '…'}
                active={queueTab === 'rnr-2'}
                onClick={() => setQueueTab('rnr-2')}
              />
              <QueueTabButton
                label="Not Reachable"
                icon={<PhoneDisabledIcon />}
                color={QUEUE_COLOR['Not Reachable']}
                count={notReachableQueue ? notReachableTotal : '…'}
                active={queueTab === 'not-reachable'}
                onClick={() => setQueueTab('not-reachable')}
              />
              {queueTab === 'callbacks' && (overdueCount > 0 || todayCount > 0) && (
                <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
                  {overdueCount > 0 && (
                    <StatusChip status={`${overdueCount} overdue`} tone="danger" dot={false} sx={{ height: 18, borderRadius: '8px', fontSize: 10.5, fontWeight: 600, bgcolor: '#FEF2F2', color: '#B91C1C' }} />
                  )}
                  {todayCount > 0 && (
                    <StatusChip status={`${todayCount} today`} tone="warning" dot={false} sx={{ height: 18, borderRadius: '8px', fontSize: 10.5, fontWeight: 600, bgcolor: '#FFFBEB', color: '#B45309' }} />
                  )}
                </Box>
              )}
            </Box>
          </Box>

          {queueTab === 'callbacks' && (
            callbacksError ? (
              <Box sx={{ p: 2 }}><QueueError message={callbacksError} onRetry={refetchCallbacks} /></Box>
            ) : !callbacks ? (
              <Box sx={{ p: 2 }}><QueueSkeleton /></Box>
            ) : (
              <QueueTable
                key="callbacks"
                ariaLabel="Callbacks"
                columns={callbackColumns}
                rows={allCallbacks}
                onRowClick={(c) => openLead(c.id)}
                rowDisabled={fetchingLead}
                sortOptions={CALLBACK_SORTS}
                defaultSort="stalest"
                emptyText="No callbacks — nothing to resume right now."
              />
            )
          )}

          {/* ── RNR table — a SEPARATE queue: leads currently in RNR workload
                 (rnr.service 'current' set). Never merged with the Callback table. ── */}
          {queueTab === 'rnr' && (
            rnrError ? (
              <Box sx={{ p: 2 }}><QueueError message={rnrError} onRetry={refetchRnrQueue} /></Box>
            ) : !rnrQueue ? (
              <Box sx={{ p: 2 }}><QueueSkeleton rows={2} /></Box>
            ) : (
              <QueueTable
                key="rnr"
                ariaLabel="RNR"
                columns={attemptColumns(QUEUE_COLOR.RNR)}
                rows={rnrRows}
                onRowClick={(r) => openLead(r.id)}
                rowDisabled={fetchingLead}
                sortOptions={ATTEMPT_SORTS}
                defaultSort="stalest"
                note={noteFor(rnrRows, rnrTotal)}
                emptyText="No RNR leads — nothing to retry right now."
              />
            )
          )}

          {/* ── RNR Bucket 2 — same columns, leads past their first RNR day ── */}
          {queueTab === 'rnr-2' && (
            rnr2Error ? (
              <Box sx={{ p: 2 }}><QueueError message={rnr2Error} onRetry={refetchRnr2Queue} /></Box>
            ) : !rnr2Queue ? (
              <Box sx={{ p: 2 }}><QueueSkeleton rows={2} /></Box>
            ) : (
              <QueueTable
                key="rnr-2"
                ariaLabel="RNR bucket 2"
                columns={attemptColumns(QUEUE_COLOR.RNR)}
                rows={rnr2Rows}
                onRowClick={(r) => openLead(r.id)}
                rowDisabled={fetchingLead}
                sortOptions={ATTEMPT_SORTS}
                defaultSort="stalest"
                note={noteFor(rnr2Rows, rnr2Total)}
                emptyText="Nothing in RNR 2 right now."
              />
            )
          )}

          {/* ── Not Reachable table — its own queue and backend filter ('not-reachable'),
                 never derived from the RNR result and never merged with Callbacks. ── */}
          {queueTab === 'not-reachable' && (
            notReachableError ? (
              <Box sx={{ p: 2 }}><QueueError message={notReachableError} onRetry={refetchNotReachableQueue} /></Box>
            ) : !notReachableQueue ? (
              <Box sx={{ p: 2 }}><QueueSkeleton rows={2} /></Box>
            ) : (
              <QueueTable
                key="not-reachable"
                ariaLabel="Not Reachable"
                columns={attemptColumns(QUEUE_COLOR['Not Reachable'])}
                rows={notReachableRows}
                onRowClick={(r) => openLead(r.id)}
                rowDisabled={fetchingLead}
                sortOptions={ATTEMPT_SORTS}
                defaultSort="stalest"
                note={noteFor(notReachableRows, notReachableTotal)}
                emptyText="No Not Reachable leads — nothing to retry right now."
              />
            )
          )}
        </Box>

        {/* ── Performance Summary ── */}
        <Box sx={{ minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <PerformanceSummaryTable cohesive data={performance} loading={!performance && !performanceError} error={performance ? null : performanceError} onRetry={() => refetchPerformance().catch(() => {})} subtitle={null} tableMaxHeight="none" onCellClick={handlePerformanceCellClick} />
        </Box>
      </Box>

      {/* ── Assigned Leads drawer ── */}
      <AssignedLeadsDrawer
        open={assignedOpen}
        onClose={() => setAssignedOpen(false)}
        preset={assignedPreset}
        onOpenLead={openAssignedLead}
        fetchingLead={fetchingLead}
        onTotal={handleDrawerTotal}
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
