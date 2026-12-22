const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  counselor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  assessmentVersion: { type: String, required: true },
  // Optional request identity for safe retries; legacy assignments remain valid.
  assignmentRequestKey: { type: String, select: false },
  assignmentRequestHash: { type: String, select: false },
  status: { type: String, enum: ['assigned', 'in-progress', 'submitted', 'reviewed', 'revoked'], default: 'assigned' },
  expiresAt: { type: Date, required: true },
  invitationHash: { type: String, select: false, index: true },
  invitationUsedAt: { type: Date, default: null },
  sessionVersion: { type: Number, default: 1 },
  answers: { type: mongoose.Schema.Types.Mixed, required: true },
  currentStep: { type: Number, default: 0 },
  // Navigation metadata only; never included in scoring answers.
  reviewFlags: { type: [Number], default: [] },
  draftRevision: { type: Number, default: 0 },
  submittedAt: Date,
  reviewedAt: Date,
  counselorNotes: { type: String, default: '', maxlength: 10000 },
  result: { type: mongoose.Schema.Types.Mixed, default: null, select: false },
  aiStatus: { type: String, enum: ['not-configured', 'pending', 'completed', 'failed'], default: 'not-configured' },
  aiReport: { type: mongoose.Schema.Types.Mixed, default: null, select: false },
  aiError: { type: String, default: '' },
  aiStartedAt: Date,
  aiGeneratedAt: Date,
}, { timestamps: true });

schema.index({ lead: 1, createdAt: -1 });
schema.index({ assignmentRequestKey: 1 }, { unique: true,
  partialFilterExpression: { assignmentRequestKey: { $type: 'string' } } });
module.exports = mongoose.model('AssessmentAssignment', schema);
