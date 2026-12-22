/**
 * Shared helpers for the editable student profile used across the Agent
 * Workspace — the profile panel, the disposition form (mandatory-field
 * validation) and the student summary strip.
 *
 * The Lead model stores:
 *   countryPreferred      — ObjectId ref (populated to { name, code })
 *   preferredCountries    — [{ order, country }]  (country = ObjectId)
 *   preferredUniversities — [{ order, university }]
 *   source                — ObjectId ref to LeadSource (populated to { name })
 *
 * fromLead flattens the API lead into the plain editable form shape, and
 * buildProfilePayload maps it back to the PATCH /leads/:id contract.
 */

import { asArray } from './asArray.js';

// Normalize a populated ref to its raw id string ('' when empty).
const idOf = (v) => {
  if (v == null || v === '') return '';
  return typeof v === 'string' ? v : v._id ?? '';
};

// Education: one record per level. The "Highest level" dropdown (Undergraduate / Postgraduate) decides
// which sections show; Grade 12th and 10th always show under it; Diploma / other levels can be added.
// Every field is optional — empty sections are not saved.
export const ACADEMIC_FIELDS = ['level', 'institution', 'board', 'stream', 'country', 'city', 'scoreType', 'score', 'language', 'startDate', 'endDate', 'year'];
export const PG = 'Postgraduate';
export const UG = 'Undergraduate';
export const LEVEL_RANK = ['10th', '12th', 'Diploma', UG, PG]; // lowest → highest
export const emptyAcademic = (level = '') => Object.fromEntries(ACADEMIC_FIELDS.map((k) => [k, k === 'level' ? level : '']));
// Older records used Bachelor's / Master's.
const LEVEL_ALIASES = { "Bachelor's": UG, "Master's": PG, 'High School': '12th' };
const LEVEL_FROM_HIGHEST = { 'High School': '12th', Diploma: 'Diploma', "Bachelor's Degree": UG, "Master's Degree": PG, 'Doctorate / PhD': PG };
const rankOf = (level) => { const i = LEVEL_RANK.indexOf(level); return i === -1 ? LEVEL_RANK.length : i; };
// Highest first; custom levels (PhD, PG Diploma…) on top.
export const sortAcademics = (rows) => [...rows].sort((a, b) => rankOf(b.level) - rankOf(a.level));
// Sections that always show for a chosen highest level.
export const baseLevelsFor = (top) => (top === PG ? [PG, UG, '12th', '10th'] : [UG, '12th', '10th']);
const hasData = (a) => ACADEMIC_FIELDS.some((k) => !['level', 'scoreType'].includes(k) && String(a[k] ?? '').trim());

const academicsOf = (lead) => {
  let rows = asArray(lead.academics).map((a) => {
    const r = { ...emptyAcademic(), ...Object.fromEntries(ACADEMIC_FIELDS.map((k) => [k, a?.[k] ?? ''])) };
    r.level = LEVEL_ALIASES[r.level] || r.level;
    // Only the year of passing is asked for now; older records with an end date show its year.
    if (!r.year && r.endDate) r.year = String(r.endDate).slice(0, 4);
    return r;
  });
  // Older leads only have the single College / Year of passing / GPA fields: show them in their level.
  if (!rows.length && (lead.collegeName || lead.passingYear || lead.gpa)) {
    rows = [{ ...emptyAcademic(LEVEL_FROM_HIGHEST[lead.highestEducation] || UG),
      institution: lead.collegeName ?? '', year: lead.passingYear ?? '', score: lead.gpa ?? '' }];
  }
  const top = rows.some((r) => r.level === PG) || LEVEL_FROM_HIGHEST[lead.highestEducation] === PG ? PG : UG;
  for (const level of baseLevelsFor(top)) if (!rows.some((r) => r.level === level)) rows.push(emptyAcademic(level));
  return sortAcademics(rows);
};

// The highest filled record.
const topAcademic = (rows) => sortAcademics(rows)[0] || null;

const SCORE_SUFFIX = { Percentage: '%', 'CGPA (out of 10)': '/10 CGPA', 'CGPA (out of 4)': '/4 CGPA', GPA: 'GPA' };

// Work history: stored in the lead's `educationHistory` list (the employment records the counselor
// profile also edits). Extra counselor fields (address, salary mode) are kept untouched.
export const WORK_FIELDS = ['organisation', 'position', 'jobProfile', 'country', 'workingFrom', 'workingUpto', 'address', 'modeOfSalary'];
export const emptyWork = () => Object.fromEntries(WORK_FIELDS.map((k) => [k, '']));
const workOf = (lead) => asArray(lead.educationHistory).map((w) => ({ ...emptyWork(), ...Object.fromEntries(WORK_FIELDS.map((k) => [k, w?.[k] ?? ''])) }));

// "2 yr 4 mo" from the job dates (an empty end date counts as still working there).
const monthsBetween = (from, to) => {
  const a = from ? new Date(from) : null;
  const b = to ? new Date(to) : new Date();
  if (!a || Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || b < a) return 0;
  return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
};
export const workDurationLabel = (months) => {
  if (!months) return '';
  const y = Math.floor(months / 12), m = months % 12;
  return [y && `${y} yr`, m && `${m} mo`].filter(Boolean).join(' ');
};
export const totalWorkMonths = (rows) => asArray(rows).reduce((n, w) => n + monthsBetween(w.workingFrom, w.workingUpto), 0);

