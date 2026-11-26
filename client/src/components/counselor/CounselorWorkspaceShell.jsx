import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, Drawer, Tab, Tabs, Typography, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import EditNoteIcon from '@mui/icons-material/EditNote';
import FlagCircleIcon from '@mui/icons-material/FlagCircle';
import { useNavigate } from 'react-router-dom';
import client from '../../api/client.js';
import { fetchLeadLifecycle } from '../../api/lifecycle.js';
import { CALL_ACTIVE, CALL_LABEL, CALL_STATUS, useCounselor } from '../../context/CounselorContext.jsx';
import useCounselorClaim from '../../hooks/useCounselorClaim.js';
import CounselorQueueNotice from './CounselorQueueNotice.jsx';
import CallScreen from '../CallScreen.jsx';
import WhatsAppSidebar from '../WhatsAppSidebar.jsx';
import CounselorActionDock from './CounselorActionPanel.jsx';
import HomeIdentityStrip from './HomeIdentityStrip.jsx';
import { JourneyOverview } from '../CounselorWorkspace.jsx';
import CounselingBrief from '../journey/CounselingBrief.jsx';
import ConversationTimeline from '../journey/ConversationTimeline.jsx';
import Surface from '../journey/Surface.jsx';
import useStudentJourney from '../journey/useStudentJourney.jsx';
import { isAssessmentEnabled } from '../../utils/featureFlags.js';
import useLeadNotes from '../../hooks/useLeadNotes.js';

/* ═══════════════════════════════════════════════════════════════════════
   HOME: THE CALL COCKPIT — /counselor/workspace after Fetch Student.

   Layered on a grey page, top to bottom:
     1. Identity strip   who, one status, contact (masked), Call / WhatsApp
     2. Journey strip    the shared journey bar (slim)
     3. Workspace        LEFT  information: Brief · Assessments · History · Profile
                               (and Registration..Visa, view only, from the strip)
                         RIGHT sticky action dock: Log this call · Finish counseling
                               (on a phone the dock opens from a bottom bar)

   Information on the left, actions on the right. Registration through Visa are
   view only here; changes are made in My Students. Counseling and Assessments
   stay actionable. Everything is the existing data, APIs and shared journey.
   ═══════════════════════════════════════════════════════════════════════ */

const HOME_READ_ONLY_STAGES = ['registration', 'universities', 'shortlist', 'applications', 'documents', 'payments', 'visa'];
// Assessment feature off: drop its tab/stage (see utils/featureFlags.js).
const withoutAssessments = (list, idOf) => (isAssessmentEnabled() ? list : list.filter((item) => idOf(item) !== 'assessments'));
const HOME_STAGES = withoutAssessments(['overview', 'counseling', 'assessments', 'history', ...HOME_READ_ONLY_STAGES], (id) => id);
const HOME_TABS = withoutAssessments([
  { value: 'counseling', label: 'Brief' },
  { value: 'assessments', label: 'Assessments' },
  { value: 'history', label: 'History' },
  { value: 'overview', label: 'Profile' },
], (tab) => tab.value);
const DOCK_WIDTH = 380;

