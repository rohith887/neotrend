import { useRef, useState } from 'react';
import { Alert, Box, LinearProgress, TextField, Typography } from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import EditNoteIcon from '@mui/icons-material/EditNote';
import FlagCircleIcon from '@mui/icons-material/FlagCircle';
import { createInteraction } from '../../api/leads.js';
import { completeCounseling } from '../../api/counselor.js';
import { useDispositions } from '../../api/useDispositions.js';
import { useCounselor } from '../../context/CounselorContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import PrimaryButton from '../../ui/mui/PrimaryButton.jsx';
import SecondaryButton from '../../ui/mui/SecondaryButton.jsx';
import AppDialog from '../../ui/mui/AppDialog.jsx';
import MentionInput from '../MentionInput.jsx';
import Surface, { SurfaceTitle } from '../journey/Surface.jsx';
import { withSectionBoundary } from '../ErrorBoundary.jsx';

/* The Home action dock: two separate cards.
     Log this call      disposition, callback, remarks, Log remark
     Finish counseling  a distinct, confirmed step that opens Registration
   Logging a call or remark never finishes counseling; that only happens through
   the confirmation dialog in the second card. Both cards use the existing APIs
   and validation exactly as the earlier single panel did. */

const KOLKATA_TIMEZONE = 'Asia/Kolkata';

const businessClock = (timezone = KOLKATA_TIMEZONE) => new Intl.DateTimeFormat('sv-SE', {
  timeZone: timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
}).format(new Date());

export function LogCallCard({ lead, onChanged }) {
  const { resetCallStatus, bumpInteraction, activeCall } = useCounselor();
  const { push } = useToast();
  const { dispositions, loading: dispLoading, error: dispError } = useDispositions('agent');

  const [dispositionId, setDispositionId] = useState('');
  const [remarks, setRemarks] = useState('');
  const [mentionIds, setMentionIds] = useState([]);
  const [callbackDate, setCallbackDate] = useState('');
  const [callbackTime, setCallbackTime] = useState('');
  const [callbackErrors, setCallbackErrors] = useState({ date: '', time: '' });
  const [submitting, setSubmitting] = useState(false);
  const dispositionIntent = useRef(null);
  const [saved, setSaved] = useState(false);

  const selectedDisp = dispositions.find((d) => d.id === dispositionId);
  const needsCallback = !!selectedDisp?.requiresCallback;
  const leadId = lead?._id ?? lead?.id;

  const handleSubmit = async () => {
    if (!dispositionId || !leadId) return;

    if (needsCallback) {
      const timezone = selectedDisp?.timezone || KOLKATA_TIMEZONE;
      const nextErrors = { date: '', time: '' };
      if (!callbackDate) nextErrors.date = 'Required';
      if (!callbackTime) nextErrors.time = 'Required';
      if (!nextErrors.date && !nextErrors.time
        && `${callbackDate} ${callbackTime}` <= businessClock(timezone)) {
        nextErrors.date = 'Callback date/time cannot be in the past';
      }
      if (nextErrors.date || nextErrors.time) {
        setCallbackErrors(nextErrors);
        return;
      }
    }

    setCallbackErrors({ date: '', time: '' });
    setSubmitting(true);
    try {
      await createInteraction({
        leadId,
        dispositionId,
        remarks: remarks.trim() || undefined,
        mentions: mentionIds.length ? mentionIds : undefined,
        callbackDate: callbackDate || undefined,
        callbackTime: callbackTime || undefined,
        callId: activeCall?.id || undefined,
      }, dispositionIntent);
      push('Remark logged successfully', 'success');
      resetCallStatus();
      bumpInteraction?.();
      setRemarks(''); setMentionIds([]); setCallbackDate(''); setCallbackTime('');
      setCallbackErrors({ date: '', time: '' }); setDispositionId('');
      setSaved(true);
      await Promise.resolve().then(() => onChanged?.()).catch(() => {});
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      if (err?.response?.status === 409) {
        Promise.resolve().then(() => onChanged?.()).catch(() => {});
      }
      push(err?.response?.data?.message || 'Failed to log remark', 'danger');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Surface data-dock-card="log-call" sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <SurfaceTitle icon={<EditNoteIcon sx={{ fontSize: 16 }} />} title="Log this call" />
      {dispError && <Alert severity="warning" sx={{ py: 0 }}>{dispError}</Alert>}
      <TextField
        select
        label="Disposition"
        value={dispositionId}
        onChange={(e) => { setDispositionId(e.target.value); setCallbackErrors({ date: '', time: '' }); }}
        disabled={dispLoading || submitting}
        slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
        fullWidth
        size="small"
      >
        <option value="">Select disposition</option>
        {dispositions.map((d) => <option key={d.id} value={d.id}>{d.label || d.name}</option>)}
      </TextField>

      {needsCallback && (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1, alignItems: 'start' }}>
          <TextField
            label="Callback date" type="date" size="small" required value={callbackDate}
            onChange={(e) => { setCallbackDate(e.target.value); setCallbackErrors((prev) => ({ ...prev, date: '' })); }}
            disabled={submitting} error={!!callbackErrors.date} helperText={callbackErrors.date}
            slotProps={{ inputLabel: { shrink: true }, input: { min: businessClock(selectedDisp?.timezone || KOLKATA_TIMEZONE).slice(0, 10), sx: { minWidth: 0 } } }}
            fullWidth sx={{ minWidth: 0 }}
          />
          <TextField
            label="Callback time" type="time" size="small" required value={callbackTime}
            onChange={(e) => { setCallbackTime(e.target.value); setCallbackErrors((prev) => ({ ...prev, time: '' })); }}
            disabled={submitting} error={!!callbackErrors.time} helperText={callbackErrors.time || selectedDisp?.timezone || KOLKATA_TIMEZONE}
            slotProps={{ inputLabel: { shrink: true }, input: { sx: { minWidth: 0 } } }}
            fullWidth sx={{ minWidth: 0 }}
          />
        </Box>
      )}

      {submitting && <LinearProgress />}

      <MentionInput
        label="Remarks"
        placeholder="Notes from the call. Type @ to mention a teammate."
        value={remarks}
        onChange={(next, ids) => { setRemarks(next); setMentionIds(ids); }}
        disabled={submitting}
        minRows={3}
      />
      <PrimaryButton fullWidth startIcon={<CheckCircleIcon sx={{ fontSize: 15 }} />} onClick={handleSubmit}
        disabled={submitting || !dispositionId} loading={submitting}>
        {submitting ? 'Saving…' : 'Log remark'}
      </PrimaryButton>
      <Typography sx={{ fontSize: 11.5, color: saved ? 'success.main' : 'text.disabled', textAlign: 'center' }}>
        {saved ? 'Saved' : 'Logging a call does not finish counseling.'}
      </Typography>
    </Surface>
  );
}