export const fromLead = (lead) => {
  const countries = Array.from({ length: 3 }, (_, i) => {
    const slot = asArray(lead.preferredCountries).find((p) => p.order === i + 1)
      ?? asArray(lead.preferredCountries)[i];
    return { country: idOf(slot?.country) };
  });
  const universities = Array.from({ length: 3 }, (_, i) => {
    const slot = asArray(lead.preferredUniversities).find((p) => p.order === i + 1)
      ?? asArray(lead.preferredUniversities)[i];
    return { university: idOf(slot?.university) };
  });

  return {
    studentName:       lead.studentName ?? '',
    countryPreferred:  idOf(lead.countryPreferred),
    intake:            lead.intake ?? '',
    highestEducation:  lead.highestEducation ?? '',
    gender:            lead.gender ?? '',
    source:            idOf(lead.source),
    collegeName:       lead.collegeName ?? '',
    passingYear:       lead.passingYear ?? '',
    workExperience:    lead.workExperience ?? '',
    gpa:               lead.gpa ?? '',
    academics:         academicsOf(lead),
    workHistory:       workOf(lead),
    fresher:           String(lead.workExperience || '').trim().toLowerCase() === 'fresher' && !asArray(lead.educationHistory).length,
    // Free-text Work Experience from before the job list existed (shown as a note until replaced).
    workNote:          !asArray(lead.educationHistory).length && String(lead.workExperience || '').trim().toLowerCase() !== 'fresher' ? String(lead.workExperience || '').trim() : '',
    preferredCountries: countries,
    preferredUniversities: universities,
    referenceName:     lead.referenceName ?? '',
    referenceMobile:   lead.referenceMobile ?? '',
  };
};

// Education records plus the summary fields other screens still read (College, Year of passing,
// GPA), taken from the highest level so they never disagree with the list.
const academicsPayload = (list) => {
  const academics = asArray(list)
    .map((a) => Object.fromEntries(ACADEMIC_FIELDS.map((k) => [k, String(a[k] ?? '').trim()])))
    .filter(hasData)
    .map((a) => ({ ...a, year: a.year || (a.endDate ? a.endDate.slice(0, 4) : '') }));
  const top = topAcademic(academics);
  return {
    academics,
    collegeName: top?.institution || '',
    passingYear: top?.year || '',
    gpa: top?.score ? [top.score, SCORE_SUFFIX[top.scoreType] || ''].filter(Boolean).join(' ') : '',
  };
};

// Job list plus the one-line Work Experience summary other screens show.
const workPayload = (f) => {
  const rows = asArray(f.workHistory)
    .map((w) => Object.fromEntries(WORK_FIELDS.map((k) => [k, String(w[k] ?? '').trim()])))
    .filter((w) => w.organisation || w.position || w.jobProfile);
  if (f.fresher && !rows.length) return { educationHistory: [], workExperience: 'Fresher' };
  if (!rows.length) return { educationHistory: [], workExperience: String(f.workNote || '').trim() };
  const total = workDurationLabel(totalWorkMonths(rows));
  const latest = rows[0];
  const headline = [latest.position, latest.organisation].filter(Boolean).join(' at ');
  return { educationHistory: rows, workExperience: [total, headline].filter(Boolean).join(' · ') || `${rows.length} job${rows.length > 1 ? 's' : ''}` };
};

export const buildProfilePayload = (f) => ({
  studentName:      f.studentName.trim(),
  countryPreferred: f.countryPreferred || null,
  intake:           f.intake,
  highestEducation: f.highestEducation,
  gender:           f.gender,
  source:           f.source || null,
  ...workPayload(f),
  ...academicsPayload(f.academics),
  preferredCountries: f.preferredCountries
    .map((p, i) => ({ order: i + 1, country: p.country }))
    .filter((p) => p.country),
  preferredUniversities: f.preferredUniversities
    .map((p, i) => ({ order: i + 1, university: p.university }))
    .filter((p) => p.university),
  referenceName:   f.referenceName.trim(),
  referenceMobile: f.referenceMobile.trim(),
});

/**
 * Mandatory student-profile fields. A lead may only be completed (a
 * disposition submitted) once every one of these is filled in. Everything
 * else in the profile stays optional.
 */
export const REQUIRED_PROFILE_FIELDS = [
  { key: 'studentName',      label: 'Student Name' },
  { key: 'countryPreferred', label: 'Country Preference' },
  { key: 'intake',           label: 'Intake' },
  { key: 'highestEducation', label: 'Highest Education' },
  { key: 'source',           label: 'Lead Type' },
];

/** True once every mandatory profile field is non-empty. */
export const profileCompleteOf = (form) => {
  if (!form) return false;
  return REQUIRED_PROFILE_FIELDS.every(({ key }) => {
    const v = form[key];
    return typeof v === 'string' ? v.trim() !== '' : !!v;
  });
};
