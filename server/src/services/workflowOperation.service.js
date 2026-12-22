const crypto = require('node:crypto');
const mongoose = require('mongoose');
const Operation = require('../models/WorkflowOperation');
const Activity = require('../models/Activity');
const ApiError = require('../utils/ApiError');

const RETENTION_MS = 7 * 86400000;
const LEASE_MS = 30000;
const CLAIMABLE = ['prepared', 'committing', 'committed', 'failed', 'abandoned'];
const RECOVERABLE = ['prepared', 'committing', 'committed'];
const topologies = new WeakMap();
mongoose.set('transactionAsyncLocalStorage', true);
const bestEffort = async fn => { try { return await fn(); } catch { return null; } };

const canonical = value => {
  if (value === undefined) return null;
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date || value instanceof mongoose.Types.ObjectId) return String(value);
  if (Array.isArray(value)) return value.map(canonical);
  return Object.fromEntries(Object.keys(value).sort().filter(k => value[k] !== undefined).map(k => [k, canonical(value[k])]));
};
const hash = value => crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const keyFrom = req => {
  const key = req?.get?.('Idempotency-Key') || req?.headers?.['idempotency-key'];
  if (key !== undefined && (typeof key !== 'string' || !/^[A-Za-z0-9:_-]{8,128}$/.test(key))) {
    throw new ApiError(400, 'Idempotency-Key must contain 8-128 letters, numbers, colons, underscores or hyphens');
  }
  return key || crypto.randomUUID();
};

const atomic = async fn => {
  const connection = mongoose.connection;
  if (!topologies.has(connection.db)) {
    const hello = await connection.db.admin().command({ hello: 1 });
    topologies.set(connection.db, Boolean(hello.setName || hello.msg === 'isdbgrid'));
  }
  return topologies.get(connection.db) ? connection.transaction(fn) : fn();
};

const publicState = op => ({
  status: op.state === 'complete' ? 'complete' : 'pending',
  primaryCommitted: true,
  operationId: String(op._id),
});

const proveCommit = async op => {
  if (op.state === 'complete' || op.state === 'committed') return true;
  if (!CLAIMABLE.includes(op.state)) return false;
  if (op.model === 'Interaction') {
    // On standalone MongoDB the atomic Lead acceptance is the durable outbox
    // boundary. Its private command can reconstruct the fixed Interaction ID.
    const accepted = await require('../models/Lead').exists({ _id: op.lead, dispositionOperation: op._id });
    const interaction = await mongoose.model('Interaction').exists({ _id: op.entity, lastMutation: op._id });
    if (!accepted && !interaction) return false;
    op.committedAt = op.createdAt;
    await bestEffort(() => Operation.updateOne({ _id: op._id, state: op.state },
      { $set: { state: 'committed', committedAt: op.committedAt } }));
    op.state = 'committed';
    return true;
  }
  const primary = await mongoose.model(op.model).findOne({ _id: op.entity, lastMutation: op._id }).select('updatedAt').lean();
  // Deletion's audit acknowledgement is written before removal. It remains
  // proof if removal commits while the journal is temporarily unwritable.
  const deletion = !primary && op.action === 'deleted' ? await Activity.findOne({ _id: op._id,
    user: op.actor, lead: op.lead, 'metadata.entityId': String(op.entity), 'metadata.action': 'deleted',
    type: op.model === 'Document' ? 'DOCUMENT_CHANGED' : 'PAYMENT_CHANGED',
  }).select('createdAt').lean() : null;
  if (!primary && !deletion) return false;
  op.committedAt = primary?.updatedAt || deletion.createdAt;
  // The entity marker is already proof even if this journal acknowledgement
  // fails. A prepared receipt plus that marker is recoverable after restart.
  await bestEffort(() => Operation.updateOne({ _id: op._id, state: op.state },
    { $set: { state: 'committed', committedAt: op.committedAt } }));
  op.state = 'committed';
  return true;
};

