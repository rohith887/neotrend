import { Box, IconButton, TextField, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import CheckIcon from '@mui/icons-material/Check';
import SecondaryButton from '../ui/mui/SecondaryButton.jsx';
import { emptyWork, totalWorkMonths, workDurationLabel } from '../utils/leadProfile.js';

/* Work Experience tab — same pattern as Education: one compact line per job that expands into a
   small form. Optional: add jobs, mark the student as a fresher, or leave it empty. Latest job first;
   an empty "To" date means the student still works there. */

const DENSE_SX = {
  '& .MuiInputBase-root': { fontSize: 12.5, minHeight: 32, bgcolor: 'background.paper' },
  '& .MuiInputBase-input': { py: '6px' },
  // Darker outlines and labels so the boxes stand out on the light card.
  '& .MuiOutlinedInput-notchedOutline': { borderColor: '#9aa4b2' },
  '& .MuiOutlinedInput-root:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#475569' },
  '& .MuiInputLabel-root': { fontSize: 12.5, fontWeight: 600, color: '#334155' },
  '& .MuiInputLabel-root.Mui-focused': { color: 'primary.main' },
  '& .MuiInputBase-input::placeholder': { color: '#94a3b8', opacity: 1 },
};

const hasData = (r) => ['organisation', 'position', 'jobProfile', 'country', 'workingFrom', 'workingUpto'].some((k) => String(r[k] ?? '').trim());
const yearOf = (d) => (d ? String(d).slice(0, 4) : '');

// "Software Engineer at Infosys · 2022 – Present · 2 yr 4 mo"
const summaryOf = (r) => {
  const title = [r.position, r.organisation].filter(Boolean).join(' at ');
  const span = r.workingFrom ? `${yearOf(r.workingFrom)} – ${r.workingUpto ? yearOf(r.workingUpto) : 'Present'}` : '';
  const dur = workDurationLabel(totalWorkMonths([r]));
  return [title, span, dur].filter(Boolean).join(' · ');
};

const BTN_SX = { height: 32, px: 1.25, fontSize: 12.5, fontWeight: 600, textTransform: 'none', borderRadius: 1.5, whiteSpace: 'nowrap', '& .MuiButton-startIcon': { mr: 0.5 } };

// Same outlined button style as the rest of the workspace. "Fresher" is a toggle: filled when on.
function ActionButton({ label, onClick, active = false, icon }) {
  return (
    <SecondaryButton size="small" startIcon={icon} onClick={onClick} aria-pressed={active}
      sx={{ ...BTN_SX, ...(active && { bgcolor: 'primary.main', color: 'primary.contrastText', borderColor: 'primary.main', '&:hover': { bgcolor: 'primary.dark', borderColor: 'primary.dark' } }) }}>
      {label}
    </SecondaryButton>
  );
}

function JobCard({ record, index, onField, onRemove, disabled }) {
  const has = hasData(record);
  const current = record.workingFrom && !record.workingUpto;
  const f = (key, label, props = {}) => (
    <TextField size="small" fullWidth label={label} value={record[key] ?? ''} onChange={onField(key)} disabled={disabled}
      slotProps={{ inputLabel: { shrink: true } }} sx={DENSE_SX} {...props} />
  );
  return (
    <Box sx={{ border: 1, borderColor: '#d5dbe3', borderRadius: 1.5, overflow: 'hidden', bgcolor: 'background.paper' }}>
      {/* Title bar: company · current · summary · remove */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.25, height: 34, bgcolor: '#eef1f5', borderBottom: 1, borderColor: '#d5dbe3' }}>
        <Box sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, bgcolor: has ? 'success.main' : 'divider' }} />
        <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: 'text.primary', whiteSpace: 'nowrap' }}>
          {record.organisation || `Job ${index + 1}`}
        </Typography>
        {current && (
          <Box sx={{ px: 0.75, py: '1px', borderRadius: 1, bgcolor: 'success.soft', color: 'success.main', fontSize: 10.5, fontWeight: 700, flexShrink: 0 }}>Current</Box>
        )}
        <Typography sx={{ flex: 1, minWidth: 0, fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {has ? summaryOf({ ...record, organisation: '' }) : ''}
        </Typography>
        {onRemove && !disabled && (
          <Tooltip title="Remove this job">
            <IconButton size="small" onClick={onRemove} aria-label="Remove job"><CloseIcon sx={{ fontSize: 15 }} /></IconButton>
          </Tooltip>
        )}
      </Box>
      <Box sx={{ p: 1.25, display: 'grid', gap: 1, gridTemplateColumns: { xs: 'repeat(2, minmax(0,1fr))', sm: 'repeat(3, minmax(0,1fr))', xl: 'repeat(6, minmax(0,1fr))' } }}>
        {f('organisation', 'Company', { placeholder: 'Company name' })}
        {f('position', 'Role', { placeholder: 'e.g. Software Engineer' })}
        {f('jobProfile', 'Job profile', { placeholder: 'What they did' })}
        {f('country', 'Location', { placeholder: 'City / Country' })}
        {f('workingFrom', 'From', { type: 'date' })}
        {f('workingUpto', 'To (empty = current)', { type: 'date' })}
      </Box>
    </Box>
  );
}

