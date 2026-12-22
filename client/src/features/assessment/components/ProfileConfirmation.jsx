import { useState } from 'react';
import { Check, CheckCircle2, Pencil } from 'lucide-react';
import { isValidEmail, isValidMobile } from '../assessmentProgress.js';

// Question 1 of the assessment. The server pre-fills name, email and mobile from
// the student's record, so they are shown as a confirmation card. Only a value
// that is missing or invalid is asked for, and Edit opens all three. Nothing is
// invented here: an empty value stays empty until the student enters it. The
// answers are the same studentInfo fields, validated by questionIssue.
const DEGREES = ["Master's", "Bachelor's", 'MBA', 'PhD', 'Diploma', 'Other'];
const INPUT = 'assessment-field w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition';

export default function ProfileConfirmation({ info, onChange, showErrors }) {
  const [editing, setEditing] = useState(false);
  // Fields the student has started typing in stay open, so a field that becomes
  // valid mid-typing does not turn into text under their cursor.
  const [touched, setTouched] = useState([]);
  const contact = [
    { key: 'fullName', id: 'assessment-field-full-name', label: 'Full name', type: 'text', placeholder: 'e.g. Rohan Sharma', valid: Boolean(info.fullName?.trim()), error: 'Enter your full name.' },
    { key: 'email', id: 'assessment-field-email-address', label: 'Email address', type: 'email', placeholder: 'rohan@example.com', valid: isValidEmail(info.email), error: 'Enter a valid email address.' },
    { key: 'mobile', id: 'assessment-field-mobile-number', label: 'Mobile number', type: 'tel', placeholder: '+91 98765 43210', valid: isValidMobile(info.mobile), error: 'Enter a valid mobile number (at least 7 digits).' },
  ];
  const allValid = contact.every(field => field.valid);
  const change = (key, value) => { setTouched(previous => (previous.includes(key) ? previous : [...previous, key])); onChange({ [key]: value }); };
  const done = () => { setEditing(false); setTouched([]); };
  const required = (value) => showErrors && !String(value || '').trim();

  return <div className="pc">
    <section className="pc-card" aria-labelledby="pc-details-title">
      <div className="pc-head">
        <h3 id="pc-details-title">Your details</h3>
        {allValid && !editing && touched.length === 0
          ? <button type="button" className="pc-edit" onClick={() => setEditing(true)}><Pencil size={13} />Edit</button>
          : allValid && <button type="button" className="pc-edit pc-done" onClick={done}><Check size={13} />Done</button>}
      </div>
      {!allValid && <p className="pc-note">Please add the details we are missing. The rest are already on your record.</p>}
      <div className="pc-grid">
        {contact.map(field => {
          const open = editing || !field.valid || touched.includes(field.key);
          const invalid = !field.valid && (showErrors || touched.includes(field.key));
          return <div className="pc-item" key={field.key}>
            {open
              ? <><label htmlFor={field.id}>{field.label} *</label>
                <input id={field.id} type={field.type} value={info[field.key] || ''} placeholder={field.placeholder} aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? field.id + '-error' : undefined} className={INPUT} onChange={event => change(field.key, event.target.value)} />
                {invalid && <span className="pc-error" id={field.id + '-error'}>{field.error}</span>}</>
              : <><span className="pc-label">{field.label}</span><span className="pc-value"><CheckCircle2 size={14} aria-hidden="true" />{info[field.key]}</span></>}
          </div>;
        })}
      </div>
    </section>

    <section className="pc-more" aria-labelledby="pc-more-title">
      <h3 id="pc-more-title">A few more details</h3>
      <div className="pc-fields">
        <div>
          <label htmlFor="assessment-field-current-city">Current city *</label>
          <input id="assessment-field-current-city" type="text" value={info.city || ''} onChange={event => onChange({ city: event.target.value })}
            placeholder="e.g. Pune, Mumbai, Hyderabad" aria-invalid={required(info.city) || undefined} className={INPUT} />
          {required(info.city) && <span className="pc-error">Enter your current city.</span>}
        </div>
        <div>
          <label htmlFor="assessment-field-intended-intake">Intended intake *</label>
          <select id="assessment-field-intended-intake" value={info.intendedIntake || ''} onChange={event => onChange({ intendedIntake: event.target.value })}
            aria-invalid={required(info.intendedIntake) || undefined} className={INPUT}>
            <option value="">Select an intake</option>
            {[new Date().getFullYear(), new Date().getFullYear() + 1, new Date().getFullYear() + 2].flatMap(year =>
              ['Spring', 'Fall'].map(season => <option key={season + ' ' + year} value={season + ' ' + year}>{season} {year}</option>))}
            <option value="Exploring for Future">Exploring for Future</option>
          </select>
          {required(info.intendedIntake) && <span className="pc-error">Choose your intended intake.</span>}
        </div>
      </div>
      <div className="pc-degree" role="group" aria-labelledby="pc-degree-label">
        <span id="pc-degree-label" className="pc-label">Target international degree *</span>
        <div className="pc-chips">
          {DEGREES.map(degree => <button type="button" key={degree} aria-pressed={info.targetDegree === degree} onClick={() => onChange({ targetDegree: degree })}>
            {info.targetDegree === degree && <Check size={13} aria-hidden="true" />}{degree}
          </button>)}
        </div>
        {required(info.targetDegree) && <span className="pc-error">Choose a degree level.</span>}
      </div>
      <details className="pc-optional" open={Boolean(info.age || info.currentEducation)}>
        <summary>Optional details</summary>
        <div className="pc-fields">
          <div>
            <label htmlFor="assessment-field-age">Age</label>
            <input id="assessment-field-age" type="number" value={info.age ?? ''} onChange={event => onChange({ age: event.target.value })} placeholder="e.g. 22" className={INPUT} />
          </div>
          <div>
            <label htmlFor="assessment-field-current-highest-education-level">Current / highest education level</label>
            <input id="assessment-field-current-highest-education-level" type="text" value={info.currentEducation || ''} onChange={event => onChange({ currentEducation: event.target.value })}
              placeholder="e.g. Final Year B.E. / B.Com / Working Professional" className={INPUT} />
          </div>
        </div>
      </details>
    </section>
  </div>;
}
