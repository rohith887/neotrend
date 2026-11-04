import { useEffect, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogContent, DialogTitle, IconButton, LinearProgress, Tab, Tabs, TextField, Typography } from '@mui/material';
import { ArrowUpRight, CheckCircle2, FileText, MessageSquare, ShieldCheck, Sparkles, X } from 'lucide-react';
import { ASSESSMENT_QUESTIONS } from '../../../../../shared/assessment/assessmentQuestions.js';
import { ASSESSMENT_SECTIONS, answerEntries } from '../assessmentProgress.js';

const DIMENSIONS = {
  academicReadinessScore: 'Academic readiness', careerClarityScore: 'Career clarity', courseFitScore: 'Course fit',
  financialReadinessScore: 'Financial readiness', internationalReadinessScore: 'International readiness',
  roiOrientationScore: 'ROI orientation', countryFlexibilityScore: 'Country flexibility', goalAlignmentScore: 'Goal alignment', psychologicalFitScore: 'Psychological fit',
};
const date = value => value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not recorded';

export default function AssessmentReportDialog({ report, open, onClose, onDossier, notes, setNotes, onReview, onAi, onRefresh, aiConfigured, busy, error }) {
  const [tab, setTab] = useState('summary');
  useEffect(() => { setTab('summary'); }, [report?.assignment?._id]);
  if (!report) return null;
  const scores = report.result.scores;
  const overall = Number.isFinite(scores.overallScore) ? scores.overallScore : 0;
  return <Dialog open={open} onClose={() => !busy && onClose()} fullWidth maxWidth="md" slotProps={{ paper: { className: 'assessment-report-dialog' } }}>
    <DialogTitle component="div" className="assessment-report-title">
      <div><span className="assessment-admin-eyebrow">COUNSELOR REPORT</span><Typography component="h2" variant="h6">Assessment report</Typography>
        <Typography variant="caption" color="text.secondary">Submitted {date(report.assignment.submittedAt)} · {report.assignment.assessmentVersion}</Typography></div>
      <IconButton aria-label="Close assessment report" disabled={busy} onClick={onClose}><X size={19} /></IconButton>
    </DialogTitle>
    <Tabs value={tab} onChange={(_, value) => setTab(value)} variant="scrollable" scrollButtons="auto" className="assessment-report-tabs" aria-label="Assessment report sections">
      {['summary', 'scores', 'responses', 'review'].map(value => <Tab key={value} value={value} label={{ summary: 'Summary', scores: 'Scores', responses: 'Responses', review: 'Review notes' }[value]}
        id={`assessment-report-tab-${value}`} aria-controls={`assessment-report-panel-${value}`} />)}
    </Tabs>
    <DialogContent className="assessment-report-content">
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Box role="tabpanel" id={`assessment-report-panel-${tab}`} aria-labelledby={`assessment-report-tab-${tab}`}>
        {tab === 'summary' && <>
          <div className="assessment-report-overview">
            <div className="assessment-score-ring" style={{ '--assessment-score-angle': `${Math.min(100, Math.max(0, overall)) * 3.6}deg` }}><div><strong>{overall}</strong><span>of 100</span></div></div>
            <div><span className="assessment-admin-eyebrow">OVERALL READINESS</span><h3>{scores.overallLabel}</h3>
              <p>Use the assessment alongside your counseling conversation to plan the student’s next steps.</p>
              <Button variant="outlined" size="small" endIcon={<ArrowUpRight size={14} />} onClick={onDossier}>Open detailed counselor dossier and scores</Button></div>
          </div>
          <div className="assessment-report-ai">
            <div className="assessment-report-subheading"><Sparkles size={19} /><h3>AI counselor briefing</h3></div>
            {report.aiError && report.aiReport && <Alert severity="warning" sx={{ mb: 1 }}>{report.aiError} The previous report is shown below.</Alert>}
            {report.aiReport ? <><p>{report.aiReport.summary}</p><div className="assessment-ai-groups">
              {['strengths', 'gaps', 'nextSteps', 'discussionQuestions'].map(key => <section key={key}>
                <h4>{{ strengths: 'Strengths', gaps: 'Preparation gaps', nextSteps: 'Next steps', discussionQuestions: 'Questions to explore' }[key]}</h4>
                <ul>{report.aiReport[key].map((item, index) => <li key={index}>{item}</li>)}</ul>
              </section>)}
            </div></> : <p>{report.aiError || (report.assignment.aiStatus === 'pending' ? 'Your briefing is being generated. Refresh to check its progress.' : 'Answers and scores are ready to review. An AI briefing will be available when AI is configured.')}</p>}
            <Button size="small" disabled={busy || !aiConfigured} startIcon={<Sparkles size={14} />} onClick={onAi}>Generate / retry AI report</Button>
          </div>
        </>}
        {tab === 'scores' && <div className="assessment-dimension-list">
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>The nine dimensions below use the existing assessment scoring rules.</Typography>
          {Object.entries(DIMENSIONS).map(([key, label]) => <div className="assessment-dimension" key={key}>
            <div><span>{label}</span><strong>{scores[key] ?? '—'}<small> / 100</small></strong></div>
            <LinearProgress variant="determinate" value={Number.isFinite(scores[key]) ? Math.min(100, Math.max(0, scores[key])) : 0}
              aria-label={label} sx={{ height: 7, borderRadius: 4, bgcolor: '#e5efec', '& .MuiLinearProgress-bar': { bgcolor: '#087f78', borderRadius: 4 } }} />
          </div>)}
        </div>}
        {tab === 'responses' && <div className="assessment-report-responses">
          <div className="assessment-report-subheading"><FileText size={19} /><h3>Submitted responses</h3></div>
          {ASSESSMENT_SECTIONS.map(section => <details className="assessment-response-section" key={section.id} open={section.id === 'profile'}>
            <summary>{section.title}<span>{section.end - section.start} questions</span></summary>
            {ASSESSMENT_QUESTIONS.slice(section.start, section.end).map((question, offset) => <article key={question.id}>
              <h4>{section.start + offset + 1}. {question.title}</h4>
              <dl>{answerEntries(question, report.answers).map(({ label, value }, index) => <div key={index}>{label && <dt>{label}</dt>}<dd>{value}</dd></div>)}</dl>
            </article>)}
          </details>)}
        </div>}
        {tab === 'review' && <div className="assessment-review-notes">
          <div className="assessment-report-subheading"><MessageSquare size={19} /><h3>Your counseling notes</h3></div>
          <p>Capture the key points you discussed and the next steps agreed with the student.</p>
          {report.assignment.status === 'reviewed' && <div className="assessment-reviewed-note"><CheckCircle2 size={16} />Reviewed {date(report.assignment.reviewedAt)}</div>}
          <TextField label="Counselor review notes" multiline minRows={6} value={notes} onChange={event => setNotes(event.target.value)} fullWidth disabled={busy} />
          <Button disabled={busy} variant="contained" sx={{ mt: 2, bgcolor: '#087f78' }} onClick={onReview}>Save notes and mark reviewed</Button>
        </div>}
      </Box>
      <details className="assessment-methodology"><summary><ShieldCheck size={15} />About these results</summary><p>{report.methodology}</p></details>
    </DialogContent>
    <div className="assessment-report-footer"><span><ShieldCheck size={14} />Counselor access only</span><Button size="small" disabled={busy} onClick={onRefresh}>Refresh report</Button></div>
  </Dialog>;
}
