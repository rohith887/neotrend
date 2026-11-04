import client, { writeWithReceipt } from './client.js';

export const fetchLeadDocuments = async (leadId) => {
  const { data } = await client.get(`/documents/lead/${leadId}`);
  return data.data.documents;
};

export const fetchDocumentSummary = async (leadId) => {
  const { data } = await client.get(`/documents/lead/${leadId}/summary`);
  return data.data;
};

export const createDocument = async (payload, key) => {
  const { data } = await writeWithReceipt('post', '/documents', payload, key);
  return { ...data.data.document, propagation: data.data.propagation };
};

export const updateDocument = async (docId, payload, key) => {
  const { data } = await writeWithReceipt('patch', `/documents/${docId}`, payload, key);
  return { ...data.data.document, propagation: data.data.propagation };
};

export const deleteDocument = async (docId) => {
  const { data } = await writeWithReceipt('delete', `/documents/${docId}`);
  if (data.data?.propagation?.status === 'pending') throw new Error('Deletion accepted; audit and removal pending. Refresh shortly.');
};

export const bulkCreateDocuments = async (leadId, documents, key) => {
  const { data } = await writeWithReceipt('post', '/documents/bulk', { leadId, documents }, key);
  return data.data;
};

export const fetchDocumentQueue = async (params = {}) => {
  const { data } = await client.get('/documents/counselor/queue', { params });
  return data.data;
};
