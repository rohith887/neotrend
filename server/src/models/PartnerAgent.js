const mongoose = require('mongoose');

/**
 * PartnerAgent: an EXTERNAL recruitment/partner agent (not the internal call-centre `AGENT` role,
 * which lives on User and is untouched). Supervisors keep the whole profile in one place: contact
 * details, administrative login records, partner universities, consultancy associations, agreed
 * commission reference terms, documents and agreements.
 *
 * Partner agents never sign in to TASA. `loginRecord` is an informational record only, and no
 * password, hash, token or other authentication secret is stored anywhere on this document.
 * `status` is an administrative record state, not a login permission.
 */

const STATUSES = ['active', 'inactive'];
const COMMISSION_TYPES = ['percentage', 'flat', 'slab'];
const SLAB_BASES = ['students-enrolled', 'tuition-amount'];
const AGREEMENT_TYPES = ['partnership', 'commission', 'nda', 'other'];
const AGREEMENT_STATUSES = ['draft', 'active', 'expired', 'terminated'];
// IDP and PTE are consultancies (see PartnerConsultancy), not document types.
const DOCUMENT_CATEGORIES = ['kyc', 'application', 'other'];
const DOCUMENT_STATUSES = ['pending', 'received', 'verified', 'rejected'];

const addressSchema = new mongoose.Schema(
  {
    line1: { type: String, trim: true, default: '', maxlength: 200 },
    line2: { type: String, trim: true, default: '', maxlength: 200 },
    city: { type: String, trim: true, default: '', maxlength: 100 },
    state: { type: String, trim: true, default: '', maxlength: 100 },
    country: { type: String, trim: true, default: '', maxlength: 100 },
    postalCode: { type: String, trim: true, default: '', maxlength: 20 },
  },
  { _id: false }
);

const slabSchema = new mongoose.Schema(
  {
    from: { type: Number, required: true, min: 0 },
    to: { type: Number, default: null, min: 0 }, // null = open ended
    rate: { type: Number, required: true, min: 0, max: 100 },
  },
  { _id: false }
);

// Agreed commission terms kept for REFERENCE. Nothing in TASA calculates, accrues or pays commission.
const commissionRuleSchema = new mongoose.Schema({
  // null university = applies to every partner university of this agent.
  university: { type: mongoose.Schema.Types.ObjectId, ref: 'University', default: null },
  label: { type: String, trim: true, default: '', maxlength: 120 },
  type: { type: String, enum: COMMISSION_TYPES, required: true },
  rate: { type: Number, min: 0, max: 100, default: null }, // percentage
  flatAmount: { type: Number, min: 0, default: null }, // flat
  currency: { type: String, trim: true, uppercase: true, default: 'INR', maxlength: 3 },
  slabBasis: { type: String, enum: [...SLAB_BASES, null], default: null },
  slabs: { type: [slabSchema], default: [] },
  conditions: { type: String, trim: true, default: '', maxlength: 1000 },
  paymentTerms: { type: String, trim: true, default: '', maxlength: 300 },
  effectiveFrom: { type: Date, required: true },
  effectiveTo: { type: Date, default: null },
  isActive: { type: Boolean, default: true },
});

const universityLinkSchema = new mongoose.Schema({
  university: { type: mongoose.Schema.Types.ObjectId, ref: 'University', required: true },
  status: { type: String, enum: STATUSES, default: 'active' },
  // A university the agent has a direct tie-up with. Kept as a plain marker; richer direct-university
  // details can be added to this sub-document later without touching the rest of the model.
  isDirect: { type: Boolean, default: false },
  associatedAt: { type: Date, default: Date.now },
  notes: { type: String, trim: true, default: '', maxlength: 500 },
});

const consultancyLinkSchema = new mongoose.Schema({
  consultancy: { type: mongoose.Schema.Types.ObjectId, ref: 'PartnerConsultancy', required: true },
  status: { type: String, enum: STATUSES, default: 'active' },
  referenceNo: { type: String, trim: true, default: '', maxlength: 100 }, // the agent's ID with that consultancy, if any
  associatedAt: { type: Date, default: Date.now },
  notes: { type: String, trim: true, default: '', maxlength: 500 },
});

const agreementSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 200 },
  type: { type: String, enum: AGREEMENT_TYPES, default: 'partnership' },
  referenceNo: { type: String, trim: true, default: '', maxlength: 100 },
  status: { type: String, enum: AGREEMENT_STATUSES, default: 'draft' },
  signedDate: { type: Date, default: null },
  startDate: { type: Date, default: null },
  endDate: { type: Date, default: null },
  documentUrl: { type: String, trim: true, default: '', maxlength: 500 },
  notes: { type: String, trim: true, default: '', maxlength: 1000 },
  createdAt: { type: Date, default: Date.now },
});

// A stored file lives in a private GridFS bucket and is only ever served by an authenticated endpoint.
const storedFileSchema = new mongoose.Schema(
  {
    fileId: { type: mongoose.Schema.Types.ObjectId, required: true },
    filename: { type: String, trim: true, default: '' },
    contentType: { type: String, trim: true, default: '' },
    size: { type: Number, default: 0 },
    sha256: { type: String, default: '' },
    uploadedAt: { type: Date, default: Date.now },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false }
);

const documentSchema = new mongoose.Schema({
  category: { type: String, enum: DOCUMENT_CATEGORIES, required: true },
  title: { type: String, required: true, trim: true, maxlength: 200 },
  referenceNo: { type: String, trim: true, default: '', maxlength: 100 },
  status: { type: String, enum: DOCUMENT_STATUSES, default: 'pending' },
  issuedDate: { type: Date, default: null },
  expiryDate: { type: Date, default: null },
  file: { type: storedFileSchema, default: null }, // uploaded file (private storage)
  documentUrl: { type: String, trim: true, default: '', maxlength: 500 }, // optional external link
  notes: { type: String, trim: true, default: '', maxlength: 1000 },
  addedAt: { type: Date, default: Date.now },
});

const historySchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: {
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      name: { type: String, trim: true, default: '' },
    },
    action: { type: String, required: true },
    summary: { type: String, default: '' },
  },
  { _id: false }
);

const partnerAgentSchema = new mongoose.Schema(
  {
    agentCode: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    companyName: { type: String, trim: true, default: '', maxlength: 150 },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true, index: true },
    phone: { type: String, trim: true, default: '', maxlength: 30 },
    alternatePhone: { type: String, trim: true, default: '', maxlength: 30 },
    address: { type: addressSchema, default: () => ({}) },
    notes: { type: String, trim: true, default: '', maxlength: 2000 },
    // Administrative record state only. It does not grant or remove any login, because partners do not log in.
    status: { type: String, enum: STATUSES, default: 'active', index: true },
    onboardedAt: { type: Date, default: Date.now },

    // Informational only: the agent's username / login ID for administrative reference.
    loginRecord: {
      loginId: { type: String, trim: true, lowercase: true, default: undefined },
      username: { type: String, trim: true, default: '', maxlength: 60 },
    },

    commissionTerms: {
      paymentTerms: { type: String, trim: true, default: '', maxlength: 300 },
      currency: { type: String, trim: true, uppercase: true, default: 'INR', maxlength: 3 },
      notes: { type: String, trim: true, default: '', maxlength: 1000 },
    },
    commissionRules: { type: [commissionRuleSchema], default: [] },
    universities: { type: [universityLinkSchema], default: [] },
    consultancies: { type: [consultancyLinkSchema], default: [] },
    agreements: { type: [agreementSchema], default: [] },
    documents: { type: [documentSchema], default: [] },
    history: { type: [historySchema], default: [] },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

// Login IDs are kept unique so two records never claim the same one (sparse: agents without one don't collide).
partnerAgentSchema.index({ 'loginRecord.loginId': 1 }, { unique: true, partialFilterExpression: { 'loginRecord.loginId': { $type: 'string' } } });
partnerAgentSchema.index({ name: 1 });
partnerAgentSchema.index({ 'consultancies.consultancy': 1 });

module.exports = mongoose.model('PartnerAgent', partnerAgentSchema);
module.exports.STATUSES = STATUSES;
module.exports.COMMISSION_TYPES = COMMISSION_TYPES;
module.exports.SLAB_BASES = SLAB_BASES;
module.exports.AGREEMENT_TYPES = AGREEMENT_TYPES;
module.exports.AGREEMENT_STATUSES = AGREEMENT_STATUSES;
module.exports.DOCUMENT_CATEGORIES = DOCUMENT_CATEGORIES;
module.exports.DOCUMENT_STATUSES = DOCUMENT_STATUSES;
