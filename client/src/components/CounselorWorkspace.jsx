import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, Chip, Grid, LinearProgress, Skeleton, TextField, Tooltip, Typography } from '@mui/material';
import AddCircleIcon from '@mui/icons-material/AddCircle';
import BadgeIcon from '@mui/icons-material/Badge';
import FlightTakeoffIcon from '@mui/icons-material/FlightTakeoff';
import PaymentIcon from '@mui/icons-material/Payment';
import PersonIcon from '@mui/icons-material/Person';
import PublicIcon from '@mui/icons-material/Public';
import SaveIcon from '@mui/icons-material/Save';
import { useCache } from '../context/CacheContext.jsx';
import StageNotices, { isStageReadOnly } from './journey/StageNotices.jsx';
import { fetchLeadById } from '../api/leads.js';
import { useBlocker } from 'react-router-dom';
import AppDialog from '../ui/mui/AppDialog.jsx';
import SchoolIcon from '@mui/icons-material/School';
import client, { writeWithReceipt } from '../api/client.js';
import { fetchRegistrationDetail, updateRegistration } from '../api/counselor.js';
import { useLookups } from '../api/useLookups.js';
import { useCounselor } from '../context/CounselorContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { fromLeadCounselor } from '../utils/counselorProfile.js';
import PrimaryButton from '../ui/mui/PrimaryButton.jsx';
import SecondaryButton from '../ui/mui/SecondaryButton.jsx';
import StatusChip from '../ui/mui/StatusChip.jsx';

/* ==========================================================================
   COUNSELOR JOURNEY SCREENS — the per-student screens that more than one view
   shares: Overview, Counseling, Registration, Payments and Visa. They are
   rendered through the shared journey (journey/useStudentJourney); this file
   holds no workspace layout of its own.
   ========================================================================== */

const fmtDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
};

const EDUCATION_LEVELS = ['High School', "Bachelor's Degree", "Master's Degree", "Doctorate / PhD", 'Diploma', 'Other'];
const GENDERS = ['Male', 'Female', 'Other'];
const MARITAL = ['Married', 'Unmarried', 'Other'];

const buildIntakeOptions = () => {
  const year = new Date().getFullYear();
  const options = [];
  for (let y = year; y <= year + 2; y += 1) {
    options.push(`Fall ${y}`);
    options.push(`Spring ${y + 1}`);
  }
  return options;
};
const INTAKE_OPTIONS = buildIntakeOptions();

const REG_OPTIONS = [
  { label: 'Not Started', value: 'not-started' },
  { label: 'Registration Pending', value: 'registration-pending' },
  { label: 'Agreement Pending', value: 'agreement-pending' },
  { label: 'Fee Pending', value: 'fee-pending' },
  { label: 'Fee Received', value: 'fee-received' },
  { label: 'Submitted', value: 'submitted' },
  { label: 'Completed', value: 'completed' },
  { label: 'Failed', value: 'failed' },
  { label: 'Cancelled', value: 'cancelled' },
];

const AGREEMENT_OPTIONS = [
  { label: 'Not Started', value: 'not-started' },
  { label: 'Pending', value: 'pending' },
  { label: 'Signed', value: 'signed' },
];

const FEE_STATUS_OPTIONS = [
  { label: 'Not Applicable', value: 'not-applicable' },
  { label: 'Pending', value: 'pending' },
  { label: 'Received', value: 'received' },
];

const VISA_OPTIONS = [
  { label: 'Not Started',         value: '' },
  { label: 'Gathering Docs',      value: 'gathering' },
  { label: 'Application Filed',   value: 'filed' },
  { label: 'Interview Scheduled', value: 'interview' },
  { label: 'Visa Received',       value: 'received' },
  { label: 'Visa Denied',         value: 'denied' },
];

/* ── Shared layout helpers ──────────────────────────────────────────────── */

function SectionTitle({ icon, title }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: 13, fontWeight: 700, letterSpacing: '-0.01em', color: 'text.primary', mb: 0.75 }}>
      <Box component="span" sx={{ display: 'inline-flex', color: 'primary.main' }}>{icon}</Box>
      {title}
      <Box sx={{ flex: 1, height: '1px', bgcolor: 'divider', ml: 0.5 }} />
    </Box>
  );
}

function SubHeading({ children }) {
  return (
    <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: 'text.disabled', textTransform: 'uppercase', letterSpacing: '0.05em', mt: 2.5, mb: 1 }}>{children}</Typography>
  );
}

// A tinted, bordered panel that groups one topic's fields into a visually
// distinct block — used so a dense stack of form fields (Personal Info,
// Registration, Documents, etc.) reads as a set of premium CRM cards rather
// than a flat, uncontained list of inputs.
function SectionCard({ children, sx }) {
  return (
    <Box sx={{
      border: 1, borderColor: 'divider', borderRadius: 2,
      bgcolor: 'grey.50', p: { xs: 1, md: 1.25 },
      ...sx,
    }}>
      {children}
    </Box>
  );
}

