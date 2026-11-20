import { keyframes } from '@emotion/react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, Chip, Divider, FormControlLabel, LinearProgress, TextField, Typography } from '@mui/material';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import CallMadeIcon from '@mui/icons-material/CallMade';
import ChatBubbleIcon from '@mui/icons-material/ChatBubble';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import InfoIcon from '@mui/icons-material/Info';
import PhoneCallbackIcon from '@mui/icons-material/PhoneCallback';
import { CALL_ACTIVE, CALL_STATUS, useAgent } from '../context/AgentContext.jsx';
import { useDispositions } from '../api/useDispositions.js';
import client from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { profileCompleteOf, REQUIRED_PROFILE_FIELDS } from '../utils/leadProfile.js';
import MentionInput from './MentionInput.jsx';

// The server supplies the ordered Agent catalog and its field requirements.
// Qualification is an independent opt-in decision, never implied by an outcome.
const businessClock = (timezone = 'Asia/Kolkata') => new Intl.DateTimeFormat('sv-SE', {
  timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(new Date());

// TEMPORARY: keep in sync with CONNECTED_CALL_EVIDENCE_REQUIRED in
// server/src/services/interaction.service.js. Set this to true once the dialer
// provides answered-call evidence; the backend remains the enforcement point.
const CONNECTED_CALL_EVIDENCE_REQUIRED = false;

const fadeIn = keyframes({
  from: { opacity: 0, transform: 'translateY(-3px)' },
  to: { opacity: 1, transform: 'none' },
});

const blank = () => ({
  qualifyForCounselor: false,
  applicationId: '',
  dispositionId:   '',
  dispositionName: '',
  interestLevel:   '',
  callbackDate:    '',
  callbackTime:    '',
  reason:          '',
  otherReason:     '',
  remarks:         '',
  mentions:        [],
});

// User-facing label for each disposition field — used to explain exactly
// what is missing when submission is blocked.
const DISP_FIELD_LABELS = {
  dispositionId:   'Disposition',
  interestLevel:   'Priority',
  callbackDate:    'Date',
  callbackTime:    'Time',
  reason:          'Reason',
  otherReason:     'Other Reason',
  remarks:         'Remarks / Drop Reason',
};

// ── Small helpers ─────────────────────────────────────────────────
// Section divider with label
const FormSection = ({ icon, title, optional = false, sx }) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, mt: 2, mb: 1, ...sx }}>
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        fontSize: 11,
        fontWeight: 700,
        color: 'text.secondary',
        textTransform: 'uppercase',
        letterSpacing: '.06em',
      }}
    >
      {icon && (
        <Box component="span" sx={{ display: 'inline-flex', color: 'primary.main' }} aria-hidden="true">
          {icon}
        </Box>
      )}
      {title}
      {optional && (
        <Box component="span" sx={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0, color: 'text.disabled', fontSize: 11, ml: 0.5 }}>
          (Optional)
        </Box>
      )}
    </Box>
    <Divider />
  </Box>
);

// One-tap remark presets (agent workspace). They only fill the free-text
// remarks field; nothing new is sent to the API.
const QUICK_REMARKS = ['Did not pick up', 'Switched off', 'Asked to call later'];

// Mirrors NEVER_REQUIRES_CALLBACK in server/src/services/interaction.service.js:
// the server never schedules a callback for these, so never ask for a date.
const NEVER_REQUIRES_CALLBACK = new Set(['RNR']);

// "RNR #5": the attempt this RNR will be, from the lifetime `total` that
// GET /interactions/rnr-limits already returns. Display + remark text only.
const rnrAttemptLabelOf = (limits) => {
  const total = Number(limits?.total);
  return Number.isFinite(total) && total >= 0 ? `RNR #${total + 1}` : null;
};

// "RNR #5 — Did not pick up" (prefix skipped if the agent already typed it).
function remarkTextOf(form, remarkPrefix) {
  const text = form.remarks.trim();
  if (!remarkPrefix || text.startsWith(remarkPrefix)) return text;
  return [remarkPrefix, text].filter(Boolean).join(' — ');
}

