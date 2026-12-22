/* Read-only Counselor payment queue: one row per student.

   Visibility is exactly what GET /payments already grants a Counselor
   (access.owned), so the queue never shows a student the record list would
   hide. Nothing here writes; payment writes stay in payment.controller. */
const Payment = require('../models/Payment');
const User = require('../models/User');
const access = require('./counselorAccess.service');
const stages = require('./counselorStages.service');

const OPEN = ['pending', 'link-sent', 'partially-paid'];
const CATEGORY = { NEEDS: 'needs-payment', PENDING: 'pending', PAID: 'paid', NONE: 'no-payment-due' };
const RANK = { [CATEGORY.NEEDS]: 0, [CATEGORY.PENDING]: 1, [CATEGORY.PAID]: 2, [CATEGORY.NONE]: 3 };
// Filter value -> category. An empty filter shows the three actionable groups.
const FILTERS = { 'needs-payment': CATEGORY.NEEDS, pending: CATEGORY.PENDING, paid: CATEGORY.PAID, 'no-payment-due': CATEGORY.NONE };

const time = value => (value ? new Date(value).getTime() : null);

// Approved rule, in precedence order:
//  1. Needs Payment: the existing registration-fee-due rule (the same one the
//     attention service uses). Application/Other Fee never qualify on their own,
//     and a failed record does not qualify a student by itself.
//  2. Pending: an outstanding record (pending / link-sent / partially-paid).
//  3. Paid: records exist and every one is fully paid.
//  4. Otherwise No Payment Due (including failed-only and refunded-only).
const classify = (lead, payments = []) => {
  const registration = payments.filter(pay => pay.paymentType === 'Registration Fee');
  const feeDue = lead.registrationStatus === 'fee-pending' && lead.feeStatus === 'pending' &&
    !registration.some(pay => pay.status === 'paid') &&
    !registration.some(pay => OPEN.includes(pay.status) && pay.dueDate);
  if (feeDue) return CATEGORY.NEEDS;
  if (payments.some(pay => OPEN.includes(pay.status))) return CATEGORY.PENDING;
  if (payments.length && payments.every(pay => pay.status === 'paid')) return CATEGORY.PAID;
  return CATEGORY.NONE;
};

// Amount/date shown for a row come straight from the records; a partial
// payment's collected portion is not stored, so none is invented.
const summarise = (category, payments) => {
  const pick = statuses => payments.filter(pay => statuses.includes(pay.status));
  const relevant = category === CATEGORY.PAID ? pick(['paid']) : category === CATEGORY.PENDING ? pick(OPEN)
    : category === CATEGORY.NEEDS ? payments.filter(pay => pay.paymentType === 'Registration Fee' && pay.status !== 'paid') : [];
  const amount = relevant.length ? relevant.reduce((sum, pay) => sum + (pay.amount || 0), 0) : null;
  const dates = relevant.map(pay => time(category === CATEGORY.PAID ? pay.paidDate : pay.dueDate)).filter(Boolean);
  const date = dates.length ? new Date(category === CATEGORY.PAID ? Math.max(...dates) : Math.min(...dates)) : null;
  return { amount, currency: relevant[0]?.currency || null, date, dateKind: category === CATEGORY.PAID ? 'paid' : 'due' };
};

const matches = (lead, raw) => {
  const text = String(raw || '').trim().toLowerCase();
  if (!text) return true;
  if ([lead.studentName, lead.referenceId, lead.email].some(value => String(value || '').toLowerCase().includes(text))) return true;
  return /^[+\d\s().-]+$/.test(text) && /\d/.test(text) && String(lead.mobile || '').replace(/\D/g, '').includes(text.replace(/\D/g, ''));
};

const getPaymentQueue = async (userId, query = {}) => {
  const leads = await access.owned(userId);
  const records = leads.length
    ? await Payment.find({ lead: { $in: leads.map(lead => lead._id) } })
      .select('lead paymentType amount currency status dueDate paidDate').sort({ createdAt: 1, _id: 1 }).lean()
    : [];
  const byLead = new Map();
  for (const pay of records) { const id = String(pay.lead); if (!byLead.has(id)) byLead.set(id, []); byLead.get(id).push(pay); }

  const classified = leads.map(lead => ({ lead, payments: byLead.get(String(lead._id)) || [] }))
    .map(item => ({ ...item, category: classify(item.lead, item.payments) }));

  // Counts and collected are over the whole visible scope, so they do not move
  // with the page, the search box or the category filter.
  const counts = { needsPayment: 0, pending: 0, paid: 0, noPaymentDue: 0 };
  for (const item of classified) {
    counts[{ [CATEGORY.NEEDS]: 'needsPayment', [CATEGORY.PENDING]: 'pending', [CATEGORY.PAID]: 'paid', [CATEGORY.NONE]: 'noPaymentDue' }[item.category]] += 1;
  }
  const collected = records.filter(pay => pay.status === 'paid');
  const currencies = [...new Set(collected.map(pay => pay.currency || 'INR'))];
  const totalCollected = collected.reduce((sum, pay) => sum + (pay.amount || 0), 0);

  const wanted = FILTERS[query.category];
  let rows = classified.filter(item => wanted ? item.category === wanted : item.category !== CATEGORY.NONE)
    .filter(item => matches(item.lead, query.search));
  rows.sort((a, b) => RANK[a.category] - RANK[b.category] || String(a.lead.studentName || '').localeCompare(String(b.lead.studentName || '')) ||
    String(a.lead._id).localeCompare(String(b.lead._id)));

  const total = rows.length;
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 25));
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  rows = rows.slice((page - 1) * limit, page * limit);

  const counselorIds = [...new Set(rows.map(item => String(item.lead.counselorAssigned || '')).filter(Boolean))];
  const counselors = counselorIds.length ? await User.find({ _id: { $in: counselorIds } }).select('firstName lastName').lean() : [];
  const nameById = new Map(counselors.map(user => [String(user._id), [user.firstName, user.lastName].filter(Boolean).join(' ')]));

  const students = rows.map(({ lead, payments, category }) => ({
    _id: lead._id, studentName: lead.studentName, referenceId: lead.referenceId,
    counselorName: nameById.get(String(lead.counselorAssigned || '')) || null,
    // Same stage derivation as My Students so both lists agree.
    counselorStage: stages.phase({ ...lead, paymentStatus: !payments.length ? 'none' : payments.every(pay => pay.status === 'paid') ? 'paid' : 'pending' }),
    paymentCategory: category,
    partiallyPaid: payments.some(pay => pay.status === 'partially-paid'),
    ...summarise(category, payments),
    records: payments.map(pay => ({ _id: pay._id, paymentType: pay.paymentType, status: pay.status, amount: pay.amount, currency: pay.currency || 'INR', dueDate: pay.dueDate || null, paidDate: pay.paidDate || null })),
  }));

  return { students, total, page, pages: Math.max(1, Math.ceil(total / limit)), counts,
    totalCollected, currency: currencies.length === 1 ? currencies[0] : null };
};

module.exports = { getPaymentQueue, classify, CATEGORY };
