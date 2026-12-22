import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogContent, DialogTitle, IconButton, TextField, Typography } from '@mui/material';
import { AlertTriangle, ArrowUpRight, CheckCircle2, HelpCircle, ListChecks, ChevronDown, ChevronRight, FileText, MessageSquare, ShieldCheck, Sparkles, TrendingDown, TrendingUp, X } from 'lucide-react';
import { ASSESSMENT_QUESTIONS } from '../../../shared/assessment/assessmentQuestions.js';
import { ASSESSMENT_SECTIONS, answerEntries } from '../assessmentProgress.js';

const DIMENSIONS = {
  academicReadinessScore: 'Academic readiness', careerClarityScore: 'Career clarity', courseFitScore: 'Course fit',
  financialReadinessScore: 'Financial readiness', internationalReadinessScore: 'International readiness',
  roiOrientationScore: 'ROI orientation', countryFlexibilityScore: 'Country flexibility', goalAlignmentScore: 'Goal alignment', psychologicalFitScore: 'Psychological fit',
};
const AI_GROUPS = [
  { key: 'strengths', title: 'Strengths', Icon: CheckCircle2, kind: 'good' },
  { key: 'gaps', title: 'Preparation gaps', Icon: AlertTriangle, kind: 'warn' },
  { key: 'nextSteps', title: 'Next steps', Icon: ListChecks, kind: 'next' },
  { key: 'discussionQuestions', title: 'Questions to explore', Icon: HelpCircle, kind: 'ask' },
];
const date = value => value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not recorded';

// Display bands only (same cut-offs as the counsellor dossier); scoring itself is untouched.
const bandOf = score => score >= 75 ? { label: 'Strong', color: '#16a34a', tint: '#e8f6ee' }
  : score >= 50 ? { label: 'Moderate', color: '#d97706', tint: '#fdf3e1' } : { label: 'Needs attention', color: '#dc2626', tint: '#fdecec' };
const clamp = value => Math.min(100, Math.max(0, Math.round(value)));
const MISSING = new Set(['Not answered', 'Not provided']);
const isMissing = value => MISSING.has(value);
const ratingOf = value => { const match = /^(\d) of 5$/.exec(value); return match ? Number(match[1]) : null; };

