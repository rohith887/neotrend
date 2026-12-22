const Lead = require('../models/Lead');
const LeadSource = require('../models/LeadSource');
const Country = require('../models/Country');
const { nextReferenceId } = require('../utils/referenceId');
const { withIntakeLock } = require('./leadIntakeLock.service');

// Shared intake rules. This module deliberately does not import controllers,
// authorization, counselor workflows, app configuration or provider clients.

const stripPhone = (phone) => String(phone || '').replace(/[^\d]/g, '');

// 10-digit core (India): strips a leading 91 country code or leading 0.
const normalizePhone = (phone) => {
  const digits = stripPhone(phone);
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
};

// Candidate formats to match against stored mobile numbers.
const phoneVariants = (phone) => {
  const digits = stripPhone(phone);
  if (!digits) return [];
  const variants = new Set([String(phone).trim(), digits, `+${digits}`]);
  const core = normalizePhone(phone);
  if (core.length === 10) {
    variants.add(core);
    variants.add(`+91${core}`);
    variants.add(`+91 ${core.slice(0, 5)} ${core.slice(5)}`);
  }
  return [...variants].filter(Boolean);
};

// Existing lead with the same phone (in any common format) or email. This helper was
// referenced by the public duplicate check but never defined, so that endpoint always failed.
// The single definition of "same person": the search terms for a phone/email. findDuplicateLead runs them
// against the database; matchDuplicateIn runs the very same terms over an in-memory list (the backfill's dry run).
const duplicateCriteria = ({ mobile, email } = {}) => {
  const core = normalizePhone(mobile);
  const sep = '[^\\d]*';
  return {
    email: String(email || '').trim().toLowerCase(),
    variants: phoneVariants(mobile),
    // The stored number may use spaces/dashes ("98765 43210"); compare digit by digit.
    pattern: core.length >= 7 ? new RegExp(`^${sep}(?:(?:\\+?91|0)${sep})?${core.split('').join(sep)}${sep}$`) : null,
  };
};

const findDuplicateLead = async ({ mobile, email } = {}) => {
  const pick = 'referenceId studentName mobile email';
  const { email: normalizedEmail, variants, pattern } = duplicateCriteria({ mobile, email });
  // Fast path: exact formats (indexed).
  const exact = [];
  if (variants.length) exact.push({ mobile: { $in: variants } });
  if (normalizedEmail) exact.push({ email: normalizedEmail });
  const hit = exact.length ? await Lead.findOne({ $or: exact }).select(pick).lean() : null;
  if (hit) return hit;
  return pattern ? Lead.findOne({ mobile: pattern }).select(pick).lean() : null;
};

// Same rule as findDuplicateLead, evaluated over leads held in memory (exact formats first, then the digit pattern).
const matchDuplicateIn = (leads, query) => {
  const { email, variants, pattern } = duplicateCriteria(query);
  const exact = leads.find((lead) => (variants.length && variants.includes(lead.mobile)) || (email && lead.email === email));
  if (exact) return exact;
  return pattern ? leads.find((lead) => pattern.test(lead.mobile || '')) || null : null;
};

// Keys that identify one person for locking: the 10-digit phone core and the email.
const intakeLockKeys = ({ mobile, email } = {}) => {
  const core = normalizePhone(mobile);
  const mail = String(email || '').trim().toLowerCase();
  return [core.length >= 7 && `phone:${core}`, mail && `email:${mail}`].filter(Boolean);
};

/* Lead created from the public /whatsapp/student form (via POST /api/whatsapp-students).
   Source is "WhatsApp", status "new", unassigned, so it shows in Lead Management and the
   fetch pool. An existing lead with the same phone or email is reused, never duplicated. */
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const whatsappFormNote = ({ preferredCountry, preferredIntake }) => {
  const countryName = String(preferredCountry || '').trim();
  return ['Submitted through the WhatsApp student form.',
    countryName && `Preferred country: ${countryName}.`,
    preferredIntake && `Preferred intake: ${String(preferredIntake).trim()}.`].filter(Boolean).join(' ');
};
const createLeadFromWhatsappForm = (input) => withIntakeLock(intakeLockKeys(input), () => createLeadFromWhatsappFormUnlocked(input));
const createLeadFromWhatsappFormUnlocked = async ({ studentName, mobile, email, preferredCountry, preferredIntake }) => {
  const existing = await findDuplicateLead({ mobile, email });
  if (existing) return { lead: existing, created: false };

  const source = await LeadSource.findOneAndUpdate(
    { name: 'WhatsApp' },
    { $setOnInsert: { name: 'WhatsApp', description: 'Enquiries captured via WhatsApp (Meta Cloud API)' } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  const countryName = String(preferredCountry || '').trim();
  const country = countryName ? await Country.findOne({ name: new RegExp(`^${escapeRegex(countryName)}$`, 'i') }) : null;
  const note = whatsappFormNote({ preferredCountry, preferredIntake });

  const lead = await Lead.create({
    referenceId: await nextReferenceId(),
    studentName: String(studentName).trim(),
    mobile: String(mobile).trim(),
    email: String(email || '').trim().toLowerCase() || undefined,
    intake: String(preferredIntake || '').trim() || undefined,
    countryPreferred: country?._id,
    preferredCountries: country ? [{ order: 1, country: country._id }] : [],
    source: source._id,
    dispositionHistory: [{ dispositionName: 'WhatsApp Enquiry', note, changedAt: new Date() }],
    status: 'new',
  });
  return { lead, created: true };
};

/* A live submission of the WhatsApp student form (POST /api/whatsapp-students). It goes straight into
   Lead Management: a new lead as above, or, for the same phone/email, the existing lead, which only gains
   a "WhatsApp Enquiry" history entry with this submission (no field of it changes, updatedAt included).
   The historical backfill keeps using createLeadFromWhatsappForm, which never touches an existing lead. */
const submitWhatsappEnquiry = (input) => withIntakeLock(intakeLockKeys(input), async () => {
  const existing = await findDuplicateLead({ mobile: input.mobile, email: input.email });
  if (!existing) return createLeadFromWhatsappFormUnlocked(input);
  const entry = { dispositionName: 'WhatsApp Enquiry', note: whatsappFormNote(input), changedAt: new Date() };
  await Lead.updateOne({ _id: existing._id }, { $push: { dispositionHistory: entry } }, { timestamps: false });
  return { lead: existing, created: false };
});

module.exports = {
  stripPhone, normalizePhone, phoneVariants, duplicateCriteria, findDuplicateLead,
  matchDuplicateIn, intakeLockKeys, createLeadFromWhatsappForm, submitWhatsappEnquiry,
};
