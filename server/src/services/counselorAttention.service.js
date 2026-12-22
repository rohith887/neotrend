const Task = require('../models/Task');
const Activity = require('../models/Activity');
const Application = require('../models/Application');
const stages = require('./counselorStages.service');
const { businessTimezone, dateKeyInTz } = require('../utils/dateTime');
const ApiError = require('../utils/ApiError');

const STUDENT_LIMIT = 500;
const TASK_LIMIT = 1000;
const PRIORITIES = ['overdue', 'today', 'blocker', 'inactive', 'upcoming'];
const WORK_TYPES = ['DISPOSITION_SAVED', 'LIFECYCLE_CHANGED', 'APPLICATION_UPDATED', 'SHORTLIST_UPDATED'];
const id = value => String(value?._id || value || '');
const date = value => value && Number.isFinite(new Date(value).getTime()) ? new Date(value) : null;
const taskTab = type => ({ documents: 'documents', application: 'applications', visa: 'visa', payment: 'payments' }[type] || 'overview');

const parseQuery = (query = {}) => {
  const integer = (value, fallback, max) => {
    if (value === undefined) return fallback;
    if (!['string', 'number'].includes(typeof value) || !/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) < 1 || Number(value) > max) {
      throw new ApiError(400, 'Invalid attention pagination');
    }
    return Number(value);
  };
  const pagination = { page: integer(query.attentionPage, 1, 10000), limit: integer(query.attentionLimit, 5, 25) };
  if (query.attentionPriority !== undefined) {
    if (typeof query.attentionPriority !== 'string' || !['all', ...PRIORITIES].includes(query.attentionPriority)) {
      throw new ApiError(400, 'Invalid attention category');
    }
    pagination.priority = query.attentionPriority;
  }
  return pagination;
};

