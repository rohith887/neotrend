import client, { writeWithReceipt } from './client.js';

export const fetchPayments = (params = {}) =>
  client.get('/payments', { params }).then(({ data }) => data.data ?? {});

export const fetchPaymentSummary = () =>
  client.get('/payments/summary').then(({ data }) => data.data ?? {});

export const fetchPayment = (id) =>
  client.get(`/payments/${id}`).then(({ data }) => data.data?.payment ? { ...data.data.payment, propagation: data.data.propagation } : null);

export const createPayment = (payload, key) =>
  writeWithReceipt('post', '/payments', payload, key).then(({ data }) => data.data?.payment ? { ...data.data.payment, propagation: data.data.propagation } : null);

export const updatePayment = (id, payload, key) =>
  writeWithReceipt('patch', `/payments/${id}`, payload, key).then(({ data }) => data.data?.payment ? { ...data.data.payment, propagation: data.data.propagation } : null);

export const deletePayment = (id) =>
  writeWithReceipt('delete', `/payments/${id}`).then(({ data }) => data.data);
