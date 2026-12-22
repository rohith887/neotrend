const Lead = require('../models/Lead');
const User = require('../models/User');
const Activity = require('../models/Activity');
const ApiError = require('../utils/ApiError');
const access = require('./counselorAccess.service');

const handoff = async (leadId, counselorId, req) => {
  const role = access.roleCode(req);
  if (!['agent', 'supervisor'].includes(role)) throw new ApiError(403, 'Only the owning Agent or a Supervisor can hand off a student');
  access.validId(counselorId);
  const [lead] = await access.snapshot({ _id: access.validId(leadId) });
  if (!lead) throw new ApiError(404, 'Student not found');
  if (role === 'agent' && String(lead.assignedTo) !== String(req.user._id)) throw new ApiError(403, 'You do not own this lead');
  if (access.closed(lead)) throw new ApiError(409, 'Closed, rejected, dropped or paused students cannot be handed off');
  const outcome = lead._latestInteraction?.dispositionName || lead._disposition?.name;
  const positive = outcome === 'Interested' || ['P1', 'P2', 'P3'].includes(lead._disposition?.priority) ||
    ['INTERESTED', 'PREFERENCES', 'UNIVERSITY_SHORTLIST', 'APPLICATION', 'SUBMITTED', 'OFFER_RECEIVED', 'VISA'].includes(lead.lifecycleStage);
  if (!positive || ['RNR', 'Switched Off / Not Reachable', 'Not Interested'].includes(outcome)) {
    throw new ApiError(409, 'Qualify the student before handing them off to a counselor');
  }
  const counselor = await User.findById(counselorId).populate('role', 'code isActive').lean();
  if (!counselor || counselor.status !== 'active' || counselor.role?.code !== 'counselor' || !counselor.role.isActive) {
    throw new ApiError(422, 'Select an active counselor');
  }
  // Re-assigning the same counselor is a no-op only for an existing explicit assignment.
  // A queue lease (expiry set) falls through so a Supervisor can convert it to a durable one.
  if (lead.counselorAssigned && String(lead.counselorAssigned) === String(counselorId) && !lead.counselorClaimExpiresAt) return lead;
  if (lead.counselorAssigned && role !== 'supervisor') throw new ApiError(409, 'A counselor is already assigned; only a Supervisor can change the handoff');
  if (lead.counselorClaimExpiresAt && access.owns(lead, lead.counselorAssigned)) throw new ApiError(409, 'Release the active queue claim before assigning a different counselor');
  const now = new Date();
  const result = await Lead.findOneAndUpdate({
    _id: lead._id, assignedTo: lead.assignedTo || null, counselorAssigned: lead.counselorAssigned || null,
    status: lead.status, currentDisposition: lead.currentDisposition || null, lifecycleStage: lead.lifecycleStage || null,
    dropStatus: lead.dropStatus || null,
  }, { $set: { counselorAssigned: counselor._id, counselorAssignedAt: now, counselorClaimExpiresAt: null } }, { new: true, runValidators: true });
  if (!result) throw new ApiError(409, 'The student changed during handoff; reload and retry');
  // Handoff preserves the Agent owner, raw status, lifecycle and all previous history.
  Activity.create({ user: req.user._id, lead: lead._id, type: 'LEAD_ASSIGNED', metadata: new Map([
    ['assignment', 'counselor-handoff'], ['counselorId', String(counselor._id)], ['agentId', String(lead.assignedTo || '')],
  ]) }).catch(() => {});
  return result;
};
module.exports = { handoff };
