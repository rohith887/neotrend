const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Assignment = require('../models/AssessmentAssignment');
const Lead = require('../models/Lead');
const User = require('../models/User');
const Role = require('../models/Role');
const Notification = require('../models/Notification');
const config = require('../config');
const ApiError = require('../utils/ApiError');
const { definition, normalizeAnswers, calculate } = require('./assessmentDefinition.service');
const ai = require('./assessmentAi.service');
const counselorAccess = require('./counselorAccess.service');

const hash = token => crypto.createHash('sha256').update(token).digest('hex');
const id = value => {
  if (!mongoose.isValidObjectId(value)) throw new ApiError(422, 'Invalid assessment or student ID');
  return value;
};
const terminal = ['submitted', 'reviewed', 'revoked'];

// Assessment creation uses existing profile access, not a call/edit claim.
const canAccessLead = (lead, req) => req.role.code === 'counselor' && !counselorAccess.closed(lead) && (
  counselorAccess.owns(lead, req.user._id) || counselorAccess.available(lead) ||
  counselorAccess.assignedCounselor(lead) === String(req.user._id));
const counselorLead = async (leadId, req, opts) => {
  if (req.role.code !== 'counselor') throw new ApiError(403, 'Counselor access required');
  return require('./counselorAccess.service').assertStudent(req.user._id, id(leadId), opts);
};
const counselorAssignment = async (assignmentId, req, opts) => {
  const assignment = await Assignment.findById(id(assignmentId));
  if (!assignment) throw new ApiError(404, 'Assessment not found');
  await counselorLead(String(assignment.lead), req, opts);
  return assignment;
};
const assessmentLead = async (leadId, req) => {
  let lead;
  try { lead = await counselorLead(leadId, req, { active: false }); }
  catch (err) {
    if (err.statusCode === 403) throw new ApiError(403, 'You do not have permission to assign an assessment to this student.');
    throw err;
  }
  if (!canAccessLead(lead, req)) throw new ApiError(409, 'Assessments cannot be assigned to a closed or paused student.');
  return lead;
};
const metadata = a => ({
  _id: a._id, lead: a.lead, assessmentVersion: a.assessmentVersion, status: a.status,
  expiresAt: a.expiresAt, currentStep: a.currentStep, createdAt: a.createdAt,
  submittedAt: a.submittedAt, reviewedAt: a.reviewedAt, aiStatus: a.aiStatus,
  counselorNotes: a.counselorNotes,
});
const studentPayload = a => ({
  _id: a._id, assessmentVersion: a.assessmentVersion, status: a.status,
  expiresAt: a.expiresAt, currentStep: a.currentStep, draftRevision: a.draftRevision,
  answers: a.answers, reviewFlags: a.reviewFlags || [], updatedAt: a.updatedAt, serverTime: new Date(),
});

// The link students receive must point at the real app. APP_URL (or ASSESSMENT_PORTAL_URL to
// override only this link) decides it; a production server never silently emits a localhost link.
const invitationBase = () => {
  const base = process.env.ASSESSMENT_PORTAL_URL || config.appUrl;
  let host;
  try { host = new URL(base).hostname; } catch { throw new ApiError(500, 'APP_URL is not a valid URL, so the assessment link cannot be created'); }
  if (config.nodeEnv === 'production' && ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
    throw new ApiError(500, 'APP_URL is not configured for production, so the assessment link cannot be created');
  }
  return base;
};

const invitation = (token, assignment) => {
  const url = new URL('/student/assessment', invitationBase());
  url.hash = new URLSearchParams({ invite: token }).toString();
  return { assignment: metadata(assignment), invitationUrl: url.toString() };
};