// ── Build clean submission payload ────────────────────────────────
// API contract unchanged — only maps the visible fields into the
// payload keys the backend already accepts. `remarkPrefix` (e.g. "RNR #5")
// is prepended to the free-text remarks on the client only.
const buildPayload = (form, cfg, { remarkPrefix = null } = {}) => ({
  catalog: 'agent', dispositionId: form.dispositionId, dispositionName: form.dispositionName,
  ...(cfg.priority ? { qualifyForCounselor: true, interestLevel: form.interestLevel } : {}),
  ...(cfg.schedule ? { callbackDate: form.callbackDate, callbackTime: form.callbackTime } : {}),
  ...(cfg.applicationContext && form.applicationId ? { applicationId: form.applicationId } : {}),
  ...(remarkTextOf(form, remarkPrefix) ? { remarks: remarkTextOf(form, remarkPrefix) } : {}),
  ...(form.mentions.length ? { mentions: form.mentions } : {}),
});

// ── Validation ────────────────────────────────────────────────────
const validate = (form, cfg, timezone) => {
  const errors = {};
  if (!form.dispositionId) errors.dispositionId = 'Required';
  if (cfg?.priority && !form.interestLevel) errors.interestLevel = 'Required';
  if (cfg?.schedule) {
    if (!form.callbackDate) errors.callbackDate = 'Required';
    if (!form.callbackTime) errors.callbackTime = 'Required';
    if (form.callbackDate && form.callbackTime && `${form.callbackDate} ${form.callbackTime}` <= businessClock(timezone)) {
      errors.callbackDate = 'Callback date/time cannot be in the past';
    }
  }
  return errors;
};
// ─────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────
const DispositionForm = forwardRef(function DispositionForm({
  profileForm,
  profileDirty,
  onSaveProfile,
  onDispositionChange,
  onFormStateChange,
  // Agent workspace extras (off by default so other desks are unchanged):
  heading = null,           // section heading above the disposition picker
  afterFields = null,       // node rendered after the remarks (e.g. Hand off to counselor)
  quickRemarks = false,     // preset remark chips
  rnrAttemptLabel = false,  // show "RNR #N" and prepend it to the saved remark
  children,
}, ref) {
  const { submitCall, lead, activeCall, callStatus, interactionVersion } = useAgent();
  const { push } = useToast();

  const { dispositions, interestLevels, loading: loadingOpts, error: optsError } = useDispositions('agent');

  const [form,       setForm]       = useState(blank());
  const [errors,     setErrors]     = useState({});
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [applications, setApplications] = useState({ rows: [], loading: false, error: null, pages: 0 });
  const [applicationPage, setApplicationPage] = useState(1);
  const [applicationRetry, setApplicationRetry] = useState(0);

  // ── RNR limits state ────────────────────────────────────────────
  const [rnrLimits, setRnrLimits]       = useState(null);
  const [rnrLimitsLoading, setRnrLimitsLoading] = useState(false);

  const noLead      = !lead;
  const coreDispositions = dispositions;
  const selectedDisp = dispositions.find(d => d.id === form.dispositionId) ?? null;
  const cfg = selectedDisp ? { priority: form.qualifyForCounselor, schedule: !!selectedDisp.requiresCallback && !NEVER_REQUIRES_CALLBACK.has(selectedDisp.name),
    time: true, reason: false, remarksReq: false, applicationContext: !!selectedDisp.applicationContext } : null;
  const schedule = cfg?.schedule ? { icon: <CalendarMonthIcon sx={{ fontSize: 13 }} />,
    title: selectedDisp.code === 'CALL_BACK_REQUESTED' ? 'Schedule Callback' : 'Schedule Follow-up' } : null;

  useEffect(() => { setForm(blank()); setErrors({}); setApplicationPage(1); }, [lead?._id]);
  useEffect(() => {
    if (!lead?._id || !cfg?.applicationContext) { setApplications({ rows: [], loading: false, error: null, pages: 0 }); return; }
    let cancelled = false;
    setApplications({ rows: [], loading: true, error: null, pages: 0 });
    client.get(`/leads/${lead._id}/applications`, { params: { page: applicationPage, limit: 20 } }).then(({ data }) => {
      if (!cancelled) setApplications({ rows: data.data?.applications || [], pages: data.data?.pages || 0, loading: false, error: null });
    }).catch(error => {
      if (!cancelled) setApplications({ rows: [], pages: 0, loading: false, error: error.response?.data?.message || 'Could not load applications' });
    });
    return () => { cancelled = true; };
  }, [lead?._id, cfg?.applicationContext, applicationPage, applicationRetry]);

  // Fetch RNR limits from backend when the RNR disposition is selected. Not
  // Reachable has its own independent daily allowance, tracked server-side.
  // Re-fetches after every successful interaction (interactionVersion bump)
  // so the counter stays current.
  useEffect(() => {
    if (selectedDisp?.name !== 'RNR' || !lead?._id) {
      setRnrLimits(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setRnrLimitsLoading(true);
      try {
        const { data } = await client.get(`/interactions/rnr-limits?leadId=${lead._id}`);
        if (!cancelled) setRnrLimits(data.data);
      } catch {
        if (!cancelled) setRnrLimits(null);
      } finally {
        if (!cancelled) setRnrLimitsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [selectedDisp?.name, lead?._id, interactionVersion]);

  // Mandatory student-profile fields (shared with the profile panel). Whether
  // they gate submission is a per-disposition business rule read from the
  // backend disposition record (requiresProfile) — only 'Interested' sets it.
  const profileRequired = !!form.qualifyForCounselor;
  const profileComplete = profileCompleteOf(profileForm);
  const missingProfileFields = (profileForm ? REQUIRED_PROFILE_FIELDS : [])
    .filter(({ key }) => {
      const v = profileForm[key];
      return typeof v === 'string' ? !v.trim() : !v;
    })
    .map((f) => f.label);

  // Success-green submit only once the form passes live validation AND — when
  // the disposition requires it — the mandatory student profile is complete.
  // RNR is also blocked once the 3-per-day limit is hit.
  const dispValid = Object.keys(validate(form, cfg, selectedDisp?.timezone)).length === 0;
  const isRnrBlocked = selectedDisp?.name === 'RNR' && !!rnrLimits?.isBlocked;
  const rnrAttempt = rnrAttemptLabel && selectedDisp?.name === 'RNR' ? rnrAttemptLabelOf(rnrLimits) : null;
  const connectedEvidenceReady = selectedDisp?.code !== 'CONNECTED'
    || !CONNECTED_CALL_EVIDENCE_REQUIRED || !!activeCall?.id;
  const formReady = !!cfg && dispValid && (!profileRequired || profileComplete) && !isRnrBlocked
    && connectedEvidenceReady && !applications.loading && !applications.error;

  // ── Expose submit handler + state to parent (AgentWorkspace) ─────
  const handleSubmit = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (noLead || submittingRef.current || !cfg || applications.loading || applications.error || !connectedEvidenceReady) return;

    // ── Gate 1: the disposition form must be fully valid ──────────
    const errs = validate(form, cfg, selectedDisp?.timezone);
    if (Object.keys(errs).length) {
      setErrors(errs);
      const missingList = Object.keys(errs)
        .map((k) => `• ${DISP_FIELD_LABELS[k] ?? k}`)
        .join('\n');
      push(
        `Complete the disposition form before submitting.\n\nMissing:\n${missingList}`,
        'danger',
        4500
      );
      return;
    }

    // ── Gate 2: mandatory student profile (only when the decision
    // requires it — currently 'Interested'). Callback / RNR / Not Interested
    // submit even with an incomplete profile. Mirrors the backend gate.
    if (profileRequired && !profileComplete) {
      const missingList = missingProfileFields.map((f) => `• ${f}`).join('\n');
      push(
        `Complete the student profile before submitting the disposition.\n\nMissing:\n${missingList}`,
        'danger',
        4500
      );
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    let result;
    let freshRnrLimits = null;
    try {

      // ── Gate 2.5: RNR retry rule (server is the source of truth;
      // this is a UX pre-check to avoid an unnecessary round-trip). ──
      if (selectedDisp?.name === 'RNR' && lead?._id) {
        try {
          const { data } = await client.get(`/interactions/rnr-limits?leadId=${lead._id}`);
          freshRnrLimits = data.data ?? null;
          if (data.data?.isBlocked) {
              push(data.data.reason, 'danger', 4500);
            setRnrLimits(data.data);
            return;
          }
        } catch { /* proceed — backend will enforce */ }
      }

      // Persist any pending profile edits together with the disposition.
      if (profileDirty) {
        const saved = await onSaveProfile?.();
        if (!saved) return;
      }

      const remarkPrefix = rnrAttemptLabel && selectedDisp?.name === 'RNR'
        ? rnrAttemptLabelOf(freshRnrLimits ?? rnrLimits)
        : null;
      const payload = buildPayload(form, cfg, { remarkPrefix });
      result = await submitCall(payload);
    } catch (error) {
      push(error.response?.data?.message || error.message || 'Could not save disposition', 'danger');
    } finally {
      setSubmitting(false); submittingRef.current = false;
    }

    if (result?.success) {
      setForm(blank());
      setErrors({});
      onDispositionChange?.(null);
    }
  };

  useImperativeHandle(ref, () => ({ submit: handleSubmit }), [handleSubmit]);

  useEffect(() => {
    onFormStateChange?.({
      formReady,
      isRnrBlocked,
      noLead,
      callStatus,
      submitting,
      selectedDispName: selectedDisp?.name ?? null,
    });
  }, [formReady, isRnrBlocked, noLead, callStatus, submitting, selectedDisp?.name, onFormStateChange]);

  // ── Field change handler ──────────────────────────────────────
  const set = (field) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setErrors((prev) => ({ ...prev, [field]: undefined }));

    if (field === 'dispositionId') {
      const disp = dispositions.find((d) => d.id === value);
      setApplicationPage(1);
      setForm({ ...blank(), dispositionId: value, dispositionName: disp?.name ?? '' });
      setErrors({});
      onDispositionChange?.(disp?.name ?? null);
      return;
    }

    setForm((prev) => ({ ...prev, [field]: value }));
  };

  // Remarks use the mention-aware field: it updates the text AND resolves the
  // @mention user ids in one shot.
  const setRemarks = (value, mentionIds) => {
    setErrors((prev) => ({ ...prev, remarks: undefined }));
    setForm((prev) => ({ ...prev, remarks: value, mentions: mentionIds }));
  };

  // Preset chip fills the remarks field (appended if notes already exist,
  // never duplicated). Existing @mentions are kept.
  const addQuickRemark = (text) => {
    setErrors((prev) => ({ ...prev, remarks: undefined }));
    setForm((prev) => {
      const current = prev.remarks.trim();
      if (current.toLowerCase().includes(text.toLowerCase())) return prev;
      return { ...prev, remarks: current ? `${current}; ${text}` : text };
    });
  };

  // ── Render ────────────────────────────────────────────────────
  return (
    <Box component="form" onSubmit={handleSubmit} noValidate sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>

      {/* ── Form body (fills panel; only Remark History scrolls) ── */}
      <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflowY: 'auto', px: 1.5, pt: 0.875, pb: 0.5 }}>

        {/* Empty-state hint */}
        {noLead && (
          <Box sx={{ py: '40px', px: 3, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', gap: '6px', color: 'text.disabled' }}>
            <FactCheckIcon sx={{ fontSize: 34, opacity: 0.5 }} aria-hidden="true" />
            <Typography sx={{ fontSize: 14, fontWeight: 600, color: 'text.secondary' }}>No Lead Loaded</Typography>
            <Typography sx={{ fontSize: 12.5, color: 'text.disabled', maxWidth: 260, lineHeight: 1.5 }}>Fetch a lead to start logging a disposition.</Typography>
          </Box>
        )}

        {/* In-progress hint */}
        {lead && CALL_ACTIVE.has(callStatus) && (
          <Alert
            severity="info"
            sx={{ py: 0.25, px: 1.25, mb: 1.25, fontSize: 12.5, '& .MuiAlert-icon': { fontSize: 16, py: 0.25 } }}
            icon={<InfoIcon fontSize="small" />}
          >
            You can fill in the disposition while the call is active.
          </Alert>
        )}

        {/* API options load error */}
        {optsError && (
          <Alert severity="warning" sx={{ py: 0.25, px: 1.25, mb: 1.25, fontSize: 12.5, '& .MuiAlert-icon': { fontSize: 16, py: 0.25 } }}>
            {optsError} — using cached values.
          </Alert>
        )}

        {heading && (
          <FormSection icon={<PhoneCallbackIcon sx={{ fontSize: 13 }} />} title={heading} sx={{ mt: 0.25, mb: 1.25 }} />
        )}

        {/* ── Field: Disposition ─────────────────────────────────── */}
        <TextField
          select
          label="Disposition"
          required
          value={form.dispositionId}
          onChange={set('dispositionId')}
          disabled={noLead || submitting || loadingOpts}
          error={!!errors.dispositionId}
          helperText={errors.dispositionId}
          slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
          fullWidth
          sx={{ mt: 0, mb: 1.25 }}
        >
          <option value="">Select Disposition</option>
          {coreDispositions.map((d) => (
            <option key={d.id} value={d.id}>{d.label}</option>
          ))}
        </TextField>

        {/* ── Priority (qualification decision) ─────────────────────────────── */}
        {selectedDisp?.allowsQualification && <FormControlLabel
          control={<Checkbox checked={form.qualifyForCounselor} onChange={set('qualifyForCounselor')} disabled={submitting} size="small" />}
          label="Qualify student for counselor" sx={{ '& .MuiFormControlLabel-label': { fontSize: 12 } }}
        />}
        {CONNECTED_CALL_EVIDENCE_REQUIRED && selectedDisp?.code === 'CONNECTED' && !activeCall?.id && <Alert severity="info" sx={{ mb: 1 }}>Complete an answered call before recording Connected.</Alert>}
        {cfg?.applicationContext && <Box sx={{ mb: 1 }}>
          <TextField select fullWidth label="Application (optional)" value={form.applicationId} onChange={set('applicationId')}
            disabled={submitting || applications.loading || !!applications.error} slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
            helperText="Select the application this follow-up concerns, or keep it at student level.">
            <option value="">Student-level follow-up</option>
            {applications.rows.map(application => <option key={application._id} value={application._id}>{application.university?.institutionName || application._id} ? {application.status}</option>)}
          </TextField>
          {applications.loading && <LinearProgress />}
          {applications.error && <Alert severity="error">{applications.error}<Button onClick={() => setApplicationRetry(v => v + 1)}>Retry applications</Button></Alert>}
          {applications.pages > 1 && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Button disabled={applicationPage === 1 || submitting} onClick={() => { setForm(v => ({ ...v, applicationId: '' })); setApplicationPage(v => v - 1); }}>Previous applications</Button>
            <Typography variant="caption">{applicationPage} / {applications.pages}</Typography>
            <Button disabled={applicationPage >= applications.pages || submitting} onClick={() => { setForm(v => ({ ...v, applicationId: '' })); setApplicationPage(v => v + 1); }}>Next applications</Button>
          </Box>}
        </Box>}
        {cfg?.priority && (
          <Box sx={{ animation: `${fadeIn} 0.18s ease both` }}>
            <TextField
              select
              label="Priority"
              required
              value={form.interestLevel}
              onChange={set('interestLevel')}
              disabled={noLead || submitting}
              error={!!errors.interestLevel}
              helperText={errors.interestLevel}
              slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
              fullWidth
              sx={{ mb: 1.25 }}
            >
              <option value="">Select Priority</option>
              {interestLevels.map((l) => (
                <option key={l.code} value={l.code}>{l.label}</option>
              ))}
            </TextField>
          </Box>
        )}

        {/* ── Schedule (Callback: Date + Time · RNR: Date only) ──── */}
        {cfg?.schedule && schedule && (
          <Box sx={{ animation: `${fadeIn} 0.18s ease both` }}>
            <FormSection icon={schedule.icon} title={schedule.title} />

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: {
                  xs: 'minmax(0, 1fr)',
                  sm: cfg.time ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)',
                },
                gap: 1.5,
                alignItems: 'start',
                mb: 1.25,
              }}
            >
              <TextField
                type="date"
                label="Callback Date"
                required
                value={form.callbackDate}
                onChange={set('callbackDate')}
                disabled={noLead || submitting}
                error={!!errors.callbackDate}
                helperText={errors.callbackDate}
                slotProps={{
                  inputLabel: { shrink: true },
                  input: {
                    min: businessClock(selectedDisp?.timezone).slice(0, 10),
                    sx: { minWidth: 0 },
                  },
                }}
                fullWidth
                sx={{ minWidth: 0 }}
              />
              {cfg.time && (
                <TextField
                  type="time"
                  label="Callback Time"
                  required
                  value={form.callbackTime}
                  onChange={set('callbackTime')}
                  disabled={noLead || submitting}
                  error={!!errors.callbackTime}
                  helperText={errors.callbackTime || selectedDisp?.timezone || 'Asia/Kolkata'}
                  slotProps={{ inputLabel: { shrink: true }, input: { sx: { minWidth: 0 } } }}
                  fullWidth
                  sx={{ minWidth: 0 }}
                />
              )}
            </Box>
          </Box>
        )}

        {/* ── RNR Limits info ──────────────────────────────────── */}
        {selectedDisp?.name === 'RNR' && (rnrLimitsLoading || rnrLimits) && (
          <Box sx={{
            mt: 1.5, p: 1.5, borderRadius: 1.5,
            bgcolor: rnrLimits?.isBlocked ? 'error.light' : 'grey.50',
            border: 1, borderColor: rnrLimits?.isBlocked ? 'error.main' : 'divider',
          }}>
            {rnrLimitsLoading ? (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <LinearProgress sx={{ flex: 1 }} size="small" />
                <Typography variant="caption" color="text.disabled">Checking limits…</Typography>
              </Box>
            ) : rnrLimits ? (
              <Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                  {rnrAttempt && (
                    <Chip
                      size="small"
                      label={`Attempt ${rnrAttempt}`}
                      title="This RNR's attempt number for this lead. It is added to the start of the saved remark."
                      sx={{ height: 20, fontSize: 12, fontWeight: 700, color: 'text.primary', bgcolor: 'background.paper', border: 1, borderColor: 'divider' }}
                    />
                  )}
                  <Typography variant="caption" sx={{ fontWeight: 600 }}>
                    RNR {rnrLimits.usedToday} of {rnrLimits.maxPerDay} used today
                  </Typography>
                  <Box sx={{
                    ml: 'auto', height: 6, borderRadius: 3, width: 60,
                    bgcolor: 'grey.200', overflow: 'hidden',
                  }}>
                    <Box sx={{
                      height: '100%', borderRadius: 3,
                      width: `${(rnrLimits.usedToday / rnrLimits.maxPerDay) * 100}%`,
                      bgcolor: rnrLimits.isBlocked ? 'error.main' : 'primary.main',
                    }} />
                  </Box>
                </Box>
                {rnrLimits.isBlocked && (
                  <Typography variant="caption" color="error.main" sx={{ fontWeight: 500 }}>
                    {rnrLimits.reason}
                  </Typography>
                )}
              </Box>
            ) : null}
          </Box>
        )}

        {/* ── Reason (Not Interested) ────────────────────────────── */}
        {/* ── Section: Remarks / Reason for Drop ──────────────── */}
        {cfg && (
          <Box sx={{ animation: `${fadeIn} 0.18s ease both` }}>
            <FormSection
              icon={<ChatBubbleIcon sx={{ fontSize: 13 }} />}
              title={selectedDisp?.name === 'Drop Lead' ? 'Reason for Drop' : 'Remarks / Call Notes'}
              optional={!cfg.remarksReq}
            />

            {quickRemarks && (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 1 }} role="group" aria-label="Quick remarks">
                {QUICK_REMARKS.map((text) => (
                  <Chip
                    key={text}
                    label={text}
                    size="small"
                    variant="outlined"
                    clickable
                    onClick={() => addQuickRemark(text)}
                    disabled={noLead || submitting}
                    sx={{ height: 26, fontSize: 12, fontWeight: 600, color: 'text.secondary', borderColor: 'divider', '&:hover': { borderColor: 'primary.main', color: 'primary.main' } }}
                  />
                ))}
              </Box>
            )}

            <MentionInput
              label={selectedDisp?.name === 'Drop Lead' ? 'Reason for Drop' : 'Remarks'}
              required={cfg.remarksReq}
              placeholder={
                selectedDisp?.name === 'Drop Lead'
                  ? 'Explain why this lead is being dropped — it stays assigned and can be revived later.'
                  : 'Enter call notes, observations, or any additional context… (type @ to mention a teammate)'
              }
              value={form.remarks}
              onChange={setRemarks}
              disabled={noLead || submitting}
              error={!!errors.remarks}
              helperText={errors.remarks}
              minRows={3}
              size="medium"
            />
            {rnrAttempt && (
              <Typography sx={{ mt: 0.5, fontSize: 12, color: 'text.secondary', wordBreak: 'break-word' }}>
                Saved as: <Box component="span" sx={{ fontWeight: 600, color: 'text.primary' }}>{remarkTextOf(form, rnrAttempt)}</Box>
              </Typography>
            )}
          </Box>
        )}

        {afterFields}

        {children}

      </Box>
    </Box>
  );
});

export default DispositionForm;