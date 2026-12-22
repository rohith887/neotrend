const Lead = require('../models/Lead');
const Activity = require('../models/Activity');
const Call = require('../models/Call');
const access = require('./counselorAccess.service');
const ApiError = require('../utils/ApiError');

const CLAIM_MS = 30 * 60 * 1000;
const ordered = rows => rows.sort((a, b) => access.eligibleAt(a) - access.eligibleAt(b) || String(a._id).localeCompare(String(b._id)));
const event = (userId, lead, type, claimAt = lead.counselorAssignedAt) => Activity.create({ user: userId, lead: lead._id, type,
  metadata: { assignment: 'counselor-queue', claimAt, agentId: String(lead.assignedTo) } }).catch(() => {});

const fetchStudent = async (userId, { leadId } = {}) => {
  const call = await Call.exists({ agent: userId, status: { $in: [...Call.CALL_LIVE] }, startedAt: { $gt: new Date(Date.now() - 2 * 60 * 60 * 1000) } });
  if (call) throw new ApiError(409, 'End your active call before fetching another student');
  if (leadId) return resumeStudent(userId, leadId);
  // Reads may race; the sorted MongoDB update is the reservation. Qualification
  // timestamps for legacy rows are initialized lazily by this explicit POST.
  for (let attempt = 0; attempt < 100; attempt++) {
    const rows = (await access.snapshot({ $or: [{ assignedTo: { $ne: null } }, { counselorAssigned: access.validId(userId) }] })).filter(access.eligible);
    const legacy = rows.filter(row => !row.counselorEligibleAt);
    if (legacy.length) {
      // Initialize only queue metadata for already eligible records. Guard the
      // source fields so a concurrently closed record is never initialized from
      // stale eligibility. Agent ownership, stages and history are untouched.
      await Lead.bulkWrite(legacy.map(row => ({ updateOne: { filter: { _id: row._id, counselorEligibleAt: null,
        updatedAt: row.updatedAt, status: row.status, lifecycleStage: row.lifecycleStage,
        currentDisposition: row.currentDisposition || null, dropStatus: row.dropStatus || null },
        update: { $set: { counselorEligibleAt: access.eligibleAt(row) } }, timestamps: false } })), { ordered: false });
      continue;
    }
    const fetchable = await require('./counselor.ops.service').fetchRows(userId, rows);
    const held = ordered(fetchable.filter(row => access.owns(row, userId)))[0];
    if (held) {
      if (held.counselorClaimExpiresAt) await renewClaim(userId, held._id, held.counselorAssignedAt);
      return Lead.findById(held._id).lean();
    }
    const now = new Date();
    // Timestamped records use one sorted atomic MongoDB operation. Keep all
    // qualified IDs in this filter, including others' claims: an older student
    // released during selection is still considered by the atomic update.
    const candidates = fetchable.filter(row => !row._liveCall);
    if (candidates.length) {
      const claimed = await Lead.findOneAndUpdate({ $and: [
        { $or: candidates.map(row => ({ _id: row._id, status: row.status, lifecycleStage: row.lifecycleStage,
          currentDisposition: row.currentDisposition || null, assignedTo: row.assignedTo || null,
          dropStatus: row.dropStatus || null, applicationStatus: row.applicationStatus || null,
          counselingStatus: row._storedCounselingStatus ?? null })) },
        { $or: [{ counselorAssigned: null }, { counselorClaimExpiresAt: { $lte: now } }] },
      ] }, { $set: { counselorAssigned: userId, counselorAssignedAt: now, counselorClaimExpiresAt: new Date(now.getTime() + CLAIM_MS) } },
      { sort: { counselorEligibleAt: 1, _id: 1 }, new: true, runValidators: true }).lean();
      if (claimed) { event(userId, claimed, 'COUNSELOR_CLAIMED'); return claimed; }
      // All available claims may have been taken, or an eligibility guard may
      // have changed. Re-read before declaring an empty queue.
      if (!candidates.some(access.available)) return null;
      continue;
    }
    return null;
  }
  throw new ApiError(409, 'The queue is busy; retry Fetch Student');
};