const assign = async (leadId, payload, req) => {
  const lead = await assessmentLead(leadId, req);
  const requestId = req.headers?.['idempotency-key'];
  if (requestId !== undefined && (typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(requestId))) {
    throw new ApiError(422, 'Invalid assessment assignment request key');
  }
  const expiresAt = payload.expiresAt ? new Date(payload.expiresAt) : new Date(Date.now() + 7 * 86400000);
  if (!Number.isFinite(expiresAt.getTime())) throw new ApiError(422, 'Deadline must be in the next 90 days');
  const requestKey = requestId ? hash(JSON.stringify([String(req.user._id), String(lead._id), requestId])) : null;
  const requestHash = hash(JSON.stringify({ expiresAt: payload.expiresAt ? expiresAt.toISOString() : null }));
  // Recover the same private invitation on retry without storing plaintext tokens.
  // Domain separation keeps this HMAC distinct from assessment session JWTs.
  const token = requestKey ? crypto.createHmac('sha256', config.jwt.secret)
    .update('assessment-assignment-invitation:' + requestKey).digest('hex') : crypto.randomBytes(32).toString('hex');
  const replay = existing => {
    if (existing.assignmentRequestHash !== requestHash) throw new ApiError(409, 'This assignment request already used a different deadline. Refresh the assessment list before starting a new assignment.');
    const usable = !terminal.includes(existing.status) && existing.expiresAt > new Date() &&
      !existing.invitationUsedAt && existing.invitationHash === hash(token);
    return { ...(usable ? invitation(token, existing) : { assignment: metadata(existing), invitationUrl: '' }), replayed: true };
  };
  if (requestKey) {
    // Wait for the partial unique index before accepting concurrent keyed writes.
    await Assignment.init();
    const existing = await Assignment.findOne({ assignmentRequestKey: requestKey }).select('+invitationHash +assignmentRequestHash');
    if (existing) return replay(existing);
  }
  if (expiresAt <= new Date() || expiresAt > new Date(Date.now() + 90 * 86400000)) {
    throw new ApiError(422, 'Deadline must be in the next 90 days');
  }
  const email = String(lead.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(422, 'Add a valid email to the CRM student profile before assigning');
  const role = await Role.findOneAndUpdate({ code: 'student' }, { $setOnInsert: {
    name: 'STUDENT', code: 'student', description: 'Assessment invitations only',
    permissions: ['assessment:take-own'], isActive: true,
  } }, { upsert: true, new: true, setDefaultsOnInsert: true });
  if (!role.isActive) throw new ApiError(403, 'The student role is inactive');
  let student = lead.studentUser ? await User.findById(lead.studentUser) : await User.findOne({ email });
  if (student && (String(student.role) !== String(role._id) || student.status !== 'active')) {
    throw new ApiError(409, 'This email or linked account belongs to staff or an inactive account');
  }
  if (!student) {
    student = await User.findOneAndUpdate({ email }, { $setOnInsert: {
      email, firstName: lead.studentName, mobile: lead.mobile, role: role._id, status: 'active',
    } }, { upsert: true, new: true, setDefaultsOnInsert: true });
    if (String(student.role) !== String(role._id) || student.status !== 'active') throw new ApiError(409, 'Account cannot be used for an assessment');
  }
  if (await Lead.exists({ studentUser: student._id, _id: { $ne: lead._id } })) {
    throw new ApiError(409, 'This student account is already linked to another CRM record');
  }
  await Lead.updateOne({ _id: lead._id, studentUser: { $ne: student._id } }, { $set: { studentUser: student._id } });
  const { createBlankAssessment, ASSESSMENT_VERSION } = await definition();
  const answers = createBlankAssessment();
  Object.assign(answers.studentInfo, { fullName: lead.studentName, email, mobile: lead.mobile, city: lead.city || '' });
  const fields = {
    lead: lead._id, student: student._id, counselor: req.user._id,
    assessmentVersion: ASSESSMENT_VERSION, expiresAt, invitationHash: hash(token), answers,
  };
  let assignment;
  if (requestKey) {
    const candidateId = new mongoose.Types.ObjectId();
    try {
      assignment = await Assignment.findOneAndUpdate({ assignmentRequestKey: requestKey }, { $setOnInsert: {
        ...fields, _id: candidateId, assignmentRequestKey: requestKey, assignmentRequestHash: requestHash,
        createdAt: new Date(), updatedAt: new Date(),
      } }, { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true, timestamps: false }).select('+invitationHash +assignmentRequestHash');
    } catch (err) {
      if (err.code !== 11000 || !err.keyPattern?.assignmentRequestKey) throw err;
      assignment = await Assignment.findOne({ assignmentRequestKey: requestKey }).select('+invitationHash +assignmentRequestHash');
      if (!assignment) throw err;
    }
    if (String(assignment._id) !== String(candidateId)) return replay(assignment);
  } else assignment = await Assignment.create(fields);
  return invitation(token, assignment);
};

const redeem = async token => {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new ApiError(422, 'Invalid invitation');
  const candidate = await Assignment.findOne({ invitationHash: hash(token) });
  if (!candidate) throw new ApiError(410, 'Invitation expired, revoked, or already used. Ask your counselor for a new link.');
  const student = await User.findById(candidate.student).populate('role');
  if (!student || student.status !== 'active' || student.role?.code !== 'student' || !student.role.isActive) {
    throw new ApiError(403, 'Student account is unavailable');
  }
  const assignment = await Assignment.findOneAndUpdate({
    _id: candidate._id, invitationHash: hash(token), invitationUsedAt: null,
    expiresAt: { $gt: new Date() }, status: { $in: ['assigned', 'in-progress'] },
  }, { $set: { invitationUsedAt: new Date(), invitationHash: null, status: 'in-progress' } }, { new: true });
  if (!assignment) throw new ApiError(410, 'Invitation expired, revoked, or already used. Ask your counselor for a new link.');
  const tokenValue = jwt.sign({
    id: String(student._id), purpose: 'student-assessment', assignmentId: String(assignment._id),
    sessionVersion: assignment.sessionVersion,
  }, config.jwt.secret, { expiresIn: '7d' });
  return { token: tokenValue, assignment: studentPayload(assignment) };
};

const studentAssignment = async req => {
  const assignment = await Assignment.findById(id(req.assessmentAssignmentId));
  if (!assignment || String(assignment.student) !== String(req.user._id) ||
      assignment.sessionVersion !== req.assessmentSessionVersion || assignment.status === 'revoked') {
    throw new ApiError(403, 'Assessment session is unavailable; ask your counselor for a new link');
  }
  if (!terminal.includes(assignment.status) && assignment.expiresAt <= new Date()) throw new ApiError(410, 'Assessment deadline has passed', [
    { field: 'expiresAt', message: 'Assessment deadline has passed', value: assignment.expiresAt },
  ]);
  return assignment;
};

const saveOrSubmit = async (payload, req, submit) => {
  const assignment = await studentAssignment(req);
  if (['submitted', 'reviewed'].includes(assignment.status) && submit) return { submitted: true };
  if (terminal.includes(assignment.status)) throw new ApiError(409, 'Submitted assessments cannot be edited');
  if (payload.draftRevision !== assignment.draftRevision) throw new ApiError(409, 'This draft changed in another tab. Reload before continuing.');
  const answers = await normalizeAnswers(payload.answers, submit);
  const { ASSESSMENT_QUESTIONS } = await definition();
  if (!Number.isInteger(payload.currentStep) || payload.currentStep < 0 || payload.currentStep >= ASSESSMENT_QUESTIONS.length) {
    throw new ApiError(422, 'Invalid assessment step');
  }
  if (payload.reviewFlags !== undefined && (!Array.isArray(payload.reviewFlags) ||
      payload.reviewFlags.length > ASSESSMENT_QUESTIONS.length ||
      payload.reviewFlags.some(step => !Number.isInteger(step) || step < 0 || step >= ASSESSMENT_QUESTIONS.length))) {
    throw new ApiError(422, 'Invalid review flags');
  }
  const update = { answers, currentStep: payload.currentStep, status: 'in-progress' };
  if (payload.reviewFlags !== undefined) update.reviewFlags = [...new Set(payload.reviewFlags)].sort((a, b) => a - b);
  if (submit) Object.assign(update, {
    status: 'submitted', submittedAt: new Date(), result: await calculate(answers),
    aiStatus: ai.configured() ? 'pending' : 'not-configured',
  });
  // A compare-and-swap prevents late autosaves or simultaneous submits from overwriting a final response.
  const saved = await Assignment.findOneAndUpdate({
    _id: assignment._id, draftRevision: assignment.draftRevision, sessionVersion: req.assessmentSessionVersion,
    status: { $in: ['assigned', 'in-progress'] }, expiresAt: { $gt: new Date() },
  }, { $set: update, $inc: { draftRevision: 1 } }, { new: true });
  if (!saved) throw new ApiError(409, 'Assessment changed or deadline passed. Reload before continuing.');
  if (submit) {
    // Scores are saved first; optional services cannot make a successful submission fail.
    Lead.findById(assignment.lead).select('counselorAssigned').lean().then(currentStudent => {
      if (currentStudent?.counselorAssigned) return Notification.create({ user: currentStudent.counselorAssigned, lead: assignment.lead, type: 'info',
        title: 'Student assessment submitted', body: 'The assessment report is ready in the student profile.',
      });
    }).catch(err => console.error('Assessment notification failed:', err.name));
    if (ai.configured()) {
      // generate claims the job itself. Persisted pending jobs can be retried after a server restart.
      ai.generate(saved._id).catch(err => console.error('Assessment AI failed:', err.statusCode || 502));
    }
    return { submitted: true };
  }
  return studentPayload(saved);
};

const list = async (leadId, req) => {
  await counselorLead(leadId, req, { active: false });
  const assignments = await Assignment.find({ lead: leadId }).select('-answers').sort({ createdAt: -1 }).limit(100);
  return { assignments: assignments.map(metadata), aiConfigured: ai.configured() };
};
const report = async (assignmentId, req) => {
  await counselorAssignment(assignmentId, req, { active: false });
  const assignment = await Assignment.findById(assignmentId).select('+result +aiReport');
  if (!['submitted', 'reviewed'].includes(assignment.status)) throw new ApiError(409, 'Assessment has not been submitted');
  return { assignment: metadata(assignment), answers: assignment.answers, result: assignment.result,
    aiReport: assignment.aiReport, aiError: assignment.aiError,
    methodology: 'Reused frontend scoring rules v1. Interpret as counseling guidance, not admissions eligibility. Destination data is illustrative and requires verification.',
  };
};
const regenerate = async (assignmentId, req) => {
  const assignment = await counselorAssignment(assignmentId, req);
  if (terminal.includes(assignment.status) || assignment.expiresAt <= new Date()) throw new ApiError(409, 'Assign a new assessment for submitted, revoked, or expired assignments');
  const token = crypto.randomBytes(32).toString('hex');
  const saved = await Assignment.findOneAndUpdate({ _id: assignment._id, status: { $in: ['assigned', 'in-progress'] } }, {
    $set: { invitationHash: hash(token), invitationUsedAt: null }, $inc: { sessionVersion: 1 },
  }, { new: true });
  if (!saved) throw new ApiError(409, 'Assessment was submitted while regenerating the link');
  return invitation(token, saved);
};
const revoke = async (assignmentId, req) => {
  const assignment = await counselorAssignment(assignmentId, req);
  const saved = await Assignment.findOneAndUpdate({ _id: assignment._id, status: { $in: ['assigned', 'in-progress'] } }, {
    $set: { status: 'revoked', invitationHash: null }, $inc: { sessionVersion: 1 },
  }, { new: true });
  if (!saved) throw new ApiError(409, 'Only unfinished assessments can be revoked');
  return metadata(saved);
};
const review = async (assignmentId, payload, req) => {
  await counselorAssignment(assignmentId, req);
  if (typeof payload.notes !== 'string' || payload.notes.length > 10000) throw new ApiError(422, 'Notes must be at most 10,000 characters');
  const saved = await Assignment.findOneAndUpdate({ _id: assignmentId, status: { $in: ['submitted', 'reviewed'] } }, {
    $set: { status: 'reviewed', reviewedAt: new Date(), counselorNotes: payload.notes.trim() },
  }, { new: true });
  if (!saved) throw new ApiError(409, 'Assessment has not been submitted');
  return metadata(saved);
};
const retryAi = async (assignmentId, req) => {
  await counselorAssignment(assignmentId, req);
  await ai.generate(assignmentId);
  return report(assignmentId, req);
};

module.exports = { invitationBase, assign, redeem, studentAssignment, studentPayload, saveOrSubmit, list, report, regenerate, revoke, review, retryAi, canAccessLead };
