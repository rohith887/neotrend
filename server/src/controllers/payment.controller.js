const operations = require('../services/workflowOperation.service');
const Payment = require('../models/Payment');
const Lead = require('../models/Lead');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { success } = require('../utils/ApiResponse');

const paymentSnapshot = doc => Object.fromEntries(['paymentType', 'amount', 'currency', 'status', 'dueDate', 'paidDate'].filter(k => doc[k] !== undefined).map(k => [k, doc[k]]));

const PAYMENT_TYPES  = ['Registration Fee', 'Application Fee', 'Other Fee'];
const PAYMENT_STATUSES = ['pending', 'link-sent', 'partially-paid', 'paid', 'failed', 'refunded'];

/* ── Helpers ──────────────────────────────────────────────────────────── */

const isSupervisor = (req) =>
  String(req.role?.name || '').toUpperCase() === 'SUPERVISOR';

const isCounselor = (req) =>
  String(req.role?.name || '').toUpperCase() === 'COUNSELOR';

/**
 * Returns an array of Lead _id values the current user is allowed to see.
 * Counselors see only their assigned leads. Supervisors see all.
 */
async function allowedLeadIds(req) {
  if (isSupervisor(req)) {
    const leads = await Lead.find({}, '_id').lean();
    return leads.map((l) => l._id);
  }
  if (isCounselor(req)) {
    const access = require('../services/counselorAccess.service');
    // Keep the existing shared, read-only discovery scope. Writes depend on
    // processing assignment, never the temporary communication lease.
    return req.method === 'GET' ? access.ids(req.user._id, { history: req.query.scope === 'history' })
      : access.processingIds(req.user._id);
  }
  const leads = await Lead.find({ assignedTo: req.user._id }, '_id').lean();
  return leads.map((l) => l._id);
}

/* ── GET /api/payments — list payments (scoped, searchable, paginated) ── */

const listPayments = asyncHandler(async (req, res) => {
  const leadIds = await allowedLeadIds(req);
  const studentId = req.query.leadId ? require('../services/counselorAccess.service').validId(req.query.leadId) : null;
  if (studentId && !leadIds.some(id => String(id) === String(studentId))) throw new ApiError(403, 'Forbidden: you do not have access to this student');
  if (leadIds.length === 0) {
    return success(res, { payments: [], total: 0, page: 1, pages: 1 }, 'Payments fetched');
  }

  const {
    search = '',
    status = '',
    paymentType = '',
    page = 1,
    limit = 25,
    sort = '-createdAt',
  } = req.query;

  const filter = { lead: studentId || { $in: leadIds } };

  if (status) {
    filter.status = status;
  }

  if (paymentType) {
    filter.paymentType = paymentType;
  }

  if (search) {
    const re = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { studentName: re },
      { referenceId: re },
      { transactionRef: re },
    ];
  }

  const pageNum  = Math.max(1, parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
  const skip     = (pageNum - 1) * pageSize;

  const [payments, total] = await Promise.all([
    Payment.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(pageSize)
      .lean(),
    Payment.countDocuments(filter),
  ]);

  return success(
    res,
    { payments, total, page: pageNum, pages: Math.ceil(total / pageSize) },
    'Payments fetched'
  );
});

/* ── GET /api/payments/summary — KPI metrics ─────────────────────────── */

const getSummary = asyncHandler(async (req, res) => {
  const leadIds = await allowedLeadIds(req);
  if (leadIds.length === 0) {
    return success(res, {
      totalStudents: 0,
      totalPayments: 0,
      pending: 0,
      linkSent: 0,
      partiallyPaid: 0,
      paid: 0,
      failed: 0,
      refunded: 0,
      totalCollected: 0,
    }, 'Summary fetched');
  }

  const match = { lead: { $in: leadIds } };

  const [agg] = await Payment.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        totalStudents: { $addToSet: '$lead' },
        totalPayments: { $sum: 1 },
        pending:       { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
        linkSent:      { $sum: { $cond: [{ $eq: ['$status', 'link-sent'] }, 1, 0] } },
        partiallyPaid: { $sum: { $cond: [{ $eq: ['$status', 'partially-paid'] }, 1, 0] } },
        paid:          { $sum: { $cond: [{ $eq: ['$status', 'paid'] }, 1, 0] } },
        failed:        { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
        refunded:      { $sum: { $cond: [{ $eq: ['$status', 'refunded'] }, 1, 0] } },
        totalCollected:{ $sum: { $cond: [{ $eq: ['$status', 'paid'] }, '$amount', 0] } },
      },
    },
  ]);

  if (!agg) {
    return success(res, {
      totalStudents: 0,
      totalPayments: 0,
      pending: 0,
      linkSent: 0,
      partiallyPaid: 0,
      paid: 0,
      failed: 0,
      refunded: 0,
      totalCollected: 0,
    }, 'Summary fetched');
  }

  return success(res, {
    totalStudents: (agg.totalStudents || []).length,
    totalPayments: agg.totalPayments || 0,
    pending:       agg.pending || 0,
    linkSent:      agg.linkSent || 0,
    partiallyPaid: agg.partiallyPaid || 0,
    paid:          agg.paid || 0,
    failed:        agg.failed || 0,
    refunded:      agg.refunded || 0,
    totalCollected: agg.totalCollected || 0,
  }, 'Summary fetched');
});

/* ── GET /api/payments/:id — single payment ──────────────────────────── */