const deliver = async op => {
  // A caller must hold this receipt's lease. Each sink has a deterministic ID,
  // including on standalone MongoDB where a process may stop between writes.
  if (op.model === 'Interaction') {
    await require('./interaction.service').deliverOperation(op);
  } else if (op.model === 'Application') {
    await require('./application.service').deliverOperation(op);
  } else if (op.model === 'StudyCycle') {
    await require('./studyCycle.service').deliverOperation(op);
  } else {
    const primary = await mongoose.model(op.model).findById(op.entity).lean();
    if (!primary && op.action !== 'deleted') throw new Error('Committed entity is unavailable');
    const effects = { ...op.effects };
    if (effects.after && primary) effects.after = Object.fromEntries(Object.keys(effects.after).map(key => [key, primary[key]]));
    await Activity.updateOne({ _id: op._id }, { $setOnInsert: {
      user: op.actor, lead: op.lead,
      type: op.model === 'Document' ? 'DOCUMENT_CHANGED' : 'PAYMENT_CHANGED',
      metadata: { entityId: String(op.entity), action: op.action, ...effects },
      createdAt: op.committedAt || primary?.updatedAt || op.createdAt,
    } }, { upsert: true, timestamps: false });
    if (op.action === 'deleted') {
      await mongoose.model(op.model).deleteOne({ _id: op.entity, lastMutation: op._id });
    }
  }
  const completedAt = new Date();
  const completed = await Operation.updateOne({ _id: op._id, owner: op.owner }, { $set: {
    state: 'complete', completedAt, expiresAt: new Date(+completedAt + RETENTION_MS), lease: new Date(0),
  }, $unset: { command: 1 } });
  if (!completed.matchedCount && (await Operation.findById(op._id).lean())?.state !== 'complete') {
    throw new Error('Receipt lease changed; recovery will finish delivery');
  }
  op.state = 'complete';
};

const finish = async op => {
  try {
    await atomic(async () => { await deliver(op); });
  } catch {
    // Completion itself may have committed before its acknowledgement was
    // lost. Never resurrect it: Interaction recovery commands are cleared in
    // that same completion write. The state predicate also protects a finish
    // whose lease was taken over and completed by another worker.
    const complete = await bestEffort(() => Operation.exists({ _id: op._id, state: 'complete' }));
    if (complete) { op.state = 'complete'; return op; }
    // No false rollback claim: the authoritative entity is already committed.
    // Leave durable work for the same request key or the bounded worker.
    op.state = 'committed';
    await bestEffort(() => Operation.updateOne({ _id: op._id, owner: op.owner, state: { $ne: 'complete' } },
      { $set: { lease: new Date(0) } }));
    await bestEffort(() => Operation.updateOne({ _id: op._id, owner: op.owner, state: { $ne: 'complete' } }, {
      $set: { state: 'committed', lease: new Date(0) }, $unset: { expiresAt: 1, completedAt: 1 },
    }));
  }
  return op;
};

const claim = (id, states = CLAIMABLE) => Operation.findOneAndUpdate({
  _id: id, state: { $in: states },
  $or: [{ lease: { $lte: new Date() } }, { lease: { $exists: false } }],
}, { $set: { owner: crypto.randomUUID(), lease: new Date(Date.now() + LEASE_MS) }, $inc: { attempts: 1 } }, { new: true }).lean();

const settleFailure = async (op, state, failureCode) => {
  const failedAt = new Date();
  const result = await Operation.updateOne({ _id: op._id, owner: op.owner, state: { $in: ['prepared', 'committing', 'failed', 'abandoned'] } }, {
    $set: { state, failureCode, failedAt, lease: new Date(0), expiresAt: new Date(+failedAt + RETENTION_MS) },
    $unset: { command: 1 },
  });
  if (result.matchedCount) { op.state = state; op.failureCode = failureCode; }
  return result.matchedCount > 0;
};

const enterCommitting = async (op, candidate) => {
  const updated = await Operation.findOneAndUpdate({
    _id: op._id, owner: op.owner, state: { $in: ['prepared', 'failed', 'abandoned'] },
  }, {
    $set: {
      state: 'committing',
      ...(candidate.command ? { command: candidate.command } : {}),
      effects: candidate.effects || {},
      version: candidate.doc.isNew ? null : candidate.doc.__v || 0,
      entity: candidate.doc._id,
      ...(candidate.doc.lead ? { lead: candidate.doc.lead } : {}),
    },
    ...(candidate.command ? {} : { $unset: { command: 1 } }),
  }, { new: true }).lean();
  if (!updated) throw new ApiError(409, 'This request changed ownership before it could be committed. Retry with the same Idempotency-Key.', undefined, 'IDEMPOTENCY_IN_PROGRESS');
  return updated;
};

const fence = async op => Boolean(await Operation.exists({ _id: op._id, owner: op.owner, state: 'committing' }));

