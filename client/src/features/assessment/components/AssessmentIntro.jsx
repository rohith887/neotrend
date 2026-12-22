import { ArrowRight, CloudCheck, ListChecks, Pause } from 'lucide-react';

// Shown once, before anything is answered. It only restates facts that are true
// of the assessment: its stages, its question count, autosave and Save & Pause.
export default function AssessmentIntro({ studentName, sections, questionCount, onBegin }) {
  const first = String(studentName || '').trim().split(/\s+/)[0];
  const facts = [
    [ListChecks, sections + ' stages · ' + questionCount + ' questions', 'Each stage covers one part of your study abroad plan.'],
    [CloudCheck, 'Saved as you go', 'Your answers are stored automatically after every step.'],
    [Pause, 'Pause any time', 'Use Save & Pause and pick up exactly where you left off.'],
  ];
  return <section className="ai" aria-labelledby="ai-title">
    <p className="ai-kicker">Study abroad assessment</p>
    <h2 id="ai-title">{first ? 'Welcome, ' + first : 'Welcome'}</h2>
    <p className="ai-lead">Let's map your study abroad journey. Your data is protected and strictly used to personalize your counselling roadmap.</p>
    <ul className="ai-facts">
      {facts.map(([Icon, title, text]) => <li key={title}><span aria-hidden="true"><Icon size={20} /></span><div><strong>{title}</strong><small>{text}</small></div></li>)}
    </ul>
    <button type="button" className="rm-primary ai-begin" onClick={onBegin}>See your roadmap<ArrowRight size={16} /></button>
  </section>;
}