function InfoRow({ label, value, width }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, py: 0.25, ...width }}>
      <Typography sx={{ fontSize: 11.5, color: 'text.disabled', flexShrink: 0 }}>{label}</Typography>
      <Tooltip title={value && value !== '—' ? String(value) : ''} arrow placement="top">
        <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: 'text.primary', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value || '—'}</Typography>
      </Tooltip>
    </Box>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   OVERVIEW — the counseling workspace, organized into scannable sections:
   Summary → Personal → Academic → Preferences → Notes → Handoff.
   Saves via PATCH /api/leads/:id using only the fields present here.
   ═══════════════════════════════════════════════════════════════════════════ */

export function JourneyOverview({ lead, interactions, onSave, saving, onNavigate }) {
  const { push } = useToast();
  const { countries, universities, loadingCountries, loadingUniversities } = useLookups('');
  const { setActiveStudent } = useCounselor();
  const [form, setForm] = useState(null);
  const [localSaving, setLocalSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!lead) return;
    const f = fromLeadCounselor(lead);
    f.mobile = lead.mobile ?? lead.phone ?? '';
    f.email = lead.email ?? '';
    setForm(f);
  }, [lead]);

  const dirty = useMemo(() => {
    if (!form || !lead) return false;
    const current = fromLeadCounselor(lead);
    current.mobile = lead.mobile ?? lead.phone ?? '';
    current.email = lead.email ?? '';
    return JSON.stringify(form) !== JSON.stringify(current);
  }, [form, lead]);

  if (!lead || !form) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', py: 4 }}>
        <Skeleton variant="rounded" width="100%" height={400} />
      </Box>
    );
  }

  const setField = (key) => (e) => setForm((p) => ({ ...p, [key]: e.target.value }));
  const setSlot = (listKey, idx, field) => (e) => {
    const value = e.target.value;
    setForm((p) => ({ ...p, [listKey]: p[listKey].map((slot, i) => (i === idx ? { ...slot, [field]: value } : slot)) }));
  };

  const universitiesForSlot = (slotCountryId) => {
    const country = countries.find((c) => c.id === slotCountryId);
    const filtered = country ? universities.filter((u) => u.country === country.name) : universities;
    if (import.meta.env.DEV) {
      console.group('[CounselorWorkspace] universitiesForSlot');
      console.log('slotCountryId:', slotCountryId, typeof slotCountryId);
      console.log('matchedCountry:', country);
      console.log('countries sample:', countries.slice(0, 3));
      console.log('universities sample:', universities.slice(0, 3));
      console.log('universities total:', universities.length);
      console.log('filtered count:', filtered.length);
      console.log('country.name:', country?.name, typeof country?.name);
      if (universities.length > 0) {
        console.log('first uni country:', universities[0].country, typeof universities[0].country);
      }
      console.groupEnd();
    }
    return filtered;
  };

  const handleSave = async () => {
    setLocalSaving(true);
    try {
      const payload = {
        studentName:      form.studentName.trim(),
        middleName:       form.middleName?.trim() ?? '',
        mobile:           form.mobile?.trim() ?? '',
        email:            form.email?.trim() ?? '',
        intake:           form.intake,
        highestEducation: form.highestEducation,
        gender:           form.gender,
        dateOfBirth:      form.dateOfBirth?.trim() ?? '',
        maritalStatus:    form.maritalStatus?.trim() ?? '',
        collegeName:      form.collegeName.trim(),
        passingYear:      form.passingYear.trim(),
        workExperience:   form.workExperience.trim(),
        gpa:              form.gpa.trim(),
        countryOfEducation: form.countryOfEducation?.trim() ?? '',
        workQualifications: form.workQualifications?.trim() ?? '',
        countryPreferred: form.countryPreferred || null,
        source:           form.source || null,
        preferredCountries: (form.preferredCountries || [])
          .map((p, i) => ({ order: i + 1, country: p.country }))
          .filter((p) => p.country),
        preferredUniversities: (form.preferredUniversities || [])
          .map((p, i) => ({ order: i + 1, university: p.university }))
          .filter((p) => p.university),
      };
      const result = await onSave(payload);
      if (result) {
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    } catch {
      push('Failed to save changes', 'danger');
    } finally {
      setLocalSaving(false);
    }
  };

  const dispositionHistory = lead.dispositionHistory ?? [];

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* ── Record meta — Reference ID / Created / Updated only; Source,
             Owner and Status already live in the header pills above, so
             they aren't repeated here. ──────────────────────────────── */}
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 2, px: 0.25 }}>
        <InfoRow label="Reference ID" value={lead.referenceId} />
        <InfoRow label="Created At" value={fmtDate(lead.createdAt)} />
        <InfoRow label="Updated At" value={fmtDate(lead.updatedAt)} />
      </Box>

      {/* ── Personal Information ────────────────────────────── */}
      <SectionCard sx={{ bgcolor: 'background.paper' }}>
        <SectionTitle icon={<PersonIcon sx={{ fontSize: 14 }} />} title="Personal Information" />
        <Grid container spacing={1.75}>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField label="First Name" required size="small" fullWidth value={form.studentName} onChange={setField('studentName')} disabled={saving || localSaving} />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField label="Middle Name" size="small" fullWidth value={form.middleName} onChange={setField('middleName')} disabled={saving || localSaving} />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField label="Mobile" size="small" fullWidth value={form.mobile} onChange={setField('mobile')} disabled={saving || localSaving} />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField label="Email" size="small" fullWidth value={form.email} onChange={setField('email')} disabled={saving || localSaving} />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField label="Date of Birth" type="date" size="small" fullWidth value={form.dateOfBirth} onChange={setField('dateOfBirth')} disabled={saving || localSaving} slotProps={{ inputLabel: { shrink: true } }} />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField select label="Gender" size="small" fullWidth value={form.gender} onChange={setField('gender')} disabled={saving || localSaving} slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
              <option value="">— Select —</option>
              {GENDERS.map((o) => <option key={o} value={o}>{o}</option>)}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField select label="Marital Status" size="small" fullWidth value={form.maritalStatus} onChange={setField('maritalStatus')} disabled={saving || localSaving} slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
              <option value="">— Select —</option>
              {MARITAL.map((o) => <option key={o} value={o}>{o}</option>)}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField select label="Intake" size="small" fullWidth value={form.intake} onChange={setField('intake')} disabled={saving || localSaving} slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
              <option value="">— Select —</option>
              {INTAKE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
            </TextField>
          </Grid>
        </Grid>
      </SectionCard>

      {/* ── Academic Information ─────────────────────────────── */}
      <SectionCard sx={{ bgcolor: 'background.paper' }}>
        <SectionTitle icon={<SchoolIcon sx={{ fontSize: 14 }} />} title="Academic Information" />
        <Grid container spacing={1.75}>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField select label="Highest Education" size="small" fullWidth value={form.highestEducation} onChange={setField('highestEducation')} disabled={saving || localSaving} slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
              <option value="">— Select —</option>
              {EDUCATION_LEVELS.map((o) => <option key={o} value={o}>{o}</option>)}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField label="College Name" size="small" fullWidth value={form.collegeName} onChange={setField('collegeName')} disabled={saving || localSaving} />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField label="Passing Year" size="small" fullWidth value={form.passingYear} onChange={setField('passingYear')} disabled={saving || localSaving} />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField label="Work Experience" size="small" fullWidth value={form.workExperience} onChange={setField('workExperience')} disabled={saving || localSaving} />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField label="GPA / Percentage" size="small" fullWidth value={form.gpa} onChange={setField('gpa')} disabled={saving || localSaving} />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField label="Country of Education" size="small" fullWidth value={form.countryOfEducation} onChange={setField('countryOfEducation')} disabled={saving || localSaving} />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField label="Work Qualifications" size="small" fullWidth value={form.workQualifications} onChange={setField('workQualifications')} disabled={saving || localSaving} />
          </Grid>
        </Grid>
      </SectionCard>

      {/* ── Preferences ─────────────────────────────────────── */}
      <SectionCard sx={{ bgcolor: 'background.paper' }}>
        <SectionTitle icon={<PublicIcon sx={{ fontSize: 14 }} />} title="Study Preferences" />
        {[0, 1, 2].map((i) => {
          const slotCountry = form.preferredCountries[i]?.country;
          const uniOptions = universitiesForSlot(slotCountry);
          return (
            <Box key={i} sx={{ border: 1, borderColor: 'divider', borderRadius: 1.5, bgcolor: 'background.paper', px: 1.5, py: 1, mb: i < 2 ? 1 : 0 }}>
              <Typography sx={{ fontSize: 11, fontWeight: 700, color: 'text.disabled', textTransform: 'uppercase', letterSpacing: '0.05em', mb: 0.75 }}>Preference {i + 1}</Typography>
              <Grid container spacing={1.75}>
                <Grid size={{ xs: 12, md: 6 }}>
                  <TextField select label={`Country ${i + 1}`} size="small" fullWidth value={slotCountry} onChange={setSlot('preferredCountries', i, 'country')} disabled={saving || localSaving || loadingCountries} slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
                    <option value="">— Select —</option>
                    {countries.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </TextField>
                </Grid>
                <Grid size={{ xs: 12, md: 6 }}>
                  <TextField select label={`University ${i + 1}`} size="small" fullWidth value={form.preferredUniversities[i]?.university} onChange={setSlot('preferredUniversities', i, 'university')} disabled={saving || localSaving || loadingUniversities} slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
                    <option value="">— Select —</option>
                    {uniOptions.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </TextField>
                </Grid>
              </Grid>
            </Box>
          );
        })}
      </SectionCard>

      {/* ── Counseling Notes (latest remarks, read-only) ────── */}
      {/* <Box>
        <SectionTitle icon={<FormatQuoteIcon sx={{ fontSize: 14 }} />} title="Counseling Notes" />
        {(() => {
          const notes = [...(interactions ?? [])]
            .filter((it) => it.remarks && it.remarks.trim())
            .sort((a, b) => new Date(b.calledAt) - new Date(a.calledAt))
            .slice(0, 3);
          if (notes.length === 0) {
            return (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Typography sx={{ fontSize: 12.5, color: 'text.disabled' }}>
                  No counseling notes yet.
                </Typography>
                {onNavigate && (
                  <SecondaryButton size="small" onClick={() => onNavigate('counseling')} sx={{ fontSize: 11.5, textTransform: 'none', minHeight: 0, py: 0.25 }}>
                    Log a remark
                  </SecondaryButton>
                )}
              </Box>
            );
          }
          return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
              {notes.map((n, i) => (
                <Box key={n._id || i} sx={{ borderLeft: 2, borderColor: 'divider', pl: 1.25, py: 0.25 }}>
                  <Typography sx={{ fontSize: 12.5, color: INK, lineHeight: 1.5 }}>{n.remarks}</Typography>
                  <Typography sx={{ fontSize: 10.5, color: 'text.disabled', mt: 0.25 }}>
                    {[n.disposition?.name || n.dispositionName, fmtDateTime(n.calledAt)].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>
              ))}
            </Box>
          );
        })()}
      </Box> */}

      {/* ── Agent Handoff / Disposition History ─────────────── */}
      {/* <Box>
        <SectionTitle icon={<HistoryIcon sx={{ fontSize: 14 }} />} title="Agent Handoff" />
        {dispositionHistory.length === 0 ? (
          <Typography sx={{ fontSize: 12.5, color: 'text.disabled', py: 1 }}>No disposition history recorded yet.</Typography>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {dispositionHistory.map((dh, i) => (
              <Box key={i} sx={{ py: 0.875, display: 'flex', flexDirection: 'column', gap: '3px', borderTop: i === 0 ? 0 : 1, borderColor: 'divider' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: INK }}>{dh.dispositionName || '—'}</Typography>
                  <Typography sx={{ fontSize: 11, color: 'text.disabled' }}>{fmtDateTime(dh.changedAt)}</Typography>
                </Box>
                {dh.note && <Typography sx={{ fontSize: 12, color: 'text.secondary', lineHeight: 1.5 }}>{dh.note}</Typography>}
                {dh.changedBy && (
                  <Typography sx={{ fontSize: 11, color: 'text.disabled' }}>
                    Changed by: {typeof dh.changedBy === 'object' ? [dh.changedBy.firstName, dh.changedBy.lastName].filter(Boolean).join(' ') : '—'}
                  </Typography>
                )}
              </Box>
            ))}
          </Box>
        )}
      </Box> */}

      {/* ── Save Footer ─────────────────────────────────────── */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 1.5, pt: 1, borderTop: 1, borderColor: 'divider' }}>
        <Typography component="span" sx={{ mr: 'auto', fontSize: 12, color: 'text.disabled' }}>
          {dirty ? 'Unsaved changes' : 'All changes saved'}
        </Typography>
        <PrimaryButton size="small" startIcon={<SaveIcon sx={{ fontSize: 13 }} />} onClick={handleSave} disabled={saving || localSaving || !dirty} loading={localSaving}>
          {localSaving ? 'Saving…' : 'Save Changes'}
        </PrimaryButton>
        {saved && <Typography sx={{ fontSize: 11, color: 'success.main' }}>Changes saved</Typography>}
      </Box>
    </Box>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   REGISTRATION — status + notes (counselor workflow stage)
   ═══════════════════════════════════════════════════════════════════════════ */

export function JourneyRegistration({ lead, onSave, onLeadUpdated, onContinue, saving, readOnly: viewOnly = false }) {
  const { push } = useToast();
  const { invalidate } = useCache();
  const { setActiveStudent } = useCounselor();
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  const readOnly = viewOnly || isStageReadOnly(lead, false);
  const [status, setStatus] = useState(lead.registrationStatus || 'not-started');
  const [regDate, setRegDate] = useState('');
  const [agreementStatus, setAgreementStatus] = useState('not-started');
  const [feeStatus, setFeeStatus] = useState('not-applicable');
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [localSaving, setLocalSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!lead?._id && !lead?.id) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchRegistrationDetail(lead._id ?? lead.id);
        if (cancelled) return;
        const registration = data.registration;
        setStatus(registration.status || 'not-started');
        setRegDate(registration.registrationDate ? registration.registrationDate.slice(0, 10) : '');
        setAgreementStatus(registration.agreementStatus || 'not-started');
        setFeeStatus(registration.feeStatus || 'not-applicable');
        setPayments(registration.payments ?? []);
      } catch {
        setStatus(lead.registrationStatus || 'not-started');
        setRegDate(lead.registrationDate ? lead.registrationDate.slice(0, 10) : '');
        setAgreementStatus(lead.agreementStatus || 'not-started');
        setFeeStatus(lead.feeStatus || 'not-applicable');
        setPayments(lead.registration?.payments ?? []);
      } finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [lead._id, lead.id]);

  const handleSave = useCallback(async (continueToApplications = false) => {
    if (readOnly || savingRef.current) return;
    if (status === 'completed') {
      const missing = [
        agreementStatus !== 'signed' && 'a signed agreement',
        !regDate && 'a registration date',
        feeStatus === 'pending' && 'the fee received (or marked not applicable)',
      ].filter(Boolean);
      if (missing.length) { setError(`To mark registration Completed, add ${missing.join(', ')}.`); return; }
    }
    savingRef.current = true;
    setLocalSaving(true); setError('');
    let committed = false;
    try {
      const id = lead._id ?? lead.id;
      const saved = await updateRegistration(id, {
        registrationStatus: status,
        registrationDate: regDate || null,
        agreementStatus,
        feeStatus,
      });
      committed = true;
      invalidate(key => key.startsWith('counselor-'));
      const merged = { ...lead, registrationStatus: saved.registration.status, registrationDate: saved.registration.registrationDate,
        agreementStatus: saved.registration.agreementStatus, feeStatus: saved.registration.feeStatus, lifecycleStage: saved.lead.lifecycleStage };
      // Re-read the student so the journey's eligibility (processingStages) is current.
      const fresh = await fetchLeadById(id).catch(() => null);
      const updated = fresh || merged;
      setActiveStudent(updated);
      onLeadUpdated?.(updated);
      if (continueToApplications) {
        const gate = fresh?.processingStages?.applications;
        if (gate?.eligible === false) throw new Error(gate.reason);
        onContinue?.();
      } else {
        push('Registration updated', 'success');
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    } catch (err) {
      setError(`${committed ? 'Registration saved; continuation could not be confirmed. ' : ''}${err?.response?.data?.message || err.message || 'Failed to update registration'}`);
    } finally { savingRef.current = false; setLocalSaving(false); }
  }, [lead, status, regDate, agreementStatus, feeStatus, readOnly, invalidate, push, setActiveStudent, onLeadUpdated, onContinue]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <StageNotices lead={lead} stage="registration" strict={false} />
      <SectionCard>
      <SectionTitle icon={<BadgeIcon sx={{ fontSize: 14 }} />} title="Registration" />
      <Typography sx={{ fontSize: 11.5, color: 'text.secondary', lineHeight: 1.4, mb: 0.75 }}>
        Track registration progress with TASA and the university.
      </Typography>
      {(localSaving || saving) && <LinearProgress sx={{ mb: 0.5 }} />}
      {error && <Alert severity="error" sx={{ mb: 0.75 }}>{error}</Alert>}
      <Grid container spacing={1} sx={{ mt: 0 }}>
        <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
          <TextField
            select label="Registration Status" size="small" fullWidth
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            disabled={localSaving || saving || readOnly}
            slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
          >
            {REG_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </TextField>
        </Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
          <TextField
            label="Registration Date" type="date" size="small" fullWidth
            value={regDate}
            onChange={(e) => setRegDate(e.target.value)}
            disabled={localSaving || saving || readOnly}
            slotProps={{ inputLabel: { shrink: true } }}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
          <TextField
            select label="Agreement Status" size="small" fullWidth
            value={agreementStatus}
            onChange={(e) => setAgreementStatus(e.target.value)}
            disabled={localSaving || saving || readOnly}
            slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
          >
            {AGREEMENT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </TextField>
        </Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
          <TextField
            select label="Fee Status" size="small" fullWidth
            value={feeStatus}
            onChange={(e) => setFeeStatus(e.target.value)}
            disabled={localSaving || saving || readOnly}
            slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
          >
            {FEE_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </TextField>
        </Grid>
      </Grid>

      {payments.length > 0 && (
        <Box>
          <SubHeading>Payment Records</SubHeading>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {payments.map((p, i) => (
              <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.75, px: 1.25, border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{p.paymentType || 'Fee'}</Typography>
                  <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
                    {p.amount ? `₹${Number(p.amount).toLocaleString('en-IN')}` : ''}
                    {p.status ? ` · ${p.status}` : ''}
                    {p.paidAt ? ` · Paid ${fmtDate(p.paidAt)}` : ''}
                  </Typography>
                </Box>
              </Box>
            ))}
          </Box>
        </Box>
      )}
      </SectionCard>

{!viewOnly && (<>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
        <PrimaryButton onClick={() => handleSave(false)} disabled={localSaving || saving || readOnly} startIcon={<SaveIcon sx={{ fontSize: 15 }} />} size="small">
          {localSaving ? 'Saving...' : 'Save'}
        </PrimaryButton>
        {onContinue && <PrimaryButton onClick={() => handleSave(true)} disabled={localSaving || saving || readOnly} size="small">Save &amp; Continue to Applications</PrimaryButton>}
        {saved && <Typography sx={{ fontSize: 11, color: 'success.main' }}>Saved</Typography>}
      </Box>
</>)}
    </Box>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   PAYMENTS — per-student payment records for the workspace
   ═══════════════════════════════════════════════════════════════════════════ */

const PAY_STATUS_LABELS = {
  'pending': 'Pending', 'link-sent': 'Link Sent', 'partially-paid': 'Partially Paid',
  'paid': 'Paid', 'failed': 'Failed', 'refunded': 'Refunded',
};

export function JourneyPayments({ lead, onContinue, onLeadUpdated, readOnly: viewOnly = false }) {
  const { push } = useToast();
  const { invalidate } = useCache();
  const [updates, setUpdates] = useState({});
  const [updating, setUpdating] = useState(false);
  const [continuing, setContinuing] = useState(false);
  const updateIntents = useRef({});
  const updateLock = useRef(false);
  const readOnly = viewOnly || lead?.processingAccess?.canAct === false;
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [paymentError, setPaymentError] = useState('');
  const [paymentLoadError, setPaymentLoadError] = useState(false);
  const [paymentPage, setPaymentPage] = useState(1);
  const [paymentPages, setPaymentPages] = useState(1);
  const paymentRequest = useRef(0);
  const paymentCreateKey = useRef(null);
  const paymentCreating = useRef(false);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ paymentType: 'Registration Fee', amount: '', dueDate: '', remarks: '' });
  const amountInvalid = form.amount !== '' && !(Number(form.amount) > 0);

  const hasPendingEdits = Object.keys(updates).length > 0 || Object.keys(updateIntents.current).length > 0 || saving || updating || showForm;
  const blocker = useBlocker(() => Boolean(onContinue) && hasPendingEdits);
  useEffect(() => {
    if (!onContinue || !hasPendingEdits) return undefined;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [onContinue, hasPendingEdits]);

  const leadId = lead?._id || lead?.id;

  const loadPayments = useCallback(async () => {
    if (!leadId) return;
    const request = ++paymentRequest.current;
    setLoading(true);
    setPaymentError('');
    setPaymentLoadError(false);
    try {
      const res = await client.get('/payments', { params: { leadId, page: paymentPage, limit: 50, sort: '-createdAt -_id' } });
      if (request !== paymentRequest.current) return;
      const all = res.data?.data?.payments || [];
      setPayments(all.filter((p) => String(p.lead) === String(leadId)));
      setPaymentPages(Math.max(1, res.data?.data?.pages || 1));
    } catch { if (request === paymentRequest.current) { setPaymentLoadError(true); setPaymentError('Could not load payment records. Retry to refresh.'); } }
    finally { if (request === paymentRequest.current) setLoading(false); }
  }, [leadId, paymentPage]);

  useEffect(() => { setPaymentPage(1); }, [leadId]);
  useEffect(() => { loadPayments(); return () => { paymentRequest.current++; }; }, [loadPayments]);

  const handleCreate = useCallback(async () => {
    if (!form.amount || Number(form.amount) <= 0 || paymentCreating.current) return;
    paymentCreating.current = true;
    paymentCreateKey.current ||= crypto.randomUUID();
    setSaving(true);
    try {
      const response = await writeWithReceipt('post', '/payments', {
        leadId,
        paymentType: form.paymentType,
        amount: Number(form.amount),
        dueDate: form.dueDate || undefined,
        remarks: form.remarks || undefined,
      }, paymentCreateKey.current);
      paymentCreateKey.current = null;
      invalidate(key => key.startsWith('counselor-'));
      const pending = response.data?.data?.propagation?.status === 'pending';
      push(pending ? 'Payment record saved; audit delivery pending.' : 'Payment record created', pending ? 'warning' : 'success');
      setShowForm(false);
      setForm({ paymentType: 'Registration Fee', amount: '', dueDate: '', remarks: '' });
      if (paymentPage === 1) await loadPayments();
      else setPaymentPage(1);
    } catch (err) {
      push(err?.response?.data?.message || 'Failed to create payment', 'danger');
    } finally { paymentCreating.current = false; setSaving(false); }
  }, [leadId, form, push, loadPayments, paymentPage]);

  const savePayment = async payment => {
    if (updateLock.current || readOnly) return;
    updateLock.current = true; setUpdating(true); setPaymentError('');
    const intent = updateIntents.current[payment._id] ||= { key: crypto.randomUUID(), payload: { status: updates[payment._id] || payment.status } };
    try {
      const result = await writeWithReceipt('patch', `/payments/${payment._id}`, intent.payload, intent.key);
      invalidate(key => key.startsWith('counselor-'));
      if (result.data?.data?.propagation?.status === 'pending') {
        setPaymentError('Payment saved; audit delivery pending. Retry the same payment save before continuing.');
        return;
      }
      delete updateIntents.current[payment._id];
      setUpdates(previous => { const next = { ...previous }; delete next[payment._id]; return next; });
      await loadPayments();
      onLeadUpdated?.(await fetchLeadById(leadId));
      push('Payment record saved', 'success');
    } catch (error) { setPaymentError(error.response?.data?.message || 'Payment save could not be confirmed. Retry the same save.'); }
    finally { updateLock.current = false; setUpdating(false); }
  };
  const continueToVisa = async () => {
    if (showForm || saving || updating || continuing || Object.keys(updates).length || Object.keys(updateIntents.current).length) {
      setPaymentError('Save pending payment edits before continuing.'); return;
    }
    setContinuing(true); setPaymentError('');
    try {
      const fresh = await fetchLeadById(leadId);
      onLeadUpdated?.(fresh);
      if (fresh.processingAccess?.canAct !== true) throw new Error('This student is not assigned to you for processing.');
      if (fresh.processingStages?.visa.eligible !== true) throw new Error(fresh.processingStages?.visa.reason || 'An offer is required before progressing visa.');
      onContinue?.();
    } catch (error) { setPaymentError(error.response?.data?.message || error.message || 'Could not confirm visa eligibility.'); }
    finally { setContinuing(false); }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <SectionCard sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      <SectionTitle icon={<PaymentIcon sx={{ fontSize: 14 }} />} title="Payment Records" />

      {paymentError && <Alert severity="error" action={<Button onClick={loadPayments}>Retry</Button>}>{paymentError}</Alert>}
      {loading ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          {[1, 2, 3].map((i) => <Skeleton key={i} height={36} />)}
        </Box>
      ) : paymentLoadError ? null : payments.length === 0 ? (
        <Box sx={{ py: 1, textAlign: 'center' }}>
          <Typography sx={{ fontSize: 13, color: 'text.disabled' }}>No payment records for this student yet.</Typography>
        </Box>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          {payments.map((p) => (
            <Box key={p._id} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, py: 0.75, px: 1.25, border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper' }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{p.paymentType}</Typography>
                  <StatusChip status={PAY_STATUS_LABELS[p.status] || p.status} size="small" />
                </Box>
                <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 0.25 }}>
                  ₹{Number(p.amount || 0).toLocaleString('en-IN')} {p.currency || 'INR'}
                  {p.dueDate ? ` · Due ${fmtDate(p.dueDate)}` : ''}
                  {p.transactionRef ? ` · Ref: ${p.transactionRef}` : ''}
                </Typography>
              </Box>
{!viewOnly && (<>
              <TextField select size="small" label="Payment status" value={updates[p._id] || p.status} disabled={readOnly || updating || Boolean(updateIntents.current[p._id])} onChange={event => setUpdates(previous => ({ ...previous, [p._id]: event.target.value }))} slotProps={{ select: { native: true } }} sx={{ minWidth: 130 }}>
                {Object.entries(PAY_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </TextField>
              <SecondaryButton disabled={readOnly || updating || (!updates[p._id] && !updateIntents.current[p._id])} onClick={() => savePayment(p)}>Save payment</SecondaryButton>
</>)}
            </Box>
          ))}
        </Box>
      )}

      {paymentPages > 1 && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <SecondaryButton disabled={loading || paymentPage <= 1} onClick={() => setPaymentPage(page => page - 1)}>Previous payments</SecondaryButton>
        <Typography sx={{ fontSize: 12 }}>Page {paymentPage} of {paymentPages}</Typography>
        <SecondaryButton disabled={loading || paymentPage >= paymentPages} onClick={() => setPaymentPage(page => page + 1)}>Next payments</SecondaryButton>
      </Box>}

{!viewOnly && (<>
      <Box>
        {!showForm ? (
          <PrimaryButton size="small" startIcon={<AddCircleIcon sx={{ fontSize: 13 }} />} disabled={readOnly} onClick={() => setShowForm(true)}>
            Add Payment
          </PrimaryButton>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, p: 1, border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper' }}>
      <Grid container spacing={1}>
              <Grid size={{ xs: 12, md: 4 }}>
                <TextField select label="Payment Type" size="small" fullWidth value={form.paymentType} onChange={(e) => setForm((p) => ({ ...p, paymentType: e.target.value }))} slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
                  <option value="Registration Fee">Registration Fee</option>
                  <option value="Application Fee">Application Fee</option>
                  <option value="Other Fee">Other Fee</option>
                </TextField>
              </Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <TextField label="Amount" type="number" size="small" fullWidth value={form.amount} onChange={(e) => setForm((p) => ({ ...p, amount: e.target.value }))} error={amountInvalid} helperText={amountInvalid ? 'Enter an amount greater than 0' : undefined} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: 0, step: 'any' } }} />
              </Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <TextField label="Due Date" type="date" size="small" fullWidth value={form.dueDate} onChange={(e) => setForm((p) => ({ ...p, dueDate: e.target.value }))} slotProps={{ inputLabel: { shrink: true } }} />
              </Grid>
              <Grid size={{ xs: 12 }}>
                <TextField label="Remarks" size="small" fullWidth multiline rows={1} value={form.remarks} onChange={(e) => setForm((p) => ({ ...p, remarks: e.target.value }))} />
              </Grid>
            </Grid>
            <Box sx={{ display: 'flex', gap: 1 }}>
              <PrimaryButton size="small" onClick={handleCreate} disabled={saving || !form.amount || amountInvalid} loading={saving}>
                {saving ? 'Creating…' : 'Create Payment'}
              </PrimaryButton>
              <SecondaryButton size="small" onClick={() => setShowForm(false)} disabled={saving}>Cancel</SecondaryButton>
            </Box>
          </Box>
        )}
      </Box>
</>)}
      </SectionCard>
      {onContinue && <Box>
        <Typography sx={{ fontSize: 12, mb: 1 }}>Payment records remain separate from registration fees and visa eligibility. Record confirmed payments only.</Typography>
        {lead.processingStages?.visa.eligible === false && <Alert severity="info">{lead.processingStages.visa.reason}</Alert>}
        <PrimaryButton disabled={readOnly || saving || updating || continuing || loading || showForm} onClick={continueToVisa}>Continue to Visa</PrimaryButton>
      </Box>}
      <AppDialog open={blocker.state === 'blocked'} onClose={() => blocker.reset?.()} title="Pending payment work" footer={<>
        <SecondaryButton onClick={() => blocker.reset?.()}>Stay</SecondaryButton>
        <SecondaryButton disabled={saving || updating} onClick={() => blocker.proceed?.()}>Leave and reopen records</SecondaryButton>
      </>}>
        <Typography>Save or retry payment edits before leaving. A payment whose response was lost may already be committed; reopen the ledger before creating another record.</Typography>
      </AppDialog>
    </Box>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   VISA — visa progress tracker with visual flow
   ═══════════════════════════════════════════════════════════════════════════ */

const VISA_STAGES = ['not-started', 'gathering', 'filed', 'interview', 'received', 'denied'];
const VISA_STAGE_LABEL = { 'not-started': 'Not Started', gathering: 'Gathering Docs', filed: 'Application Filed', interview: 'Interview', received: 'Visa Received', denied: 'Visa Denied' };

export function JourneyVisa({ lead, onSave, saving, readOnly: viewOnly = false }) {
  const { push } = useToast();
  const [visa, setVisa] = useState({});
  const [visaStatus, setVisaStatus] = useState(lead.visaStatus === 'not-started' ? '' : lead.visaStatus || '');
  const [saveError, setSaveError] = useState('');
  const [localSaving, setLocalSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const readOnly = viewOnly || isStageReadOnly(lead);

  useEffect(() => {
    setVisa(lead.visaDetails ?? {});
    setVisaStatus(lead.visaStatus || '');
  }, [lead.visaDetails, lead.visaStatus]);

  const setField = (key) => (e) => setVisa((p) => ({ ...p, [key]: e.target.value }));

  const handleSave = useCallback(async () => {
    if (readOnly) return;
    setLocalSaving(true);
    setSaved(false);
    setSaveError('');
    try {
      if (await onSave({ visaDetails: visa, visaStatus: visaStatus || null }) === false) {
        setSaveError('Visa details could not be saved.');
        return;
      }
      push('Visa details updated', 'success');
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch { push('Failed to save visa details', 'danger'); }
    finally { setLocalSaving(false); }
  }, [visa, visaStatus, readOnly, onSave, push]);

  const activeIdx = VISA_STAGES.indexOf(visa.stage || 'not-started');

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <SectionCard sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <SectionTitle icon={<FlightTakeoffIcon sx={{ fontSize: 14 }} />} title="Visa Workspace" />
      {saveError && <Alert severity="error">{saveError}</Alert>}
      <StageNotices lead={lead} stage="visa" />
      {lead.processingStages?.visa?.complete && <Alert severity="success" sx={{ py: 0 }}>Visa received. Recorded visa processing is complete.</Alert>}

      {/* Visual progress flow */}
      <Box sx={{ display: 'flex', gap: 0.375, alignItems: 'center', flexWrap: 'wrap' }}>
        {VISA_STAGES.filter((s) => s !== 'denied').map((stage, i) => {
          const isReached = i <= activeIdx && activeIdx >= 0;
          const isCurrent = stage === (visa.stage || 'not-started');
          return (
            <Box key={stage} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Chip
                label={VISA_STAGE_LABEL[stage]}
                size="small"
                sx={{
                  height: 22, fontSize: 10.5, fontWeight: isCurrent ? 700 : 500,
                  bgcolor: isCurrent ? 'primary.main' : isReached ? 'primary.soft' : 'action.hover',
                  color: isCurrent ? 'primary.contrastText' : isReached ? 'primary.main' : 'text.disabled',
                }}
              />
              {i < VISA_STAGES.filter((s) => s !== 'denied').length - 1 && (
                <Box sx={{ width: 16, height: '1px', bgcolor: isReached ? 'primary.main' : 'divider' }} />
              )}
            </Box>
          );
        })}
      </Box>

      <Grid container spacing={1}>
        <Grid size={{ xs: 12, sm: 6, lg: 4 }}><TextField label="Country" size="small" fullWidth value={visa.country ?? ''} onChange={setField('country')} disabled={localSaving || saving || readOnly} /></Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 4 }}><TextField label="Visa Type" size="small" fullWidth value={visa.type ?? ''} onChange={setField('type')} disabled={localSaving || saving || readOnly} /></Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 4 }}>
          <TextField select label="Stage" size="small" fullWidth value={visa.stage || 'not-started'} onChange={setField('stage')} disabled={localSaving || saving || readOnly} slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
            {VISA_STAGES.map((s) => <option key={s} value={s}>{VISA_STAGE_LABEL[s]}</option>)}
          </TextField>
        </Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 4 }}>
          <TextField select label="Overall Visa Status" size="small" fullWidth value={visaStatus} onChange={(e) => setVisaStatus(e.target.value)} disabled={localSaving || saving || readOnly} slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
            {VISA_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </TextField>
        </Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 4 }}><TextField label="Appointment Date" size="small" fullWidth value={visa.appointment ?? ''} onChange={setField('appointment')} disabled={localSaving || saving || readOnly} /></Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 4 }}><TextField label="Biometrics" size="small" fullWidth value={visa.biometrics ?? ''} onChange={setField('biometrics')} disabled={localSaving || saving || readOnly} /></Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 4 }}><TextField label="Interview" size="small" fullWidth value={visa.interview ?? ''} onChange={setField('interview')} disabled={localSaving || saving || readOnly} /></Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 4 }}><TextField label="Decision" size="small" fullWidth value={visa.decision ?? ''} onChange={setField('decision')} disabled={localSaving || saving || readOnly} /></Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 4 }}><TextField label="Outcome" size="small" fullWidth value={visa.outcome ?? ''} onChange={setField('outcome')} disabled={localSaving || saving || readOnly} /></Grid>
        <Grid size={{ xs: 12 }}><TextField label="Visa Remarks" size="small" fullWidth multiline rows={1} value={visa.remarks ?? ''} onChange={setField('remarks')} disabled={localSaving || saving || readOnly} /></Grid>
      </Grid>
      </SectionCard>

{!viewOnly && (<>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
        <PrimaryButton size="small" startIcon={<SaveIcon sx={{ fontSize: 12 }} />} onClick={handleSave} disabled={localSaving || saving || readOnly}>Save</PrimaryButton>
        {saved && <Typography sx={{ fontSize: 11, color: 'success.main' }}>Saved</Typography>}
      </Box>
</>)}
    </Box>
  );
}
