const service = require('../services/studyCycle.service');
const asyncHandler = require('../utils/asyncHandler');
const { success } = require('../utils/ApiResponse');

const pendingNote = propagation => propagation?.status === 'pending';

const listCycles = asyncHandler(async (req, res) =>
  success(res, await service.list({ leadId: req.params.id, req }), 'Study cycles fetched'));

const getCycle = asyncHandler(async (req, res) =>
  success(res, await service.getById({ leadId: req.params.id, cycleId: req.params.cycleId, req }), 'Study cycle fetched'));

const createCycle = asyncHandler(async (req, res) => {
  const { cycle, lead, propagation } = await service.create({ leadId: req.params.id, body: req.body ?? {}, req });
  return success(res, { cycle, lead, propagation }, pendingNote(propagation) ? 'Study cycle saved; downstream propagation pending' : 'Study cycle created', pendingNote(propagation) ? 202 : 201);
});

const mutateCycle = action => asyncHandler(async (req, res) => {
  const { cycle, lead, propagation } = await service.mutate({
    leadId: req.params.id, cycleId: req.params.cycleId, action, payload: req.body ?? {}, req });
  return success(res, { cycle, lead, propagation }, pendingNote(propagation) ? 'Study cycle saved; downstream propagation pending' : 'Study cycle updated', pendingNote(propagation) ? 202 : 200);
});

module.exports = { listCycles, getCycle, createCycle, mutateCycle };
