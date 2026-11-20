// Groups a list (already sorted, newest first) so that consecutive RNR
// entries become one run. Used by Remark History and the lead snapshot
// timeline to show "RNR ×4" instead of four identical cards.
//
// Returns [{ rnr: boolean, items: [...] }]; a non-RNR entry is always its own
// group, and an RNR run of one is a normal single entry.

export const RNR_NAME = 'RNR';

export const dispositionNameOf = (it) => it?.disposition?.name || it?.dispositionName || '';

export const isRnrEntry = (it) => dispositionNameOf(it) === RNR_NAME;

export const groupRnrRuns = (items = []) => {
  const groups = [];
  items.forEach((it) => {
    const last = groups[groups.length - 1];
    if (isRnrEntry(it) && last?.rnr) last.items.push(it);
    else groups.push({ rnr: isRnrEntry(it), items: [it] });
  });
  return groups;
};

const shortDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

// "17 Nov – 20 Nov" (oldest – newest) for a newest-first run; a single day shows once.
export const runDateRange = (items = [], at = (it) => it.calledAt || it.createdAt) => {
  if (!items.length) return '';
  const newest = shortDate(at(items[0]));
  const oldest = shortDate(at(items[items.length - 1]));
  return oldest === newest ? newest : `${oldest} – ${newest}`;
};
