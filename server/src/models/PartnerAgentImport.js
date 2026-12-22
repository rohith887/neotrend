const mongoose = require('mongoose');

/**
 * Bulk-import job and its staged rows. A job is created by the preview step (rows are validated and
 * staged, nothing is written to agents), confirmed by the supervisor, then processed in small batches
 * in the background. Every row carries its own state, so a retry or resume only touches rows that are
 * still pending and can never create the same agent twice. Previews expire on their own; finished jobs
 * stay for 90 days as the import history.
 */
const IMPORT_STATUSES = ['previewed', 'running', 'interrupted', 'completed', 'failed'];
const ROW_ACTIONS = ['create', 'update', 'skip', 'error'];
const ROW_STATES = ['pending', 'done', 'failed', 'skipped'];

const importSchema = new mongoose.Schema(
  {
    fileName: { type: String, required: true, trim: true },
    fileSize: { type: Number, default: 0 },
    fileHash: { type: String, required: true, index: true },
    status: { type: String, enum: IMPORT_STATUSES, default: 'previewed', index: true },
    createdBy: { userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, name: { type: String, default: '' } },
    skipInvalid: { type: Boolean, default: false },
    // What the preview found.
    totals: {
      rows: { type: Number, default: 0 }, create: { type: Number, default: 0 }, update: { type: Number, default: 0 },
      skip: { type: Number, default: 0 }, errors: { type: Number, default: 0 }, warnings: { type: Number, default: 0 },
    },
    // What the run has done so far.
    progress: {
      processed: { type: Number, default: 0 }, created: { type: Number, default: 0 }, updated: { type: Number, default: 0 },
      skipped: { type: Number, default: 0 }, failed: { type: Number, default: 0 },
      mappingsAdded: { type: Number, default: 0 }, consultanciesAdded: { type: Number, default: 0 },
    },
    previousImport: { type: mongoose.Schema.Types.ObjectId, ref: 'PartnerAgentImport', default: null }, // same file imported before
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
    heartbeatAt: { type: Date, default: null },
    error: { type: String, default: '' },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);
importSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
importSchema.index({ createdAt: -1 });

const rowSchema = new mongoose.Schema(
  {
    importId: { type: mongoose.Schema.Types.ObjectId, ref: 'PartnerAgentImport', required: true },
    rowNumber: { type: Number, required: true },
    name: { type: String, default: '' },
    email: { type: String, default: '' },
    action: { type: String, enum: ROW_ACTIONS, required: true },
    state: { type: String, enum: ROW_STATES, default: 'pending' },
    errorList: { type: [String], default: [] }, // named so as not to collide with mongoose's reserved `errors`
    warningList: { type: [String], default: [] },
    existingAgentId: { type: mongoose.Schema.Types.ObjectId, default: null },
    plan: { type: mongoose.Schema.Types.Mixed, default: null }, // normalised, validated values to write
    result: { agentId: { type: mongoose.Schema.Types.ObjectId, default: null }, agentCode: { type: String, default: '' }, message: { type: String, default: '' } },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: false }
);
rowSchema.index({ importId: 1, rowNumber: 1 }, { unique: true });
rowSchema.index({ importId: 1, state: 1, action: 1 });
rowSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const Import = mongoose.model('PartnerAgentImport', importSchema);
const ImportRow = mongoose.model('PartnerAgentImportRow', rowSchema);

module.exports = Import;
module.exports.ImportRow = ImportRow;
module.exports.IMPORT_STATUSES = IMPORT_STATUSES;