const reconcileOne = async id => {
  let op = await claim(id);
  if (!op) return Operation.findById(id).lean();
  if (!await proveCommit(op)) {
    // Recovery never executes an abandoned command. A primary marker is the
    // only proof that a prepared/committing command can be delivered safely.
    if (['prepared', 'committing'].includes(op.state)) {
      // If compensation fails the receipt is left recoverable (lease expires)
      // rather than abandoned with a dangling promotion.
      if (op.model === 'StudyCycle') await require('./studyCycle.service').compensatePromotion(op);
      await settleFailure(op, 'abandoned', 'LEASE_EXPIRED');
      return Operation.findById(id).lean();
    }
    await Operation.updateOne({ _id: id, owner: op.owner }, { $set: { lease: new Date(0) } });
    return op;
  }
  return finish(op);
};

const deletedTarget = async (req, model, id) => {
  const key = keyFrom(req);
  const receipt = await Operation.findOne({ actor: req.user._id, key,
    scope: `${model.toLowerCase()}:delete:${id}`, model, entity: id, action: 'deleted',
    state: { $in: [...CLAIMABLE, 'complete'] } }).select('lead').lean();
  return receipt ? { _id: id, lead: receipt.lead } : null;
};

const flushPrevious = async doc => {
  if (!doc?.lastMutation) return;
  const previous = await Operation.findById(doc.lastMutation).lean();
  if (!previous || previous.state === 'complete') return;
  const recovered = await reconcileOne(previous._id);
  if (recovered?.state !== 'complete') throw new ApiError(409, 'Previous changes are committed; downstream propagation is pending. Retry shortly.', undefined, 'IDEMPOTENCY_PREVIOUS_PENDING');
};

