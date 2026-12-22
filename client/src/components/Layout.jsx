import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Drawer, Typography, useMediaQuery } from '@mui/material';
import { useLocation, useNavigate } from 'react-router-dom';
import PhoneInTalkIcon from '@mui/icons-material/PhoneInTalk';
import TimerIcon from '@mui/icons-material/Timer';
import CallMadeIcon from '@mui/icons-material/CallMade';
import CallEndIcon from '@mui/icons-material/CallEnd';
import PauseCircleIcon from '@mui/icons-material/PauseCircle';
import PlayCircleIcon from '@mui/icons-material/PlayCircle';
import CallReceivedIcon from '@mui/icons-material/CallReceived';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import SipIcon from '@mui/icons-material/Sip';

import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useAgent, CALL_STATUS, CALL_ACTIVE, formatDuration } from '../context/AgentContext.jsx';
import { setNavigate } from '../api/navigation.js';
import { rolesForNav } from './Sidebar.jsx';
import GlossyActionButton from '../ui/mui/GlossyActionButton.jsx';
import PrimaryButton from '../ui/mui/PrimaryButton.jsx';
import SecondaryButton from '../ui/mui/SecondaryButton.jsx';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import StatusChip from '../ui/mui/StatusChip.jsx';
import Sidebar from './Sidebar.jsx';
import Header from './Header.jsx';
import Footer from './Footer.jsx';
import BreakModal from './BreakModal.jsx';
import CallAssistPopup from './callassist/CallAssistPopup.jsx';
import CallAssistFeedbackForm from './callassist/CallAssistFeedbackForm.jsx';
import CallScreen from './CallScreen.jsx';
import { CounselorProvider } from '../context/CounselorContext.jsx';
import AgentWorkspace from './AgentWorkspace.jsx';
import LeadStatusStrip from './LeadStatusStrip.jsx';
import SupervisorDashboard from './SupervisorDashboard.jsx';

import CounselorMyStudents from './counselor/CounselorMyStudents.jsx';
import CounselorFollowUps from './counselor/CounselorFollowUps.jsx';
import CounselorApplications from './counselor/CounselorApplications.jsx';
import CounselorRegistration from './counselor/CounselorRegistration.jsx';
import CounselorDocuments from './counselor/CounselorDocuments.jsx';
import CounselorPayments from './counselor/CounselorPayments.jsx';
import CounselorVisaProcess from './counselor/CounselorVisaProcess.jsx';
import CounselorCallWorkspace from './counselor/CounselorCallWorkspace.jsx';
import CounselorAlerts from './counselor/CounselorAlerts.jsx';
import CounselorReports from './counselor/CounselorReports.jsx';
import Reports from './Reports.jsx';
import UserManagement from './UserManagement.jsx';
import LeadManagement from './LeadManagement.jsx';
import SupervisorWorkspace from './supervisor/SupervisorWorkspace.jsx';
import ReferralManagement from './ReferralManagement.jsx';
import AgentDashboard from '../pages/AgentDashboard.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import AlertsPanel from './AlertsPanel.jsx';
import UniversityManagement from './UniversityManagement.jsx';
import ManageAgents from './ManageAgents.jsx';
import SystemLogs from './SystemLogs.jsx';
import SupervisorAlerts from './supervisor/SupervisorAlerts.jsx';

/* ── Shared refresh bridge: AgentDashboard registers its refresh fn here ── */
export let agentRefreshHandler = null;
export const registerAgentRefresh = (fn) => { agentRefreshHandler = fn; };

/* ── Dialer visibility persistence ──────────────────────────────────────
   Only the panel's OPEN/CLOSED state is remembered across a reload, and only
   for this browser. The call itself is never persisted: AgentContext rehydrates
   the live call from the server (GET /activity/fetch-call) on every mount, so
   reopening the panel after a refresh can never invent a call that isn't live. */
const DIALER_OPEN_KEY = 'tasa:dialerOpen';
const readDialerOpen = () => {
  try { return localStorage.getItem(DIALER_OPEN_KEY) === '1'; } catch { return false; }
};
const writeDialerOpen = (open) => {
  try { localStorage.setItem(DIALER_OPEN_KEY, open ? '1' : '0'); } catch { /* noop */ }
};

