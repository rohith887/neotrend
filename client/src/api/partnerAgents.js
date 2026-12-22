import client from './client.js';

/**
 * Manage Agents API: external recruitment/partner agents (not the internal call-centre AGENT role).
 * Backend: /api/partner-agents (supervisor only). Partner agents have no login: nothing here
 * authenticates a partner, and commission is stored as reference information only.
 *
 * List response: { agents: [...], total, page, pages, limit }
 * Detail/mutation response: the full agent (commissionRules, universities, consultancies, documents, agreements, history).
 */
const unwrap = ({ data }) => data.data;

export const fetchPartnerAgents = (params = {}, config = {}) => client.get('/partner-agents', { ...config, params }).then(unwrap);
export const fetchPartnerAgent = (id) => client.get(`/partner-agents/${id}`).then(unwrap);
export const createPartnerAgent = (payload) => client.post('/partner-agents', payload).then(unwrap);
export const updatePartnerAgent = (id, payload) => client.patch(`/partner-agents/${id}`, payload).then(unwrap);
export const setPartnerAgentStatus = (id, status) => client.patch(`/partner-agents/${id}/status`, { status }).then(unwrap);
export const updatePartnerAgentLoginRecord = (id, payload) => client.patch(`/partner-agents/${id}/login-record`, payload).then(unwrap);
export const savePartnerAgentCommission = (id, payload) => client.put(`/partner-agents/${id}/commission`, payload).then(unwrap);

export const addPartnerAgentUniversity = (id, payload) => client.post(`/partner-agents/${id}/universities`, payload).then(unwrap);
export const updatePartnerAgentUniversity = (id, linkId, payload) => client.patch(`/partner-agents/${id}/universities/${linkId}`, payload).then(unwrap);
export const removePartnerAgentUniversity = (id, linkId) => client.delete(`/partner-agents/${id}/universities/${linkId}`).then(unwrap);

// Consultancies (IDP, PTE and any added later)
export const fetchPartnerConsultancies = () => client.get('/partner-agents/consultancies').then(unwrap);
export const createPartnerConsultancy = (payload) => client.post('/partner-agents/consultancies', payload).then(unwrap);
export const updatePartnerConsultancy = (consultancyId, payload) => client.patch(`/partner-agents/consultancies/${consultancyId}`, payload).then(unwrap);
export const addPartnerAgentConsultancy = (id, payload) => client.post(`/partner-agents/${id}/consultancies`, payload).then(unwrap);
export const updatePartnerAgentConsultancy = (id, linkId, payload) => client.patch(`/partner-agents/${id}/consultancies/${linkId}`, payload).then(unwrap);
export const removePartnerAgentConsultancy = (id, linkId) => client.delete(`/partner-agents/${id}/consultancies/${linkId}`).then(unwrap);

// Documents: metadata plus an optional private file (multipart), or an external link only.
const documentForm = (payload, file) => {
  const form = new FormData();
  Object.entries(payload).forEach(([key, value]) => { if (value !== undefined && value !== null && !['_id', 'file', 'hasFile', 'isExpired', 'addedAt'].includes(key)) form.append(key, String(value)); });
  if (file) form.append('file', file);
  return form;
};
export const addPartnerAgentDocument = (id, payload, file) => client.post(`/partner-agents/${id}/documents`, documentForm(payload, file), { headers: { 'Content-Type': undefined } }).then(unwrap);
export const updatePartnerAgentDocument = (id, documentId, payload, file) => client.patch(`/partner-agents/${id}/documents/${documentId}`, documentForm(payload, file), { headers: { 'Content-Type': undefined } }).then(unwrap);
export const removePartnerAgentDocument = (id, documentId) => client.delete(`/partner-agents/${id}/documents/${documentId}`).then(unwrap);
// Files are only ever fetched through this authenticated call and handed to the browser as a blob; there is no public URL.
export const fetchPartnerAgentDocumentFile = (id, documentId, { inline = false } = {}) =>
  client.get(`/partner-agents/${id}/documents/${documentId}/file`, { params: inline ? { inline: 1 } : undefined, responseType: 'blob' }).then(({ data }) => data);

export const addPartnerAgentAgreement = (id, payload) => client.post(`/partner-agents/${id}/agreements`, payload).then(unwrap);
export const updatePartnerAgentAgreement = (id, agreementId, payload) => client.patch(`/partner-agents/${id}/agreements/${agreementId}`, payload).then(unwrap);
export const removePartnerAgentAgreement = (id, agreementId) => client.delete(`/partner-agents/${id}/agreements/${agreementId}`).then(unwrap);

// Bulk import: preview stages and validates (writes no agents), start confirms and runs in the background, then poll.
export const downloadPartnerAgentTemplate = () => client.get('/partner-agents/import/template', { responseType: 'blob' }).then(({ data }) => data);
export const previewPartnerAgentImport = (file) => {
  const form = new FormData(); form.append('file', file);
  return client.post('/partner-agents/import/preview', form, { headers: { 'Content-Type': undefined } }).then(unwrap);
};
export const fetchPartnerAgentImportRows = (importId, params = {}) => client.get(`/partner-agents/import/${importId}/rows`, { params }).then(unwrap);
export const startPartnerAgentImport = (importId, { skipInvalid = false } = {}) => client.post(`/partner-agents/import/${importId}/start`, { skipInvalid }).then(unwrap);
export const fetchPartnerAgentImport = (importId) => client.get(`/partner-agents/import/${importId}`).then(unwrap);
export const fetchPartnerAgentImportHistory = (params = {}) => client.get('/partner-agents/import', { params }).then(unwrap);
