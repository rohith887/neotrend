import client, { writeWithReceipt } from './client.js';

// Study cycles are feature-flagged on the server: a 404 with code
// FEATURE_DISABLED means the feature is off, not that something is broken.
export const fetchStudyCycles = (leadId) =>
  client.get(`/leads/${leadId}/study-cycles`).then(({ data }) => data.data ?? {});

export const createStudyCycle = (leadId, body, key) =>
  writeWithReceipt('post', `/leads/${leadId}/study-cycles`, body, key).then(({ data }) => data.data ?? {});

export const studyCycleAction = (leadId, cycleId, action, body = {}, key) =>
  writeWithReceipt('post', `/leads/${leadId}/study-cycles/${cycleId}/${action}`, body, key).then(({ data }) => data.data ?? {});

// PATCH accepts `label` and/or `target { term, year }`; the target can only change
// while the cycle is Open/OnHold and has no applications (the server enforces it).
export const updateStudyCycle = (leadId, cycleId, body, key) =>
  writeWithReceipt('patch', `/leads/${leadId}/study-cycles/${cycleId}`, body, key).then(({ data }) => data.data ?? {});
