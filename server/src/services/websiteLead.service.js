const Lead = require('../models/Lead');
const LeadSource = require('../models/LeadSource');
const Country = require('../models/Country');
const { nextReferenceId } = require('../utils/referenceId');
const { withIntakeLock } = require('./leadIntakeLock.service');
const { findDuplicateLead, intakeLockKeys } = require('./leadIntake.service');

/* Lead created from the public website enquiry form (POST /api/leads/website).
   Source "Website", status "new", unassigned, so it shows in Lead Management and the fetch pool.
   The same person (same phone or email, the shared duplicate rule) is never duplicated: the existing
   lead is reused and only gains a "Website Enquiry" history entry holding this submission's details,
   so no submitted preference is lost and none of the existing lead's own fields are changed. */

const ENQUIRY = 'Website Enquiry';
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clean = (value) => String(value ?? '').trim();

// Every submitted preference, in one readable note (the same place the other intake forms keep theirs).
const enquiryNote = (input) => [
  'Submitted through the website enquiry form.',
  clean(input.preferredDestination) && `Preferred destination: ${clean(input.preferredDestination)}.`,
  clean(input.studyLevel) && `Study level: ${clean(input.studyLevel)}.`,
  clean(input.preferredIntake) && `Preferred intake: ${clean(input.preferredIntake)}.`,
  clean(input.counsellingMode) && `Counselling mode: ${clean(input.counsellingMode)}.`,
  clean(input.preferredBranch) && `Preferred branch: ${clean(input.preferredBranch)}.`,
  clean(input.preferredDate) && `Preferred date: ${clean(input.preferredDate)}.`,
  clean(input.preferredTime) && `Preferred time: ${clean(input.preferredTime)}.`,
  clean(input.notes) && `Notes: ${clean(input.notes)}`,
].filter(Boolean).join(' ');

const createUnlocked = async (input) => {
  const mobile = clean(input.phone);
  const email = clean(input.email).toLowerCase();
  const entry = { dispositionName: ENQUIRY, note: enquiryNote(input), changedAt: new Date() };

  const existing = await findDuplicateLead({ mobile, email });
  if (existing) {
    // Additive only, and without touching updatedAt, so ownership, queues and activity are unaffected.
    await Lead.updateOne({ _id: existing._id }, { $push: { dispositionHistory: entry } }, { timestamps: false });
    return { lead: existing, created: false };
  }

  const source = await LeadSource.findOneAndUpdate(
    { name: 'Website' },
    { $setOnInsert: { name: 'Website', description: 'Enquiries submitted through the website form' } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  const destination = clean(input.preferredDestination);
  const country = destination ? await Country.findOne({ name: new RegExp(`^${escapeRegex(destination)}$`, 'i') }) : null;

  const lead = await Lead.create({
    referenceId: await nextReferenceId(),
    studentName: clean(input.fullName),
    mobile,
    email: email || undefined,
    intake: clean(input.preferredIntake) || undefined,
    countryPreferred: country?._id,
    preferredCountries: country ? [{ order: 1, country: country._id }] : [],
    source: source._id,
    dispositionHistory: [entry],
    status: 'new',
  });
  return { lead, created: true };
};

/** Creates the website lead, or reuses the existing lead for the same phone/email. Returns { lead, created }. */
const createLeadFromWebsiteForm = (input) =>
  withIntakeLock(intakeLockKeys({ mobile: input.phone, email: input.email }), () => createUnlocked(input));

module.exports = { createLeadFromWebsiteForm, enquiryNote };
