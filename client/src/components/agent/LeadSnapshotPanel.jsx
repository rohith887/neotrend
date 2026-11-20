import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Collapse, IconButton, Typography } from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import CheckIcon from '@mui/icons-material/Check';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { fetchCallAssistContext } from '../../api/leads.js';

/* ==========================================================================
   CALL SCRIPT PANEL: Agent Call Workspace, right column, under the
   student header (whose contact pills stay exactly as they are) and above
   the editable profile form. One collapsible section: the call script.

   Shown as soon as a lead is loaded. The script (opening line, talking
   points, next question) loads only when the agent asks for it, because the
   endpoint records a "Call assist opened" audit event. Shows no contact
   details. Read-only; no API changes.
   ========================================================================== */

/* ── Small building blocks ─────────────────────────────────────────────── */

// Collapsible section: the whole title row toggles it.
function Section({ icon, title, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Box>
      <Box
        component="button"
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        sx={{ display: 'flex', alignItems: 'center', gap: 0.75, width: 1, p: 0, mb: open ? 1 : 0, border: 'none', bgcolor: 'transparent', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}
      >
        <Box component="span" sx={{ display: 'inline-flex', color: 'primary.main' }} aria-hidden="true">{icon}</Box>
        <Typography component="h3" sx={{ fontSize: 12, fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          {title}
        </Typography>
        <ExpandMoreIcon sx={{ ml: 'auto', fontSize: 18, color: 'text.disabled', transform: open ? 'none' : 'rotate(-90deg)', transition: 'transform 120ms ease' }} />
      </Box>
      <Collapse in={open} unmountOnExit={false}>{children}</Collapse>
    </Box>
  );
}

/* ── Call script (Call Assist content, on demand) ──────────────────────── */

function CallScript({ leadId }) {
  const [state, setState] = useState({ status: 'idle', context: null, error: null });
  const [copied, setCopied] = useState(false);

  // A new lead never inherits the previous student's script.
  useEffect(() => { setState({ status: 'idle', context: null, error: null }); }, [leadId]);

  const load = useCallback(async () => {
    if (!leadId) return;
    setState({ status: 'loading', context: null, error: null });
    try {
      const context = await fetchCallAssistContext(leadId);
      setState({ status: 'ready', context, error: null });
    } catch (err) {
      setState({ status: 'error', context: null, error: err?.response?.data?.message || 'Could not load the call script' });
    }
  }, [leadId]);

  const generated = state.context?.generated;
  const copy = () => {
    if (!generated?.openingScript) return;
    navigator.clipboard?.writeText?.(generated.openingScript).catch?.(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  if (state.status === 'idle') {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Button size="small" variant="outlined" startIcon={<AutoAwesomeIcon sx={{ fontSize: 15 }} />} onClick={load}>
          Show call script
        </Button>
        <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>Opening line, talking points and the next question for this student.</Typography>
      </Box>
    );
  }
  if (state.status === 'loading') {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <CircularProgress size={14} />
        <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>Preparing the call script…</Typography>
      </Box>
    );
  }
  if (state.status === 'error') {
    return (
      <Alert severity="warning" sx={{ fontSize: 12 }} action={<Button size="small" onClick={load}>Retry</Button>}>
        {state.error}
      </Alert>
    );
  }

  const focus = generated?.conversationFocus || [];
  if (!generated?.openingScript && !focus.length && !generated?.nextQuestion) {
    return <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>No script suggestions for this student yet.</Typography>;
  }
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      {generated?.openingScript && (
        <Box sx={{ position: 'relative', bgcolor: 'primary.soft', border: 1, borderColor: 'primary.border', borderRadius: 1.5, p: 1.25, pr: 5 }}>
          <Typography sx={{ fontSize: 12, fontWeight: 700, color: 'text.secondary', mb: 0.25 }}>Opening</Typography>
          <Typography sx={{ fontSize: 13, color: 'text.primary', lineHeight: 1.5 }}>“{generated.openingScript}”</Typography>
          <IconButton size="small" onClick={copy} aria-label="Copy opening script" title={copied ? 'Copied' : 'Copy opening script'}
            sx={{ position: 'absolute', top: 6, right: 6, color: copied ? 'success.main' : 'primary.main' }}>
            {copied ? <CheckIcon sx={{ fontSize: 15 }} /> : <ContentCopyIcon sx={{ fontSize: 15 }} />}
          </IconButton>
        </Box>
      )}
      {focus.length > 0 && (
        <Box>
          <Typography sx={{ fontSize: 12, fontWeight: 700, color: 'text.secondary', mb: 0.25 }}>Talk about</Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.25, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
            {focus.map((point) => (
              <Typography component="li" key={point} sx={{ fontSize: 13, lineHeight: 1.45, color: 'text.primary' }}>{point}</Typography>
            ))}
          </Box>
        </Box>
      )}
      {generated?.nextQuestion && (
        <Box>
          <Typography sx={{ fontSize: 12, fontWeight: 700, color: 'text.secondary', mb: 0.25 }}>Ask next</Typography>
          <Typography sx={{ fontSize: 13, color: 'text.primary', lineHeight: 1.5 }}>“{generated.nextQuestion}”</Typography>
        </Box>
      )}
    </Box>
  );
}

/* ── Panel ─────────────────────────────────────────────────────────────── */

export default function LeadSnapshotPanel({ lead }) {
  if (!lead) return null;
  return (
    <Box
      component="section"
      aria-label="Call script"
      sx={{ flexShrink: 0, borderTop: 1, borderColor: 'divider', px: 1.5, py: 1.25 }}
    >
      <Section icon={<AutoAwesomeIcon sx={{ fontSize: 15 }} />} title="Call script">
        <CallScript leadId={lead._id} />
      </Section>
    </Box>
  );
}
