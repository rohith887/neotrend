const mongoose = require('mongoose');

/* ==========================================================================
   STUDY CYCLE — one admission journey for a candidate.
   --------------------------------------------------------------------------
   • A cycle has NO owner. Access always follows the candidate's current owner
     (Lead.counselorAssigned / Lead.assignedTo) at request time.
   • Cycles are never created automatically and are never inferred from
     Lead.intake (a free-text hint).
   • `openKey` allows one Open/OnHold cycle per candidate per target intake.
   ========================================================================== */

const CYCLE_STATUSES = ['Open', 'OnHold', 'Completed', 'Closed', 'Deferred'];
const CYCLE_OPEN_STATUSES = ['Open', 'OnHold'];
const CYCLE_KINDS = ['initial', 'reapplication', 'returning', 'deferral'];

const noteSchema = new mongoose.Schema({
  text: { type: String, required: true, trim: true, maxlength: 1000 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now },
}, { _id: true });

const targetSchema = new mongoose.Schema({
  term: { type: String, required: true, trim: true, minlength: 2, maxlength: 30 },
  year: { type: Number, required: true, min: 2000, max: 2100 },
}, { _id: false });

const studyCycleSchema = new mongoose.Schema({
  lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
  label: { type: String, trim: true, maxlength: 80, default: '' },
  target: { type: targetSchema, required: true },
  kind: { type: String, enum: CYCLE_KINDS, default: 'initial' },
  predecessor: { type: mongoose.Schema.Types.ObjectId, ref: 'StudyCycle', default: null },
  successorCycle: { type: mongoose.Schema.Types.ObjectId, ref: 'StudyCycle', default: null },
  status: { type: String, enum: CYCLE_STATUSES, default: 'Open', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  closedAt: { type: Date, default: null },
  closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  closureReason: { type: String, trim: true, maxlength: 500, default: '' },
  notes: { type: [noteSchema], default: [] },
  // Computed uniqueness key while Open/OnHold, removed once the cycle ends.
  openKey: { type: String, default: null },
  // Operation-journal marker (private), like Application.lastMutation.
  lastMutation: { type: mongoose.Schema.Types.ObjectId, select: false },
}, { timestamps: true });

studyCycleSchema.index({ lead: 1, createdAt: -1 });
studyCycleSchema.index({ openKey: 1 }, { unique: true, partialFilterExpression: { openKey: { $type: 'string' } } });

studyCycleSchema.pre('validate', function markOpenKey(next) {
  if (CYCLE_OPEN_STATUSES.includes(this.status) && this.target?.term && this.target?.year) {
    const term = String(this.target.term).normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
    this.openKey = `${this.lead}:${encodeURIComponent(term)}:${this.target.year}`;
  } else this.openKey = undefined;
  next();
});

module.exports = mongoose.model('StudyCycle', studyCycleSchema);
module.exports.CYCLE_STATUSES = CYCLE_STATUSES;
module.exports.CYCLE_OPEN_STATUSES = CYCLE_OPEN_STATUSES;
module.exports.CYCLE_KINDS = CYCLE_KINDS;