/* ── Sidebar pinned state persistence (per role, this browser only) ── */
const sidebarPinnedKey = (role) => `tasa:sidebarPinned:${role}`;
const readSidebarPinned = (role) => {
  try {
    const value = localStorage.getItem(sidebarPinnedKey(role));
    return value === null ? null : value === '1';
  } catch { return null; }
};
const writeSidebarPinned = (role, pinned) => {
  try { localStorage.setItem(sidebarPinnedKey(role), pinned ? '1' : '0'); } catch { /* noop */ }
};

/* ── View maps (view ID → component) ── */
const SUPERVISOR_VIEWS = {
  dashboard:    SupervisorDashboard,
  reports:      Reports,
  users:        UserManagement,
  leads:        LeadManagement,
  referrals:    ReferralManagement,
  universities: UniversityManagement,
  'manage-agents': ManageAgents,
  'system-logs': SystemLogs,
  alerts:       SupervisorAlerts,
};

const COUNSELOR_VIEWS = {
  'workspace':           CounselorCallWorkspace,
  'alerts':              CounselorAlerts,
  'my-students':          CounselorMyStudents,
  'follow-ups':           CounselorFollowUps,
  'applications':         CounselorApplications,
  'registration':         CounselorRegistration,
  'documents':            CounselorDocuments,
  'payments':             CounselorPayments,
  'visa-process':         CounselorVisaProcess,
  'reports':              CounselorReports,
};

const SUPERVISOR_PATH_TO_VIEW = {
  '/dashboard': 'dashboard',
  '/reports/advisor-performance': 'reports',
  '/reports/lead-conversion':     'reports',
  '/reports/call-analytics':      'reports',
  '/reports/break-report':        'reports',
  '/reports/activity-report':     'reports',
  '/reports/quality-scores':      'reports',
  '/reports/time-share':          'reports',
  '/users':    'users',
  '/leads':    'leads',
  '/referrals': 'referrals',
  '/universities': 'universities',
  '/manage-agents': 'manage-agents',
  '/system-logs': 'system-logs',
  '/alerts': 'alerts',
};

// /leads/:leadId — supervisor detailed student inspection workspace.
const STUDENT_360_PATTERN = /^\/leads\/([^/]+)$/;

const COUNSELOR_PATH_TO_VIEW = {
  '/counselor/workspace': 'workspace',
  '/counselor/alerts': 'alerts',
  '/counselor/students': 'my-students',
  '/counselor/follow-ups': 'follow-ups',
  '/counselor/applications': 'applications',
  '/counselor/registration': 'registration',
  '/counselor/documents': 'documents',
  '/counselor/payments': 'payments',
  '/counselor/visa-process': 'visa-process',
  '/counselor/reports': 'reports',
};

const AGENT_PATH_TO_VIEW = {
  '/agent/dashboard': 'dashboard',
  '/agent/workspace': 'workspace',
  '/agent/alerts': 'alerts',
};

const VIEW_TO_SUPERVISOR_PATH = Object.fromEntries(Object.entries(SUPERVISOR_PATH_TO_VIEW).map(([path, view]) => [view, path]));
const VIEW_TO_COUNSELOR_PATH = Object.fromEntries(Object.entries(COUNSELOR_PATH_TO_VIEW).map(([path, view]) => [view, path]));
const VIEW_TO_AGENT_PATH = Object.fromEntries(Object.entries(AGENT_PATH_TO_VIEW).map(([path, view]) => [view, path]));

const ALLOWED_IDS = rolesForNav('supervisor').map((i) => i.id);

// Agent views are routed (/agent/dashboard, /agent/workspace, /agent/alerts); the header has no tab nav.
const AGENT_IDS = ['dashboard', 'workspace', 'alerts'];

function getViewFromPath(pathname, role) {
  if (role === 'counselor') return COUNSELOR_PATH_TO_VIEW[pathname] || 'workspace';
  if (role === 'agent') return AGENT_PATH_TO_VIEW[pathname] || 'dashboard';
  if (pathname === '/reports' || pathname.startsWith('/reports/')) return 'reports';
  return SUPERVISOR_PATH_TO_VIEW[pathname] || (STUDENT_360_PATTERN.test(pathname) ? 'student360' : 'dashboard');
}

