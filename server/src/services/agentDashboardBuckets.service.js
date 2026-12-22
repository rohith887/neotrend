const mongoose = require('mongoose');
const Lead = require('../models/Lead');
const { listReadyToCall } = require('./activity.service');
const { getWorkQueue } = require('./workqueue.service');
const { getAgentRnrSets } = require('./rnr.service');
const { isActive, isQualified, isRegistrationReady, isHot } = require('../utils/agentLeadBucketRules');

const BUCKET_KEYS = new Set(['totalAssignedLeads', 'readyToCall', 'pendingCallbacks', 'rnrLeads',
  'notReachableLeads', 'p1Leads', 'qualifiedLeads', 'readyForRegistration', 'droppedLeads']);

const readAssignedSnapshot = async agentId => Lead.aggregate([
  { $match: { assignedTo: new mongoose.Types.ObjectId(String(agentId)) } },
  { $lookup: { from: 'dispositions', localField: 'currentDisposition', foreignField: '_id', as: '_disp' } },
  { $lookup: { from: 'interactions', let: { leadId: '$_id' }, pipeline: [
    { $match: { $expr: { $eq: ['$lead', '$$leadId'] } } },
    { $sort: { calledAt: -1, createdAt: -1, _id: -1 } }, { $limit: 1 },
    { $project: { dispositionName: 1, dispositionCode: 1, qualificationDecision: 1 } },
  ], as: '_latest' } },
  { $addFields: { _disposition: { $arrayElemAt: ['$_disp', 0] }, _latestInteraction: { $arrayElemAt: ['$_latest', 0] } } },
]);

// Historical RNR escalation, callbacks, and Not Reachable retain their existing
// resolvers. Counts and drawers consume the same IDs rather than rebuilding rules.
const getDashboardBuckets = async agentId => {
  const [leads, ready, callbacks, rnr] = await Promise.all([
    readAssignedSnapshot(agentId), listReadyToCall(agentId, Infinity), getWorkQueue(agentId), getAgentRnrSets(agentId),
  ]);
  const ids = predicate => leads.filter(predicate).map(lead => lead._id);
  return {
    totalAssignedLeads: ids(isActive), readyToCall: ready.map(lead => lead._id),
    qualifiedLeads: ids(isQualified), readyForRegistration: ids(isRegistrationReady),
    p1Leads: ids(isHot), droppedLeads: ids(lead => lead.dropStatus === 'dropped'),
    pendingCallbacks: [...callbacks.callbacksOverdue, ...callbacks.callbacksToday,
      ...callbacks.callbacksTomorrow, ...callbacks.callbacksLater].map(lead => lead.id),
    rnrLeads: rnr.escalated, notReachableLeads: rnr.notReachable,
  };
};

module.exports = { BUCKET_KEYS, readAssignedSnapshot, getDashboardBuckets };
