/**
 * Pure business rules for partner agents (no database): commission validation, overlap checks,
 * agreement validation and the display summaries. Kept separate so they are unit-testable.
 */
const ApiError = require('../utils/ApiError');

const toDate = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
};
const sameId = (a, b) => String(a ?? '') === String(b ?? '');
const fail = (message) => { throw new ApiError(422, message); };

/** Validates one commission rule and returns the normalised copy that should be stored. */
const normalizeRule = (raw, index = 0) => {
  const where = `Commission rule ${index + 1}`;
  const type = raw?.type;
  if (!['percentage', 'flat', 'slab'].includes(type)) fail(`${where}: type must be percentage, flat or slab`);
  const effectiveFrom = toDate(raw.effectiveFrom);
  if (!effectiveFrom) fail(`${where}: a valid effective-from date is required`);
  const effectiveTo = toDate(raw.effectiveTo);
  if (effectiveTo === undefined) fail(`${where}: effective-to date is not valid`);
  if (effectiveTo && effectiveTo < effectiveFrom) fail(`${where}: effective-to cannot be before effective-from`);

  const rule = {
    university: raw.university || null,
    label: String(raw.label || '').trim(),
    type,
    rate: null,
    flatAmount: null,
    currency: String(raw.currency || 'INR').trim().toUpperCase().slice(0, 3) || 'INR',
    slabBasis: null,
    slabs: [],
    conditions: String(raw.conditions || '').trim(),
    paymentTerms: String(raw.paymentTerms || '').trim(),
    effectiveFrom,
    effectiveTo,
    isActive: raw.isActive !== false,
  };
  if (raw._id) rule._id = raw._id;

  if (type === 'percentage') {
    const rate = Number(raw.rate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) fail(`${where}: rate must be between 0 and 100`);
    rule.rate = rate;
  } else if (type === 'flat') {
    const amount = Number(raw.flatAmount);
    if (!Number.isFinite(amount) || amount < 0) fail(`${where}: flat amount must be zero or more`);
    rule.flatAmount = amount;
  } else {
    if (!['students-enrolled', 'tuition-amount'].includes(raw.slabBasis)) fail(`${where}: choose what the slabs are based on`);
    rule.slabBasis = raw.slabBasis;
    const slabs = (Array.isArray(raw.slabs) ? raw.slabs : []).map((s) => ({
      from: Number(s.from), to: s.to === null || s.to === '' || s.to === undefined ? null : Number(s.to), rate: Number(s.rate),
    }));
    if (!slabs.length) fail(`${where}: add at least one slab`);
    slabs.sort((a, b) => a.from - b.from);
    slabs.forEach((s, i) => {
      if (![s.from, s.rate].every(Number.isFinite) || s.from < 0) fail(`${where}: slab ${i + 1} has an invalid range or rate`);
      if (s.rate < 0 || s.rate > 100) fail(`${where}: slab ${i + 1} rate must be between 0 and 100`);
      if (s.to !== null && (!Number.isFinite(s.to) || s.to <= s.from)) fail(`${where}: slab ${i + 1} "to" must be greater than "from"`);
      if (s.to === null && i !== slabs.length - 1) fail(`${where}: only the last slab can be open ended`);
      if (i > 0 && slabs[i - 1].to !== null && s.from < slabs[i - 1].to) fail(`${where}: slabs ${i} and ${i + 1} overlap`);
    });
    rule.slabs = slabs;
  }
  return rule;
};

const rangesOverlap = (a, b) => {
  const aEnd = a.effectiveTo ? a.effectiveTo.getTime() : Infinity;
  const bEnd = b.effectiveTo ? b.effectiveTo.getTime() : Infinity;
  return a.effectiveFrom.getTime() <= bEnd && b.effectiveFrom.getTime() <= aEnd;
};

/**
 * Validates the whole commission rule set. A university-specific rule needs an active association
 * with that university; two active rules for the same scope may not cover the same dates.
 */