export function FinishCounselingCard({ lead, readiness = [], onFinished, onContinue }) {
  const { bumpInteraction } = useCounselor();
  const { push } = useToast();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const done = lead?.counselingStatus === 'completed';
  const leadId = lead?._id ?? lead?.id;
  const finishedOn = lead?.counselingCompletedAt ? new Date(lead.counselingCompletedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;

  const finish = async () => {
    if (done || !leadId || finishing) return;
    setFinishing(true);
    try {
      await completeCounseling(leadId);
      push('Counseling completed. Student is now eligible for Registration.', 'success');
      bumpInteraction?.();
      setConfirmOpen(false);
      onFinished?.();
    } catch (err) {
      push(err?.response?.data?.message || 'Failed to complete counseling', 'danger');
    } finally {
      setFinishing(false);
    }
  };

  return (
    <Surface data-dock-card="finish-counseling" sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <SurfaceTitle icon={<FlagCircleIcon sx={{ fontSize: 16 }} />} title="Finish counseling" />
      {done ? (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'success.main' }}>
            <CheckCircleIcon sx={{ fontSize: 20 }} />
            <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>Counseling finished{finishedOn ? ` on ${finishedOn}` : ''}</Typography>
          </Box>
          <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>This student is eligible for Registration. Further work happens in My Students.</Typography>
          {onContinue && <SecondaryButton fullWidth onClick={onContinue}>Continue in My Students</SecondaryButton>}
        </>
      ) : (
        <>
          <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>
            When the conversation is done, finish counseling to make this student eligible for Registration.
          </Typography>
          {readiness.length > 0 && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
              {readiness.map((row) => (
                <Box key={row.label} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
                  <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>{row.label}</Typography>
                  <Typography sx={{ fontSize: 12, fontWeight: 600, textAlign: 'right' }}>{row.value}</Typography>
                </Box>
              ))}
            </Box>
          )}
          <SecondaryButton fullWidth color="success" data-finish-counseling onClick={() => setConfirmOpen(true)} disabled={finishing}>
            Finish counseling
          </SecondaryButton>
        </>
      )}
      <AppDialog open={confirmOpen} onClose={() => !finishing && setConfirmOpen(false)} title="Finish counseling?" size="sm"
        footer={(
          <>
            <SecondaryButton onClick={() => setConfirmOpen(false)} disabled={finishing}>Cancel</SecondaryButton>
            <PrimaryButton onClick={finish} loading={finishing} disabled={finishing} data-confirm-finish-counseling>Yes, finish counseling</PrimaryButton>
          </>
        )}>
        <Typography sx={{ fontSize: 13.5 }}>
          This marks counseling as complete and makes the student eligible for Registration. Logging a call does not do this; only this confirmation does.
        </Typography>
      </AppDialog>
    </Surface>
  );
}

/* Both cards, stacked, as one dock. */
function CounselorActionDock({ lead, readiness, onChanged, onContinue }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <LogCallCard lead={lead} onChanged={onChanged} />
      <FinishCounselingCard lead={lead} readiness={readiness} onFinished={onChanged} onContinue={onContinue} />
    </Box>
  );
}

export default withSectionBoundary(CounselorActionDock);
