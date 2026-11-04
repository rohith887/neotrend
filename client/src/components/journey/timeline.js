/* The student's conversation timeline: disposition history and logged
   interactions merged into one list, newest first. Shared by My Students
   (recent activity) and Home (History tab) so both read the same record. */
export function buildFeed(lead, sortedInteractions) {
  const entries = [];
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
  return entries.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
}

/* A person as the API gives it: an object, a name string, or an opaque id. */
export function personName(person) {
  if (!person) return '';
  if (typeof person === 'string') return /^[0-9a-f]{24}$/i.test(person) ? '' : person;
  return [person.firstName, person.lastName].filter(Boolean).join(' ').trim() || person.name || person.email || '';
}
