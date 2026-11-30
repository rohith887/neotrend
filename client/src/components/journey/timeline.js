/* The student's conversation timeline: disposition history and logged
   interactions merged into one list, newest first. Shared by My Students
   (recent activity) and Home (History tab) so both read the same record. */
export function buildFeed(lead, sortedInteractions, events = []) {
  const entries = [...eventEntries(events)];
  (lead?.dispositionHistory ?? []).forEach((dh, i) => {
    if (dh?.dispositionName) entries.push({
      key: `dh-${i}`, at: dh.changedAt || dh.changed_on || null,
      title: dh.dispositionName, note: dh.note, by: dh.changedBy, type: 'disposition',
    });
  });
  sortedInteractions.forEach((it, i) => {
    if (!it?.dispositionName && !it?.disposition && !it?.remarks) return;
    entries.push({
      key: `it-${it._id || i}`, at: it.calledAt || it.createdAt || null,
      title: it.disposition?.name || it.dispositionName || 'Interaction',
      note: it.remarks, by: it.counselor || it.agent || null, type: 'interaction',
    });
  });
  // Logging an interaction also appends the same outcome to the lead's
  // disposition history; show it once (the interaction carries the remark).
  const SAME_EVENT_MS = 2 * 60 * 1000;
  const logged = entries.filter((e) => e.type === 'interaction');
  const deduped = entries.filter((e) => e.type !== 'disposition' || !logged.some((it) =>
    String(it.title).toLowerCase() === String(e.title).toLowerCase() &&
    Math.abs(new Date(it.at || 0) - new Date(e.at || 0)) <= SAME_EVENT_MS));
  return deduped.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
}

/* Journey events recorded by the server (GET /leads/:id/lifecycle → events):
   shortlist, application, document and payment changes. Other event types
   (claims, stage bookkeeping) are left out of the conversation feed. */
const words = (value) => String(value ?? '').replace(/[-_]+/g, ' ').trim();
const EVENT_TITLES = {
  SHORTLIST_UPDATED: (m) => (m.action === 'confirmed' ? 'Shortlist confirmed' : `Shortlist ${words(m.action) || 'updated'}`),
  APPLICATION_UPDATED: (m) => (m.action === 'created' ? 'Application started' : `Application ${words(m.action) || 'updated'}`),
  DOCUMENT_CHANGED: (m) => `Document ${words(m.action) || 'updated'}`,
  PAYMENT_CHANGED: (m) => `Payment ${words(m.action) || 'updated'}`,
};
const eventNote = (type, m) => {
  const after = m.after && typeof m.after === 'object' ? m.after : {};
  const parts = type === 'DOCUMENT_CHANGED' ? [after.documentName || after.documentType, words(after.status)]
    : type === 'PAYMENT_CHANGED' ? [after.paymentType, words(after.status)]
    : type === 'APPLICATION_UPDATED' ? [m.universityName, words(m.to || m.status)]
    : [m.universityName];
  return parts.filter(Boolean).join(' · ');
};
export function eventEntries(events) {
  return (Array.isArray(events) ? events : []).filter((e) => EVENT_TITLES[e?.type]).map((e) => {
    const m = e.metadata || {};
    return { key: `ev-${e.id}`, at: e.at || null, title: EVENT_TITLES[e.type](m), note: eventNote(e.type, m), by: e.user || null, type: 'event' };
  });
}

/* A person as the API gives it: an object, a name string, or an opaque id. */
export function personName(person) {
  if (!person) return '';
  if (typeof person === 'string') return /^[0-9a-f]{24}$/i.test(person) ? '' : person;
  return [person.firstName, person.lastName].filter(Boolean).join(' ').trim() || person.name || person.email || '';
}
