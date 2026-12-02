import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Alert, Box, ButtonBase, Collapse, Skeleton, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography, useMediaQuery } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ContactsIcon from '@mui/icons-material/Contacts';
import ForumIcon from '@mui/icons-material/Forum';
import HowToRegIcon from '@mui/icons-material/HowToReg';
import DescriptionIcon from '@mui/icons-material/Description';
import PaymentIcon from '@mui/icons-material/Payment';
import AssignmentIcon from '@mui/icons-material/Assignment';
import FlightTakeoffIcon from '@mui/icons-material/FlightTakeoff';
import PhoneMissedIcon from '@mui/icons-material/PhoneMissed';
import EventAvailableIcon from '@mui/icons-material/EventAvailable';
import EventIcon from '@mui/icons-material/Event';
import AlarmIcon from '@mui/icons-material/Alarm';
import EventNoteIcon from '@mui/icons-material/EventNote';
import CallReceivedIcon from '@mui/icons-material/CallReceived';
import ChecklistIcon from '@mui/icons-material/Checklist';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import { fetchCounselorDashboard } from '../../api/counselor.js';
import { fetchReport } from '../../api/dashboard.js';
import { fetchMyTasks, updateMyTaskStatus } from '../../api/tasks.js';
import { useCache, useCachedFetch } from '../../context/CacheContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import StatusChip from '../../ui/mui/StatusChip.jsx';
import PrimaryButton from '../../ui/mui/PrimaryButton.jsx';
import SecondaryButton from '../../ui/mui/SecondaryButton.jsx';
import PerformanceSummaryTable from '../dashboard/PerformanceSummaryTable.jsx';
import { asArray } from '../../utils/asArray.js';

/* ═══════════════════════════════════════════════════════════════════════
   COUNSELOR QUEUE DASHBOARD — the Counselor Workspace "Home" screen,
   shown while no student is loaded.

   The Work Queue table (a client-side re-filter of the same rows My
   Students already shows, paginated, sortable and searchable) was removed:
   it duplicated a page that already exists and did it worse. KPI tiles
   that have an exact, already-shipped counting rule now deep-link straight
   into My Students with that same filter applied server-side, so the tile's
   number and the filtered list always agree. Tiles whose backing count
   comes from a different data source than the Lead fields My Students
   filters on (Documents/Payments/Applications — see the counting note
   below) are informational only rather than linking to a filter that could
   silently show a different set than the number promised.

   Data sources (existing endpoints):
     GET /counselor/dashboard   → fetchCounselorDashboard()  (KPI totals)
     GET /tasks/mine            → fetchMyTasks()  (My Tasks panel)
     GET /agent/dashboard/report → fetchReport() (Performance Summary — the
       same generic per-user call-activity report the Agent Dashboard uses)
   ═══════════════════════════════════════════════════════════════════════ */

const KPI_TONE = {
  primary: { color: 'primary.main', tint: 'primary.soft' },
  info:    { color: 'info.main',    tint: 'info.soft' },
  warning: { color: 'warning.main', tint: 'warning.soft' },
  danger:  { color: 'error.main',   tint: 'error.soft' },
  violet:  { color: 'secondary.main', tint: 'secondary.soft' },
  neutral: { color: 'text.secondary', tint: 'action.hover' },
};