// Pure projection: these are review hints, never new stage gates or saved tasks.
const buildAttention = ({ rows, documents = [], payments = [], tasks = [], activity = [], applications = [], taskActivity = [],
  warnings = [], page = 1, limit = 5, priority = 'all', now = new Date(), timezone = businessTimezone,
  inactivityDays = Number(process.env.COUNSELOR_ATTENTION_INACTIVITY_DAYS || 7), activityReliable = true }) => {
  warnings = [...warnings];
  const today = dateKeyInTz(now, timezone);
  const byLead = new Map(rows.map(row => [id(row), row]));
  const items = new Map();
  const docsByLead = new Map(), paymentsByLead = new Map(), lastWork = new Map();
  const collect = (map, row) => { const key = id(row.lead); if (!map.has(key)) map.set(key, []); map.get(key).push(row); };
  documents.forEach(row => collect(docsByLead, row));
  payments.forEach(row => collect(paymentsByLead, row));
  [...activity, ...applications, ...taskActivity].forEach(row => {
    const stamp = date(row.lastAt);
    if (stamp && (!lastWork.has(id(row._id)) || stamp > lastWork.get(id(row._id)))) lastWork.set(id(row._id), stamp);
  });
  const stagesByLead = new Map(rows.map(row => [id(row), stages.phase({ ...row,
    paymentStatus: (paymentsByLead.get(id(row)) || []).some(pay => ['pending', 'link-sent', 'partially-paid'].includes(pay.status)) ? 'pending' : 'none' })]));
  const add = (student, key, fields) => {
    if (items.has(key)) return;
    items.set(key, { id: key, studentId: id(student), studentName: student.studentName || 'Student', referenceId: student.referenceId || null,
      stage: stagesByLead.get(id(student)), ...fields });
  };
  const scheduled = (student, key, due, fields) => {
    const dueAt = date(due);
    if (!dueAt) return;
    const priority = dueAt < now ? 'overdue' : dateKeyInTz(dueAt, timezone) === today ? 'today' : 'upcoming';
    add(student, key, { ...fields, priority, dueAt: dueAt.toISOString() });
  };
  const callbackKeys = new Set();
  for (const student of rows) {
    // The latest interaction supersedes older callbacks. RNR timestamps are
    // retry markers, not appointments. Completed callbacks stay resolved.
    const latest = student._latestInteraction;
      const dueAt = latest ? !latest.callbackCompletedAt && latest.dispositionName !== 'RNR' && latest.callbackDateTime : student._legacyCallback?.scheduledAt;
    if (student.status === 'callback-completed' || !date(dueAt)) continue;
    callbackKeys.add(`${id(student)}:${date(dueAt).toISOString()}`);
    scheduled(student, `callback:${id(student)}`, dueAt, { actionType: 'callback',
      reason: 'Scheduled callback is still pending.', source: { type: latest ? 'interaction' : 'callback', id: id(latest || student._legacyCallback) },
      destination: { tab: 'overview', label: 'Review callback' } });
  }
  for (const task of tasks) {
    const student = byLead.get(id(task.lead));
    if (!student || !['pending', 'in-progress'].includes(task.status)) continue;
    // A callback task at the exact appointment time represents the same call.
      if ((task.type === 'callback' || task.sourceInteraction && id(task.sourceInteraction) === id(student._latestInteraction)) && date(task.dueAt) && callbackKeys.has(`${id(student)}:${date(task.dueAt).toISOString()}`)) continue;
    scheduled(student, `task:${id(task)}`, task.dueAt, { actionType: 'task', reason: `Open ${task.type || 'general'} task: ${task.title}`,
      source: { type: 'task', id: id(task) }, destination: { tab: taskTab(task.type), label: 'Review task' } });
  }
  for (const student of rows) {
    const studentId = id(student), stage = stagesByLead.get(studentId);
    const docs = docsByLead.get(studentId) || [], pays = paymentsByLead.get(studentId) || [];
    for (const pay of pays) if (['pending', 'link-sent', 'partially-paid'].includes(pay.status)) {
      scheduled(student, `payment:${id(pay)}`, pay.dueDate, { actionType: 'payment', reason: `${pay.paymentType} is ${pay.status.replaceAll('-', ' ')}.`,
        source: { type: 'payment', id: id(pay) }, destination: { tab: 'payments', label: 'Review payment' } });
    }
    // Only requirements explicitly recorded for the CURRENT document stage.
    // Absent records and optional documents never imply missing requirements.
    // Application-specific records need application-specific readiness checks;
    // they cannot establish a student-level requirement here.
    const missing = docs.filter(doc => !doc.application && doc.required === true && ['missing', 'rejected'].includes(doc.status));
    if (stage === 'documents' && stages.documentsEligible(student) && missing.length) {
      const names = [...new Set(missing.map(doc => doc.documentName || doc.documentType))];
      add(student, `documents:${studentId}`, { actionType: 'documents', priority: 'blocker',
        reason: `Required document records need attention: ${names.join(', ')}.`,
        source: { type: 'documents', count: missing.length }, destination: { tab: 'documents', label: 'Review documents' } });
    }
    if (stage === 'registration' && stages.registrationEligible(student)) {
      if (student.registrationStatus === 'agreement-pending' && student.agreementStatus === 'pending') {
        add(student, `agreement:${studentId}`, { actionType: 'registration', priority: 'blocker', reason: 'Registration is waiting on the recorded pending agreement.',
          source: { type: 'lead', id: studentId }, destination: { tab: 'registration', label: 'Review registration' } });
      }
      if (student.registrationStatus === 'fee-pending' && student.feeStatus === 'pending' &&
        !pays.some(pay => pay.paymentType === 'Registration Fee' && pay.status === 'paid') &&
        !pays.some(pay => pay.paymentType === 'Registration Fee' && ['pending', 'link-sent', 'partially-paid'].includes(pay.status) && date(pay.dueDate))) {
        add(student, `registration-fee:${studentId}`, { actionType: 'registration', priority: 'blocker', reason: 'Registration is marked fee pending.',
          source: { type: 'lead', id: studentId }, destination: { tab: 'registration', label: 'Review registration' } });
      }
    }
    if (!activityReliable || !Number.isFinite(inactivityDays) || inactivityDays < 1 || student._liveCall) continue;
    // Lead.updatedAt is deliberately excluded: claim renewal writes it.
    const stamps = [student._latestInteraction?.calledAt, student.lastCallAt, student.lifecycleUpdatedAt, lastWork.get(studentId),
      ...docs.map(doc => doc.updatedAt), ...pays.map(pay => pay.updatedAt)].map(date).filter(Boolean);
    if (!stamps.length || stamps.some(stamp => stamp > now)) continue;
    const lastAt = new Date(Math.max(...stamps.map(stamp => stamp.getTime())));
    const elapsedDays = Math.floor((now - lastAt) / 86400000);
    const planned = [...items.values()].some(item => item.studentId === studentId && item.dueAt && new Date(item.dueAt) > now);
    if (!planned && elapsedDays >= inactivityDays) add(student, `inactive:${studentId}`, { actionType: 'inactivity', priority: 'inactive',
      reason: `No recorded journey activity for ${elapsedDays} days (review threshold: ${inactivityDays} days).`, lastActivityAt: lastAt.toISOString(), elapsedDays,
      source: { type: 'activity' }, destination: { tab: 'overview', label: 'Review student' } });
  }
  if (!Number.isFinite(inactivityDays) || inactivityDays < 1) warnings.push('Inactivity reviews are unavailable because the review threshold is invalid.');
  const ordered = [...items.values()].sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) ||
    String(a.dueAt || a.lastActivityAt || '').localeCompare(String(b.dueAt || b.lastActivityAt || '')) || a.id.localeCompare(b.id));
  const filtered = priority === 'all' ? ordered : ordered.filter(item => item.priority === priority);
  const pages = Math.max(1, Math.ceil(filtered.length / limit));
  page = Math.min(page, pages);
  return { items: filtered.slice((page - 1) * limit, page * limit), total: filtered.length, priority, page, pages, limit, timezone, generatedAt: now.toISOString(),
    partial: warnings.length > 0, warnings, summary: { totalActions: ordered.length, uniqueStudents: new Set(ordered.map(item => item.studentId)).size,
      byPriority: Object.fromEntries(PRIORITIES.map(priority => [priority, ordered.filter(item => item.priority === priority).length])) } };
};

