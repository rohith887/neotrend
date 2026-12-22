const mongoose = require('mongoose');

// Write-ahead receipt. Business data stays on the authoritative entity; this
// journal holds hashes, identifiers, allowlisted audit data and, while an
// Interaction is unresolved, a private command needed for crash recovery.
const schema = new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, required: true },
  scope: { type: String, required: true },
  key: { type: String, required: true },
  hash: { type: String, required: true },
  model: { type: String, enum: ['Application', 'Document', 'Payment', 'Interaction', 'StudyCycle'], required: true },
  entity: { type: mongoose.Schema.Types.ObjectId, required: true },
  lead: { type: mongoose.Schema.Types.ObjectId, required: true },
  action: { type: String, required: true },
  effects: { type: mongoose.Schema.Types.Mixed, default: {} },
  // Temporary private recovery command. Removed atomically on completion;
  // never returned by ordinary receipt queries or included in audit metadata.
  command: { type: mongoose.Schema.Types.Mixed, select: false },
  state: { type: String, enum: ['prepared', 'committing', 'committed', 'complete', 'failed', 'abandoned'], default: 'prepared' },
  lease: { type: Date, default: () => new Date(0) },
  version: Number,
  owner: String,
  attempts: { type: Number, default: 0 },
  failureCode: String,
  failedAt: Date,
  completedAt: Date,
  committedAt: Date,
  expiresAt: Date,
}, { timestamps: true });
schema.index({ actor: 1, scope: 1, key: 1 }, { unique: true });
schema.index({ state: 1, updatedAt: 1, lease: 1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('WorkflowOperation', schema);