// deepLink params map 1:1 onto CounselorMyStudents' fetch params and mirror
// getCounselorDashboard's own counting rule exactly (registration.inProgress
// / visa.inProgress — real Lead fields, no extra gate), so the tile's number
// and the filtered list total never disagree.
//
// Documents Pending / Payments Pending / Applications Active are NOT linked:
// their dashboard counts come from the Document/Payment collections (or the
// `applications[]` sub-document array), not the single `documentStatus` /
// `applicationStatus` Lead fields My Students filters on — a real,
// pre-existing split in the data model. Linking them to a same-named field
// filter would silently show a different count than the tile, which is
// exactly the mismatch bug already found and fixed once for this dashboard;
// better to leave them informational than reintroduce it in a new form.
const KPI_DEFS = (d) => [
  { key: 'total',        label: 'Total Students',        icon: <ContactsIcon sx={{ fontSize: 16 }} />,      tone: 'primary', value: d.totalAssignedStudents ?? 0, deepLink: {} },
  { key: 'counseling',   label: 'Counseling In Progress', icon: <ForumIcon sx={{ fontSize: 16 }} />,         tone: 'info',    value: d.counseling?.inProgress ?? 0, deepLink: { journeyStage: 'in-progress', label: 'Counseling In Progress' } },
  { key: 'registration', label: 'Registration Active',    icon: <HowToRegIcon sx={{ fontSize: 16 }} />,      tone: 'warning', value: d.registration?.inProgress ?? 0, deepLink: { registrationStatus: 'active', label: 'Registration Active' } },
  { key: 'documents',    label: 'Documents Pending',      icon: <DescriptionIcon sx={{ fontSize: 16 }} />,   tone: 'danger',  value: d.documents?.pending ?? 0 },
  { key: 'payments',     label: 'Payments Pending',       icon: <PaymentIcon sx={{ fontSize: 16 }} />,       tone: 'warning', value: d.payments?.pending ?? 0 },
  { key: 'applications', label: 'Applications Active',    icon: <AssignmentIcon sx={{ fontSize: 16 }} />,    tone: 'info',    value: d.applications?.inProgress ?? 0 },
  { key: 'visa',         label: 'Visa In Progress',       icon: <FlightTakeoffIcon sx={{ fontSize: 16 }} />, tone: 'violet',  value: d.visa?.inProgress ?? 0, deepLink: { visaStatus: 'active', label: 'Visa In Progress' } },
  { key: 'dueToday',     label: 'Callbacks Due Today',    icon: <EventAvailableIcon sx={{ fontSize: 16 }} />, tone: 'warning', value: d.followUps?.dueToday ?? 0, followUpTab: 'today' },
  { key: 'overdue',      label: 'Overdue Callbacks',      icon: <PhoneMissedIcon sx={{ fontSize: 16 }} />,   tone: 'danger',  value: d.followUps?.overdue ?? 0, followUpTab: 'overdue' },
];

// Journey order for the strip, and the two callback alerts shown beside it.
const JOURNEY_KEYS = ['total', 'counseling', 'registration', 'documents', 'payments', 'applications', 'visa'];
const ALERT_KEYS = ['dueToday', 'overdue'];
// One-word labels keep the strip on a single row at laptop widths; the full
// label stays in each tile's tooltip.
const SHORT_LABEL = {
  total: 'Total', counseling: 'Counseling', registration: 'Registration', documents: 'Documents',
  payments: 'Payments', applications: 'Applications', visa: 'Visa', dueToday: 'Due today', overdue: 'Overdue',
};
const SHORT_SUB = {
  total: 'students', counseling: 'in progress', registration: 'active', documents: 'pending',
  payments: 'pending', applications: 'active', visa: 'in progress', dueToday: 'callbacks', overdue: 'callbacks',
};

const FOLLOW_UP_TABS = [
  { id: 'overdue',  label: 'Overdue',   icon: <AlarmIcon sx={{ fontSize: 13 }} /> },
  { id: 'today',    label: 'Due Today', icon: <EventAvailableIcon sx={{ fontSize: 13 }} /> },
  { id: 'upcoming', label: 'Upcoming',  icon: <EventIcon sx={{ fontSize: 13 }} /> },
];

const fmtDue = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

