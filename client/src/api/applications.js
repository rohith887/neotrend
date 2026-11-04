import client, { writeWithReceipt } from './client.js';

export const fetchApplications = (leadId, params = {}) =>
  client.get(`/leads/${leadId}/applications`, { params }).then(({ data }) => data.data ?? {});

// `details` carries the study-cycle identity ({ cycleId, programme, campus, intake,
// intakeOverride }) when study cycles are enabled; legacy callers omit it.
export const createApplication = (leadId, shortlistId, key, details = {}) =>
  writeWithReceipt('post', `/leads/${leadId}/applications`, { shortlistId, ...details }, key)
    .then(({ data }) => data.data ?? {});

export const deferApplication = (applicationId, payload, key) =>
  writeWithReceipt('post', `/applications/${applicationId}/defer`, payload, key).then(({ data }) => data.data ?? {});

export const recordApplicationIdentity = (applicationId, payload, key) =>
  writeWithReceipt('patch', `/applications/${applicationId}/identity`, payload, key).then(({ data }) => data.data ?? {});

export const fetchApplication = (applicationId) =>
  client.get(`/applications/${applicationId}`).then(({ data }) => data.data?.application ?? null);

export const updateApplicationStatus = (applicationId, payload, key) =>
  writeWithReceipt('patch', `/applications/${applicationId}`, payload, key).then(({ data }) => data.data ?? {});

export const submitApplication = (applicationId, key) =>
  writeWithReceipt('post', `/applications/${applicationId}/submit`, {}, key).then(({ data }) => data.data ?? {});

export const withdrawApplication = (applicationId, reason = '', key) =>
  writeWithReceipt('post', `/applications/${applicationId}/withdraw`, { reason }, key)
    .then(({ data }) => data.data ?? {});

export const fetchApplicationTimeline = (applicationId) =>
  client.get(`/applications/${applicationId}/timeline`).then(({ data }) => data.data ?? {});

// Supervisor operational overview (read-only; server enforces role).
export const fetchApplicationsOverview = (params = {}) =>
  client.get('/applications', { params }).then(({ data }) => data.data ?? {});
