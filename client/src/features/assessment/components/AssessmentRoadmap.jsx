import { Check, Compass, GraduationCap, Plane, Play, RotateCcw, Target, UserRound, Wallet, ArrowRight } from 'lucide-react';
import { ASSESSMENT_QUESTIONS } from '../../../shared/assessment/assessmentQuestions.js';

// The assessment's real sections shown as connected stages. Nothing is invented:
// names, descriptions and question counts come from ASSESSMENT_SECTIONS, and the
// progress comes from the same answered-question check the questions use.
const ICONS = { profile: UserRound, career: Compass, preferences: GraduationCap, finance: Wallet, readiness: Plane, motivation: Target };
const STATUS = { complete: 'Completed', progress: 'In progress', todo: 'Not started' };

export default function AssessmentRoadmap({ sections, answeredQuestions, reviewFlags, currentStepIndex, studentName, busy,
  justCompleted, continueIndex, onStart, onOpenQuestion, onContinue, onReview }) {
  const total = answeredQuestions.length;
  const answered = answeredQuestions.filter(Boolean).length;
  const first = String(studentName || '').trim().split(/\s+/)[0];
  const stages = sections.map(section => {
    const count = section.end - section.start;
    const done = answeredQuestions.slice(section.start, section.end).filter(Boolean).length;
    return { section, count, done, state: done === count ? 'complete' : done > 0 ? 'progress' : 'todo',
      here: currentStepIndex >= section.start && currentStepIndex < section.end };
  });
  const allDone = answered === total;

  return <div className="rm">
    <header className="rm-head">
      <div>
        <p className="rm-kicker">Your assessment roadmap</p>
        <h2>{first ? first + ', here is your journey' : 'Here is your journey'}</h2>
        <p className="rm-sub">Work through the stages in any order and return to any of them. Your answers save automatically.</p>
      </div>
      <div className="rm-overall" role="group" aria-label="Overall progress">
        <strong>{answered}<small>/{total}</small></strong>
        <span>questions answered</span>
        <div className="rm-bar" role="progressbar" aria-label="Questions answered" aria-valuemin={0} aria-valuemax={total} aria-valuenow={answered}><i style={{ width: Math.round(answered / total * 100) + '%' }} /></div>
      </div>
    </header>
    {justCompleted && <div className="rm-banner" role="status"><Check size={16} aria-hidden="true" />{justCompleted} is complete. Pick the next stage when you are ready.</div>}
    <ol className="rm-track" aria-label="Assessment stages">
      {stages.map(({ section, count, done, state, here }, index) => {
        const Icon = ICONS[section.id] || Compass;
        const target = state === 'complete' ? section.start : Math.max(section.start, answeredQuestions.slice(section.start, section.end).findIndex(item => !item) + section.start);
        return <li className="rm-stage" key={section.id} data-state={state} data-here={here && state !== 'complete'} data-stage={index + 1}>
          <div className="rm-card">
            <div className="rm-top">
              <span className="rm-num" aria-hidden="true">{state === 'complete' ? <Check size={14} /> : index + 1}</span>
              <span className="rm-status" data-state={state}>{STATUS[state]}</span>
            </div>
            <span className="rm-icon" aria-hidden="true"><Icon size={22} /></span>
            <h3>{section.title}</h3>
            <p className="rm-desc">{section.description}</p>
            <p className="rm-count">{count} {count === 1 ? 'question' : 'questions'}</p>
            <div className="rm-meter">
              <div className="rm-bar" role="progressbar" aria-label={section.title + ' progress'} aria-valuemin={0} aria-valuemax={count} aria-valuenow={done}><i style={{ width: Math.round(done / count * 100) + '%' }} /></div>
              <span>{done} of {count} answered</span>
            </div>
            <div className="rm-dots" role="group" aria-label={section.title + ' questions'}>
              {ASSESSMENT_QUESTIONS.slice(section.start, section.end).map((question, offset) => {
                const i = section.start + offset;
                return <button type="button" key={question.id} disabled={busy} data-answered={answeredQuestions[i]} data-flagged={reviewFlags.includes(i)}
                  aria-label={'Question ' + (i + 1) + ': ' + question.title + ', ' + (answeredQuestions[i] ? 'answered' : 'not answered') + (reviewFlags.includes(i) ? ', marked for review' : '')}
                  title={'Question ' + (i + 1)} onClick={() => onOpenQuestion(i)}>{i + 1}</button>;
              })}
            </div>
            <button type="button" className="rm-action" disabled={busy} onClick={() => onStart(target)}
              aria-label={(state === 'todo' ? 'Start ' : state === 'progress' ? 'Continue ' : 'Review ') + section.title}>
              {state === 'todo' ? <Play size={14} /> : state === 'progress' ? <ArrowRight size={14} /> : <RotateCcw size={14} />}
              {state === 'todo' ? 'Start' : state === 'progress' ? 'Continue' : 'Review'}
            </button>
            {here && state !== 'complete' && <span className="rm-here">You are here</span>}
          </div>
        </li>;
      })}
    </ol>
    <div className="rm-cta">
      {allDone
        ? <><p>Every question is answered. Review your answers, then submit.</p>
          <button type="button" className="rm-primary" disabled={busy} onClick={onReview}>Review &amp; submit<ArrowRight size={16} /></button></>
        : <><p>{answered === 0 ? 'Ready when you are.' : (total - answered) + ' ' + (total - answered === 1 ? 'question' : 'questions') + ' left.'}</p>
          <button type="button" className="rm-primary" disabled={busy || continueIndex < 0} onClick={onContinue}>{answered === 0 ? 'Start' : 'Continue'} · Question {continueIndex + 1}<ArrowRight size={16} /></button></>}
    </div>
  </div>;
}
