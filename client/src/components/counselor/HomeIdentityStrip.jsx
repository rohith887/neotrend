import { useState } from 'react';
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CallMadeIcon from '@mui/icons-material/CallMade';
import CallEndIcon from '@mui/icons-material/CallEnd';
import DialpadIcon from '@mui/icons-material/Dialpad';
import EmailIcon from '@mui/icons-material/Email';
import PhoneIcon from '@mui/icons-material/Phone';
import RefreshIcon from '@mui/icons-material/Refresh';
import TimerIcon from '@mui/icons-material/Timer';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { auditEvent } from '../../api/audit.js';
import { formatDuration } from '../../context/CounselorContext.jsx';
import { isEmail, maskEmail, maskPhone } from '../../utils/privacy.js';
import { lifecycleOf, stageLabel, stageTone } from '../../utils/lifecycle.js';
import StatusChip from '../../ui/mui/StatusChip.jsx';
import GlossyActionButton from '../../ui/mui/GlossyActionButton.jsx';
import WhatsAppActionButton from '../WhatsAppActionButton.jsx';
import TagsBar from '../TagsBar.jsx';
import Surface from '../journey/Surface.jsx';

/* Home's one identity strip: who the student is, their single status, how to
   reach them, and the call actions. Contact details stay masked until the
   counselor reveals them; revealing is audited exactly as before, and the value
   itself is never written to the log. */

const text = (value) => {
  if (value == null || value === '') return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return value.name || value.code || value.label || '';
  return String(value);
};
const countryOf = (lead) => text(lead?.countryPreferred) || text(lead?.preferredCountries?.[0]?.country);
const ownerOf = (lead) => (lead?.assignedTo && typeof lead.assignedTo === 'object'
  ? [lead.assignedTo.firstName, lead.assignedTo.lastName].filter(Boolean).join(' ') : '');

function ContactReveal({ lead, field, onReveal }) {
  const [revealed, setRevealed] = useState(false);
  const value = field === 'email' ? lead?.email : (lead?.mobile ?? lead?.phone);
  if (!value || typeof value !== 'string') return null;
  const asEmail = field === 'email' || isEmail(value);
  const shown = revealed ? value : (asEmail ? maskEmail(value) : maskPhone(value)) || value;
  const name = field === 'email' ? 'email' : 'mobile';
  const Icon = field === 'email' ? EmailIcon : PhoneIcon;
  const Eye = revealed ? VisibilityOffIcon : VisibilityIcon;
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
      <Icon sx={{ fontSize: 14, color: 'text.disabled' }} aria-hidden="true" />
      <Typography component="span" sx={{ fontSize: 12.5, fontWeight: 600, fontFamily: revealed ? 'inherit' : 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 200 }}>{shown}</Typography>
      <Tooltip title={`${revealed ? 'Hide' : 'View'} ${name}`}>
        <IconButton size="small" aria-label={`${revealed ? 'Hide' : 'View'} ${name}`} sx={{ p: 0.25 }}
          onClick={() => { const next = !revealed; setRevealed(next); if (next) onReveal?.(); }}>
          <Eye sx={{ fontSize: 15 }} />
        </IconButton>
      </Tooltip>
    </Box>
  );
}

