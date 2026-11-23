import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, IconButton, Typography } from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { fetchCallAssistContext } from '../../api/leads.js';
import { CALL_STATUS, useAgent } from '../../context/AgentContext.jsx';
import SectionHeading from '../../ui/SectionHeading.jsx';
import { withSectionBoundary } from '../ErrorBoundary.jsx';

/* ==========================================================================
   CALL SCRIPT PANEL: Agent Call Workspace, right-hand side panel beside the
   profile form (full height of the profile area).

   Opened with the "Call Script" button in the student-name row and closed with
   the X in the panel's own header. When closed nothing is shown on the right
   edge and the profile form uses the full width. Default: open while a call is
   dialing or connected, closed otherwise; the agent's last choice is
   remembered in localStorage and wins over the default from then on.

   While the panel is open the script (opening line, talking points, next
   question) is shown directly. It is fetched when the panel is open for a
   lead, once per lead, which records the usual "Call assist opened" audit
   event. Shows no contact details. Read-only; no API changes.
   ========================================================================== */

const STORAGE_KEY = 'tasa.callScriptPanel.open';
const PANEL_WIDTH = 340;

const readChoice = () => {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return v === '1' ? true : v === '0' ? false : null;
  } catch { return null; }
};
const writeChoice = (open) => {
  try { window.localStorage.setItem(STORAGE_KEY, open ? '1' : '0'); } catch { /* storage unavailable */ }
};

/* Loads the script for `leadId` the first time the panel is open for it. */
function useCallScript(leadId, active) {
  const [state, setState] = useState({ status: 'idle', context: null, error: null });
  const loadedFor = useRef(null);

  const load = useCallback(async () => {
    if (!leadId) return;
    loadedFor.current = leadId;
    setState({ status: 'loading', context: null, error: null });
    try {
      const context = await fetchCallAssistContext(leadId);
      if (loadedFor.current === leadId) setState({ status: 'ready', context, error: null });
    } catch (err) {
      if (loadedFor.current === leadId) {
        setState({ status: 'error', context: null, error: err?.response?.data?.message || 'Could not load the call script' });
      }
    }
  }, [leadId]);

  // A new lead never inherits the previous student's script.
  useEffect(() => {
    loadedFor.current = null;
    setState({ status: 'idle', context: null, error: null });
  }, [leadId]);

  useEffect(() => {
    if (active && leadId && loadedFor.current !== leadId) load();
  }, [active, leadId, load]);

  return { ...state, reload: load };
}

function ScriptBody({ status, context, error, reload }) {
  const [copied, setCopied] = useState(false);
  const generated = context?.generated;
  const copy = () => {
    if (!generated?.openingScript) return;
    navigator.clipboard?.writeText?.(generated.openingScript).catch?.(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  if (status === 'idle' || status === 'loading') {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <CircularProgress size={14} />
        <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>Preparing the call script…</Typography>
      </Box>
    );
  }
  if (status === 'error') {
    return (
      <Alert severity="warning" sx={{ fontSize: 12 }} action={<Button size="small" onClick={reload}>Retry</Button>}>
        {error}
      </Alert>
    );
  }

  const focus = generated?.conversationFocus || [];
  if (!generated?.openingScript && !focus.length && !generated?.nextQuestion) {
    return <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>No script suggestions for this student yet.</Typography>;
  }
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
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
          <Typography sx={{ fontSize: 12, fontWeight: 700, color: 'text.secondary', mb: 0.5 }}>Talk about</Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.25, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            {focus.map((point) => (
              <Typography component="li" key={point} sx={{ fontSize: 13, lineHeight: 1.45, color: 'text.primary' }}>{point}</Typography>
            ))}
          </Box>
        </Box>
      )}
      {generated?.nextQuestion && (
        <Box>
          <Typography sx={{ fontSize: 12, fontWeight: 700, color: 'text.secondary', mb: 0.5 }}>Ask next</Typography>
          <Typography sx={{ fontSize: 13, color: 'text.primary', lineHeight: 1.5 }}>“{generated.nextQuestion}”</Typography>
        </Box>
      )}
    </Box>
  );
}

/* Open/closed state, shared by the toggle button (student header) and the panel. */
export function useCallScriptPanel() {
  const { callStatus } = useAgent();
  const callLive = callStatus === CALL_STATUS.DIALING || callStatus === CALL_STATUS.CONNECTED;
  const [choice, setChoice] = useState(readChoice);   // null = no saved choice, use the default
  const open = choice ?? callLive;
  const setOpen = useCallback((next) => { setChoice(next); writeChoice(next); }, []);
  const toggle = useCallback(() => setOpen(!open), [open, setOpen]);
  return { open, setOpen, toggle };
}

function CallScriptPanel({ lead, open, onClose }) {
  // Always mounted so the script is fetched once per lead, not on every open.
  const script = useCallScript(lead?._id, open && !!lead);
  if (!lead || !open) return null;

  return (
    <Box
      component="aside"
      aria-label="Call script"
      sx={{
        flexShrink: 0,
        width: { xs: '100%', md: PANEL_WIDTH },
        borderLeft: { md: 1 },
        borderTop: { xs: 1, md: 0 },
        borderColor: 'divider',
        bgcolor: 'background.paper',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        overflow: 'hidden',
      }}
    >
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', p: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
          <SectionHeading icon={<AutoAwesomeIcon />} sx={{ mb: 0, flex: 1 }}>Call script</SectionHeading>
          <IconButton size="small" onClick={onClose} aria-label="Close call script" title="Close call script" sx={{ flexShrink: 0 }}>
            <CloseIcon sx={{ fontSize: 18 }} />
          </IconButton>
        </Box>
        <ScriptBody {...script} />
      </Box>
    </Box>
  );
}

export default withSectionBoundary(CallScriptPanel);