function getPathForView(viewId, role) {
  if (role === 'counselor') return VIEW_TO_COUNSELOR_PATH[viewId] || '/counselor/workspace';
  if (role === 'agent') return VIEW_TO_AGENT_PATH[viewId] || '/agent/dashboard';
  return VIEW_TO_SUPERVISOR_PATH[viewId] || '/dashboard';
}

export default function Layout() {
  const { role } = useAuth();
  const location = useLocation();
  const routerNavigate = useNavigate();
  const isAgent = role === 'agent';
  const isCounselor = role === 'counselor';

  useEffect(() => { setNavigate(routerNavigate); }, [routerNavigate]);

  const view = useMemo(() => getViewFromPath(location.pathname, role), [location.pathname, role]);
  const routePayload = useMemo(() => {
    if (isCounselor && ['/counselor/students', '/counselor/registration', '/counselor/applications', '/counselor/documents', '/counselor/payments', '/counselor/visa-process'].includes(location.pathname)) {
      const student = new URLSearchParams(location.search).get('student');
      return student ? { ...location.state, _id: student } : location.state || null;
    }
    return location.state || null;
  }, [isCounselor, location.pathname, location.search, location.state]);
  const isWorkspaceRoute = isCounselor && location.pathname === '/counselor/workspace';
  const [manualCollapsed, setManualCollapsed] = useState(false);
  // Counselors: pinned-open vs icon rail is remembered in this browser; with no stored choice it starts expanded.
  const [sidebarPinned, setSidebarPinnedState] = useState(() => (isCounselor ? readSidebarPinned('counselor') ?? true : false));
  const pinSidebar = (next) => {
    setSidebarPinnedState(next);
    if (isCounselor) writeSidebarPinned('counselor', next);
  };
  // Narrow screens get a drawer opened from the header instead of a forced narrow rail.
  const isNarrow = useMediaQuery('(max-width:899.95px)', { noSsr: true });
  const drawerMode = isCounselor && isNarrow;
  const [drawerOpen, setDrawerOpen] = useState(false);
  useEffect(() => { setDrawerOpen(false); }, [location.pathname, location.search, drawerMode]);
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [sidebarKeyboardFocused, setSidebarKeyboardFocused] = useState(false);
  const supportsHover = useMediaQuery('(hover: hover) and (pointer: fine)');
  const collapsed = isCounselor
    ? !(sidebarPinned || sidebarHovered || sidebarKeyboardFocused)
    : manualCollapsed;

  useEffect(() => {
    if (!supportsHover) setSidebarHovered(false);
  }, [supportsHover]);

  // Extract the report id from /reports/:reportId so the Reports page can open
  // directly on the requested report destination.
  const reportId = view === 'reports'
    ? location.pathname.split('/')[2] || 'advisor-performance'
    : null;

  // The nav id that should appear active in the sidebar. For report routes the
  // active nav id is the specific report id so the correct sidebar item lights
  // up; for every other view it matches the component view id.
  const activeNavId = reportId || view;

  const handleToggleCollapse = () => {
    if (drawerMode) {
      setDrawerOpen(open => !open);
    } else if (isCounselor) {
      pinSidebar(!sidebarPinned);
      setSidebarHovered(false);
      setSidebarKeyboardFocused(false);
    } else setManualCollapsed(previous => !previous);
  };

  // Counselors may navigate to every counselor view (including follow-ups,
  // counseling and alerts) even when an item is hidden from the sidebar —
  // the dashboard shortcuts rely on this. Sidebar visibility is governed
  // separately in rolesForNav; allowedIds only gates programmatic navigation.
  const counselorIds = Object.keys(COUNSELOR_VIEWS);
  const allowedIds = isAgent ? AGENT_IDS : isCounselor ? counselorIds : ALLOWED_IDS;

  const navigate = (id, state = null) => {
    if (allowedIds.includes(id)) {
      const path = getPathForView(id, role);
      const studentQuery = isCounselor && ['registration', 'applications', 'documents', 'payments', 'visa-process'].includes(id) && state?._id
        ? `?student=${encodeURIComponent(state._id)}` : '';
      routerNavigate(path + studentQuery, { state });
    }
  };

  /* ── Agent shell — dashboard landing + CTI workspace, no sidebar ── */
  if (isAgent) {
    const AgentView = view === 'workspace' ? AgentWorkspace : view === 'alerts' ? AlertsPanel : AgentDashboard;

    // Call state for the top nav bar (workspace view only).
    const {
      callStatus, lead, fetchingLead, restoringCall, startCall, endCall, fetchCall,
      setOnDispositionSaved, activeCall, callRefs, phone, recovering,
      availability, breaking, openBreakModal, endBreak, breakElapsed, activeBreak,
    } = useAgent();

    // ── Derived call-control state (single source of truth) ──────
    // Break is a display/status only — it must NOT gate the call controls.
    // The three buttons depend solely on the call lifecycle + loaded lead:
    //   loaded + no call  → Fetch ✓, Start ✓, End ✗
    //   DIALING/CONNECTED → Fetch ✗, Start ✗, End ✓
    //   ENDING            → Fetch ✗, Start ✗, End ✗ (loading)
    //   after End (ENDED) → Fetch ✓, Start ✓, End ✗
    const callActive = CALL_ACTIVE.has(callStatus);
    const callEnding = callStatus === CALL_STATUS.ENDING;
    const canFetchCall = !callActive && !fetchingLead && !restoringCall;
    const canStartCall = !!lead && !callActive && !fetchingLead
      && (callStatus === CALL_STATUS.IDLE || callStatus === CALL_STATUS.ENDED);
    const canEndCall = callActive && !callEnding;

    // Enter the existing caller desk with a loaded lead. Opening the tab must
    // never mount an empty disposition/profile skeleton or refetch a live lead.
    const openCaller = async () => {
      if (restoringCall) return;
      if (lead || callActive) { navigate('workspace'); return; }
      const loaded = await fetchCall();
      if (loaded) navigate('workspace');
    };

    // Dev diagnostic — prints the exact values the buttons derive from.
    useEffect(() => {
      if (typeof import.meta !== 'undefined' && import.meta.env?.DEV) {
        // eslint-disable-next-line no-console
        console.log('[agent-call-ui]', {
          callStatus,
          activeCallId: activeCall?.id || null,
          activeCallStatus: activeCall?.status || null,
          leadId: lead?._id || null,
          fetchingLead,
          inFlight: {
            fetching: callRefs?.fetchingLeadRef?.current ?? null,
            starting: callRefs?.startingCallRef?.current ?? null,
            ending: callRefs?.endingCallRef?.current ?? null,
          },
          derived: { callActive, callEnding, canFetchCall, canStartCall, canEndCall },
        });
      }
    }, [
      callStatus, activeCall, lead?._id, fetchingLead,
      callActive, callEnding, canFetchCall, canStartCall, canEndCall, callRefs,
    ]);

    /* ── Call Assist popup + post-call feedback ─────────────────
       Calling "Start Call" opens a small non-blocking welcome note — the
       full assistant only opens when the agent explicitly requests it
       ("View Call Assist" or the nav chip) and can be dragged/minimized/
       closed without ever blocking the workspace.

       The feedback form is NOT shown on End Call. AgentContext fires
       `setOnDispositionSaved` ONLY from the successful response of the
       existing disposition-save API, and it captures the student's context
       ({ leadId, studentName, callId }) BEFORE the lead is cleared — so a
       failed disposition never shows feedback, a success always does, and a
       next student can never overwrite the captured context.

       Context (and its generation version) is owned by the popup and always
       keyed to the CURRENT active student, so switching leads never shows
       stale data or a previous student's feedback. */
    // Current generation version ('rules-v1' default) mirrors the server's —
    // used when Call Assist context wasn't generated/opened for this call.
    const CALL_ASSIST_CONTEXT_VERSION = 'rules-v1';
    const [callAssistOpen, setCallAssistOpen] = useState(false);
    const [callAssistNoteOpen, setCallAssistNoteOpen] = useState(false);
    const [dialerOpen, setDialerOpen] = useState(readDialerOpen);
    const prevCallActiveRef = useRef(false);
    // Auto-open the full call screen when a CRM call goes live; exit it once
    // the call is done. The chip/Dialer button can reopen it anytime.
    //
    // The first pass is skipped: on mount AgentContext has not finished
    // rehydrating the live call yet, so `callActive` is briefly false. Acting on
    // that would slam the panel shut over the visibility the agent last chose.
    // From the second pass on, a call that ENDS still closes the panel.
    const callActiveSeenRef = useRef(false);
    useEffect(() => {
      const wasActive = prevCallActiveRef.current;
      prevCallActiveRef.current = callActive;
      if (!callActiveSeenRef.current) {
        callActiveSeenRef.current = true;
        if (callActive) setDialerOpen(true);
        return;
      }
      if (callActive && !wasActive) setDialerOpen(true);
      if (!callActive && wasActive) setDialerOpen(false);
    }, [callActive]);
    // Persist visibility only — never the call.
    useEffect(() => { writeDialerOpen(dialerOpen); }, [dialerOpen]);
    const prevCallStatusRef = useRef(callStatus);

    // Generation version used by the current lead's Call Assist context.
    const [contextVersion, setContextVersion] = useState(null);
    const contextVersionRef = useRef(contextVersion);
    contextVersionRef.current = contextVersion;
    const [feedbackRequest, setFeedbackRequest] = useState(null);

    const handleContextVersion = useCallback((version) => setContextVersion(version), []);

    const closeFeedback = useCallback(() => setFeedbackRequest(null), []);

    // Registered once: fires ONLY from the successful disposition-save API
    // response (inside AgentContext.submitCall, before the lead clears). The
    // saved student context is used as-is; the generation version comes from
    // the popup when known, else the current system default.
    useEffect(() => {
      setOnDispositionSaved(({ leadId, studentName, callId }) => {
        setFeedbackRequest({
          nonce: Date.now(),
          leadId,
          studentName,
          callId: callId ?? null,
          version: contextVersionRef.current ?? CALL_ASSIST_CONTEXT_VERSION,
        });
      });
      return () => setOnDispositionSaved(null);
    }, [setOnDispositionSaved]);

    // Reset per-lead state when the active student changes so a new call
    // never inherits the previous student's version, note, or panel.
    useEffect(() => {
      setContextVersion(null);
      setCallAssistNoteOpen(false);
      setCallAssistOpen(false);
    }, [lead?._id]);

    useEffect(() => {
      const prev = prevCallStatusRef.current;
      prevCallStatusRef.current = callStatus;
      const wasActive = CALL_ACTIVE.has(prev);
      const nowActive = CALL_ACTIVE.has(callStatus);
      if (!wasActive && nowActive && lead?._id) {
        setCallAssistNoteOpen(true); // welcome note ONLY — panel stays closed
      }
      if (wasActive && !nowActive) {
        setCallAssistOpen(false);
        setCallAssistNoteOpen(false);
      }
    }, [callStatus, lead?._id]);

    // Call timer — ticks while connected, same as AgentWorkspace. The baseline
    // is server truth (answeredAt, else startedAt) — never a reset 0 — so a
    // call recovered after a reload keeps counting from where it actually was.
    const [callElapsedMs, setCallElapsedMs] = useState(0);
    useEffect(() => {
      if (callStatus !== CALL_STATUS.CONNECTED) return undefined;
      const base =
        (activeCall?.answeredAt && new Date(activeCall.answeredAt).getTime()) ||
        (activeCall?.startedAt && new Date(activeCall.startedAt).getTime()) ||
        Date.now();
      setCallElapsedMs(0);
      const id = window.setInterval(() => setCallElapsedMs(Math.max(0, Date.now() - base)), 1000);
      return () => window.clearInterval(id);
    }, [callStatus, activeCall]);

    // ── Call controls shown in the status strip (LeadStatusStrip) ──────────
    // Same call-state rules as Batch 2b, only the location moved:
    //   left of Break In:  phone chip + (Fetch Call / Start Call / fetching)
    //   just before Break In while a call is active: timer + End Call
    //   dialing / connected / ending → only End Call + timer (no Fetch/Start)
    const phoneChipNode = phone.enabled ? (
                <Box
                  component="span"
                  role="button"
                  tabIndex={0}
                  onClick={() => setDialerOpen(true)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDialerOpen(true);
                    }
                  }}
                  title={phone.error
                    ? `Phone registration error: ${phone.error} (click to open the dialer pad)`
                    : 'Softphone registration status (click to open the dialer pad)'}
                  sx={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 0.5,
                    maxWidth: 200,
                    minWidth: 0,
                    fontSize: 12,
                    fontWeight: 700,
                    px: '12px',
                    height: 32,
                    boxSizing: 'border-box',
                    borderRadius: '8px',
                    border: 1,
                    cursor: 'pointer',
                    // Neutral outline like the other strip buttons; the registration state is
                    // shown by the icon colour (registered green, offline amber, error red)
                    // and, for an error, the message text.
                    color: 'text.primary',
                    bgcolor: 'background.paper',
                    borderColor: phone.error && phone.state !== 'registered' ? 'error.border' : 'divider',
                    '&:hover': { bgcolor: 'action.hover', borderColor: 'text.disabled' },
                  }}
                >
                  <SipIcon sx={{
                    fontSize: 14, flexShrink: 0,
                    color: phone.state === 'registered' ? 'success.main'
                      : phone.state === 'connecting' ? 'text.disabled'
                        : phone.error ? 'error.main' : 'warning.main',
                  }} />
                  {phone.state === 'registered' ? (
                    `Phone ${phone.extension || ''}`.trim()
                  ) : phone.state === 'connecting' ? (
                    phone.reconnecting ? 'Phone reconnecting…' : 'Phone connecting…'
                  ) : phone.error ? (
                    <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'error.main' }}>
                      Phone error: <Box component="span" sx={{ fontWeight: 500 }}>{phone.error}</Box>
                    </Box>
                  ) : (
                    'Phone offline'
                  )}
                </Box>
              ) : null;

    const fetchStartNode = callActive ? null : fetchingLead || callStatus === CALL_STATUS.FETCHING ? (
                <GlossyActionButton
                  icon={<CallReceivedIcon sx={{ fontSize: 15 }} />}
                  label="Fetching…"
                  color="#0f766e"
                  variant="outline"
                  radius="8px"
                  disabled
                  loading
                  title="Fetching the next lead…"
                />
              ) : lead ? (
                <>
                  {callStatus === CALL_STATUS.ENDED && (
                    <StatusChip
                      status="Wrap-up"
                      tone="neutral"
                      dot={false}
                      title="Call ended. Choose the call outcome and submit it."
                      sx={{ height: 24, fontSize: 12, fontWeight: 600 }}
                    />
                  )}
                  <GlossyActionButton
                    icon={<CallReceivedIcon sx={{ fontSize: 15 }} />}
                    label="Fetch Call"
                    color="#0f766e"
                    variant="outline"
                    radius="8px"
                    onClick={async () => { if (await fetchCall()) navigate('workspace'); }}
                    disabled={!canFetchCall}
                    title="Skip to the next lead"
                  />
                  {/* Single entry point for the softphone: Start Call OPENS the
                      dialer (dial pad, hold, mute, transfer, conference, DTMF,
                      hang up) instead of placing a call blind. The widget's own
                      Call button is what actually dials, so a mis-tap can never
                      ring a student. The status chip above stays clickable to
                      bring the widget back after it has been closed mid-call. */}
                  <GlossyActionButton
                    icon={<CallMadeIcon sx={{ fontSize: 15 }} />}
                    label="Start Call"
                    color="#166534"
                    radius="8px"
                    onClick={() => setDialerOpen(true)}
                    disabled={!canStartCall}
                    pulse={canStartCall}
                    title="Open the softphone — dial pad, hold, mute, transfer and conference"
                  />
                </>
              ) : (
                <GlossyActionButton
                  icon={<CallReceivedIcon sx={{ fontSize: 15 }} />}
                  label="Fetch Call"
                  color="#0f766e"
                  variant="outline"
                  radius="8px"
                  onClick={async () => { if (await fetchCall()) navigate('workspace'); }}
                  disabled={!canFetchCall}
                  title="Fetch the next lead to call"
                />
              );

    const endControlsNode = callActive ? (
      <>
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.4, fontSize: 12, fontWeight: 700, color: 'text.primary', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
          <TimerIcon sx={{ fontSize: 13, color: 'text.disabled' }} />
          {formatDuration(callElapsedMs)}
        </Box>
        <GlossyActionButton
          icon={<CallEndIcon sx={{ fontSize: 15 }} />}
          label="End Call"
          color="#B91C1C"
          radius="8px"
          onClick={endCall}
          disabled={!callActive || !endCall || !canEndCall}
          loading={callEnding}
          title="End the current call"
        />
        {!callAssistOpen && (
          <GlossyActionButton
            icon={<AutoAwesomeIcon sx={{ fontSize: 15 }} />}
            label="Call Assist"
            color="#7C3AED"
            variant="outline"
            radius="8px"
            onClick={() => setCallAssistOpen(true)}
            title="Reopen Call Assist for this call"
          />
        )}
      </>
    ) : null;
    const workspaceView = view === 'workspace';
    const stripCallControls = workspaceView && lead ? <>{phoneChipNode}{fetchStartNode}</> : null;
    const stripEndControls = workspaceView ? endControlsNode : null;

    return (
      <Box sx={{ height: '100vh', display: 'flex', flexDirection: 'column', bgcolor: 'background.default', overflow: 'hidden' }}>
        <Header
          onToggleCollapse={null}
          agentView={view}
          agentNavigate={id => id === 'workspace' ? openCaller() : navigate(id)}
          agentWorkspaceLoading={restoringCall || fetchingLead}
          agentLead={lead || callActive ? { name: lead?.studentName || 'Active call', timer: callStatus === CALL_STATUS.CONNECTED ? formatDuration(callElapsedMs) : null, live: callStatus === CALL_STATUS.CONNECTED } : null}
          onAgentRefresh={() => agentRefreshHandler?.()}
          agentBreak={{
            onBreak: availability === 'break',
            breaking,
            elapsed: breakElapsed,
            type: activeBreak?.type || '',
            onBreakIn: openBreakModal,
            onBreakOut: endBreak,
          }}
        />
        {/* Recovered call with no student loaded: End Call + timer stay reachable here.
            (Break In / Break Out live in the header.) */}
        {!lead && !restoringCall && callActive && workspaceView && <Box sx={{ px: '18px', pt: '10px' }}>
          <LeadStatusStrip endControls={stripEndControls} />
        </Box>}
        <Box component="main" sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
          {/* A render error in the page shows a recovery screen here; the header stays alive and it resets on navigation. */}
          <ErrorBoundary scope="route" resetKey={location.pathname}>
          {view === 'workspace' && !lead ? (
            restoringCall ? <Box role="status" sx={{ p: 3 }}>Restoring caller session…</Box> :
            callActive ? <Box role="status" sx={{ p: 3 }}>Call recovered. Student details are unavailable. End the active call before fetching another lead.</Box> :
            <Box role="status" sx={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', gap: 1, p: 4 }}>
              <PhoneInTalkIcon sx={{ fontSize: 36, color: 'text.disabled' }} />
              <Typography sx={{ fontSize: 15, fontWeight: 700 }}>No lead loaded</Typography>
              <Typography sx={{ fontSize: 13, color: 'text.secondary', maxWidth: 360 }}>
                Fetch the next lead to start a call, or go back to the dashboard.
              </Typography>
              <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
                <SecondaryButton size="small" startIcon={<ArrowBackIcon sx={{ fontSize: 15 }} />} onClick={() => navigate('dashboard')}>
                  Back to dashboard
                </SecondaryButton>
                <PrimaryButton size="small" onClick={async () => { if (await fetchCall()) navigate('workspace'); }} disabled={!canFetchCall}>
                  Fetch next lead
                </PrimaryButton>
              </Box>
            </Box>
          ) : <AgentView
            callControls={stripCallControls}
            endControls={stripEndControls}
            onGoToWorkspace={() => navigate('workspace')}
            onReleaseLead={() => navigate('dashboard')}
            assistNoteOpen={callAssistNoteOpen}
            onViewAssist={() => {
              setCallAssistNoteOpen(false);
              setCallAssistOpen(true);
            }}
            onDismissAssist={() => setCallAssistNoteOpen(false)}
          />}
          </ErrorBoundary>
        </Box>
        <BreakModal />
        <CallAssistPopup
          open={callAssistOpen}
          lead={lead}
          onClose={() => setCallAssistOpen(false)}
          onVersionChange={handleContextVersion}
        />
        <CallAssistFeedbackForm
          open={!!feedbackRequest}
          request={feedbackRequest}
          onClose={closeFeedback}
          onSubmitted={closeFeedback}
        />
        <CallScreen
          open={dialerOpen}
          onClose={() => setDialerOpen(false)}
          timerSeconds={Math.floor(callElapsedMs / 1000)}
          phone={phone}
          lead={lead}
          startCall={startCall}
          endCall={endCall}
          callActive={callActive}
          callConnected={callStatus === CALL_STATUS.CONNECTED}
          callEnding={callEnding}
          recovering={recovering}
        />
      </Box>
    );
  }


  /* ── Supervisor / Counselor shell ── */
  const View = isCounselor ? COUNSELOR_VIEWS[view] : SUPERVISOR_VIEWS[view];
  const student360Match = !isAgent && !isCounselor ? location.pathname.match(STUDENT_360_PATTERN) : null;

  const sidebarProps = {
    view: activeNavId,
    onNavigate: navigate,
    collapsed,
    onExpand: isCounselor ? () => pinSidebar(true) : undefined,
    onPointerEnter: event => {
      if (isCounselor && supportsHover && event.pointerType === 'mouse') setSidebarHovered(true);
    },
    onPointerLeave: () => setSidebarHovered(false),
    onPointerDown: () => setSidebarKeyboardFocused(false),
    onFocusCapture: event => {
      if (isCounselor && event.target.matches(':focus-visible')) setSidebarKeyboardFocused(true);
    },
    onBlurCapture: event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setSidebarKeyboardFocused(false);
    },
  };

  return (
    <Box
      className={collapsed && !isWorkspaceRoute && !drawerMode ? 'sh-shell--collapsed' : undefined}
      sx={{ height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
    >
      <Header onToggleCollapse={handleToggleCollapse}
        sidebarExpanded={drawerMode ? drawerOpen : !collapsed}
        sidebarPinned={isCounselor && !drawerMode ? sidebarPinned : undefined}
        sidebarDrawer={drawerMode} />
      <Box sx={{ flex: 1, display: 'flex', overflow: 'hidden', minHeight: 0 }}>
        {drawerMode ? (
          // Below 900px the navigation is a drawer: no forced rail, closes on navigation, Escape or the backdrop.
          <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)}
            PaperProps={{ sx: { width: 280, maxWidth: '86vw' } }}>
            <Sidebar view={activeNavId} onNavigate={navigate} collapsed={false} inDrawer />
          </Drawer>
        ) : isCounselor ? (
          // The wrapper reserves the pinned width (or the rail); a hover/focus expansion floats over the page
          // instead of pushing it sideways.
          <Box sx={{ position: 'relative', flexShrink: 0, width: sidebarPinned ? 250 : 56,
            transition: 'width 180ms cubic-bezier(0.4,0,0.2,1)', '@media (prefers-reduced-motion: reduce)': { transition: 'none' } }}>
            <Sidebar {...sidebarProps} floating={!sidebarPinned} />
          </Box>
        ) : (
          <Sidebar {...sidebarProps} />
        )}
        <Box component="main" sx={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0, bgcolor: 'background.default' }}>
          <ErrorBoundary scope="route" resetKey={location.pathname}>
            <Box sx={{
              flex: 1,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              // Full-viewport workspace desk fills edge-to-edge (no page padding,
              // no page scroll — the shell owns its internal scrolling).
              ...(isWorkspaceRoute ? { overflow: 'hidden', p: 0 } : { overflowY: 'auto', p: 2.5 }),
            }}>
              {student360Match ? (
                <SupervisorWorkspace leadId={decodeURIComponent(student360Match[1])} />
              ) : isCounselor ? (
                <CounselorProvider>
                  <View key={JSON.stringify(routePayload)} onNavigate={navigate} routePayload={routePayload} />
                </CounselorProvider>
              ) : (
                <View key={JSON.stringify(routePayload)} onNavigate={navigate} routePayload={routePayload} reportId={reportId} />
              )}
            </Box>
          </ErrorBoundary>
          <Footer />
        </Box>
      </Box>
      <BreakModal />
    </Box>
  );
}