function Answer({ entries }) {
  if (entries.length > 1 || entries[0]?.label) {
    return <dl className="arp-fields">{entries.map(({ label, value }, index) => <div key={index} className="arp-field" data-missing={isMissing(value) || undefined}>
      <dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
  }
  const value = entries[0]?.value ?? 'Not answered';
  if (isMissing(value)) return <span className="arp-chip" data-missing="true">{value}</span>;
  const rating = ratingOf(value);
  if (rating !== null) return <span className="arp-rating" aria-label={value}>{[1, 2, 3, 4, 5].map(n => <i key={n} data-on={n <= rating} />)}<b>{value}</b></span>;
  const parts = value.split(' · ').filter(Boolean);
  return <span className="arp-chips">{parts.map((part, index) => <span key={index} className="arp-chip">{part}</span>)}</span>;
}

export default function AssessmentReportDialog({ report, open, onClose, onDossier, notes, setNotes, onReview, onAi, onRefresh, aiConfigured, busy, error }) {
  const [tab, setTab] = useState('summary');
  const [aiOpen, setAiOpen] = useState(() => new Set());
  const [showFullSummary, setShowFullSummary] = useState(false);
  const [openSections, setOpenSections] = useState(() => new Set(['profile']));
  useEffect(() => { setTab('summary'); setOpenSections(new Set(['profile'])); setAiOpen(new Set()); setShowFullSummary(false); }, [report?.assignment?._id]);

  const scores = report?.result?.scores;
  const dims = useMemo(() => Object.entries(DIMENSIONS)
    .map(([key, label]) => ({ key, label, value: Number.isFinite(scores?.[key]) ? clamp(scores[key]) : null }))
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1)), [scores]);
  const sections = useMemo(() => report ? ASSESSMENT_SECTIONS.map(section => {
    const questions = ASSESSMENT_QUESTIONS.slice(section.start, section.end).map((question, offset) => {
      const entries = answerEntries(question, report.answers);
      return { question, number: section.start + offset + 1, entries, answered: entries.some(entry => !isMissing(entry.value)) };
    });
    return { ...section, questions, answered: questions.filter(item => item.answered).length };
  }) : [], [report]);

  if (!report) return null;
  const aiSentences = String(report.aiReport?.summary || '').split(/(?<=[.!?])\s+/).filter(Boolean);
  const overall = Number.isFinite(scores.overallScore) ? scores.overallScore : 0;
  const overallBand = bandOf(overall);
  const scored = dims.filter(dim => dim.value !== null);
  const strongest = scored[0], weakest = scored[scored.length - 1];
  const totalQuestions = sections.reduce((sum, section) => sum + section.questions.length, 0);
  const totalAnswered = sections.reduce((sum, section) => sum + section.answered, 0);
  const allOpen = openSections.size === sections.length;
  const toggleSection = id => setOpenSections(previous => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  return <Dialog open={open} onClose={() => !busy && onClose()} fullWidth maxWidth="md" slotProps={{ paper: { className: 'assessment-report-dialog' } }}>
    <DialogTitle component="div" className="assessment-report-title">
      <div><span className="assessment-admin-eyebrow">COUNSELOR REPORT</span><Typography component="h2" variant="h6">Assessment report</Typography>
        <Typography variant="caption" color="text.secondary">Submitted {date(report.assignment.submittedAt)} · {report.assignment.assessmentVersion}</Typography></div>
      <IconButton aria-label="Close assessment report" disabled={busy} onClick={onClose}><X size={19} /></IconButton>
    </DialogTitle>
    <div className="arp-tabs" role="tablist" aria-label="Assessment report sections">
      {[['summary', 'Summary'], ['scores', 'Scores'], ['responses', 'Responses'], ['review', 'Review notes']].map(([value, label]) =>
        <button key={value} type="button" role="tab" aria-selected={tab === value} id={`assessment-report-tab-${value}`} aria-controls={`assessment-report-panel-${value}`}
          onClick={() => setTab(value)}>{label}{value === 'responses' && <span className="arp-tabcount">{totalAnswered}/{totalQuestions}</span>}</button>)}
    </div>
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
          <div className="assessment-report-ai arp-ai">
            <div className="arp-ai-head">
              <div className="assessment-report-subheading"><Sparkles size={19} /><h3>AI counselor briefing</h3></div>
              <Button size="small" disabled={busy || !aiConfigured} startIcon={<Sparkles size={14} />} onClick={onAi}>{report.aiReport ? 'Regenerate' : 'Generate AI report'}</Button>
            </div>
            {report.aiError && report.aiReport && <Alert severity="warning" sx={{ mb: 1 }}>{report.aiError} The previous report is shown below.</Alert>}
            {report.aiReport ? <>
              {aiSentences.length > 0 && <div className="arp-ai-summary">
                <p className="arp-ai-lead">{aiSentences[0]}</p>
                {aiSentences.length > 1 && <>
                  {showFullSummary && <p className="arp-ai-rest">{aiSentences.slice(1).join(' ')}</p>}
                  <button type="button" className="arp-link" aria-expanded={showFullSummary} onClick={() => setShowFullSummary(value => !value)}>{showFullSummary ? 'Show less' : 'Read full summary'}</button>
                </>}
              </div>}
              <div className="arp-ai-grid">
                {AI_GROUPS.map(({ key, title, Icon, kind }) => { const items = report.aiReport[key] || []; if (!items.length) return null;
                  const expanded = aiOpen.has(key); const shown = expanded ? items : items.slice(0, 3);
                  return <section key={key} className="arp-ai-card" data-kind={kind}>
                    <header><span className="arp-ai-ico"><Icon size={14} aria-hidden="true" /></span><h4>{title}</h4><b>{items.length}</b></header>
                    <ul>{shown.map((item, index) => <li key={index}><span className="arp-ai-mark">{kind === 'next' || kind === 'ask' ? index + 1 : <Icon size={11} aria-hidden="true" />}</span><span>{item}</span></li>)}</ul>
                    {items.length > 3 && <button type="button" className="arp-link" aria-expanded={expanded} onClick={() => setAiOpen(previous => { const next = new Set(previous); if (next.has(key)) next.delete(key); else next.add(key); return next; })}>{expanded ? 'Show less' : `Show ${items.length - 3} more`}</button>}
                  </section>; })}
              </div></> : <p className="arp-ai-empty">{report.aiError || (report.assignment.aiStatus === 'pending' ? 'Your briefing is being generated. Refresh to check its progress.' : 'Answers and scores are ready to review. An AI briefing will be available when AI is configured.')}</p>}
          </div>
        </>}

        {tab === 'scores' && <div className="arp-scores">
          <div className="arp-scorehead">
            <div className="arp-overall" style={{ '--arp-angle': `${clamp(overall) * 3.6}deg`, '--arp-color': overallBand.color }}>
              <div className="arp-ring"><div><strong>{overall}</strong><small>/ 100</small></div></div>
              <div><span className="arp-eyebrow">Overall readiness</span><strong className="arp-overall-label" style={{ color: overallBand.color }}>{scores.overallLabel}</strong></div>
            </div>
            {strongest && <div className="arp-callout" data-kind="best"><TrendingUp size={16} aria-hidden="true" /><div><span className="arp-eyebrow">Strongest</span><strong>{strongest.label}</strong></div><b>{strongest.value}</b></div>}
            {weakest && weakest !== strongest && <div className="arp-callout" data-kind="worst"><TrendingDown size={16} aria-hidden="true" /><div><span className="arp-eyebrow">Needs most support</span><strong>{weakest.label}</strong></div><b>{weakest.value}</b></div>}
          </div>
          <ul className="arp-legend" aria-label="Score bands"><li><i style={{ background: '#16a34a' }} />Strong <span>75–100</span></li><li><i style={{ background: '#d97706' }} />Moderate <span>50–74</span></li><li><i style={{ background: '#dc2626' }} />Needs attention <span>0–49</span></li></ul>
          <ol className="arp-dims">
            {dims.map((dim, index) => { const band = dim.value === null ? null : bandOf(dim.value); return <li key={dim.key} className="arp-dim" style={band ? { '--arp-band': band.color, '--arp-tint': band.tint } : undefined}>
              <div className="arp-dim-top"><span className="arp-rankno">{index + 1}</span><span className="arp-dim-name">{dim.label}</span>{band && <em className="arp-status">{band.label}</em>}</div>
              <div className="arp-dim-val"><strong>{dim.value ?? '—'}</strong><small>/ 100</small></div>
              <div className="arp-bar" role="progressbar" aria-label={dim.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={dim.value ?? 0}><i style={{ width: `${dim.value ?? 0}%` }} /></div>
            </li>; })}
          </ol>
          <p className="arp-note">Scores use the existing assessment scoring rules; bands are a reading aid, not a decision.</p>
        </div>}

        {tab === 'responses' && <div className="assessment-report-responses arp-responses">
          <div className="arp-resp-head">
            <div className="assessment-report-subheading"><FileText size={19} /><h3>Submitted responses</h3></div>
            <div className="arp-resp-tools">
              <span className="arp-chip" data-ok={totalAnswered === totalQuestions || undefined}><CheckCircle2 size={12} aria-hidden="true" />{totalAnswered} of {totalQuestions} answered</span>
              <button type="button" className="arp-link" onClick={() => setOpenSections(allOpen ? new Set() : new Set(sections.map(section => section.id)))}>{allOpen ? 'Collapse all' : 'Expand all'}</button>
            </div>
          </div>
          {sections.map((section, sectionIndex) => { const isOpen = openSections.has(section.id); return <section className="arp-section" key={section.id} data-open={isOpen}>
            <button type="button" className="arp-section-head" aria-expanded={isOpen} aria-controls={`arp-sec-${section.id}`} onClick={() => toggleSection(section.id)}>
              <span className="arp-secno">{sectionIndex + 1}</span>
              <span className="arp-sectitle"><strong>{section.title}</strong><small>{section.description}</small></span>
              <span className="arp-secprog" data-complete={section.answered === section.questions.length || undefined}>{section.answered}/{section.questions.length}</span>
              {isOpen ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
            </button>
            {isOpen && <div id={`arp-sec-${section.id}`} className="arp-qlist">
              {section.questions.map(({ question, number, entries }) => <article key={question.id} className="arp-q">
                <span className="arp-qno">{number}</span>
                <div className="arp-qbody"><h4>{question.title}</h4><Answer entries={entries} /></div>
              </article>)}
            </div>}
          </section>; })}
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
