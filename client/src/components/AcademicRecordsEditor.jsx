import { Box, IconButton, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import SecondaryButton from '../ui/mui/SecondaryButton.jsx';
import { PG, UG, baseLevelsFor, emptyAcademic, sortAcademics } from '../utils/leadProfile.js';

/* Education (Academic tab), CourseFinder-style but compact and fully optional.
   "Highest level" (Undergraduate / Postgraduate) lays out the sections below it, highest first:
     Postgraduate → PG, UG, Grade 12th, Grade 10th
     Undergraduate →     UG, Grade 12th, Grade 10th
   Diploma or any other level can be added. Each section is two rows of small fields. */

const GRADING = ['Percentage', 'CGPA (out of 10)', 'CGPA (out of 4)', 'GPA', 'Grade'];
const TITLES = { [PG]: 'Postgraduate', [UG]: 'Undergraduate', '12th': 'Grade 12th or equivalent', '10th': 'Grade 10th or equivalent', Diploma: 'Diploma' };
const SCHOOL = new Set(['12th', '10th']);
const BASE = new Set([PG, UG, '12th', '10th']);

const filled = (r) => ['institution', 'board', 'stream', 'score', 'language', 'year'].some((k) => String(r[k] ?? '').trim());

// Dense inputs so two rows fit a 14" laptop panel.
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

// One-line summary shown when a section is collapsed.
const summaryOf = (r) => [
  r.institution,
  r.stream,
  r.score && [r.score, r.scoreType && r.scoreType !== 'Percentage' ? r.scoreType.replace(' (out of ', '/').replace(')', '') : r.scoreType === 'Percentage' ? '%' : ''].filter(Boolean).join(' '),
  (r.endDate || r.year || '').slice(0, 4),
].filter(Boolean).join(' · ');

function Section({ record, wide = false, onField, onRemove, onLevel, disabled }) {
  const school = SCHOOL.has(record.level);
  const pg = record.level === PG;
  const custom = !BASE.has(record.level) && record.level !== 'Diploma';
  const has = filled(record);
  const f = (key, label, props = {}) => (
    <TextField size="small" fullWidth label={label} value={record[key] ?? ''} onChange={onField(key)} disabled={disabled}
      slotProps={{ inputLabel: { shrink: true } }} sx={DENSE_SX} {...props} />
  );
  return (
    <Box sx={{ border: 1, borderColor: '#d5dbe3', borderRadius: 1.5, overflow: 'hidden', bgcolor: 'background.paper', minWidth: 0 }}>
      {/* Title bar: level · summary · remove */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.25, height: 34, bgcolor: '#eef1f5', borderBottom: 1, borderColor: '#d5dbe3' }}>
        <Box sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, bgcolor: has ? 'success.main' : 'divider' }} />
        {custom ? (
          <TextField size="small" hiddenLabel placeholder="Level, e.g. PhD" value={record.level} onChange={onLevel} disabled={disabled}
            sx={{ width: 180, ...DENSE_SX, '& .MuiInputBase-root': { fontSize: 12.5, minHeight: 26, fontWeight: 700 }, '& .MuiInputBase-input': { py: '3px' } }} />
        ) : (
          <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: 'text.primary', whiteSpace: 'nowrap' }}>
            {TITLES[record.level] || record.level}
          </Typography>
        )}
        <Typography sx={{ flex: 1, minWidth: 0, fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {has ? summaryOf(record) : ''}
        </Typography>
        {onRemove && !disabled && (
          <Tooltip title="Remove this level">
            <IconButton size="small" onClick={onRemove} aria-label={`Remove ${record.level || 'level'}`}><CloseIcon sx={{ fontSize: 15 }} /></IconButton>
          </Tooltip>
        )}
      </Box>
      <Box sx={{ px: 1.25, pt: 1.25, pb: 1.25, display: 'grid', gap: 1, gridTemplateColumns: { xs: 'repeat(2, minmax(0,1fr))', md: '1.4fr 1.2fr 1.2fr 1fr 0.8fr 1fr 0.95fr' } }}>
        {f('institution', record.level === '10th' ? 'School name' : record.level === '12th' ? 'College name' : 'College')}
        {f('board', school ? 'Board' : 'University')}
        {f('stream', school ? 'Stream' : 'Degree', { placeholder: school ? 'e.g. PCM' : pg ? 'e.g. MBA' : 'e.g. B.Tech' })}
        <TextField select size="small" fullWidth label="Grading" value={record.scoreType ?? ''} onChange={onField('scoreType')} disabled={disabled} sx={DENSE_SX}
          slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true, renderValue: (v) => v || <Box component="span" sx={{ color: 'text.disabled' }}>Select</Box> } }}>
          <MenuItem value=""><em>Not set</em></MenuItem>
          {GRADING.map((g) => <MenuItem key={g} value={g}>{g}</MenuItem>)}
        </TextField>
        {f('score', 'Score')}
        {f('language', 'Language', { placeholder: 'e.g. English' })}
        {f('year', 'Year of passing', {
          placeholder: 'e.g. 2023',
          onChange: (e) => onField('year')({ target: { value: e.target.value.replace(/\D/g, '').slice(0, 4) } }),
          slotProps: { inputLabel: { shrink: true }, htmlInput: { inputMode: 'numeric', maxLength: 4 } },
        })}
      </Box>
    </Box>
  );
}

