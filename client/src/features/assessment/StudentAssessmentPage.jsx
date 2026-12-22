import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Paper, Typography } from '@mui/material';
import { CheckCircle2, Clock3, Pause, RefreshCw, ShieldCheck, ShieldAlert, CloudCheck, LoaderCircle } from 'lucide-react';
import { AssessmentFlow } from './components/AssessmentFlow.jsx';
import logo from '../../assets/gr3.png';
import './assessment.css';

const STORAGE = 'tasa-student-assessment-session';
const readSession = () => {
  try { return sessionStorage.getItem(STORAGE) || ''; } catch { return ''; }
};
const api = async (path, token, body, method = 'GET') => {
  const response = await fetch(`${import.meta.env.VITE_API_BASE_URL || '/api'}/assessments${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await response.json();
  if (!response.ok) throw Object.assign(new Error(json.message || 'Assessment request failed'), { status: response.status, details: json.errors });
  return json.data;
};
// "6 November 2026" in the viewer's own calendar; no clock time or timezone text.
const deadlineDate = value => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const deadlineDateShort = value => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// "Due in 2 days" / "Due in 5 hours" / "Due in 12 min", from the server-corrected clock.
const dueIn = (value, now) => {
  const ms = new Date(value).getTime() - now;
  if (ms <= 0) return 'Deadline passed';
  const minutes = Math.ceil(ms / 60000);
  if (minutes < 60) return `Due in ${minutes} min`;
  const hours = Math.floor(ms / 3600000);
  if (hours < 24) return `Due in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const days = Math.floor(ms / 86400000);
  return `Due in ${days} ${days === 1 ? 'day' : 'days'}`;
};

export default function StudentAssessmentPage() {
  const [assignment, setAssignment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [paused, setPaused] = useState(false);
  const [resumed, setResumed] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [expired, setExpired] = useState(false);
  const [checkingDeadline, setCheckingDeadline] = useState(false);
  const [deadlineError, setDeadlineError] = useState('');
  const [savedAt, setSavedAt] = useState(null);
  const [tick, setTick] = useState(0);
  const token = useRef(readSession());
  const revision = useRef(0);
  const pending = useRef(null);
  const timer = useRef(null);
  const queue = useRef(Promise.resolve(true));
  const submittingRef = useRef(false);
  const ready = useRef(false);
  const expiredRef = useRef(false);
  const checkingRef = useRef(false);
  const deadlineBlocked = useRef(false);
  const serverOffset = useRef(0);
  const mounted = useRef(true);
  const lastSaved = useRef('');
  const draftRetryAllowed = useRef(true);

  const expire = useCallback(err => {
    expiredRef.current = true;
    ready.current = false;
    clearTimeout(timer.current);
    if (mounted.current) {
      const deadline = err?.details?.find?.(detail => detail.field === 'expiresAt')?.value;
      if (deadline) setAssignment(previous => ({ ...previous, expiresAt: deadline }));
      setExpired(true); setError(''); setSubmitError('');
    }
  }, []);
  const checkDeadline = useCallback(async () => {
    if (checkingRef.current || expiredRef.current) return;
    const resuming = deadlineBlocked.current;
    checkingRef.current = true;
    deadlineBlocked.current = true;
    if (mounted.current) { setCheckingDeadline(true); setDeadlineError(''); }
    try {
      const current = await api('/student', token.current);
      if (!mounted.current) return;
      serverOffset.current = current.serverTime ? new Date(current.serverTime).getTime() - Date.now() : 0;
      // Checking expiry must not overwrite a newer local draft or its revision.
      setAssignment(previous => ({ ...previous, expiresAt: current.expiresAt, serverTime: current.serverTime, status: current.status }));
      deadlineBlocked.current = false;
      if (resuming && current.draftRevision === revision.current) draftRetryAllowed.current = true;
      return current;
    } catch (err) {
      if (err.status === 410) expire(err);
      else if (mounted.current) setDeadlineError(`Unable to verify assessment availability: ${err.message}`);
    } finally {
      checkingRef.current = false;
      if (mounted.current) setCheckingDeadline(false);
    }
  }, [expire]);

  const acknowledgeDraft = useCallback((snapshot, saved) => {
    revision.current = saved.draftRevision;
    lastSaved.current = JSON.stringify(snapshot);
    draftRetryAllowed.current = true;
    if (mounted.current) {
      setSavedAt(new Date(saved.updatedAt || Date.now()));
      setDirty(JSON.stringify(pending.current) !== lastSaved.current);
      setError('');
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    // StrictMode cleanup must not consume a single-use invitation twice.
    let cancelled = false;
    Promise.resolve().then(async () => {
      if (cancelled) return;
      try {
        const invite = new URLSearchParams(window.location.hash.slice(1)).get('invite');
        let data;
        if (invite) {
          const redeemed = await api('/invitations/redeem', '', { token: invite }, 'POST');
          token.current = redeemed.token;
          try { sessionStorage.setItem(STORAGE, redeemed.token); } catch {}
          history.replaceState(null, '', window.location.pathname);
          data = redeemed.assignment;
        } else {
          if (!token.current) throw new Error('Open the assessment link sent by your counselor to begin.');
          data = await api('/student', token.current);
        }
        if (cancelled) return;
        revision.current = data.draftRevision;
        pending.current = { answers: data.answers, currentStep: data.currentStep, reviewFlags: data.reviewFlags || [] };
        lastSaved.current = JSON.stringify(pending.current);
        serverOffset.current = data.serverTime ? new Date(data.serverTime).getTime() - Date.now() : 0;
        ready.current = true;
        setSavedAt(data.updatedAt ? new Date(data.updatedAt) : null);
        setAssignment(data);
      } catch (err) {
        if (!cancelled) {
          if (err.status === 410 && err.message === 'Assessment deadline has passed') {
            expire(err);
          } else setError(err.message);
        }
      } finally { if (!cancelled) setLoading(false); }
    });
    return () => { cancelled = true; mounted.current = false; clearTimeout(timer.current); };
  }, [expire]);

  const flushDraft = useCallback(() => {
    clearTimeout(timer.current);
    const snapshot = pending.current;
    if (!ready.current || !snapshot || expiredRef.current || deadlineBlocked.current) return Promise.resolve(false);
    if (submittingRef.current) return queue.current;
    queue.current = queue.current.catch(() => false).then(async () => {
      if (expiredRef.current || deadlineBlocked.current) return false;
      const serialized = JSON.stringify(snapshot);
      if (serialized === lastSaved.current) return true;
      if (mounted.current) setSaving(true);
      try {
        const saved = await api('/student/draft', token.current, { ...snapshot, draftRevision: revision.current }, 'PUT');
        acknowledgeDraft(snapshot, saved);
        return true;
      } catch (err) {
        draftRetryAllowed.current = false;
        if (err.status === 410) expire(err);
        else {
          if (mounted.current) setError(`Progress could not be saved: ${err.message}`);
          if (err.status === 409) {
            // A lost acknowledgement may leave the server one revision ahead.
            // Only adopt that revision if GET confirms this exact draft; never
            // overwrite different answers from another tab or retry in a loop.
            const current = await checkDeadline();
            if (current && !['submitted', 'reviewed'].includes(current.status) && current.draftRevision > revision.current &&
                JSON.stringify({ answers: current.answers, currentStep: current.currentStep, reviewFlags: current.reviewFlags || [] }) === serialized) {
              acknowledgeDraft(snapshot, current);
              return true;
            }
          }
        }
        return false;
      } finally { if (mounted.current) setSaving(false); }
    });
    return queue.current;
  }, [expire, checkDeadline, acknowledgeDraft]);

  const saveProgress = useCallback((answers, currentStep, reviewFlags = []) => {
    if (submittingRef.current || expiredRef.current) return;
    pending.current = { answers, currentStep, reviewFlags };
    const changed = JSON.stringify(pending.current) !== lastSaved.current;
    setDirty(changed);
    clearTimeout(timer.current);
    if (changed && !deadlineBlocked.current && draftRetryAllowed.current) timer.current = setTimeout(flushDraft, 700);
  }, [flushDraft]);

  useEffect(() => {
    // Resume edits interrupted by an availability check or an older save. This
    // also saves a revert made while the previous draft was still in flight.
    if (!saving && !checkingDeadline && !deadlineError && draftRetryAllowed.current && ready.current && !expiredRef.current &&
        pending.current && JSON.stringify(pending.current) !== lastSaved.current) {
      clearTimeout(timer.current);
      timer.current = setTimeout(flushDraft, 700);
    }
  }, [saving, dirty, checkingDeadline, deadlineError, flushDraft]);

  useEffect(() => {
    if (!assignment?.expiresAt || expired || ['submitted', 'reviewed'].includes(assignment.status)) return;
    const remaining = new Date(assignment.expiresAt).getTime() - (Date.now() + serverOffset.current);
    const deadlineTimer = setTimeout(checkDeadline, Math.min(Math.max(remaining + 50, 0), 2147483647));
    const checkOnReturn = () => {
      if (document.visibilityState === 'visible' && Date.now() + serverOffset.current >= new Date(assignment.expiresAt).getTime()) checkDeadline();
    };
    window.addEventListener('focus', checkOnReturn);
    document.addEventListener('visibilitychange', checkOnReturn);
    return () => { clearTimeout(deadlineTimer); window.removeEventListener('focus', checkOnReturn); document.removeEventListener('visibilitychange', checkOnReturn); };
  }, [assignment?.expiresAt, assignment?.serverTime, assignment?.status, expired, checkDeadline]);

  useEffect(() => {
    // Keep the "Due in ..." chip current without touching the draft or the deadline checks.
    const timerId = setInterval(() => setTick(value => value + 1), 30000);
    return () => clearInterval(timerId);
  }, []);

  useEffect(() => {
    const warn = event => {
      if (pending.current && JSON.stringify(pending.current) !== lastSaved.current && !submittingRef.current && !expiredRef.current) {
        event.preventDefault(); event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const submit = async answers => {
    if (submittingRef.current || expiredRef.current || deadlineBlocked.current) return;
    submittingRef.current = true;
    clearTimeout(timer.current);
    setSubmitting(true); setSubmitError('');
    try {
      await queue.current;
      if (expiredRef.current || deadlineBlocked.current) return;
      // Final submission carries all responses, even if the last autosave failed.
      await api('/student/submit', token.current, {
        ...pending.current, answers, currentStep: pending.current?.currentStep || 0, draftRevision: revision.current,
      }, 'POST');
      lastSaved.current = JSON.stringify(pending.current);
      setError(''); setDirty(false);
      setAssignment(previous => ({ ...previous, status: 'submitted' }));
    } catch (err) {
      if (err.status === 410) expire(err);
      else { setSubmitError(err.message); if (err.status === 409) await checkDeadline(); }
    } finally { submittingRef.current = false; setSubmitting(false); }
  };
  const pause = async () => {
    setPausing(true);
    try {
      if (await flushDraft()) {
        setAssignment(previous => ({ ...previous, ...pending.current }));
        setPaused(true);
      }
    } finally { setPausing(false); }
  };

  if (loading) return <Box className="student-assessment assessment-loading"><CircularProgress aria-label="Loading assessment" size={28} sx={{ color: '#087f78' }} /><Typography>Opening your assessment…</Typography></Box>;
  if (!assignment && !expired) return <Box className="student-assessment assessment-loading"><Alert severity="info">{error}</Alert></Box>;
  const complete = ['submitted', 'reviewed'].includes(assignment?.status);
  const saveStatus = saving ? 'Saving…' : error ? 'Save failed —' : dirty ? 'Saving…' : savedAt ? `Saved at ${savedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false })}` : 'No unsaved changes';
  const blocked = submitting || pausing || checkingDeadline || !!deadlineError;
  return <Box className="student-assessment assessment-workspace">
    <header className="assessment-app-header">
      <div className="assessment-brand"><img src={logo} alt="Grassroots Study Abroad" /><h1>GR Study Abroad Student Assessment</h1></div>
      <div className="assessment-header-actions">
        {!complete && assignment?.expiresAt && (() => {
          const remaining = new Date(assignment.expiresAt).getTime() - (Date.now() + serverOffset.current);
          return <div className="assessment-deadline" data-urgent={remaining < 86400000} title={'Due ' + deadlineDate(assignment.expiresAt)} data-tick={tick}>
            <Clock3 size={14} /><strong>{dueIn(assignment.expiresAt, Date.now() + serverOffset.current)}</strong>
            <time dateTime={assignment.expiresAt}><span className="assessment-date-long">{deadlineDate(assignment.expiresAt)}</span><span className="assessment-date-short">{deadlineDateShort(assignment.expiresAt)}</span></time>
          </div>;
        })()}
        {!complete && !expired && <div className="assessment-header-save" data-state={saving ? 'saving' : error ? 'failed' : dirty ? 'saving' : 'saved'}>
          {saving || dirty && !error ? <LoaderCircle size={15} className="assessment-spinning" /> : error ? <ShieldAlert size={15} /> : <CloudCheck size={15} />}
          <span role="status" aria-live="polite">{saveStatus}</span>
          {error && <button type="button" disabled={blocked || saving} onClick={flushDraft}><RefreshCw size={13} />Retry</button>}
        </div>}
        {!complete && !expired && !paused && <button type="button" className="assessment-pause" disabled={blocked || saving} onClick={pause} aria-label="Save and pause"><Pause size={15} /><span className="assessment-pause-label">Save & Pause</span></button>}
        {complete && <span className="assessment-submitted-badge"><CheckCircle2 size={16} />Submitted</span>}
      </div>
    </header>
    {checkingDeadline && <Alert severity="info">Checking assessment availability…</Alert>}
    {deadlineError && <Alert severity="error" action={<Button onClick={checkDeadline}>Retry</Button>}>{deadlineError} Editing is paused until availability is confirmed.</Alert>}
    {expired ? <Paper className="assessment-state-card" elevation={0} role="alert">
      <div className="assessment-state-icon"><ShieldAlert size={28} /></div>
      <Typography variant="h5" component="h2" gutterBottom>Assessment expired</Typography>
      <Typography>The deadline has passed. Answers and submissions are now closed.</Typography>
      <Typography sx={{ mt: 2 }}>Contact your counselor to arrange a new assessment.</Typography>
      <div className="assessment-state-note"><ShieldCheck size={16} /><span>Previously saved responses remain in your assessment record.</span></div>
    </Paper> : complete ? <Paper className="assessment-state-card" elevation={0}>
      <div className="assessment-state-icon"><CheckCircle2 size={32} /></div>
      <Typography variant="h5" gutterBottom>Thank you—your assessment is submitted.</Typography>
      <Typography>Your counselor will review your responses and discuss the findings with you.</Typography>
      <div className="assessment-state-note"><ShieldCheck size={16} /><span>Your responses have been saved. You can close this page.</span></div>
    </Paper> : paused ? <Paper className="assessment-state-card" elevation={0}>
      <div className="assessment-state-icon"><Pause size={28} /></div>
      <Typography variant="h5" gutterBottom>Take a break. Continue when you’re ready.</Typography>
      <Typography gutterBottom>Your progress is saved. You can resume in this browser.</Typography>
      <Button variant="contained" disabled={blocked} sx={{ mt: 2, bgcolor: '#087f78' }} onClick={() => { setResumed(true); setPaused(false); }}>Resume assessment</Button>
    </Paper> : <Box className="assessment-ui" component="fieldset" disabled={blocked}>
      <AssessmentFlow initialData={assignment.answers} initialStep={assignment.currentStep} initialReviewFlags={assignment.reviewFlags}
        initialView={resumed ? 'questions' : undefined} onSaveProgress={saveProgress} onSaveNow={flushDraft} onComplete={submit} disabled={blocked}
        submitError={submitError || error} onCancel={pause} />
    </Box>}
    {submitting && <Box sx={{ position: 'fixed', inset: 0, zIndex: 2000, bgcolor: '#ffffffdd', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
      <CircularProgress sx={{ color: '#087f78' }} /><Typography role="status">Submitting your assessment…</Typography>
    </Box>}
  </Box>;
}
