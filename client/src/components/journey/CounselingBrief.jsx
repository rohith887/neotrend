import { Box, Button, Typography } from '@mui/material';
import Surface, { SurfaceTitle } from './Surface.jsx';
import StatusChip from '../../ui/mui/StatusChip.jsx';
import { STATE_LABEL } from './journeyModel.js';
import { isAssessmentEnabled } from '../../utils/featureFlags.js';

/* Home's Counseling stage: everything a counselor wants to know while talking
   to the student, in one glance. It only reads. The counseling actions
   (disposition, remarks, Log Remark, Counseling Complete) live in the action
   panel on the left of Home, so nothing is entered twice. */

const TEXT = (value) => {
  if (value == null || value === '') return null;
  if (typeof value === 'object') return value.name || value.label || value.code || null;
  return String(value);
};
const when = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
};
const list = (values) => (Array.isArray(values) ? values.map((v) => TEXT(v?.country ?? v?.university ?? v)).filter(Boolean).join(', ') : null) || null;

function Card({ title, action, children }) {
  return (
    <Surface sx={{ p: 1.75, display: 'flex', flexDirection: 'column', gap: 0.75, boxShadow: 'none', bgcolor: 'background.default' }}>
      <SurfaceTitle title={title} action={action} />
      {children}
    </Surface>
  );
}

function Fact({ label, value }) {
  return (
    <Box sx={{ display: 'flex', gap: 1, alignItems: 'baseline', minWidth: 0 }}>
      <Typography sx={{ fontSize: 11.5, color: 'text.disabled', flexShrink: 0, minWidth: 92 }}>{label}</Typography>
      <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: value ? 'text.primary' : 'text.disabled', overflowWrap: 'anywhere' }}>{value || 'Not provided'}</Typography>
    </Box>
  );
}

export default function CounselingBrief({ lead, stages = [], interactions = [], onOpenStage }) {
  const counselingDone = lead.counselingStatus === 'completed';
  const assessment = stages.find((stage) => stage.id === 'assessments');
  const registration = stages.find((stage) => stage.id === 'registration');
  const sorted = [...interactions].sort((a, b) => new Date(b.calledAt ?? b.createdAt ?? 0) - new Date(a.calledAt ?? a.createdAt ?? 0));
  const notes = sorted.filter((item) => item.remarks && String(item.remarks).trim()).slice(0, 3);
  const lastContact = when(sorted[0]?.calledAt ?? sorted[0]?.createdAt);
  const missing = [
    ['highestEducation', 'Education'], ['collegeName', 'College'], ['passingYear', 'Passing year'], ['gpa', 'GPA'], ['intake', 'Intake'],
  ].filter(([key]) => !TEXT(lead[key])).map(([, label]) => label);

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 1 }}>
      <Card title="Counseling">
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <StatusChip status={counselingDone ? 'Completed' : lead.counselingStatus === 'in-progress' ? 'In progress' : 'Not started'}
            tone={counselingDone ? 'success' : 'warning'} size="small" />
          <Typography sx={{ fontSize: 12.5, color: counselingDone ? 'success.main' : 'text.secondary', fontWeight: 600 }}>
            {counselingDone ? 'Eligible for Registration' : 'Finish counseling (right) to unlock Registration'}
          </Typography>
        </Box>
        <Fact label="Calls logged" value={String(sorted.length)} />
        <Fact label="Last contact" value={lastContact} />
        {counselingDone && <Fact label="Completed on" value={when(lead.counselingCompletedAt)} />}
        {registration && <Fact label="Registration" value={`${STATE_LABEL[registration.state]}${registration.state === 'locked' ? ` - ${registration.reason}` : registration.detail ? ` - ${registration.detail}` : ''}`} />}
      </Card>

      {isAssessmentEnabled() && <Card title="Assessment" action={onOpenStage && (
        <Button size="small" sx={{ textTransform: 'none', fontSize: 12, minWidth: 0, py: 0 }} onClick={() => onOpenStage('assessments')}>Open</Button>
      )}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <StatusChip status={assessment ? STATE_LABEL[assessment.state] : 'Unknown'}
            tone={assessment?.state === 'completed' ? 'success' : assessment?.state === 'attention' ? 'danger' : assessment?.state === 'in-progress' ? 'info' : 'default'} size="small" />
          <Typography sx={{ fontSize: 12.5, fontWeight: 600 }}>{assessment?.detail || 'No assessment assigned'}</Typography>
        </Box>
        {assessment?.action && assessment.state !== 'completed' && (
          <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>Next: {assessment.action}</Typography>
        )}
      </Card>}

      <Card title="Student snapshot">
        <Fact label="Education" value={TEXT(lead.highestEducation)} />
        <Fact label="College" value={[TEXT(lead.collegeName), TEXT(lead.passingYear)].filter(Boolean).join(' · ') || null} />
        <Fact label="GPA" value={TEXT(lead.gpa)} />
        <Fact label="Work experience" value={TEXT(lead.workExperience)} />
        {missing.length > 0 && (
          <Typography sx={{ fontSize: 11.5, color: 'warning.main', fontWeight: 600 }}>Still to capture: {missing.join(', ')}</Typography>
        )}
      </Card>

      <Card title="Study plan">
        <Fact label="Countries" value={list(lead.preferredCountries) || TEXT(lead.countryPreferred) || TEXT(lead.countryInterested)} />
        <Fact label="Universities" value={list(lead.preferredUniversities) || TEXT(lead.preferredUniversity)} />
        <Fact label="Intake" value={TEXT(lead.intake)} />
        <Fact label="Source" value={TEXT(lead.source?.name ?? lead.source) || TEXT(lead.marketingAgency)} />
      </Card>

      <Box sx={{ gridColumn: { lg: '1 / -1' } }}>
        <Card title="Recent notes">
          {notes.length === 0 ? (
            <Typography sx={{ fontSize: 12.5, color: 'text.disabled' }}>No remarks yet. Log the first one from Log this call.</Typography>
          ) : notes.map((item, index) => (
            <Box key={item._id ?? index} sx={{ display: 'flex', gap: 1.25, alignItems: 'baseline', minWidth: 0 }}>
              <Typography sx={{ fontSize: 11.5, color: 'text.disabled', flexShrink: 0, minWidth: 92 }}>{when(item.calledAt ?? item.createdAt) || ''}</Typography>
              <Typography sx={{ fontSize: 12.5, minWidth: 0, overflowWrap: 'anywhere' }}>
                <b>{TEXT(item.disposition) || item.dispositionName || 'Remark'}</b>{' '}{item.remarks}
              </Typography>
            </Box>
          ))}
        </Card>
      </Box>
    </Box>
  );
}