export default function HomeIdentityStrip({
  lead, onBack, onTagsChange, onRefresh,
  call: { label, tone, active, ended, elapsedMs, canStart, onStart, onEnd, onPhone },
  onWhatsApp,
}) {
  const initials = String(lead.studentName || '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  const lc = lifecycleOf(lead);
  const stageTonal = (() => {
    const raw = stageTone(lc?.stage);
    return raw === 'danger' ? 'error' : ['success', 'warning', 'info', 'error'].includes(raw) ? raw : 'primary';
  })();
  const reveal = (action, what) => () => auditEvent({
    action, module: 'crud', leadId: lead?._id, leadName: lead?.studentName,
    message: `Contact ${what} revealed for ${(lead?.studentName || 'student').slice(0, 60)}`,
  });
  const facts = [
    ['Source', text(lead.source?.name ?? lead.source ?? lead.leadSource)],
    ['Owner', ownerOf(lead)],
    ['Intake', text(lead.intake)],
    ['Country', countryOf(lead)],
  ].filter(([, value]) => value);

  return (
    <Surface data-home-identity sx={{ p: { xs: 1.5, md: 2 }, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: { xs: 1.25, md: 2 } }}>
      <Box sx={{ display: 'flex', alignItems: { xs: 'flex-start', sm: 'center' }, gap: 1.5, minWidth: 0, flex: '1 1 320px' }}>
        <Tooltip title="Back to students">
          <IconButton size="small" aria-label="Back to students" onClick={onBack} sx={{ flexShrink: 0 }}><ArrowBackIcon sx={{ fontSize: 18 }} /></IconButton>
        </Tooltip>
        <Box aria-hidden="true" sx={{
          width: 44, height: 44, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 15, fontWeight: 800, color: 'primary.main', bgcolor: 'primary.soft', border: 1, borderColor: 'primary.border',
        }}>{initials || '—'}</Box>
        <Box sx={{ minWidth: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography component="h1" noWrap sx={{ fontSize: 17, fontWeight: 800, lineHeight: 1.25, maxWidth: '100%' }}>{lead.studentName || '—'}</Typography>
            {lead.referenceId && (
              <Typography component="span" sx={{ fontSize: 11, fontWeight: 700, fontFamily: 'monospace', color: 'text.secondary', bgcolor: 'action.hover', px: 0.75, py: '1px', borderRadius: 0.75 }}>{lead.referenceId}</Typography>
            )}
            {lc?.stage && <StatusChip status={stageLabel(lc.stage)} tone={stageTonal} size="small" data-home-status />}
            <TagsBar variant="header" lead={lead} onChange={onTagsChange} />
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mt: 0.5, color: 'text.secondary' }}>
            <ContactReveal lead={lead} field="mobile" onReveal={reveal('VIEW_MOBILE', 'mobile')} />
            <ContactReveal lead={lead} field="email" onReveal={reveal('VIEW_EMAIL', 'email')} />
            {facts.length > 0 && (
              <Typography component="span" sx={{ fontSize: 12.5, color: 'text.disabled' }}>
                {facts.map(([name, value], i) => (
                  <span key={name}>{i > 0 ? '  ·  ' : ''}{name} <Box component="b" sx={{ color: 'text.secondary', fontWeight: 600 }}>{value}</Box></span>
                ))}
              </Typography>
            )}
          </Box>
        </Box>
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', flex: '0 1 auto', justifyContent: { xs: 'flex-start', md: 'flex-end' } }}>
        {(active || ended) && <StatusChip status={label} tone={tone} size="small" pulse={active} />}
        {active && (
          <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, height: 26, px: 0.75, borderRadius: 1, bgcolor: 'error.soft', color: 'error.main', fontSize: 12, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
            <TimerIcon sx={{ fontSize: 13 }} />{formatDuration(elapsedMs)}
          </Box>
        )}
        <GlossyActionButton icon={<CallMadeIcon sx={{ fontSize: 14 }} />} label="Start Call" color="#166534" size="small"
          onClick={onStart} disabled={!canStart} pulse={canStart} title="Start a call for this student" />
        <GlossyActionButton icon={<CallEndIcon sx={{ fontSize: 14 }} />} label="End Call" color="#B91C1C" size="small"
          onClick={onEnd} disabled={!active} title="End the current call" />
        <GlossyActionButton icon={<DialpadIcon sx={{ fontSize: 14 }} />} label="Phone" color="#0369A1" size="small"
          onClick={onPhone} title="Open the phone (dial pad, hold, transfer, conference, mute)" />
        <WhatsAppActionButton onClick={onWhatsApp} />
        <Tooltip title="Refresh">
          <IconButton size="small" aria-label="Refresh" onClick={onRefresh}><RefreshIcon sx={{ fontSize: 18 }} /></IconButton>
        </Tooltip>
      </Box>
    </Surface>
  );
}
