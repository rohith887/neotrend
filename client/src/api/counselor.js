import client from './client.js';

export const claimNextStudent = async (options = {}) => (await client.post('/counselor/fetch-student', options)).data.data;
export const renewStudentClaim = async student => (await client.post(`/counselor/claims/${student._id || student.id}/renew`,
  { counselorAssignedAt: student.counselorAssignedAt })).data.data;
export const releaseStudentClaim = async student => (await client.post(`/counselor/claims/${student._id || student.id}/release`,
  { counselorAssignedAt: student.counselorAssignedAt })).data.data;

export const fetchMyStudents = async (params = {}) => {
  const { data } = await client.get('/counselor/my-students', { params });
  return data.data;
};

export const fetchCounselorDashboard = async (params = {}) => {
  const { data } = await client.get('/counselor/dashboard', { params });
  return data.data;
};

export const fetchRegistrationDetail = async (leadId) => {
  const { data } = await client.get(`/counselor/registration/${leadId}`);
  return data.data;
};

export const updateRegistration = async (leadId, payload) => {
  const { data } = await client.patch(`/counselor/registration/${leadId}`, payload);
  return data.data;
};

export const completeCounseling = async (leadId) => {
  const { data } = await client.post(`/counselor/counseling/${leadId}/complete`);
  return data.data;
};

export const fetchRegistrationQueue = async (params = {}) => {
  const { data } = await client.get('/counselor/registration/queue', { params });
  return data.data;
};

// Read-only: one row per student with a payment category, plus server-side
// counts and Total Collected. Payment writes stay on /payments.
export const fetchPaymentQueue = async (params = {}) => {
  const { data } = await client.get('/counselor/payment-queue', { params });
  return data.data;
};