export default function CounselorWorkspaceShell({ student, onBack, refreshStats, initialStage = null }) {
  const { activeStudent, setActiveStudent, startCall, endCall, callStatus, phone, interactionVersion } = useCounselor();
  const theme = useTheme();
  const compact = useMediaQuery(theme.breakpoints.down('md'));

  const [dialerOpen, setDialerOpen] = useState(false);
  const [whatsappOpen, setWhatsappOpen] = useState(false);
  const [dockOpen, setDockOpen] = useState(false);
  const prevCallActiveRef = useRef(false);

  // Journey stage the workspace opens on (a dashboard stage shortcut can set it).
  const [journeyTab, setJourneyTab] = useState(() => (HOME_STAGES.includes(initialStage) ? initialStage : 'counseling'));
  const [interactions, setInteractions] = useState([]);
  const [historyError, setHistoryError] = useState(null);
  const [, setLifecycleData] = useState(null);

  /* ── Seed activeStudent from navigation prop ─────────────────────── */
  const seededRef = useRef(null);
  useEffect(() => {
    if (student && seededRef.current !== student) {
      seededRef.current = student;
      setActiveStudent(student);
    }
  }, [student, setActiveStudent]);

  /* ── Fetch full lead document in background ──────────────────────── */
  const fetchedIdRef = useRef(null);
  useEffect(() => {
    const id = student?.id || student?._id;
    if (!id) return;
    if (fetchedIdRef.current === id) return;
    fetchedIdRef.current = id;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await client.get(`/leads/${id}`);
        const fetched = data.data?.lead ?? data.data;
        if (!cancelled && fetched) setActiveStudent(fetched);
      } catch { /* keep seeded student */ }
    })();
    return () => { cancelled = true; };
  }, [student, student?.id, student?._id, setActiveStudent]);

  const lead = activeStudent;
  const leaveStudent = useCounselorClaim(lead, onBack);
  // Supervisor comments / counselor notes are stored apart from call interactions: show them in History too.
  const leadNotes = useLeadNotes(lead?._id);

  /* ── Call workspace controls ─────────────────────────────────────── */
  const isOnCall = CALL_ACTIVE.has(callStatus);
  const callDone = callStatus === CALL_STATUS.ENDED;
  const pillTone = callDone ? 'warning' : isOnCall ? 'danger' : 'success';
  const canStartCall = callStatus === CALL_STATUS.IDLE && !isOnCall && lead?.counselorQueue?.canAct !== false;

  const [callElapsedMs, setCallElapsedMs] = useState(0);
  useEffect(() => {
    if (callStatus !== CALL_STATUS.CONNECTED) return undefined;
    const start = Date.now();
    setCallElapsedMs(0);
    const id = window.setInterval(() => setCallElapsedMs(Date.now() - start), 1000);
    return () => window.clearInterval(id);
  }, [callStatus]);

  // Auto-open the floating dialer when a call goes live; the Phone button can
  // reopen it anytime after it's closed.
  useEffect(() => {
    const wasActive = prevCallActiveRef.current;
    prevCallActiveRef.current = isOnCall;
    if (isOnCall && !wasActive) setDialerOpen(true);
    if (!isOnCall) setDialerOpen(false);
  }, [isOnCall]);

  /* ── Interactions (conversation timeline and brief) ──────────────── */
  const loadInteractions = useCallback(async (leadId) => {
    try {
      const { data } = await client.get('/interactions', { params: { leadId } });
      setInteractions(data.data ?? []);
      setHistoryError(null);
    } catch (err) {
      setHistoryError(err?.response?.data?.message ?? 'Could not load interaction history');
    }
  }, []);

  useEffect(() => {
    if (!lead?._id) { setInteractions([]); setHistoryError(null); return; }
    loadInteractions(lead._id);
  }, [lead?._id, interactionVersion, loadInteractions]);

  /* ── Lifecycle events ────────────────────────────────────────────── */
  const loadLifecycle = useCallback(async (leadId) => {
    try {
      const data = await fetchLeadLifecycle(leadId);
      setLifecycleData(data ?? {});
    } catch {
      setLifecycleData({ events: [] });
    }
  }, []);

  useEffect(() => {
    if (!lead?._id) { setLifecycleData(null); return; }
    loadLifecycle(lead._id);
  }, [lead?._id, loadLifecycle]);

  /* ── The journey itself: one shared implementation (see useStudentJourney) ── */
  const onLeadChange = useCallback((next) => {
    setActiveStudent(next);
    if (next?._id) loadLifecycle(next._id);
  }, [setActiveStudent, loadLifecycle]);
  const routerNavigate = useNavigate();
  const openInMyStudents = useCallback((stageId) => {
    if (lead?._id) routerNavigate('/counselor/students', { state: { _id: lead._id, tab: stageId } });
  }, [lead?._id, routerNavigate]);
  const journey = useStudentJourney({
    lead, onLeadChange, stage: journeyTab, onStageChange: setJourneyTab,
    readOnlyStages: HOME_READ_ONLY_STAGES, onOpenInMyStudents: openInMyStudents,
    renderOverview: ({ lead: current, saveProfile, profileSaving, openStage }) =>
      <JourneyOverview lead={current} interactions={interactions} onSave={saveProfile} saving={profileSaving} onNavigate={openStage} />,
    renderCounseling: ({ lead: current, stages, openStage }) =>
      <CounselingBrief lead={current} stages={stages} interactions={interactions} onOpenStage={openStage} />,
    extraStages: { history: ({ lead: current }) => <ConversationTimeline lead={current} interactions={leadNotes.length ? [...interactions, ...leadNotes] : interactions} /> },
  });

  // After a counselor action (log a call, finish counseling) the lead's workflow
  // statuses change: re-read the student so the strip, journey and screens reflect it.
  const refreshStudent = journey.refresh;
  const handleCounselorAction = useCallback(async () => {
    setDockOpen(false);
    try { await refreshStudent(); } catch { /* keep current copy */ }
  }, [refreshStudent]);

  /* ── Guard ───────────────────────────────────────────────────────── */
  if (!lead) {
    return (
      <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Typography sx={{ color: 'text.disabled', fontSize: 14 }}>No student selected.</Typography>
      </Box>
    );
  }

  const assessment = journey.stages.find((stage) => stage.id === 'assessments');
  const readiness = [
    { label: 'Calls logged', value: String(interactions.length) },
    ...(isAssessmentEnabled() ? [{ label: 'Assessment', value: assessment?.detail || 'No assessment assigned' }] : []),
  ];
  const tabValue = HOME_TABS.some((tab) => tab.value === journeyTab) ? journeyTab : false;
  const dock = (
    <CounselorActionDock lead={lead} readiness={readiness} onChanged={handleCounselorAction}
      onContinue={() => openInMyStudents('registration')} />
  );

  return (
    <Box sx={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
      <Box data-home-cockpit sx={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', bgcolor: 'background.default' }}>
        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', p: { xs: 1, md: 2 } }}>
          <Box sx={{ maxWidth: 1480, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            {['overview', 'counseling', 'assessments'].includes(journeyTab) && <CounselorQueueNotice student={lead} />}

            <HomeIdentityStrip
              lead={lead}
              onBack={leaveStudent}
              onRefresh={refreshStats}
              onTagsChange={({ tags, history }) => setActiveStudent({ ...lead, tags, history })}
              onWhatsApp={() => setWhatsappOpen(true)}
              call={{
                label: CALL_LABEL[callStatus] ?? 'Ready', tone: pillTone, active: isOnCall, ended: callDone, elapsedMs: callElapsedMs,
                canStart: canStartCall, onStart: () => startCall(lead), onEnd: endCall, onPhone: () => setDialerOpen(true),
              }}
            />

            <Surface data-home-journey sx={{ overflow: 'hidden' }}>
              {journey.bar}
              {historyError && <Typography sx={{ fontSize: 11, color: 'error.main', px: 2, pb: 1 }}>{historyError}</Typography>}
            </Surface>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: `minmax(0, 1fr) ${DOCK_WIDTH}px` }, gap: 1.5, alignItems: 'start' }}>
              <Surface data-home-workspace sx={{ display: 'flex', flexDirection: 'column', minHeight: { md: 420 } }}>
                <Box sx={{ borderBottom: 1, borderColor: 'divider', px: { xs: 0.5, md: 1.5 } }}>
                  <Tabs value={tabValue} onChange={(_, value) => setJourneyTab(value)} variant="scrollable" scrollButtons={false}
                    aria-label="Student workspace" sx={{ minHeight: 44 }}>
                    {HOME_TABS.map((tab) => <Tab key={tab.value} value={tab.value} label={tab.label} data-home-tab={tab.value} sx={{ minHeight: 44, fontWeight: 700 }} />)}
                  </Tabs>
                </Box>
                {tabValue === false && (
                  <Box sx={{ px: { xs: 1.25, md: 2 }, pt: 1.25 }}>
                    <Button size="small" startIcon={<ArrowBackIcon sx={{ fontSize: 15 }} />} onClick={() => setJourneyTab('counseling')} data-back-to-brief>Back to Brief</Button>
                  </Box>
                )}
                <Box sx={{ p: { xs: 1.25, md: 2 }, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                  {journey.content}
                </Box>
              </Surface>

              {!compact && (
                <Box component="aside" aria-label="Actions" data-action-dock
                  sx={{ position: 'sticky', top: 0, alignSelf: 'start', maxHeight: 'calc(100vh - 160px)', overflowY: 'auto', pb: 0.5 }}>
                  {dock}
                </Box>
              )}
            </Box>
          </Box>
        </Box>

        {compact && (
          <>
            <Box data-action-bar sx={{ flexShrink: 0, display: 'flex', gap: 1, p: 1, bgcolor: 'background.paper', borderTop: 1, borderColor: 'divider', boxShadow: '0 -4px 14px rgba(15,23,42,0.08)' }}>
              <Button fullWidth variant="contained" startIcon={<EditNoteIcon />} onClick={() => setDockOpen(true)} data-open-dock="log">Log this call</Button>
              <Button fullWidth variant="outlined" color="success" startIcon={<FlagCircleIcon />} onClick={() => setDockOpen(true)} data-open-dock="finish">Finish counseling</Button>
            </Box>
            <Drawer anchor="bottom" open={dockOpen} onClose={() => setDockOpen(false)} ModalProps={{ keepMounted: true }}
              slotProps={{ paper: { sx: { maxHeight: '88vh', borderTopLeftRadius: 16, borderTopRightRadius: 16, bgcolor: 'background.default', p: 1.5 } } }}>
              <Box data-action-dock sx={{ overflowY: 'auto' }}>{dock}</Box>
            </Drawer>
          </>
        )}
      </Box>
      <WhatsAppSidebar open={whatsappOpen} onClose={() => setWhatsappOpen(false)} lead={lead} />
      <CallScreen
        open={dialerOpen}
        onClose={() => setDialerOpen(false)}
        timerSeconds={Math.floor(callElapsedMs / 1000)}
        phone={phone}
        lead={lead}
        startCall={startCall}
        endCall={endCall}
        callActive={isOnCall}
        callConnected={callStatus === CALL_STATUS.CONNECTED}
        callEnding={callStatus === CALL_STATUS.ENDING}
      />
    </Box>
  );
}
