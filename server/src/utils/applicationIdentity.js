const ApiError = require('./ApiError');

/* Normalized application identity (Study Cycle feature).
   Programme/campus are stored as recorded text plus a comparison form, so
   "MSc  Computer Science" and "msc computer science" are the same programme.
   No catalogue exists; nothing here ever guesses a missing value. */

const normalizeText = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const cleanText = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ');

const namedField = (value, label, { min, max }) => {
  const name = cleanText(value?.name ?? value);
  if (name.length < min || name.length > max) throw new ApiError(422, `${label} is required (${min}-${max} characters)`);
  return { name, normalized: normalizeText(name) };
};

const intakeField = (value, label = 'Intake') => {
  const term = cleanText(value?.term);
  const year = Number(value?.year);
  if (term.length < 2 || term.length > 30) throw new ApiError(422, `${label} term is required (2-30 characters)`);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new ApiError(422, `${label} year must be between 2000 and 2100`);
  return { term, year };
};

const sameIntake = (a, b) => Boolean(a && b) && normalizeText(a.term) === normalizeText(b.term) && Number(a.year) === Number(b.year);

const parseIdentity = ({ programme, campus, intake }) => ({
  programme: namedField(programme, 'Programme', { min: 2, max: 150 }),
  campus: namedField(campus, 'Campus', { min: 1, max: 150 }),
  intake: intakeField(intake),
});

const identityComplete = app => Boolean(app?.cycle && app.programme?.normalized && app.campus?.normalized &&
  app.intake?.term && app.intake?.year);

// Format v2 is deliberately distinct from the legacy `${lead}:${university}`
// key, so legacy active records and new identity-scoped records never collide.
const activeKeyV2 = app => ['v2', app.lead, app.cycle, app.university, app.programme.normalized,
  app.campus.normalized, `${normalizeText(app.intake.term)}-${app.intake.year}`].map(part => encodeURIComponent(String(part))).join('|');

module.exports = { normalizeText, cleanText, intakeField, sameIntake, parseIdentity, identityComplete, activeKeyV2 };
