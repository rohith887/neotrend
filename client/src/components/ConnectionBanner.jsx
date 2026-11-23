import { useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress } from '@mui/material';
import client from '../api/client.js';
import { getConnectionStatus, setConnectionStatus, subscribeConnection } from '../api/connectionStatus.js';
import { useCache } from '../context/CacheContext.jsx';

const PROBE_EVERY_MS = 20000;

// Lightweight reachability check; `noRetry` keeps it out of the retry loop.
const probe = () => client.get('/health', { noRetry: true, skipErrorToast: true, timeout: 10000 }).then(() => true, () => false);

/**
 * Small, non-blocking connection banner at the bottom of the screen. Shown only while read requests are
 * being retried ("Reconnecting…") or after the retries ran out (with Retry): "Can't reach the server" for
 * network errors/timeouts, "Some information couldn't be loaded" for server errors. Retry re-checks the server
 * and refetches every cached query on screen. While offline it also re-checks quietly every 20 seconds.
 */
export default function ConnectionBanner() {
  const [status, setStatus] = useState(getConnectionStatus().status);
  const { invalidate } = useCache();

  useEffect(() => subscribeConnection((s) => setStatus(s.status)), []);

  useEffect(() => {
    if (status !== 'offline') return undefined;
    const id = window.setInterval(async () => {
      if (await probe()) invalidate();
    }, PROBE_EVERY_MS);
    return () => window.clearInterval(id);
  }, [status, invalidate]);

  if (status === 'ok') return null;

  const retry = async () => {
    setConnectionStatus('reconnecting');
    if (await probe()) invalidate(); // the server answers: reload what is on screen
    else setConnectionStatus('offline');
  };

  return (
    <Box sx={{ position: 'fixed', left: '50%', bottom: 16, transform: 'translateX(-50%)', zIndex: (t) => t.zIndex.snackbar, maxWidth: 'calc(100vw - 32px)' }}>
      <Alert
        role="status"
        aria-live="polite"
        severity="warning"
        icon={status === 'reconnecting' ? <CircularProgress size={16} color="inherit" /> : undefined}
        action={status !== 'reconnecting' ? <Button color="inherit" size="small" onClick={retry}>Retry</Button> : undefined}
        sx={{ boxShadow: 2, alignItems: 'center', py: 0.25 }}
      >
        {status === 'reconnecting'
          ? 'Reconnecting…'
          : status === 'offline'
            ? "Can't reach the server. Some information may be out of date."
            : "Some information couldn't be loaded."}
      </Alert>
    </Box>
  );
}
