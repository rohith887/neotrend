import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material';
import client from '../../api/client.js';
import { COUNSELOR_WORKSPACE_STUDENT_KEY as WORKSPACE_STUDENT_KEY } from '../../api/storage.js';
import { fetchCallbacks } from '../../api/dashboard.js';
import { fetchMyStudents, claimNextStudent } from '../../api/counselor.js';
import { CALL_ACTIVE, CALL_STATUS, useCounselor } from '../../context/CounselorContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { useCachedFetch } from '../../context/CacheContext.jsx';
import CounselorWorkspaceShell from './CounselorWorkspaceShell.jsx';
import CounselorQueueDashboard from './CounselorQueueDashboard.jsx';

/* ═══════════════════════════════════════════════════════════════════════
   COUNSELOR WORKSPACE — Agent-style clone.

   STRUCTURE (mirrors Agent Workspace):
     Empty State → Fetch Student → Agent-style loaded workspace.

   When no student is loaded:
     → Agent-style empty workspace with "Fetch Student" as primary action.

   When a student is loaded:
     → Agent-style 2-column layout (35%/65%):
       Left:  CounselorActionPanel (counseling workflow)
       Right: Journey stages (universities, shortlist, applications, etc.)

   Data comes from existing counselor endpoints:
     GET /counselor/my-students   (counselor queue)
     GET /leads/:id               (hydrates the full lead)
     GET /agent/dashboard/callbacks (follow-ups, shared with Counselor)

   Call state (start/end/timer) lives in useCounselor().
   No new backend, no mock data.
   ═══════════════════════════════════════════════════════════════════════ */

const DEFAULT_CALLBACKS = { dueNow: [], upcoming: [], overdue: [], today: [], pendingCount: 0, overdueCount: 0 };

// Only the non-sensitive candidate reference is persisted, and only for this
// tab. Student details are always re-read from the authenticated API.
const readStoredStudentId = () => {
  try { return sessionStorage.getItem(WORKSPACE_STUDENT_KEY) || null; } catch { return null; }
};
const storeStudentId = (id) => {
  try {
    if (id) sessionStorage.setItem(WORKSPACE_STUDENT_KEY, String(id));
    else sessionStorage.removeItem(WORKSPACE_STUDENT_KEY);
  } catch { /* storage unavailable — restore simply won't be possible */ }
};

const idOf = (row) => row?._id ?? row?.id ?? row?.leadId ?? null;