// Same row shape as CounselorFollowUps.jsx's CallbackRow, condensed for the
// dashboard's smaller panel — same fields (studentName, mobile, referenceId,
// dueAt), same click-to-open behavior.
function FollowUpRow({ item, onOpen }) {
  return (
    <Box
      role="button" tabIndex={0}
      onClick={() => onOpen?.(item)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen?.(item); } }}
      sx={{
        display: 'flex', alignItems: 'center', gap: 1, px: 1.25, py: 0.875,
        borderBottom: 1, borderColor: 'divider', cursor: 'pointer',
        '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      <Box sx={{ width: 26, height: 26, borderRadius: '50%', bgcolor: 'primary.soft', color: 'primary.main', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, flexShrink: 0 }}>
        {String(item.studentName || '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography noWrap sx={{ fontSize: 12, fontWeight: 600 }}>{item.studentName || 'Unknown'}</Typography>
        <Typography noWrap sx={{ fontSize: 10.5, color: 'text.secondary' }}>{item.referenceId || ''}</Typography>
      </Box>
      <Typography sx={{ fontSize: 10.5, color: 'text.disabled', flexShrink: 0 }}>{fmtDue(item.dueAt)}</Typography>
    </Box>
  );
}

const DEFAULT_CALLBACKS = { dueNow: [], upcoming: [], overdue: [], today: [], pendingCount: 0, overdueCount: 0 };

const PRIORITY_TONE = { P1: 'danger', P2: 'warning', P3: 'neutral' };

// My Tasks — the same Task model that drives Supervisor's SLA-breach alerts,
// scoped to this counselor's own assignments (GET /tasks/mine). Previously
// invisible anywhere in the counselor's own workspace; a counselor could be
// escalated on in Supervisor Alerts for a task they had no way to see.
function TaskRow({ task, onDone, completing }) {
  const overdue = task.dueAt && !['done', 'cancelled'].includes(task.status) && new Date(task.dueAt).getTime() < Date.now();
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.25, py: 0.875, borderBottom: 1, borderColor: 'divider' }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
          <StatusChip status={task.priority} tone={PRIORITY_TONE[task.priority] || 'neutral'} dot={false} size="small" sx={{ height: 17, fontSize: 9.5, fontWeight: 700, '& .MuiChip-label': { px: 0.6 } }} />
          <Typography noWrap sx={{ fontSize: 12, fontWeight: 600, color: 'text.primary' }}>{task.title}</Typography>
        </Box>
        <Typography noWrap sx={{ fontSize: 10.5, color: overdue ? 'error.main' : 'text.secondary', mt: 0.25 }}>
          {task.lead?.studentName ? `${task.lead.studentName} · ` : ''}{task.dueAt ? `Due ${fmtDue(task.dueAt)}` : 'No due date'}{overdue ? ' · Overdue' : ''}
        </Typography>
      </Box>
      <SecondaryButton
        size="small"
        startIcon={<CheckCircleOutlineIcon sx={{ fontSize: 13 }} />}
        onClick={() => onDone(task.id)}
        disabled={completing}
        sx={{ minHeight: 24, fontSize: 10.5, px: 1, flexShrink: 0 }}
      >
        Done
      </SecondaryButton>
    </Box>
  );
}

const ATTENTION_PRIORITY = {
  overdue: { label: 'Overdue', tone: 'danger' }, today: { label: 'Due today', tone: 'warning' },
  blocker: { label: 'Stage requirement', tone: 'warning' }, inactive: { label: 'Inactivity review', tone: 'neutral' },
  upcoming: { label: 'Upcoming', tone: 'neutral' },
};
const attentionDate = (value, timezone) => new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: timezone,
}).format(new Date(value));

