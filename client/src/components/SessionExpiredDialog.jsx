import { useEffect, useState } from 'react';
import { Alert, Box, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useCache } from '../context/CacheContext.jsx';
import PrimaryButton from '../ui/mui/PrimaryButton.jsx';
import SecondaryButton from '../ui/mui/SecondaryButton.jsx';

/* Session expired mid-work (a request got 401). The page underneath stays mounted, so typed text and a live
   call are untouched. Re-login uses the same email + one-time code steps as SignIn. Same user: the dialog
   closes and the user presses Save again. Different user: normal sign-out with an explanation. */
export default function SessionExpiredDialog() {
  const { user, sessionExpired, requestOtp, reauthenticate, logout, loggingIn } = useAuth();
  const { push } = useToast();
  const { invalidate } = useCache();
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [errors, setErrors] = useState({});
  const [apiError, setApiError] = useState('');

  const open = Boolean(user && sessionExpired);
  useEffect(() => {
    if (!open) return;
    setEmail(user?.email || '');
    setOtp('');
    setOtpSent(false);
    setErrors({});
    setApiError('');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  // Same checks as SignIn.
  const validEmail = () => {
    const value = email.trim();
    const message = !value ? 'Email address is required.' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? 'Enter a valid email address.' : '';
    setErrors((e) => ({ ...e, email: message || undefined }));
    return !message;
  };
  const validOtp = () => {
    const okOtp = /^\d{6}$/.test(otp);
    setErrors((e) => ({ ...e, otp: okOtp ? undefined : 'Invalid OTP' }));
    return okOtp;
  };

  const submit = async (event) => {
    event.preventDefault();
    setApiError('');
    if (!validEmail()) return;
    try {
      if (!otpSent) {
        await requestOtp(email.trim());
        setOtpSent(true);
        return;
      }
      if (!validOtp()) return;
      const { sameUser } = await reauthenticate({ email: email.trim(), otp });
      if (sameUser) {
        invalidate(); // refresh lists with the new session; typed text on the page is untouched
        push('Signed in again. You can save your changes now.', 'success');
      } else {
        // Toasts are cleared when the signed-in user changes; show this one after the sign-out has rendered.
        window.setTimeout(() => push('You signed in as a different user, so the previous session was closed. Sign in again to continue.', 'warning', 8000), 0);
      }
    } catch (err) {
      setApiError(err?.response?.data?.message || 'Unable to sign in. Please try again.');
    }
  };

  return (
    <Dialog open disableEscapeKeyDown maxWidth="xs" fullWidth aria-labelledby="session-expired-title" onClose={() => {}}>
      <Box component="form" noValidate onSubmit={submit}>
        <DialogTitle id="session-expired-title" sx={{ fontSize: 16, fontWeight: 700, pb: 0.5 }}>Your session expired.</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: '8px !important' }}>
          <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>
            Sign in again to continue. Nothing on this page is lost: after signing in, press Save again.
          </Typography>
          {apiError && <Alert severity="error" sx={{ py: 0 }}>{apiError}</Alert>}
          <TextField
            label="Email address" type="email" size="small" autoComplete="email" fullWidth
            value={email} onChange={(e) => { setEmail(e.target.value); setOtp(''); setOtpSent(false); setApiError(''); }}
            error={!!errors.email} helperText={errors.email || ' '} disabled={loggingIn}
          />
          {otpSent && (
            <TextField
              label="One-time code" size="small" autoComplete="one-time-code" fullWidth autoFocus
              value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputProps={{ inputMode: 'numeric' }}
              error={!!errors.otp} helperText={errors.otp || `We sent a code to ${email.trim()}.`} disabled={loggingIn}
            />
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <SecondaryButton size="small" onClick={logout} disabled={loggingIn}>Sign out</SecondaryButton>
          <PrimaryButton size="small" type="submit" loading={loggingIn}>{otpSent ? 'Sign in' : 'Send code'}</PrimaryButton>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