export default function CounselorCallWorkspace({ routePayload, onNavigate }) {
  const { setActiveStudent, callStatus, startCall } = useCounselor();
  const { push } = useToast();

  const [student, setStudent] = useState(null);
  const [fetchingStudent, setFetchingStudent] = useState(false);
  const [restoringStudent, setRestoringStudent] = useState(
    () => !routePayload?._id && Boolean(readStoredStudentId())
  );
  const [restoreError, setRestoreError] = useState(null);
  const restoredRef = useRef(false);

  // ── Counselor queue (my-students) + follow-ups (callbacks/RNR) ──────
  const fetchStudentsCb = useCallback(async () => fetchMyStudents({ limit: 100 }), []);
  const { loading: studentsLoading, refetch: refetchStudents } = useCachedFetch(
    'cw-my-students', fetchStudentsCb, { staleTime: 30_000, refetchInterval: 30_000 }
  );

  const { data: callbacks, error: callbacksError, loading: callbacksLoading, refetch: refetchCallbacks } = useCachedFetch(
    'cw-callbacks', fetchCallbacks, { staleTime: 30_000, refetchInterval: 30_000 }
  );

  const cbs = callbacks ?? DEFAULT_CALLBACKS;

  // ── Load a student into the workspace ──────────────────────────────
  // The reference is stored as soon as it is known so a reload during the
  // lead request can still restore the same candidate.
  const loadStudent = useCallback(async (row, { persist = true } = {}) => {
    const leadId = idOf(row);
    if (!leadId) return null;
    setRestoreError(null);
    if (persist) storeStudentId(leadId);
    setFetchingStudent(true);
    try {
      const { data } = await client.get(`/leads/${leadId}`);
      const fresh = data.data?.lead ?? row;
      if (persist) storeStudentId(idOf(fresh) || leadId);
      setStudent(fresh);
      setActiveStudent(fresh);
      return fresh;
    } catch (err) {
      if (persist && [403, 404].includes(err?.response?.status)) storeStudentId(null);
      push(err?.response?.data?.message || 'Could not load student', 'danger');
      return null;
    } finally {
      setFetchingStudent(false);
    }
  }, [setActiveStudent, push]);

  // ── Restore the candidate after a browser refresh ─────────────────
  // Reads the latest lead through the authenticated API, then follows the
  // existing claim rules for the SAME candidate only. It never picks another
  // student from the queue and never invents access.
  const restoreStudent = useCallback(async () => {
    const storedId = readStoredStudentId();
    if (!storedId) { setRestoringStudent(false); setRestoreError(null); return null; }
    setRestoringStudent(true);
    setRestoreError(null);
    try {
      let lead = null;
      try {
        const { data } = await client.get(`/leads/${storedId}`);
        lead = data.data?.lead ?? data.data;
      } catch (err) {
        const status = err?.response?.status;
        if ([403, 404].includes(status)) storeStudentId(null);
        setRestoreError(status === 403
          ? 'This student is no longer assigned to you. Use Fetch Student or open My Students to continue.'
          : status === 404
            ? 'This student no longer exists. It may have been removed or merged.'
            : err?.response?.data?.message || 'Could not restore your student workspace.');
        return null;
      }
      if (!lead) {
        storeStudentId(null);
        setRestoreError('This student could not be restored.');
        return null;
      }

      const queue = lead.counselorQueue || {};
      if (queue.state === 'closed') {
        storeStudentId(null);
        setRestoreError('This student is closed or paused and cannot be reopened in the workspace.');
        return null;
      }

      // With no live claim, re-enter only this same candidate through the
      // existing resume rules (which validate eligibility and availability).
      if (!queue.canAct) {
        try {
          const resumed = await claimNextStudent({ leadId: storedId });
          lead = resumed?.lead || lead;
        } catch (err) {
          const status = err?.response?.status;
          if ([403, 404, 409].includes(status)) storeStudentId(null);
          setRestoreError(err?.response?.data?.message
            || 'This student can no longer be restored. Use Fetch Student or My Students to continue.');
          return null;
        }
      }

      // Prefer the fully hydrated document (queue flags, history, journey).
      let fresh = lead;
      try {
        const { data } = await client.get(`/leads/${idOf(lead) || storedId}`);
        fresh = data.data?.lead ?? fresh;
      } catch { /* keep the validated resume snapshot */ }

      const freshId = idOf(fresh) || storedId;
      storeStudentId(freshId);
      setStudent(fresh);
      setActiveStudent(fresh);
      return fresh;
    } finally {
      setRestoringStudent(false);
    }
  }, [setActiveStudent]);

  // ── "Call Now" / "Open Lead" — load into workspace ──────────────────
  const handleOpen = useCallback(async (entry, opts = {}) => {
    const loaded = await loadStudent(entry);
    refetchStudents();
    refetchCallbacks();
    if (loaded && opts.autoStart && callStatus === CALL_STATUS.IDLE) {
      startCall(loaded);
    }
  }, [loadStudent, refetchStudents, refetchCallbacks, callStatus, startCall]);

  // ── Back to empty workspace ─────────────────────────────────────────
  const handleBack = useCallback(() => {
    if (CALL_ACTIVE.has(callStatus)) return;
    storeStudentId(null);
    setRestoreError(null);
    setStudent(null);
    setActiveStudent(null);
    refetchStudents(); refetchCallbacks();
  }, [callStatus, setActiveStudent, refetchStudents, refetchCallbacks]);

  // ── "Fetch Student" — auto-load the next student from queue ─────────
  // Reserve the oldest available shared-queue student on the server. An
  // existing ready claim is resumed; cached rows never create reservations.
  const fetchNext = useCallback(async () => {
    if (CALL_ACTIVE.has(callStatus)) return;
    setFetchingStudent(true);
    try {
      const result = await claimNextStudent();
      const next = result.lead;
      if (next) await handleOpen(next, {});
      else push('No new students or due follow-ups are ready. Continue existing cases from My Students.', 'info');
    } catch (err) { push(err.response?.data?.message || 'Could not fetch student', 'danger'); }
    finally { setFetchingStudent(false); }
  }, [callStatus, handleOpen, push]);

  // ── Refresh queues after actions ────────────────────────────────────
  const refreshLists = useCallback(() => {
    refetchStudents();
    refetchCallbacks();
  }, [refetchStudents, refetchCallbacks]);

  // ── Initial load from dashboard shortcut state ──────────────────────
  useEffect(() => {
    if (routePayload?._id) {
      loadStudent(routePayload).then((loaded) => {
        if (loaded && routePayload?.autoStart && callStatus === CALL_STATUS.IDLE) {
          startCall(loaded);
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Restore the same candidate after a full page reload ────────────
  // Shortcut navigation already carries routePayload (which the router also
  // survives), so only a bare /counselor/workspace mount needs restoration.
  useEffect(() => {
    if (routePayload?._id || restoredRef.current) return;
    restoredRef.current = true;
    if (readStoredStudentId()) restoreStudent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Loading state ──────────────────────────────────────────────────
  const isLoading = studentsLoading || callbacksLoading;
  const callActive = CALL_ACTIVE.has(callStatus);

  // ════════════════════════════════════════════════════════════════════
  // RENDER: Student loaded → Agent-style workspace shell
  // ════════════════════════════════════════════════════════════════════
  if (student) {
    return (
      <CounselorWorkspaceShell
        student={student}
        onBack={handleBack}
        refreshStats={refreshLists}
        initialStage={routePayload?.stage ?? null}
      />
    );
  }

  // ════════════════════════════════════════════════════════════════════
  // RENDER: Restoring → explicit loading state (never the queue fallback)
  // ════════════════════════════════════════════════════════════════════
  if (restoringStudent) {
    return (
      <Box
        role="status"
        aria-live="polite"
        sx={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.25, p: 3 }}
      >
        <CircularProgress size={18} />
        <Typography sx={{ fontSize: 13.5, color: 'text.secondary' }}>Restoring your student workspace…</Typography>
      </Box>
    );
  }

  // ════════════════════════════════════════════════════════════════════
  // RENDER: No student → Counselor Queue Dashboard (KPI row + Follow-up
  // Queue + My Tasks + Performance Summary). Fetch Student stays the
  // primary action inside the dashboard header.
  // ════════════════════════════════════════════════════════════════════
  return (
    <Box sx={{ flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      {restoreError && (
        <Alert
          severity="warning"
          sx={{ mx: { xs: 1.5, md: 2 }, mt: { xs: 1.5, md: 2 }, flexShrink: 0 }}
          action={(
            <Box sx={{ display: 'flex', gap: 0.5 }}>
              <Button color="inherit" size="small" onClick={restoreStudent} disabled={restoringStudent}>Retry</Button>
              <Button
                color="inherit"
                size="small"
                onClick={() => { storeStudentId(null); setRestoreError(null); }}
              >
                Dismiss
              </Button>
            </Box>
          )}
        >
          {restoreError}
        </Alert>
      )}
      {callbacksError && !callbacks && !callbacksLoading && (
        <Alert
          severity="error"
          sx={{ mx: { xs: 1.5, md: 2 }, mt: { xs: 1.5, md: 2 }, flexShrink: 0 }}
          action={<Button color="inherit" size="small" onClick={() => refetchCallbacks().catch(() => {})}>Retry</Button>}
        >
          Could not load your follow-ups, so the list below may be incomplete.
        </Alert>
      )}
      <CounselorQueueDashboard
        studentsLoading={isLoading}
        cbs={cbs}
        callbacksLoading={callbacksLoading}
        onOpenStudent={(row) => handleOpen(row, {})}
        onFetchStudent={fetchNext}
        onNavigate={onNavigate}
        fetchingStudent={fetchingStudent}
        callActive={callActive}
      />
    </Box>
  );
}