const getPayment = asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id)
    .populate('createdBy', 'firstName lastName email')
    .lean();
  if (!payment) throw new ApiError(404, 'Payment not found');

  if (isCounselor(req)) await require('../services/counselorAccess.service').assertForReq(req, payment.lead, { active: false, processing: true });
  const leadIds = isCounselor(req) ? [payment.lead] : await allowedLeadIds(req);
  if (!leadIds.some((id) => String(id) === String(payment.lead))) {
    throw new ApiError(403, 'Forbidden: you do not have access to this payment');
  }

  return success(res, { payment }, 'Payment fetched');
});

/* ── POST /api/payments — create a payment record ────────────────────── */

const createPayment = asyncHandler(async (req, res) => {
  const { leadId, paymentType, amount, currency, dueDate, remarks } = req.body;

  if (!leadId) throw new ApiError(400, 'leadId is required');
  if (!paymentType || !PAYMENT_TYPES.includes(paymentType)) {
    throw new ApiError(400, `paymentType must be one of: ${PAYMENT_TYPES.join(', ')}`);
  }
  if (amount == null || Number(amount) < 0) {
    throw new ApiError(400, 'amount is required and must be >= 0');
  }

  const lead = await Lead.findById(leadId).lean();
  if (!lead) throw new ApiError(404, 'Lead not found');

  const leadIds = await allowedLeadIds(req);
  if (!leadIds.some((id) => String(id) === String(lead._id))) {
    throw new ApiError(403, 'Forbidden: you are not assigned to this student');
  }

  const payload = { leadId, paymentType, amount, currency, dueDate, remarks };
  const result = await operations.run({ actor: req.user._id, key: operations.keyFrom(req),
    scope: `payment:create:${lead._id}`, payload, model: 'Payment', lead: lead._id, action: 'created',
    prepare: async id => {
      const payment = new Payment({ _id: id,
    lead: lead._id,
    studentName: lead.studentName,
    referenceId: lead.referenceId,
    paymentType,
    amount: Number(amount),
    currency: currency || 'INR',
    status: 'pending',
    dueDate: dueDate || null,
    remarks: remarks || '',
    createdBy: req.user._id,
  });

      return { doc: payment, effects: { after: paymentSnapshot(payment), changedFields: Object.keys(payload).filter(k => payload[k] !== undefined) } };
    } });
  const payment = await Payment.findById(result.id).lean();
  return success(res, { payment, propagation: result.propagation }, result.propagation.status === 'pending' ? 'Payment saved; audit pending' : 'Payment created', result.propagation.status === 'pending' ? 202 : 201);
});

/* ── PATCH /api/payments/:id — update a payment record ───────────────── */

const PAYMENT_UPDATE_FIELDS = [
  'status',
  'amount',
  'dueDate',
  'paidDate',
  'transactionRef',
  'paymentLink',
  'remarks',
  'paymentType',
  'currency',
];

const updatePayment = asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id);
  if (!payment) throw new ApiError(404, 'Payment not found');

  const leadIds = await allowedLeadIds(req);
  if (!leadIds.some((id) => String(id) === String(payment.lead))) {
    throw new ApiError(403, 'Forbidden: you do not have access to this payment');
  }

  const body = Object.fromEntries(PAYMENT_UPDATE_FIELDS.filter(k => req.body?.[k] !== undefined).map(k => [k, req.body[k]]));
  const result = await operations.run({ actor: req.user._id, key: operations.keyFrom(req),
    scope: `payment:update:${payment._id}`, payload: body, model: 'Payment', lead: payment.lead,
    entity: payment._id, action: 'updated', prepare: async () => {
      const doc = await Payment.findById(payment._id);
      if (!doc) throw new ApiError(404, 'Payment not found');
      const before = paymentSnapshot(doc);
      Object.assign(doc, body);
      if (body.status === 'paid' && !doc.paidDate) doc.paidDate = new Date();
      return { doc, effects: { before, after: paymentSnapshot(doc), changedFields: Object.keys(body) } };
    } });
  const updated = await Payment.findById(result.id).populate('createdBy', 'firstName lastName email').lean();
  return success(res, { payment: updated, propagation: result.propagation }, result.propagation.status === 'pending' ? 'Payment saved; audit pending' : 'Payment updated', result.propagation.status === 'pending' ? 202 : 200);
});

/* ── DELETE /api/payments/:id — delete a payment record ──────────────── */

const deletePayment = asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id) || await operations.deletedTarget(req, 'Payment', req.params.id);
  if (!payment) throw new ApiError(404, 'Payment not found');

  const leadIds = await allowedLeadIds(req);
  if (!leadIds.some((id) => String(id) === String(payment.lead))) {
    throw new ApiError(403, 'Forbidden: you do not have access to this payment');
  }

  const result = await operations.run({ actor: req.user._id, key: operations.keyFrom(req),
    scope: `payment:delete:${payment._id}`, payload: {}, model: 'Payment', lead: payment.lead,
    entity: payment._id, action: 'deleted', prepare: async () => {
      const doc = await Payment.findById(payment._id);
      if (!doc) throw new ApiError(404, 'Payment not found');
      return { doc, effects: { before: paymentSnapshot(doc) } };
    } });
  return success(res, { propagation: result.propagation }, result.propagation.status === 'pending' ? 'Payment deletion pending' : 'Payment deleted', result.propagation.status === 'pending' ? 202 : 200);
});

module.exports = {
  listPayments,
  getSummary,
  getPayment,
  createPayment,
  updatePayment,
  deletePayment,
  PAYMENT_TYPES,
  PAYMENT_STATUSES,
};