// prepare runs only for a new command and returns a validated Mongoose document
// plus safe effect metadata. Callers recheck authorization BEFORE entering here.
const run = async ({ actor, scope, key, payload, model, lead, entity, action, prepare }) => {
  const fingerprint = hash(payload);
  let op = await Operation.findOne({ actor, scope, key }).lean();
  let created = false;
  let candidate;
  if (op && op.hash !== fingerprint) throw new ApiError(409, 'Idempotency-Key was already used with a different payload', undefined, 'IDEMPOTENCY_KEY_REUSED');
  if (!op) {
    candidate = await prepare(entity || new mongoose.Types.ObjectId());
    await candidate.doc.validate();
    const values = { actor, scope, key, hash: fingerprint, model, lead, entity: candidate.doc._id, action,
      version: candidate.doc.isNew ? undefined : candidate.doc.__v || 0, effects: candidate.effects || {},
      ...(candidate.command ? { command: candidate.command } : {}) };
    try { op = (await Operation.create(values)).toObject(); created = true; }
    catch (error) {
      if (error.code !== 11000) throw error;
      op = await Operation.findOne({ actor, scope, key }).lean();
      if (op.hash !== fingerprint) throw new ApiError(409, 'Idempotency-Key was already used with a different payload', undefined, 'IDEMPOTENCY_KEY_REUSED');
      candidate = null;
    }
  }
  if (op.state === 'complete') {
    if (op.action !== 'deleted' && !await mongoose.model(model).exists({ _id: op.entity })) {
      throw new ApiError(410, 'This request already committed, but its record is no longer available. Reload before taking another action.', undefined, 'IDEMPOTENCY_COMMITTED_MISSING');
    }
    return { id: op.entity, propagation: publicState(op), replayed: true };
  }
  op = await claim(op._id);
  if (!op) throw new ApiError(409, 'This request is in progress. Retry with the same Idempotency-Key.', undefined, 'IDEMPOTENCY_IN_PROGRESS');
  try {
    let committed = await proveCommit(op);
    if (!committed && op.state === 'committing') {
      // The previous writer may have died mid-commit. Never replay its frozen
      // command: re-preparation is safe only before a commit has started.
      // Undo any ahead-of-write side effect first, while the lease is held.
      if (op.model === 'StudyCycle') await require('./studyCycle.service').compensatePromotion(op);
      await settleFailure(op, 'abandoned', 'COMMIT_INTERRUPTED');
      throw new ApiError(409, 'This request was interrupted before it committed. Start a new request.', undefined, 'IDEMPOTENCY_ABANDONED');
    }
    if (!committed) {
      // A retry after a failed attempt rebuilds its command from the current
      // entity snapshot. The original frozen command is never replayed.
      candidate = await prepare(op.entity);
      await candidate.doc.validate();
      if (model !== 'Interaction' && !candidate.doc.isNew) {
        if ((candidate.doc.__v || 0) !== op.version) throw new ApiError(409, 'This record changed. Start a new request after reloading.');
        const stored = await mongoose.model(model).findById(op.entity).select('+lastMutation').lean();
        await flushPrevious(stored);
      }
      op = await enterCommitting(op, candidate);
      if (model === 'Interaction') {
        await atomic(async () => {
          if (!await fence(op)) throw new ApiError(409, 'This request lease changed before it could be committed.', undefined, 'IDEMPOTENCY_IN_PROGRESS');
          await require('./interaction.service').commitOperation(op);
          op.committedAt = op.createdAt;
          const written = await Operation.updateOne({ _id: op._id, owner: op.owner, state: 'committing' },
            { $set: { state: 'committed', committedAt: op.committedAt } });
          if (!written.matchedCount) throw new Error('Receipt lease changed after commit');
        });
        op.state = 'committed';
      } else {
        await atomic(async () => {
          if (!await fence(op)) throw new ApiError(409, 'This request lease changed before it could be committed.', undefined, 'IDEMPOTENCY_IN_PROGRESS');
          const doc = candidate.doc;
          doc.lastMutation = op._id;
          // Optional precondition that must succeed immediately before the
          // primary write (inside the transaction where one is available).
          if (candidate.beforeCommit) await candidate.beforeCommit();
          if (doc.isNew) await doc.save();
          else {
            // Version fencing covers concurrent status changes and audit snapshots.
            const values = doc.toObject();
            delete values._id; delete values.__v; delete values.createdAt;
            const update = { $set: values, $inc: { __v: 1 } };
            if (model === 'Application' && !doc.activeKey) update.$unset = { activeKey: 1 };
            if (model === 'StudyCycle' && !doc.openKey) update.$unset = { openKey: 1 };
            const written = await mongoose.model(model).updateOne({
              _id: doc._id, ...(doc.__v ? { __v: doc.__v } : { $or: [{ __v: 0 }, { __v: { $exists: false } }] }),
            }, update, { runValidators: true });
            if (!written.matchedCount) throw new ApiError(409, 'This record changed. Reload before retrying.');
          }
          const primary = await mongoose.model(model).findById(op.entity).select('updatedAt').lean();
          op.committedAt = primary.updatedAt;
          const written = await Operation.updateOne({ _id: op._id, owner: op.owner, state: 'committing' },
            { $set: { state: 'committed', committedAt: op.committedAt } });
          if (!written.matchedCount) throw new Error('Receipt lease changed after commit');
        });
        op.state = 'committed';
      }
    }
  } catch (error) {
    // Includes a lost database acknowledgement after an atomic entity write.
    const proof = { ...op, state: 'prepared' };
    const committed = await proveCommit(proof).catch(() => false);
    if (!committed) {
      const code = error.code || (error.statusCode === 409 ? 'LEAD_CONFLICT' : 'PRIMARY_WRITE_FAILED');
      // No primary marker exists, so any side effect made ahead of the write
      // (e.g. an ownership promotion on standalone MongoDB) must be undone
      // while this request still holds the receipt lease. If the undo itself
      // fails, leave the receipt recoverable (do NOT settle it as failed): its
      // lease expires and the recovery worker retries the compensation.
      if (op.model === 'StudyCycle') {
        try { await require('./studyCycle.service').compensatePromotion(op); }
        catch { throw error; }
      }
      await settleFailure(op, 'failed', code).catch(() => false);
      throw error;
    }
    // A committed primary whose journal acknowledgement was lost must remain
    // claimable by the same key or the recovery worker.
    await bestEffort(() => Operation.updateOne({ _id: op._id, owner: op.owner }, { $set: { lease: new Date(0) } }));
    op.committedAt = proof.committedAt;
    op.state = 'committed';
  }
  await finish(op);
  return { id: op.entity, propagation: publicState(op), replayed: !created };
};

let running = false;
const reconcile = async (limit = 25) => {
  if (running) return 0;
  running = true;
  try {
    const ops = await Operation.find({ state: { $in: RECOVERABLE }, lease: { $lte: new Date() } })
      // Rotate by last attempt, so abandoned commands and permanent sink errors
      // cannot monopolize every batch simply because they were created first.
      .sort({ updatedAt: 1 }).limit(Math.min(100, limit)).select('_id').lean();
    for (const op of ops) {
      try { await reconcileOne(op._id); }
      catch { console.error(`Workflow recovery deferred for receipt ${op._id}; durable data retained`); }
    }
    return ops.length;
  } finally { running = false; }
};
const startWorker = () => {
  const timer = setInterval(() => reconcile().catch(() => console.error('Workflow reconciliation deferred; durable receipts retained')), 15000);
  timer.unref();
  return () => clearInterval(timer);
};

module.exports = { run, keyFrom, reconcile, reconcileOne, startWorker, atomic, flushPrevious, hash, deletedTarget };