// Same outlined button style as the rest of the workspace (Move to P1, Hand off to counselor).
function AddButton({ label, onClick }) {
  return (
    <SecondaryButton size="small" startIcon={<AddIcon sx={{ fontSize: 16 }} />} onClick={onClick}
      sx={{ height: 32, px: 1.25, fontSize: 12.5, fontWeight: 600, textTransform: 'none', borderRadius: 1.5, whiteSpace: 'nowrap', '& .MuiButton-startIcon': { mr: 0.5 } }}>
      {label}
    </SecondaryButton>
  );
}

export default function AcademicRecordsEditor({ value = [], onChange, disabled = false }) {
  const records = Array.isArray(value) ? value : [];
  const top = records.some((r) => r.level === PG) ? PG : UG;

  const setTop = (next) => {
    if (next === top) return;
    if (next === PG) { onChange(sortAcademics([...records, emptyAcademic(PG)])); return; }
    const pgRow = records.find((r) => r.level === PG);
    if (pgRow && filled(pgRow) && !window.confirm('Remove the Postgraduate details you entered?')) return;
    onChange(records.filter((r) => r.level !== PG));
  };
  const update = (index) => (key) => (e) => onChange(records.map((r, i) => (i === index ? { ...r, [key]: e.target.value } : r)));
  const add = (level) => onChange(sortAcademics([...records, emptyAcademic(level)]));
  const remove = (index) => onChange(records.filter((_, i) => i !== index));
  const hasDiploma = records.some((r) => r.level === 'Diploma');
  const base = new Set(baseLevelsFor(top));

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1 }}>
        <TextField select size="small" label="Highest level" value={top} onChange={(e) => setTop(e.target.value)} disabled={disabled}
          slotProps={{ inputLabel: { shrink: true } }} sx={{ minWidth: 200, ...DENSE_SX }}>
          <MenuItem value={PG}>Postgraduate</MenuItem>
          <MenuItem value={UG}>Undergraduate</MenuItem>
        </TextField>
        {!disabled && (
          <>
            {!hasDiploma && <AddButton label="Add Diploma" onClick={() => add('Diploma')} />}
            <AddButton label="Add other level" onClick={() => add('')} />
          </>
        )}
        <Typography sx={{ fontSize: 11.5, color: 'text.disabled' }}>All optional</Typography>
      </Box>

      {/* Every level is its own full-width section, highest first: PG, UG, Diploma / other, Grade 12th, Grade 10th. */}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        {records.map((r, i) => (
          <Section key={i} wide record={r} onField={update(i)} onLevel={update(i)('level')}
            onRemove={base.has(r.level) ? null : () => remove(i)} disabled={disabled} />
        ))}
      </Box>
    </Box>
  );
}