// Reuse the dashboard's already-authorized snapshot and resources. New reads
// are batched, projected, time-limited and bounded; never fetch work per row.
const getAttention = async ({ userId, rows, documents, payments, pagination }) => {
  const selected = [...rows].sort((a, b) => id(a).localeCompare(id(b))).slice(0, STUDENT_LIMIT);
  const ids = selected.map(row => row._id), warnings = [];
  if (selected.length < rows.length) warnings.push(`Showing evaluated actions for ${STUDENT_LIMIT} of ${rows.length} accessible students. Counts are partial.`);
  const reads = ids.length ? await Promise.allSettled([
    Task.find({ assignedTo: userId, lead: { $in: ids }, status: { $in: Task.TASK_OPEN_STATUSES }, dueAt: { $ne: null } })
      .select('_id lead application title type status dueAt sourceInteraction').sort({ dueAt: 1, _id: 1 }).limit(TASK_LIMIT + 1).maxTimeMS(5000).lean(),
    Activity.aggregate([{ $match: { lead: { $in: ids }, type: { $in: WORK_TYPES } } }, { $group: { _id: '$lead', lastAt: { $max: '$createdAt' } } }]).option({ maxTimeMS: 5000 }),
    Application.aggregate([{ $match: { lead: { $in: ids } } }, { $group: { _id: '$lead', lastAt: { $max: '$updatedAt' } } }]).option({ maxTimeMS: 5000 }),
    Task.aggregate([{ $match: { lead: { $in: ids } } },
      { $group: { _id: '$lead', lastAt: { $max: { $max: ['$startedAt', '$completedAt'] } } } }]).option({ maxTimeMS: 5000 }),
  ]) : [];
  const values = reads.map((result, index) => {
    if (result.status === 'fulfilled') return result.value;
    warnings.push(`${['Scheduled tasks', 'Activity history', 'Application activity', 'Task activity'][index]} could not be loaded. Retry to refresh the queue.`);
    return [];
  });
  if (values[0]?.length > TASK_LIMIT) warnings.push(`Only the first ${TASK_LIMIT} scheduled tasks were evaluated. Counts are partial.`);
  const selectedIds = new Set(ids.map(id));
  return buildAttention({ rows: selected, documents: documents.filter(doc => selectedIds.has(id(doc.lead))), payments: payments.filter(pay => selectedIds.has(id(pay.lead))),
    tasks: (values[0] || []).slice(0, TASK_LIMIT), activity: values[1] || [], applications: values[2] || [], taskActivity: values[3] || [], warnings,
    activityReliable: (!values[0] || values[0].length <= TASK_LIMIT) && reads.every(result => result.status === 'fulfilled'), ...pagination });
};

module.exports = { getAttention, buildAttention, parseQuery };
