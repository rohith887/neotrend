import { Box, Typography } from '@mui/material';
import { buildFeed, personName } from './timeline.js';

const dayKey = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : 'Undated';
};
const timeOf = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';
};

/* Home's History tab: every call, disposition and remark for the student,
   grouped by day, newest first. Read only. */
export default function ConversationTimeline({ lead, interactions = [] }) {
  const sorted = [...interactions].sort((a, b) => new Date(b.calledAt ?? b.createdAt ?? 0) - new Date(a.calledAt ?? a.createdAt ?? 0));
  const feed = buildFeed(lead, sorted);
  if (!feed.length) {
    return <Typography sx={{ fontSize: 13, color: 'text.disabled', py: 3, textAlign: 'center' }}>No conversation recorded yet. Calls and remarks you log will appear here.</Typography>;
  }
  const groups = [];
  feed.forEach((entry) => {
    const key = dayKey(entry.at);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(entry); else groups.push({ key, items: [entry] });
  });
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} data-conversation-timeline>
      {groups.map((group) => (
        <Box key={group.key}>
          <Typography sx={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'text.disabled', mb: 0.75 }}>{group.key}</Typography>
          <Box sx={{ position: 'relative', pl: 2.25, borderLeft: 2, borderColor: 'divider', display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            {group.items.map((entry) => {
              const by = personName(entry.by);
              return (
                <Box key={entry.key} sx={{ position: 'relative' }}>
                  <Box aria-hidden="true" sx={{ position: 'absolute', left: -23.5, top: 4, width: 9, height: 9, borderRadius: '50%', bgcolor: entry.type === 'interaction' ? 'primary.main' : 'text.disabled', border: 2, borderColor: 'background.paper' }} />
                  <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontSize: 13, fontWeight: 700 }}>{entry.title}</Typography>
                    <Typography sx={{ fontSize: 11.5, color: 'text.disabled' }}>{[timeOf(entry.at), by].filter(Boolean).join(' · ')}</Typography>
                  </Box>
                  {entry.note && <Typography sx={{ fontSize: 13, color: 'text.secondary', mt: 0.25, overflowWrap: 'anywhere' }}>{entry.note}</Typography>}
                </Box>
              );
            })}
          </Box>
        </Box>
      ))}
    </Box>
  );
}