// Continuing an existing case is an explicit action from My Students/stage
// pages. Fresh intake cannot be selected by ID to jump the FIFO queue.
const resumeStudent = async (userId, leadId) => {
  const lead = await access.assertStudent(userId, leadId, { active: false });
  if (!access.eligible(lead)) throw new ApiError(409, 'This student cannot enter an active workflow');
  if (access.owns(lead, userId)) {
    if (lead.counselorClaimExpiresAt) await renewClaim(userId, lead._id, lead.counselorAssignedAt);
    return Lead.findById(lead._id).lean();
  }
  if (!require('./counselorFetchRules').handled(lead)) throw new ApiError(409, 'Use Fetch Student for new students in FIFO order');
  if (!access.available(lead)) throw new ApiError(409, 'This student is already being worked on');
  const now = new Date();
  const claimed = await Lead.findOneAndUpdate({ _id: lead._id, updatedAt: lead.updatedAt,
    counselorAssigned: lead.counselorAssigned || null, counselorAssignedAt: lead.counselorAssignedAt || null,
    counselorClaimExpiresAt: lead.counselorClaimExpiresAt || null,
    status: lead.status, lifecycleStage: lead.lifecycleStage, dropStatus: lead.dropStatus || null,
  }, { $set: { counselorAssigned: userId, counselorAssignedAt: now, counselorClaimExpiresAt: new Date(now.getTime() + CLAIM_MS),
    counselorEligibleAt: access.eligibleAt(lead) } }, { new: true, runValidators: true }).lean();
  if (!claimed) throw new ApiError(409, 'This student changed or was claimed; reload and retry');
  event(userId, claimed, 'COUNSELOR_RESUMED');
  return claimed;
};

const claimFilter = (userId, leadId, claimAt) => {
  const date = new Date(claimAt);
  if (!claimAt || !Number.isFinite(date.getTime())) throw new ApiError(422, 'Supply the current counselorAssignedAt claim timestamp');
  return { _id: access.validId(leadId), counselorAssigned: access.validId(userId), counselorAssignedAt: date,
    counselorClaimExpiresAt: { $ne: null } };
};
const renewClaim = async (userId, leadId, claimAt) => {
  const lead = await access.assertStudent(userId, leadId);
  if (!lead.counselorClaimExpiresAt) return lead; // Existing explicit assignments are not leases.
  const renewed = await Lead.findOneAndUpdate({ ...claimFilter(userId, leadId, claimAt), counselorClaimExpiresAt: lead.counselorClaimExpiresAt },
    { $set: { counselorClaimExpiresAt: new Date(Date.now() + CLAIM_MS) } }, { new: true, timestamps: false }).lean();
  if (!renewed) throw new ApiError(409, 'Your claim changed; Fetch Student again');
  return renewed;
};
const releaseClaim = async (userId, leadId, claimAt) => {
  const filter = claimFilter(userId, leadId, claimAt);
  const live = await Call.exists({ lead: filter._id, status: { $in: [...Call.CALL_LIVE] }, startedAt: { $gt: new Date(Date.now() - 2 * 60 * 60 * 1000) } });
  if (live) throw new ApiError(409, 'End the active call before releasing this student');
  const released = await Lead.findOneAndUpdate(filter, { $set: { counselorAssigned: null, counselorAssignedAt: null,
    counselorClaimExpiresAt: null } }, { new: true }).lean();
  if (!released) throw new ApiError(409, 'Your claim changed or this is an explicit assignment');
  event(userId, released, 'COUNSELOR_RELEASED', claimAt);
  return released;
};

module.exports = { fetchStudent, renewClaim, releaseClaim, CLAIM_MS, ordered };