const normalizeRuleSet = (rawRules, activeUniversityIds) => {
  const rules = (Array.isArray(rawRules) ? rawRules : []).map((rule, i) => normalizeRule(rule, i));
  rules.forEach((rule, i) => {
    if (rule.university && !activeUniversityIds.some((id) => sameId(id, rule.university))) {
      fail(`Commission rule ${i + 1}: the university must be an active partner university of this agent`);
    }
  });
  for (let i = 0; i < rules.length; i += 1) {
    for (let j = i + 1; j < rules.length; j += 1) {
      const a = rules[i]; const b = rules[j];
      if (a.isActive && b.isActive && sameId(a.university, b.university) && rangesOverlap(a, b)) {
        fail(`Commission rules ${i + 1} and ${j + 1} cover the same ${a.university ? 'university' : 'scope'} and dates`);
      }
    }
  }
  return rules;
};

const normalizeAgreement = (raw) => {
  const title = String(raw?.title || '').trim();
  if (!title) fail('Agreement title is required');
  const dates = {};
  for (const key of ['signedDate', 'startDate', 'endDate']) {
    const value = toDate(raw[key]);
    if (value === undefined) fail(`Agreement ${key} is not a valid date`);
    dates[key] = value;
  }
  if (dates.startDate && dates.endDate && dates.endDate < dates.startDate) fail('Agreement end date cannot be before the start date');
  return {
    title,
    type: ['partnership', 'commission', 'nda', 'other'].includes(raw.type) ? raw.type : 'partnership',
    referenceNo: String(raw.referenceNo || '').trim(),
    status: ['draft', 'active', 'expired', 'terminated'].includes(raw.status) ? raw.status : 'draft',
    ...dates,
    documentUrl: String(raw.documentUrl || '').trim(),
    notes: String(raw.notes || '').trim(),
  };
};

const normalizeDocument = (raw) => {
  const title = String(raw?.title || '').trim();
  if (!title) fail('Document title is required');
  const category = ['kyc', 'application', 'other'].includes(raw.category) ? raw.category : null;
  if (!category) fail('Choose a document category');
  const dates = {};
  for (const key of ['issuedDate', 'expiryDate']) {
    const value = toDate(raw[key]);
    if (value === undefined) fail(`Document ${key} is not a valid date`);
    dates[key] = value;
  }
  if (dates.issuedDate && dates.expiryDate && dates.expiryDate < dates.issuedDate) fail('Document expiry cannot be before its issue date');
  return {
    category, title,
    referenceNo: String(raw.referenceNo || '').trim(),
    status: ['pending', 'received', 'verified', 'rejected'].includes(raw.status) ? raw.status : 'pending',
    ...dates,
    documentUrl: String(raw.documentUrl || '').trim(),
    notes: String(raw.notes || '').trim(),
  };
};

/** A document past its expiry date reads as expired unless it was rejected (the stored status is not changed). */
const isDocumentExpired = (doc, now = new Date()) => !!doc.expiryDate && new Date(doc.expiryDate) < now && doc.status !== 'rejected';

/** A stored "active" agreement past its end date reads as expired (the stored value is not changed). */
const effectiveAgreementStatus = (agreement, now = new Date()) =>
  agreement.status === 'active' && agreement.endDate && new Date(agreement.endDate) < now ? 'expired' : agreement.status;

const isRuleCurrent = (rule, now = new Date()) =>
  rule.isActive && new Date(rule.effectiveFrom) <= now && (!rule.effectiveTo || new Date(rule.effectiveTo) >= now);

const describeRule = (rule) => {
  if (rule.type === 'percentage') return `${rule.rate}%`;
  if (rule.type === 'flat') return `${rule.currency || 'INR'} ${rule.flatAmount}`;
  const rates = (rule.slabs || []).map((s) => s.rate);
  return rates.length ? `${Math.min(...rates)}–${Math.max(...rates)}% slabs` : 'Slabs';
};

/** One-line summary for the list: the current all-university rule, or a count of current rules. */
const summarizeCommission = (rules = [], now = new Date()) => {
  const current = rules.filter((rule) => isRuleCurrent(rule, now));
  if (!current.length) return { label: rules.length ? 'No current rule' : 'Not set', current: 0, total: rules.length };
  const general = current.find((rule) => !rule.university);
  let label;
  if (current.length === 1) label = describeRule(current[0]) + (current[0].university ? ' (university)' : '');
  else if (general) label = `${describeRule(general)} + ${current.length - 1} university`;
  else label = `${current.length} university rules`;
  return { label, current: current.length, total: rules.length };
};

module.exports = { normalizeDocument, isDocumentExpired, normalizeRule, normalizeRuleSet, normalizeAgreement, effectiveAgreementStatus, isRuleCurrent, summarizeCommission, describeRule, toDate };
