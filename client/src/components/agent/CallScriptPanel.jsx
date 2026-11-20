import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress, IconButton, Typography } from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import CheckIcon from '@mui/icons-material/Check';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { fetchCallAssistContext } from '../../api/leads.js';
import { CALL_STATUS, useAgent } from '../../context/AgentContext.jsx';

/* ==========================================================================
   CALL SCRIPT PANEL: Agent Call Workspace, right-hand side panel beside the
   profile form (full height of the profile area).

   A toggle arrow on its left edge collapses it to a thin handle, so the form
   gets the full width. Default: open while a call is dialing or connected,
   collapsed otherwise; the agent's last choice is remembered in
   localStorage and wins over the default from then on.

   The script (opening line, talking points, next question) loads only when
   the agent asks for it, because the endpoint records a "Call assist opened"
   audit event. Shows no contact details. Read-only; no API changes.
   ========================================================================== */

const STORAGE_KEY = 'tasa.callScriptPanel.open';
const PANEL_WIDTH = 340;
const HANDLE_WIDTH = 30;

const readChoice = () => {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return v === '1' ? true : v === '0' ? false : null;
  } catch { return null; }
};
const writeChoice = (open) => {
  try { window.localStorage.setItem(STORAGE_KEY, open ? '1' : '0'); } catch { /* storage unavailable */ }
};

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

export default function CallScriptPanel({ lead }) {
  const { callStatus } = useAgent();
  const callLive = callStatus === CALL_STATUS.DIALING || callStatus === CALL_STATUS.CONNECTED;
  const [choice, setChoice] = useState(readChoice);   // null = no saved choice, use the default
  const open = choice ?? callLive;
  const toggle = () => { const next = !open; setChoice(next); writeChoice(next); };
  if (!lead) return null;

  return (
    <Box
      component="aside"
      aria-label="Call script"
      sx={{
        position: 'relative',
        flexShrink: 0,
        width: { xs: '100%', md: open ? PANEL_WIDTH : HANDLE_WIDTH },
        transition: 'width 160ms ease',
        borderLeft: { md: 1 },
        borderTop: { xs: 1, md: 0 },
        borderColor: 'divider',
        bgcolor: 'background.paper',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      }}
    >
      {/* Toggle arrow on the panel's edge */}
      <IconButton
        size="small"
        onClick={toggle}
        aria-label={open ? 'Collapse call script' : 'Open call script'}
        aria-expanded={open}
        title={open ? 'Collapse call script' : 'Open call script'}
        sx={{
          display: { xs: 'none', md: 'inline-flex' },
          position: 'absolute', top: 14, left: -13, zIndex: 3, width: 26, height: 26,
          bgcolor: 'background.paper', border: 1, borderColor: 'divider', boxShadow: 'xs',
          '&:hover': { bgcolor: 'action.hover', borderColor: 'primary.main' },
        }}
      >
        {open ? <ChevronRightIcon sx={{ fontSize: 18 }} /> : <ChevronLeftIcon sx={{ fontSize: 18 }} />}
      </IconButton>

      {open ? (
        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 1.5, py: 1.25 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1.25 }}>
            <AutoAwesomeIcon sx={{ fontSize: 15, color: 'primary.main' }} />
            <Typography component="h3" sx={{ fontSize: 12, fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Call script
            </Typography>
          </Box>
          <CallScript leadId={lead._id} />
        </Box>
      ) : (
        <Box
          component="button"
          type="button"
          onClick={toggle}
          aria-label="Open call script"
          sx={{ display: { xs: 'none', md: 'flex' }, flex: 1, minHeight: 0, alignItems: 'flex-start', justifyContent: 'center', pt: 6, border: 'none', bgcolor: 'transparent', cursor: 'pointer', color: 'text.secondary', fontFamily: 'inherit', '&:hover': { color: 'primary.main', bgcolor: 'action.hover' } }}
        >
          <Typography sx={{ writingMode: 'vertical-rl', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
            Call script
          </Typography>
        </Box>
      )}
    </Box>
  );
}