function NeedsAttention({ data, loading, error, pending, priority, onFilter, onRetry, onPage, onNavigate, callActive }) {
  const [expanded, setExpanded] = useState(true);
  const panelId = useId();
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const timezone = data?.timezone || 'Asia/Kolkata';
  const busy = loading || (pending && !error);
  const current = data && !pending;
  const total = data?.total ?? (priority === 'all' ? data?.summary.totalActions : data?.summary.byPriority[priority]) ?? 0;
  const selectCategory = category => { onFilter(category); setExpanded(true); };
  const optionalColumn = { display: { xs: 'none', md: 'table-cell' } };
  const dateText = item => item.dueAt || item.lastActivityAt
    ? `${item.dueAt ? 'Due' : 'Last activity'} ${attentionDate(item.dueAt || item.lastActivityAt, timezone)}` : 'Not recorded';

  return (
    <Box component="section" aria-label="Needs Attention" aria-busy={busy}
      sx={{ border: 1, borderColor: 'divider', borderRadius: 1.5, bgcolor: 'background.paper', mb: 1.5, flexShrink: 0, minWidth: 0, maxWidth: '100%' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.5 }}>
        <Box component="h2" sx={{ m: 0, flex: 1, minWidth: 0 }}>
          <ButtonBase type="button" aria-label="Needs Attention" aria-expanded={expanded} aria-controls={panelId}
            aria-describedby={`${panelId}-counts`} onClick={() => setExpanded(value => !value)}
            sx={{ width: '100%', minHeight: 44, justifyContent: 'flex-start', textAlign: 'left', gap: 0.75, borderRadius: 1,
              '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}>
            <ExpandMoreIcon aria-hidden="true" sx={{ fontSize: 20, flexShrink: 0,
              transform: expanded ? 'rotate(0deg)' : 'rotate(-90deg)', transition: reduceMotion ? 'none' : 'transform 180ms ease' }} />
            <Box component="span" sx={{ display: 'flex', alignItems: 'baseline', gap: 1, flexWrap: 'wrap', minWidth: 0 }}>
              <Typography component="span" sx={{ fontSize: 14, fontWeight: 700 }}>Needs Attention</Typography>
              <Typography component="span" id={`${panelId}-counts`} sx={{ fontSize: 11.5, color: 'text.secondary', fontWeight: 400 }}>
                {data ? `${data.partial ? 'At least ' : ''}${data.summary.totalActions} ${data.summary.totalActions === 1 ? 'action' : 'actions'} · ${data.summary.uniqueStudents} ${data.summary.uniqueStudents === 1 ? 'student' : 'students'}` : busy ? 'Loading counts...' : 'Counts unavailable'}
              </Typography>
            </Box>
          </ButtonBase>
        </Box>
        <SecondaryButton size="small" onClick={onRetry} disabled={busy} sx={{ minHeight: 36, flexShrink: 0 }}>Refresh</SecondaryButton>
      </Box>
      {busy && !data && !expanded && <Box role="status" aria-label="Loading attention queue" sx={{ px: 1.5 }}><Skeleton height={24} /></Box>}
      <Box role="group" aria-label="Filter attention actions" sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, px: 1.5, pb: 1 }}>
        {[['all', { label: 'All', tone: 'neutral' }], ...Object.entries(ATTENTION_PRIORITY)].map(([key, cfg]) => (
          <StatusChip key={key} dot={false} tone={cfg.tone} variant={priority === key ? 'filled' : 'outlined'}
            status={`${cfg.label}: ${data ? (key === 'all' ? data.summary.totalActions : data.summary.byPriority[key] || 0) : '\u2014'}`}
            onClick={() => selectCategory(key)} disabled={!data} aria-pressed={priority === key}
            sx={{ height: { xs: 32, sm: 26 }, fontSize: 11, fontWeight: priority === key ? 700 : 500,
              '& .MuiChip-label': { px: 0.9 } }} />
        ))}
      </Box>
      {error && <Alert severity="error" sx={{ fontSize: 12, py: 0.25 }} action={<SecondaryButton size="small" onClick={onRetry} disabled={busy}>Retry</SecondaryButton>}>
        Could not refresh Needs Attention.{current ? ' Showing the last loaded queue.' : data ? ' Showing the last loaded counts.' : ''}
      </Alert>}
      {data?.partial && <Alert severity="warning" sx={{ fontSize: 12, py: 0.25 }} action={<SecondaryButton size="small" onClick={onRetry} disabled={busy}>Retry</SecondaryButton>}>
        Partial queue. {data.warnings.join(' ')}
      </Alert>}
      <Collapse id={panelId} in={expanded} timeout={reduceMotion ? 0 : 180} mountOnEnter unmountOnExit>
        <Typography sx={{ px: 1.5, py: 0.75, fontSize: 11, color: 'text.secondary', borderTop: 1, borderColor: 'divider' }}>
          All times in {timezone}. Actions retain their priority order within each category.
        </Typography>
        {busy && !current ? <Box role="status" aria-label="Loading attention queue" sx={{ px: 1.5, minHeight: 240 }}>
          {Array.from({ length: 5 }, (_, index) => <Skeleton key={index} height={42} />)}
        </Box> : !current ? !error && <Typography sx={{ p: 1.5, fontSize: 12 }}>The attention queue is unavailable. Use Refresh to try again.</Typography>
          : data.items.length === 0 ? <Typography role="status" sx={{ px: 1.5, py: 2, fontSize: 12, color: 'text.secondary' }}>
            {data.partial ? 'No actions found in the available data.' : priority === 'all' ? 'No actions need attention right now.' : 'No actions in this category.'}
          </Typography> : (
            <TableContainer role="region" aria-label="Attention actions table" tabIndex={0}
              sx={{ overflowX: 'auto', width: '100%', maxWidth: '100%', '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}>
              <Table size="small" aria-label="Needs Attention actions" sx={{ minWidth: { xs: 600, md: 860 }, tableLayout: 'fixed',
                '& th, & td': { px: 1.25, py: 0.75, verticalAlign: 'top', overflowWrap: 'anywhere' },
                '& th': { fontSize: 11, fontWeight: 700, color: 'text.secondary', bgcolor: 'action.hover' } }}>
                <TableHead><TableRow>
                  <TableCell sx={{ width: { xs: 130, md: '18%' } }}>Student</TableCell>
                  <TableCell sx={{ width: { xs: 220, md: '30%' } }}>Action / reason</TableCell>
                  <TableCell sx={{ ...optionalColumn, width: '12%' }}>Journey stage</TableCell>
                  <TableCell sx={{ ...optionalColumn, width: '16%' }}>Due / last activity</TableCell>
                  <TableCell sx={{ width: { xs: 110, md: '12%' } }}>Priority</TableCell>
                  <TableCell sx={{ width: { xs: 140, md: '12%' } }}>Action</TableCell>
                </TableRow></TableHead>
                <TableBody>{data.items.map((item, index) => <TableRow hover key={item.id}>
                  <TableCell id={`${panelId}-student-${index}`}>
                    <Typography sx={{ fontSize: 12, fontWeight: 600, lineHeight: 1.4 }}>{item.studentName}</Typography>
                    <Typography sx={{ fontSize: 10.5, color: 'text.secondary', mt: 0.25 }}>{item.referenceId || 'No reference recorded'}</Typography>
                  </TableCell>
                  <TableCell>
                    <Typography sx={{ fontSize: 10.5, fontWeight: 600, textTransform: 'capitalize', color: 'text.secondary' }}>{item.actionType}</Typography>
                    <Typography sx={{ fontSize: 12, lineHeight: 1.4 }}>{item.reason}</Typography>
                    <Typography sx={{ display: { xs: 'block', md: 'none' }, mt: 0.5, fontSize: 10.5, color: 'text.secondary' }}>{dateText(item)} ({timezone})</Typography>
                  </TableCell>
                  <TableCell sx={optionalColumn}><StatusChip dot={false} tone="neutral" status={item.stage.replaceAll('-', ' ')}
                    sx={{ height: 'auto', fontSize: 10.5, textTransform: 'capitalize', '& .MuiChip-label': { whiteSpace: 'normal', py: 0.25 } }} /></TableCell>
                  <TableCell sx={optionalColumn}><Typography sx={{ fontSize: 11, color: 'text.secondary', lineHeight: 1.4 }}>{dateText(item)}</Typography></TableCell>
                  <TableCell><StatusChip dot={false} status={ATTENTION_PRIORITY[item.priority]?.label || item.priority}
                    tone={ATTENTION_PRIORITY[item.priority]?.tone || 'neutral'}
                    sx={{ height: 'auto', fontSize: 10.5, '& .MuiChip-label': { whiteSpace: 'normal', py: 0.25 } }} /></TableCell>
                  <TableCell><SecondaryButton size="small" disabled={callActive} aria-describedby={`${panelId}-student-${index}`}
                    sx={{ minHeight: 36, fontSize: 11, px: 0.75, whiteSpace: 'normal' }}
                    onClick={() => onNavigate?.('my-students', { _id: item.studentId, tab: item.destination.tab })}>
                    {item.destination.label}
                  </SecondaryButton></TableCell>
                </TableRow>)}</TableBody>
              </Table>
            </TableContainer>
          )}
        {current && <Box sx={{ px: 1.25, py: 0.75, minHeight: 44, display: 'flex', gap: 0.75, justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography role="status" sx={{ fontSize: 11, color: 'text.secondary', mr: 'auto' }}>
            {total ? `Showing ${(data.page - 1) * data.limit + 1}-${(data.page - 1) * data.limit + data.items.length} of ${total} actions` : '0 matching actions'}
          </Typography>
          <SecondaryButton size="small" disabled={busy || data.page <= 1} onClick={() => onPage(data.page - 1)}>Previous actions</SecondaryButton>
          <Typography sx={{ fontSize: 11 }}>{data.page} / {data.pages}</Typography>
          <SecondaryButton size="small" disabled={busy || data.page >= data.pages} onClick={() => onPage(data.page + 1)}>Next actions</SecondaryButton>
        </Box>}
      </Collapse>
    </Box>
  );
}

export default function CounselorQueueDashboard({
  cbs = DEFAULT_CALLBACKS,
  callbacksLoading = false,
  onOpenStudent,
  onFetchStudent,
  onNavigate,
  fetchingStudent = false,
  callActive = false,
  studentsLoading = false,
}) {
  const [followUpTab, setFollowUpTab] = useState('overdue');
  const [completingTaskId, setCompletingTaskId] = useState(null);
  const [{ page: attentionPage, priority: attentionPriority }, setAttentionQuery] = useState({ page: 1, priority: 'all' });
  const attentionKey = `counselor-queue-dashboard:${attentionPriority}:${attentionPage}`;
  const { get: getCachedDashboard } = useCache();
  const lastDashboardKey = useRef(null);
  const { push } = useToast();

  const followUpItems = cbs[followUpTab] || [];

  const fetchTasksCb = useCallback(async () => fetchMyTasks({ status: 'open' }), []);
  const { data: myTasks, error: tasksError, loading: tasksLoading, refetch: refetchTasks } = useCachedFetch(
    'counselor-my-tasks', fetchTasksCb, { staleTime: 30_000, refetchInterval: 30_000 }
  );
  const taskRows = asArray(myTasks);

  const fetchDashboardCb = useCallback(async () => ({
    ...await fetchCounselorDashboard({ attentionPage, attentionLimit: 5, attentionPriority }),
    attentionRequestKey: attentionKey,
  }), [attentionPage, attentionPriority, attentionKey]);
  const { data: dashboard, loading: dashboardLoading, error: dashboardError, refetch: refetchDashboard } = useCachedFetch(
    attentionKey, fetchDashboardCb, { staleTime: 0, refetchInterval: 30_000 }
  );
  useEffect(() => {
    if (dashboard?.attentionRequestKey) lastDashboardKey.current = dashboard.attentionRequestKey;
  }, [dashboard]);
  // A failed category/page read must not turn unrelated workload counts into
  // zero. Resolve the fallback through the existing identity-scoped cache.
  const visibleDashboard = dashboard ?? getCachedDashboard(lastDashboardKey.current)?.data;

  const handleTaskDone = useCallback(async (taskId) => {
    setCompletingTaskId(taskId);
    try {
      await updateMyTaskStatus(taskId, 'done');
      await refetchTasks();
      await refetchDashboard();
    } catch (err) {
      push(err?.response?.data?.message || 'Could not update the task', 'danger');
    } finally {
      setCompletingTaskId(null);
    }
  }, [refetchTasks, refetchDashboard, push]);

  const fetchReportCb = useCallback(async () => fetchReport(), []);
  const { data: report, loading: reportLoading } = useCachedFetch(
    'counselor-queue-report', fetchReportCb, { refetchInterval: 60_000 }
  );

  const kpis = useMemo(() => KPI_DEFS(visibleDashboard || {}), [visibleDashboard]);
  const kpiByKey = useMemo(() => Object.fromEntries(kpis.map((k) => [k.key, k])), [kpis]);
  const [sideTab, setSideTab] = useState('followups');
  const showFollowUps = (tab) => { setFollowUpTab(tab); setSideTab('followups'); };

  // One-line summary of what needs doing today, from the same counts Needs Attention uses.
  const byPriority = visibleDashboard?.attention?.summary?.byPriority || {};
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const headline = typeof visibleDashboard?.readyToFetchStudents === 'number'
    ? [
      plural(visibleDashboard.readyToFetchStudents, 'student ready to fetch', 'students ready to fetch'),
      byPriority.overdue ? `${byPriority.overdue} overdue` : null,
      byPriority.blocker ? plural(byPriority.blocker, 'stage requirement', 'stage requirements') : null,
      byPriority.inactive ? `${byPriority.inactive} inactive` : null,
    ].filter(Boolean).join(' · ')
    : 'Workload across every student at the counseling stage';

  return (
    <Box sx={{ flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column', overflowY: 'auto', p: { xs: 1.5, md: 2 } }}>

      {/* ── Header: title + Fetch Student (still the primary action) ── */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, mb: 1.5, flexShrink: 0, flexWrap: 'wrap' }}>
        <Box>
          <Typography sx={{ fontSize: 17, fontWeight: 700, color: 'text.primary', letterSpacing: '-0.01em' }}>Counseling Queue</Typography>
          <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.25 }}>{headline}</Typography>
        </Box>
        <PrimaryButton
          startIcon={<CallReceivedIcon sx={{ fontSize: 14 }} />}
          onClick={onFetchStudent}
          disabled={fetchingStudent || callActive || studentsLoading}
          loading={fetchingStudent}
          sx={{ height: 36, px: 2.5 }}
        >
          {fetchingStudent ? 'Fetching…' : 'Fetch Student'}
        </PrimaryButton>
      </Box>

      {/* ── Student journey strip: Total, then the stages in order, then the two
             callback alerts. Same numbers and deep links as the old nine tiles. ── */}
      <Box sx={{ mb: 1.5, flexShrink: 0, display: 'flex', alignItems: 'stretch', flexWrap: 'wrap', gap: 1 }} aria-label="Counseling workload">
        <Box sx={{ flex: '1 1 480px', minWidth: 0, display: 'flex', flexWrap: 'wrap', border: 1, borderColor: 'divider', borderRadius: 1.5, bgcolor: 'background.paper', overflow: 'hidden' }}>
          {JOURNEY_KEYS.map((key, index) => {
            const kpi = kpiByKey[key];
            if (!kpi) return null;
            const tone = KPI_TONE[kpi.tone];
            const clickable = !!kpi.deepLink;
            const handleClick = () => onNavigate?.('my-students', kpi.deepLink);
            const isTotal = key === 'total';
            return (
              <Box
                key={key}
                role={clickable ? 'button' : undefined}
                tabIndex={clickable ? 0 : undefined}
                onClick={clickable ? handleClick : undefined}
                onKeyDown={clickable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleClick(); } } : undefined}
                title={clickable ? `Open My Students filtered by ${kpi.label.toLowerCase()}` : kpi.label}
                sx={{
                  flex: '1 1 84px', minWidth: 0, px: 1.25, py: 1,
                  cursor: clickable ? 'pointer' : 'default',
                  bgcolor: isTotal ? 'primary.soft' : 'transparent',
                  borderLeft: index === 0 ? 'none' : '1px solid', borderColor: 'divider',
                  transition: 'background-color 150ms ease',
                  '&:hover': clickable ? { bgcolor: 'action.hover' } : {},
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, color: tone.color }}>
                  {kpi.icon}
                  <Box sx={{ fontSize: 11.5, fontWeight: 600, color: 'text.secondary', lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{SHORT_LABEL[key]}</Box>
                </Box>
                <Box sx={{ mt: 0.4, display: 'flex', alignItems: 'baseline', gap: 0.6 }}>
                  <Box sx={{ fontSize: 22, fontWeight: 700, lineHeight: 1.05, fontVariantNumeric: 'tabular-nums', color: kpi.value || (dashboardLoading && !visibleDashboard) ? 'text.primary' : 'text.disabled' }}>
                    {dashboardLoading && !visibleDashboard ? '…' : kpi.value}
                  </Box>
                  <Box sx={{ fontSize: 10.5, color: 'text.disabled', whiteSpace: 'nowrap' }}>{SHORT_SUB[key]}</Box>
                </Box>
              </Box>
            );
          })}
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flex: '0 0 auto' }}>
          {ALERT_KEYS.map((key) => {
            const kpi = kpiByKey[key];
            if (!kpi) return null;
            const hot = kpi.value > 0;
            const tone = KPI_TONE[hot ? kpi.tone : 'neutral'];
            const active = sideTab === 'followups' && followUpTab === kpi.followUpTab;
            return (
              <Box
                key={key}
                role="button"
                tabIndex={0}
                onClick={() => showFollowUps(kpi.followUpTab)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showFollowUps(kpi.followUpTab); } }}
                title={`View ${kpi.label.toLowerCase()} in Follow-up Queue`}
                sx={{
                  display: 'flex', alignItems: 'center', gap: 1, px: 1.25, py: 1, minWidth: 124, cursor: 'pointer',
                  border: 1, borderColor: active || hot ? tone.color : 'divider', borderRadius: 1.5,
                  bgcolor: hot ? tone.tint : 'background.paper',
                  transition: 'border-color 150ms ease, background-color 150ms ease',
                  '&:hover': { borderColor: tone.color },
                }}
              >
                <Box sx={{ color: tone.color, display: 'flex' }}>{kpi.icon}</Box>
                <Box sx={{ minWidth: 0 }}>
                  <Box sx={{ fontSize: 22, fontWeight: 700, lineHeight: 1.05, color: hot ? tone.color : 'text.disabled', fontVariantNumeric: 'tabular-nums' }}>
                    {dashboardLoading && !visibleDashboard ? '…' : kpi.value}
                  </Box>
                  <Box sx={{ fontSize: 11, fontWeight: 600, color: 'text.secondary', lineHeight: 1.2, whiteSpace: 'nowrap' }}>{SHORT_LABEL[key]} <Box component="span" sx={{ fontWeight: 400, color: 'text.disabled' }}>{SHORT_SUB[key]}</Box></Box>
                </Box>
              </Box>
            );
          })}
        </Box>
      </Box>

      {/* ── Work area: Needs Attention (main list) beside a tabbed Follow-ups / My Tasks
             card on wide screens; stacked below 1536px. Performance sits underneath. ── */}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', xl: 'minmax(0, 2fr) minmax(0, 1fr)' }, gap: 1.25, alignItems: 'start', flexShrink: 0, mb: 1.25 }}>
        <NeedsAttention data={visibleDashboard?.attention} loading={dashboardLoading} error={dashboardError}
          pending={dashboard?.attentionRequestKey !== attentionKey} priority={attentionPriority}
          onFilter={priority => setAttentionQuery({ page: 1, priority })}
          onRetry={() => refetchDashboard().catch(() => {})} onPage={page => setAttentionQuery({ page, priority: attentionPriority })} onNavigate={onNavigate} callActive={callActive} />

        <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', border: 1, borderColor: 'divider', borderRadius: 1.5, bgcolor: 'background.paper', overflow: 'hidden' }}>
          <Box role="tablist" aria-label="Follow-ups and tasks" sx={{ display: 'flex', borderBottom: '1px solid', borderColor: 'divider', flexShrink: 0 }}>
            {[
              { id: 'followups', label: 'Follow-ups', icon: <EventNoteIcon sx={{ fontSize: 15 }} />, count: (cbs.overdue || []).length + (cbs.today || []).length },
              { id: 'tasks', label: 'My Tasks', icon: <ChecklistIcon sx={{ fontSize: 15 }} />, count: taskRows.length },
            ].map((t) => {
              const active = sideTab === t.id;
              return (
                <ButtonBase
                  key={t.id}
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSideTab(t.id)}
                  sx={{
                    flex: 1, gap: 0.75, py: 1, fontSize: 12.5, fontWeight: 700,
                    color: active ? 'primary.main' : 'text.secondary',
                    borderBottom: '2px solid', borderColor: active ? 'primary.main' : 'transparent',
                    '&:hover': { bgcolor: 'action.hover' },
                  }}
                >
                  {t.icon}
                  {t.label}
                  <Box component="span" sx={{ fontSize: 11, fontWeight: 600, color: t.count ? 'text.primary' : 'text.disabled' }}>{t.count}</Box>
                </ButtonBase>
              );
            })}
          </Box>

          {sideTab === 'followups' ? (
            <>
              <Box sx={{ display: 'flex', gap: 0.5, px: 1, pt: 0.75, flexShrink: 0, flexWrap: 'wrap' }}>
                {FOLLOW_UP_TABS.map((t) => {
                  const active = followUpTab === t.id;
                  const count = (cbs[t.id] || []).length;
                  return (
                    <Box
                      key={t.id}
                      role="button" tabIndex={0}
                      onClick={() => setFollowUpTab(t.id)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFollowUpTab(t.id); } }}
                      sx={{
                        display: 'inline-flex', alignItems: 'center', gap: 0.375,
                        px: 0.875, py: 0.375, borderRadius: '999px', cursor: 'pointer',
                        border: 1, borderColor: active ? 'primary.main' : 'divider',
                        bgcolor: active ? 'primary.soft' : 'transparent',
                        color: active ? 'primary.main' : 'text.secondary',
                        fontSize: 11, fontWeight: 600,
                      }}
                    >
                      {t.icon}
                      {t.label}
                      <Box component="span" sx={{ color: 'text.disabled' }}>({count})</Box>
                    </Box>
                  );
                })}
              </Box>
              <Box sx={{ maxHeight: 360, overflowY: 'auto', mt: 0.5 }}>
                {callbacksLoading ? (
                  <Typography sx={{ fontSize: 11.5, color: 'text.disabled', p: 1.5 }}>Loading…</Typography>
                ) : followUpItems.length === 0 ? (
                  <Box sx={{ textAlign: 'center', py: 3 }}>
                    <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>
                      No {followUpTab === 'today' ? 'callbacks due today' : followUpTab} follow-ups.
                    </Typography>
                  </Box>
                ) : (
                  followUpItems.map((item) => (
                    <FollowUpRow key={item.id ?? item._id ?? item.leadId ?? item.studentName} item={item} onOpen={onOpenStudent} />
                  ))
                )}
              </Box>
            </>
          ) : (
            /* My Tasks: the same Task model behind Supervisor's SLA-breach alerts,
               scoped to this counselor's own assignments. */
            <Box sx={{ maxHeight: 400, overflowY: 'auto' }}>
              {tasksLoading ? (
                <Typography sx={{ fontSize: 11.5, color: 'text.disabled', p: 1.5 }}>Loading…</Typography>
              ) : tasksError && !myTasks ? (
                <Box role="alert" sx={{ textAlign: 'center', py: 3, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
                  <Typography sx={{ fontSize: 12, color: 'error.main' }}>Could not load your tasks.</Typography>
                  <SecondaryButton size="small" onClick={() => refetchTasks().catch(() => {})}>Retry</SecondaryButton>
                </Box>
              ) : taskRows.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 3 }}>
                  <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>No open tasks.</Typography>
                </Box>
              ) : (
                taskRows.map((task) => (
                  <TaskRow key={task.id} task={task} onDone={handleTaskDone} completing={completingTaskId === task.id} />
                ))
              )}
            </Box>
          )}
        </Box>
      </Box>

      <Box sx={{ flexShrink: 0 }}>
        <PerformanceSummaryTable data={report} loading={reportLoading} subtitle="Your own call activity" compact />
      </Box>
    </Box>
  );
}