export default function WorkHistoryEditor({ value = [], fresher = false, note = '', onChange, disabled = false }) {
  const rows = Array.isArray(value) ? value : [];
  const set = (patch) => onChange({ workHistory: rows, fresher, workNote: note, ...patch });

  // With no jobs yet (and not a fresher) one empty box is shown ready to fill; it only becomes a saved job
  // once something is typed (empty jobs are dropped on save).
  const shown = rows.length ? rows : fresher ? [] : [emptyWork()];
  const addJob = () => set({ workHistory: [emptyWork(), ...shown], fresher: false }); // newest on top
  const update = (index) => (key) => (e) => set({ workHistory: shown.map((r, i) => (i === index ? { ...r, [key]: e.target.value } : r)) });
  const remove = (index) => set({ workHistory: rows.filter((_, i) => i !== index) });
  const toggleFresher = () => set({ fresher: !fresher, workHistory: fresher ? rows : [] });

  const total = workDurationLabel(totalWorkMonths(rows));

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1 }}>
        {!disabled && (
          <>
            <ActionButton label="Add job" icon={<AddIcon sx={{ fontSize: 16 }} />} onClick={addJob} />
            {!rows.some(hasData) && <ActionButton label={fresher ? 'Fresher' : 'Mark as fresher'} icon={fresher ? <CheckIcon sx={{ fontSize: 16 }} /> : null} active={fresher} onClick={toggleFresher} />}
          </>
        )}
        {total ? (
          <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
            Total experience <Box component="span" sx={{ fontWeight: 700, color: 'text.primary' }}>{total}</Box>
          </Typography>
        ) : (
          <Typography sx={{ fontSize: 11.5, color: 'text.disabled' }}>All optional</Typography>
        )}
      </Box>

      {note && !rows.length && !fresher && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1, px: 1.25, height: 36, borderRadius: 1.5, bgcolor: 'action.hover', fontSize: 12.5, color: 'text.secondary' }}>
          <span>Earlier note: <Box component="span" sx={{ color: 'text.primary', fontWeight: 600 }}>{note}</Box></span>
          {!disabled && (
            <Tooltip title="Remove this note">
              <IconButton size="small" sx={{ ml: 'auto' }} onClick={() => set({ workNote: '' })} aria-label="Remove earlier work note">
                <CloseIcon sx={{ fontSize: 14 }} />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      )}

      {fresher && !rows.length ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.25, height: 36, border: 1, borderColor: 'divider', borderRadius: 1.5, fontSize: 12.5, color: 'text.secondary' }}>
          <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'success.main' }} />
          <Box component="span" sx={{ fontWeight: 700, color: 'text.primary' }}>Fresher</Box> no work experience
        </Box>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          {shown.map((r, i) => (
            <JobCard
              key={i}
              index={i}
              record={r}
              onField={update(i)}
              onRemove={rows.length ? () => remove(i) : null}
              disabled={disabled}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}
