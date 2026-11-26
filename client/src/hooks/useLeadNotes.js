import { useCallback, useMemo } from 'react';
import { useCachedFetch } from '../context/CacheContext.jsx';
import { fetchCounselorNotes } from '../api/leads.js';
import { asArray } from '../utils/asArray.js';

/* Notes written on a lead outside a call — supervisor comments (Supervisor panel) and counselor notes —
   are stored as lead.counselorNotes, not as interactions. The agent's Remark History and the counselor's
   Call Notes / History only list interactions, so these notes were invisible there. This hook loads them
   and shapes each like an interaction, so every history view can merge them in without a new layout. */
export const noteAsInteraction = (note, index) => ({
  _id: `note-${note._id || `${note.createdAt || 'x'}-${index}`}`,
  remarks: note.text,
  createdAt: note.createdAt,
  agent: note.createdBy && typeof note.createdBy === 'object' ? note.createdBy : null, // author (name shown)
  dispositionName: 'Note',
  mentionedUsers: note.mentionedUsers,
  isNote: true,
});

/** Notes for one lead, shaped like interactions. Refreshes every minute so new comments show up. */
export default function useLeadNotes(leadId) {
  const fetcher = useCallback(() => (leadId ? fetchCounselorNotes(leadId) : Promise.resolve([])), [leadId]);
  const { data } = useCachedFetch(`lead-notes-${leadId || 'none'}`, fetcher, { staleTime: 30_000, refetchInterval: 60_000 });
  return useMemo(() => asArray(data).filter((n) => n && String(n.text || '').trim()).map(noteAsInteraction), [data]);
}
