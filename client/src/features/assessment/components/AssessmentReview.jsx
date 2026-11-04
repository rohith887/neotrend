import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Pencil, ShieldCheck, Flag, Circle } from 'lucide-react';
import { ASSESSMENT_QUESTIONS } from '../../../../../shared/assessment/assessmentQuestions.js';
import { ASSESSMENT_SECTIONS, answerEntries, questionIssue } from '../assessmentProgress.js';

export default function AssessmentReview({ answers, onEdit, onUnflag, reviewFlags = [], error }) {
  const heading = useRef(null);
  const [filter, setFilter] = useState('all');
  const answered = ASSESSMENT_QUESTIONS.map(question => !questionIssue(question, answers));
  const answeredCount = answered.filter(Boolean).length;
  const unansweredCount = answered.length - answeredCount;
  const visible = index => filter === 'flagged' ? reviewFlags.includes(index) : filter === 'unanswered' ? !answered[index] : true;
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  return <section className="assessment-review" aria-labelledby="assessment-review-title">
    <header className="assessment-review-heading">
      <span className="assessment-review-check"><CheckCircle2 size={24} /></span>
      <div><span className="assessment-eyebrow">ONE LAST LOOK</span><h2 id="assessment-review-title" tabIndex={-1} ref={heading}>Review your answers</h2>
        <p>{unansweredCount ? 'Complete the unanswered questions before submitting.' : `You’ve answered all ${ASSESSMENT_QUESTIONS.length} questions. Check your details before sending them to your counselor.`}</p></div>
    </header>
    <div className="assessment-review-totals" aria-label="Review totals">
      <span><CheckCircle2 size={16} /><strong>{answeredCount}</strong> answered</span>
      <span><Circle size={16} /><strong>{unansweredCount}</strong> unanswered</span>
      <span><Flag size={16} /><strong>{reviewFlags.length}</strong> flagged</span>
    </div>
    <div className="assessment-review-filters" aria-label="Review filters">
      <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All answers ({ASSESSMENT_QUESTIONS.length})</button>
      <button type="button" aria-pressed={filter === 'unanswered'} onClick={() => setFilter('unanswered')}>Unanswered ({unansweredCount})</button>
      <button type="button" aria-pressed={filter === 'flagged'} onClick={() => setFilter('flagged')}><Flag size={13} />Marked for review ({reviewFlags.length})</button>
    </div>
    {filter === 'flagged' && reviewFlags.length === 0 && <p className="assessment-review-empty">No questions marked for review.</p>}
    {filter === 'unanswered' && unansweredCount === 0 && <p className="assessment-review-empty">All questions are answered.</p>}
    <div className="assessment-review-sections">
      {ASSESSMENT_SECTIONS.filter(section => answered.slice(section.start, section.end).some((_, offset) => visible(section.start + offset))).map(section => <details className="assessment-review-section" key={section.id + filter} open={filter !== 'all' || section.id === 'profile'}>
        <summary><span><strong>{section.title}</strong><small>{answered.slice(section.start, section.end).filter(Boolean).length}/{section.end - section.start} answered</small></span>
          {answered.slice(section.start, section.end).every(Boolean) ? <CheckCircle2 size={18} /> : <Circle size={18} />}</summary>
        <div className="assessment-review-answers">{ASSESSMENT_QUESTIONS.slice(section.start, section.end).map((question, offset) => {
          const index = section.start + offset;
          if (!visible(index)) return null;
          return <article className="assessment-review-answer" key={question.id}>
            <div className="assessment-review-answer-title"><h3><span>{index + 1}.</span> {question.title}</h3>
              <div className="assessment-review-answer-actions">
                {reviewFlags.includes(index) && <button type="button" aria-label={`Unmark question ${index + 1} for review`} onClick={() => onUnflag(index)}><Flag size={13} />Unmark</button>}
                <button type="button" aria-label={`Edit question ${index + 1}: ${question.title}`} onClick={() => onEdit(index)}><Pencil size={13} />Edit</button>
              </div></div>
            {!answered[index] && <p className="assessment-review-missing">Unanswered · {questionIssue(question, answers)}</p>}
            <dl>{answerEntries(question, answers).map(({ label, value }, entry) => <div key={entry}>{label && <dt>{label}</dt>}<dd>{value}</dd></div>)}</dl>
          </article>;
        })}</div>
      </details>)}
    </div>
    <div className="assessment-review-submit-card">
      <div className="assessment-review-privacy"><ShieldCheck size={20} /><p>Your counselor will review these responses and discuss your next steps with you.</p></div>
      {error && <div className="assessment-form-error" role="alert">{error}</div>}
    </div>
  </section>;
}
