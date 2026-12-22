import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, TextField, Typography } from '@mui/material';
import client from '../../api/client.js';
import { CounsellorReportModal } from './components/CounsellorReportModal.jsx';
import { ArrowRight, CheckCircle2, ClipboardList, Clock3, Copy, FileText, Plus, RefreshCw, Send, ShieldCheck, X } from 'lucide-react';
import AssessmentReportDialog from './components/AssessmentReportDialog.jsx';
import './assessment.css';

export default function CounselorAssessments({ lead, onChanged }) {
  const [assignments, setAssignments] = useState([]);
  const [filter, setFilter] = useState('all');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const [deadline, setDeadline] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [assignmentError, setAssignmentError] = useState('');
  const [refreshWarning, setRefreshWarning] = useState('');
  const [assignmentNotice, setAssignmentNotice] = useState('');
  const [report, setReport] = useState(null);
  const [showDossier, setShowDossier] = useState(false);
  const [notes, setNotes] = useState('');
  const [aiConfigured, setAiConfigured] = useState(false);
  const [revokeId, setRevokeId] = useState(null);
  const currentLead = useRef(lead._id);
  const assignmentInFlight = useRef(false);
  const assignmentRequestKey = useRef(null);
  const refreshVersion = useRef(0);
  currentLead.current = lead._id;
  const refresh = useCallback(async () => {
    const version = ++refreshVersion.current;
    const { data } = await client.get(`/assessments/leads/${lead._id}`);
    if (currentLead.current !== lead._id || version !== refreshVersion.current) return;
    setAssignments(data.data.assignments); setAiConfigured(data.data.aiConfigured); setRefreshWarning('');
  }, [lead._id]);
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError('');
    setAssigning(false); setDeadline(''); setAssignmentError(''); setLink('');
    setRefreshWarning(''); setAssignmentNotice('');
    assignmentRequestKey.current = null;
    setFilter('all'); setCopied(false);
    setAssignments([]); setReport(null); setShowDossier(false); setRevokeId(null);
    refresh().catch(err => { if (!cancelled) setError(err.response?.data?.message || err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [refresh]);
  const action = async fn => {
    setBusy(true); setError('');
    try { await fn(); await refresh(); onChanged?.(); }
    catch (err) { setError(err.response?.data?.message || err.message); }
    finally { setBusy(false); }
  };
  const openReport = async assignment => {
    const { data } = await client.get(`/assessments/${assignment._id}/report`);
    if (currentLead.current !== lead._id) return;
    setReport(data.data); setNotes(data.data.assignment.counselorNotes || '');
  };
  const assignAssessment = async event => {
    event.preventDefault();
    if (assignmentInFlight.current || busy) return;
    assignmentInFlight.current = true;
    setBusy(true); setAssignmentError(''); setRefreshWarning('');
    try {
      const date = deadline ? new Date(deadline) : null;
      if (date && !Number.isFinite(date.getTime())) {
        setAssignmentError('Enter a valid deadline or leave it blank.');
        return;
      }
      assignmentRequestKey.current ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
      const { data } = await client.post(`/assessments/leads/${lead._id}`, date ? { expiresAt: date.toISOString() } : {}, {
        headers: { 'Idempotency-Key': assignmentRequestKey.current },
      });
      if (currentLead.current !== lead._id) return;
      // Confirmed creation stays successful even if the following list GET fails.
      ++refreshVersion.current;
      setAssignments(previous => [data.data.assignment, ...previous.filter(item => item._id !== data.data.assignment._id)]);
      setFilter('all'); setLink(data.data.invitationUrl || ''); setCopied(false); setAssigning(false); setDeadline('');
      setError('');
      setAssignmentNotice(data.data.replayed && !data.data.invitationUrl ? 'Assessment already assigned. Its invitation has been used, replaced or expired; this retry did not create a new assessment.' : '');
      assignmentRequestKey.current = null;
      await refresh().catch(() => {
        if (currentLead.current === lead._id) setRefreshWarning('Assessment assigned successfully. Use Refresh to reload the assessment list.');
      });
      onChanged?.();
    } catch (err) { if (currentLead.current === lead._id) setAssignmentError(err.response?.data?.message || 'Could not confirm the assignment. Retry safely using the same deadline; no duplicate assessment will be created.'); }
    finally { assignmentInFlight.current = false; setBusy(false); }
  };
  const startAssignment = () => { assignmentRequestKey.current = null; setError(''); setAssignmentNotice(''); setDeadline(''); setAssignmentError(''); setAssigning(true); };
  const closeAssignment = () => { if (!busy) { setAssigning(false); setDeadline(''); setAssignmentError(''); } };
  const stateOf = assignment => ['submitted', 'reviewed', 'revoked'].includes(assignment.status) ? assignment.status :
    new Date(assignment.expiresAt) <= new Date() ? 'expired' : assignment.status;
  const counts = { all: assignments.length,
    active: assignments.filter(item => ['assigned', 'in-progress'].includes(stateOf(item))).length,
    complete: assignments.filter(item => ['submitted', 'reviewed'].includes(stateOf(item))).length,
    archived: assignments.filter(item => ['expired', 'revoked'].includes(stateOf(item))).length };
  const visible = assignments.filter(item => filter === 'all' ||
    filter === 'active' && ['assigned', 'in-progress'].includes(stateOf(item)) ||
    filter === 'complete' && ['submitted', 'reviewed'].includes(stateOf(item)) ||
    filter === 'archived' && ['expired', 'revoked'].includes(stateOf(item)));
  const displayDate = value => value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not recorded';
  const STATUS_LABEL = { assigned: 'Assigned', 'in-progress': 'In progress', submitted: 'Submitted', reviewed: 'Reviewed', expired: 'Expired', revoked: 'Revoked' };
  const FILTERS = [['all', 'Assigned', ClipboardList], ['active', 'Awaiting', Clock3], ['complete', 'Reports ready', FileText], ['archived', 'Archived', X]];
  return <Box className="counselor-assessments assessment-compact">
    <header className="ac-bar">
      <div className="ac-title"><ClipboardList size={17} /><Typography component="h2" variant="subtitle1">Student assessments</Typography></div>
      <nav className="ac-filters" aria-label="Assessment status filters">
        {FILTERS.map(([key, label, Icon]) => <button type="button" key={key} onClick={() => setFilter(key)} aria-pressed={filter === key} disabled={loading}>
          <Icon size={13} />{label}<span>{loading ? '-' : counts[key]}</span></button>)}
      </nav>
      <div className="ac-actions">
        <IconButton size="small" aria-label="Refresh" disabled={busy || loading} onClick={() => action(refresh)}><RefreshCw size={15} /></IconButton>
        {!assigning && <Button size="small" variant="contained" disabled={busy || loading} startIcon={<Plus size={14} />} onClick={startAssignment}>Assign assessment</Button>}
      </div>
    </header>
    {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
    {refreshWarning && <Alert severity="warning" sx={{ mt: 1 }}>{refreshWarning}</Alert>}
    {assignmentNotice && <Alert severity="success" role="status" sx={{ mt: 1 }}>{assignmentNotice}</Alert>}
    {link && <section className="assessment-invitation-card">
      <div className="assessment-invitation-heading"><span><CheckCircle2 size={18} /></span><div><h3>Invitation ready to send</h3><p>Copy this private link and share it with the student. It can be opened once. Regenerating a link replaces the previous invitation and student session.</p></div>
        <IconButton size="small" aria-label="Dismiss invitation" disabled={busy} onClick={() => setLink('')}><X size={15} /></IconButton></div>
      <div className="assessment-invitation-link"><TextField fullWidth size="small" label="Private assessment link" value={link} slotProps={{ input: { readOnly: true } }} />
        <Button size="small" variant="contained" startIcon={<Copy size={14} />} disabled={busy} onClick={() => action(async () => { await navigator.clipboard.writeText(link); setCopied(true); })}>{copied ? 'Copied' : 'Copy link'}</Button></div>
    </section>}
    {loading ? <div className="assessment-admin-loading"><CircularProgress size={20} aria-label="Loading assessments" /><span>Loading assessment history...</span></div> : !assignments.length ?
      <section className="ac-empty">
        <ClipboardList size={20} />
        <div><strong>No assessments assigned yet.</strong><span>The student completes the study-abroad questionnaire privately; scores and reports are visible only to counselors.</span></div>
        <div className="ac-steps"><span><b>1</b> Assign</span><ArrowRight size={12} /><span><b>2</b> Share link</span><ArrowRight size={12} /><span><b>3</b> Review</span></div>
      </section> :
      <div className="ac-list" role="list">{visible.length ? visible.map(assignment => {
        const state = stateOf(assignment);
        const complete = ['submitted', 'reviewed'].includes(state);
        const expired = state === 'expired';
        const note = state === 'in-progress' && Number.isInteger(assignment.currentStep) ? `Last saved at question ${assignment.currentStep + 1} of 34`
          : complete ? 'Responses and scores are ready to review' : expired ? 'Deadline passed. Assign a new assessment to continue.' : state === 'assigned' ? 'Waiting for the student to start' : '';
        return <article className="ac-row" key={assignment._id} role="listitem">
          <span className={`assessment-status assessment-status-${state}`}>{STATUS_LABEL[state] || state}</span>
          <strong className="ac-name">Study Abroad Assessment</strong>
          <span className="ac-meta">Assigned <b>{displayDate(assignment.createdAt)}</b></span>
          <span className="ac-meta">Deadline <b title={new Date(assignment.expiresAt).toLocaleString()}>{displayDate(assignment.expiresAt)}</b></span>
          {assignment.submittedAt && <span className="ac-meta">Submitted <b>{displayDate(assignment.submittedAt)}</b></span>}
          {assignment.reviewedAt && <span className="ac-meta">Reviewed <b>{displayDate(assignment.reviewedAt)}</b></span>}
          {note && <span className={`ac-note${expired ? ' ac-note-expired' : ''}`}>{complete && <CheckCircle2 size={12} />}{note}</span>}
          <span className="ac-row-actions">{complete ? <Button size="small" variant="outlined" disabled={busy} endIcon={<ArrowRight size={13} />} onClick={() => action(() => openReport(assignment))}>View report</Button> : state !== 'revoked' && <>
            <Button size="small" disabled={busy || expired} onClick={() => action(async () => { const { data } = await client.post(`/assessments/${assignment._id}/invitation`); setLink(data.data.invitationUrl); setCopied(false); })}>Regenerate link</Button>
            <Button size="small" color="error" disabled={busy} onClick={() => setRevokeId(assignment._id)}>Revoke</Button>
          </>}</span>
        </article>;
      }) : <div className="assessment-filter-empty">No assessments in this view. Choose another status to see the student's history.</div>}</div>}
    <Dialog open={assigning} onClose={closeAssignment} fullWidth maxWidth="sm" aria-labelledby="assign-assessment-title" slotProps={{ paper: { className: 'assessment-assignment-drawer assessment-assignment-modal' } }}>
      <header className="assessment-drawer-header"><div><span className="assessment-admin-eyebrow">A NEW STARTING POINT</span><h2 id="assign-assessment-title">Assign a new assessment</h2></div><IconButton aria-label="Close assignment" disabled={busy} onClick={closeAssignment}><X size={19} /></IconButton></header>
      <Stack component="form" noValidate onSubmit={assignAssessment} spacing={1.75} className="assessment-drawer-form">
        <div className="assessment-drawer-student"><span>{(lead.studentName || 'S').slice(0, 1).toUpperCase()}</span><div><strong>{lead.studentName || 'Student'}</strong><small>{lead.referenceId || 'Study abroad assessment'}</small></div></div>
        <div className="assessment-drawer-guide"><ClipboardList size={20} /><div><h3>Study Abroad Assessment</h3><p>34 questions covering career goals, study preferences, budget and readiness for life abroad.</p></div></div>
        <TextField label="Deadline (optional)" type="datetime-local" size="small" value={deadline} onChange={event => setDeadline(event.target.value)} disabled={busy}
          helperText="Leave blank for the default seven-day deadline. A custom deadline must be within the next 90 days." slotProps={{ inputLabel: { shrink: true } }} />
        <div className="assessment-drawer-expectations"><h3>What happens next</h3><p><Send size={15} />You receive a private invitation link to share.</p><p><ShieldCheck size={15} />The student sees their questions and submission confirmation.</p><p><FileText size={15} />Responses, scores and reports stay in your portal.</p></div>
        {assignmentError && <Alert severity="error">{assignmentError}</Alert>}
        <div className="assessment-drawer-footer"><Button type="button" disabled={busy} onClick={closeAssignment}>Cancel</Button><Button type="submit" variant="contained" disabled={busy} endIcon={busy ? <CircularProgress color="inherit" size={15} /> : <ArrowRight size={16} />}>{busy ? 'Assigning…' : 'Assign assessment'}</Button></div>
      </Stack>
    </Dialog>
    <Dialog open={Boolean(revokeId)} onClose={() => !busy && setRevokeId(null)}>
      <DialogTitle>Revoke this assessment?</DialogTitle><DialogContent><Typography>The invitation and student session will stop working. Saved answers will be retained.</Typography></DialogContent>
      <DialogActions><Button disabled={busy} onClick={() => setRevokeId(null)}>Cancel</Button><Button disabled={busy} color="error" onClick={() => action(async () => { await client.post(`/assessments/${revokeId}/revoke`); setRevokeId(null); setLink(''); })}>Revoke</Button></DialogActions>
    </Dialog>
    <AssessmentReportDialog report={report} open={Boolean(report) && !showDossier} onClose={() => setReport(null)} onDossier={() => setShowDossier(true)}
      notes={notes} setNotes={setNotes} busy={busy} error={error} aiConfigured={aiConfigured}
      onAi={() => action(async () => { const { data } = await client.post(`/assessments/${report.assignment._id}/ai`); setReport(data.data); })}
      onRefresh={() => action(() => openReport(report.assignment))}
      onReview={() => action(async () => { await client.put(`/assessments/${report.assignment._id}/review`, { notes }); await openReport(report.assignment); })} />
    {showDossier && report && <div className="assessment-ui"><CounsellorReportModal data={report.answers} result={report.result} reference={lead.referenceId} onClose={() => setShowDossier(false)} /></div>}
  </Box>;
}
