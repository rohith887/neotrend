import { useEffect, useRef } from 'react';
import { Box, ButtonBase, Tooltip, Typography } from '@mui/material';
import ForumIcon from '@mui/icons-material/Forum';
import AssessmentIcon from '@mui/icons-material/Assessment';
import HowToRegIcon from '@mui/icons-material/HowToReg';
import SchoolIcon from '@mui/icons-material/School';
import PlaylistAddCheckIcon from '@mui/icons-material/PlaylistAddCheck';
import AssignmentIcon from '@mui/icons-material/Assignment';
import DescriptionIcon from '@mui/icons-material/Description';
import PaymentIcon from '@mui/icons-material/Payment';
import FlightTakeoffIcon from '@mui/icons-material/FlightTakeoff';
import LockIcon from '@mui/icons-material/Lock';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import PriorityHighIcon from '@mui/icons-material/PriorityHigh';
import NavigateBeforeIcon from '@mui/icons-material/NavigateBefore';
import NavigateNextIcon from '@mui/icons-material/NavigateNext';
import HomeIcon from '@mui/icons-material/Home';
import { STATE_LABEL, neighbour } from './journeyModel.js';

const ICONS = {
  counseling: ForumIcon, assessments: AssessmentIcon, registration: HowToRegIcon, universities: SchoolIcon,
  shortlist: PlaylistAddCheckIcon, applications: AssignmentIcon, documents: DescriptionIcon, payments: PaymentIcon, visa: FlightTakeoffIcon,
};

/* One palette per stage state; every colour is an existing MUI theme token. */
const TONE = {
  completed: { main: 'success.main', soft: 'success.soft', border: 'success.main', bar: 'success.main' },
  'in-progress': { main: 'primary.main', soft: 'primary.soft', border: 'primary.main', bar: 'primary.main' },
  available: { main: 'text.secondary', soft: 'background.paper', border: 'divider', bar: 'primary.main' },
  locked: { main: 'text.disabled', soft: 'action.hover', border: 'divider', bar: 'text.disabled' },
  attention: { main: 'warning.main', soft: 'warning.soft', border: 'warning.main', bar: 'warning.main' },
};

const LINK = 12; // connector length between two tabs
const linkColor = stage => (stage.state === 'completed' ? 'success.main' : stage.state === 'in-progress' ? 'primary.main' : 'divider');

function StateGlyph({ stage }) {
  const Icon = ICONS[stage.id];
  const sx = { fontSize: 14 };
  if (stage.state === 'completed') return <CheckCircleIcon sx={sx} />;
  if (stage.state === 'locked') return <LockIcon sx={{ fontSize: 12 }} />;
  if (stage.state === 'attention') return <PriorityHighIcon sx={sx} />;
  return <Icon sx={sx} />;
}

function Tab({ stage, active, onSelect, last }) {
  const tone = TONE[stage.state];
  const locked = stage.state === 'locked';
  const ref = useRef(null);
  // In a narrow column the row scrolls; keep the open stage in view.
  useEffect(() => { if (active) ref.current?.scrollIntoView?.({ block: 'nearest', inline: 'center' }); }, [active]);
  const count = stage.progress?.total > 1 ? `${stage.progress.done}/${stage.progress.total}` : '';
  const tip = locked ? `${stage.label}: ${stage.reason || 'Not available yet'}`
    : `${stage.label}: ${STATE_LABEL[stage.state]}${stage.detail ? ` - ${stage.detail}` : ''}${stage.action && stage.state !== 'completed' ? `. Next: ${stage.action}` : ''}`;
  return (
    <>
      <Tooltip title={tip} arrow placement="bottom" enterDelay={250}>
        <ButtonBase
          ref={ref}
          onClick={() => !locked && onSelect(stage.id)}
          aria-disabled={locked || undefined}
          aria-current={active ? 'step' : undefined}
          aria-label={`${stage.index + 1}. ${stage.label}, ${STATE_LABEL[stage.state]}${locked ? `, ${stage.reason}` : ''}${active ? ', viewing now' : ''}`}
          data-stage={stage.id} data-state={stage.state}
          sx={{
            flex: '0 0 auto', display: 'inline-flex', alignItems: 'center', gap: 0.6, px: 0.9, py: 0.45, borderRadius: 1.25,
            border: 1, borderColor: active ? 'primary.main' : tone.border, borderStyle: locked ? 'dashed' : 'solid',
            bgcolor: active ? 'primary.main' : tone.soft, color: active ? '#fff' : tone.main, opacity: locked ? 0.65 : 1,
            cursor: locked ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap', position: 'relative',
            boxShadow: active ? '0 2px 6px -2px rgba(15,118,110,0.55)' : 'none',
            transition: 'background-color 110ms ease, border-color 110ms ease',
            '&:hover': locked || active ? {} : { borderColor: 'primary.main', bgcolor: 'primary.soft' },
            '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
          }}
        >
          <Box component="span" aria-hidden="true" sx={{ display: 'inline-flex', flexShrink: 0 }}><StateGlyph stage={stage} /></Box>
          <Typography component="span" noWrap sx={{ fontSize: 12, fontWeight: active || stage.state === 'in-progress' ? 800 : 600, lineHeight: 1.2, color: active ? '#fff' : locked ? 'text.disabled' : 'text.primary' }}>
            {stage.label}
          </Typography>
          {count && <Typography component="span" sx={{ fontSize: 10.5, fontWeight: 700, lineHeight: 1, color: active ? '#fff' : tone.main }}>{count}</Typography>}
          {stage.progress?.total > 0 && !locked && (
            <Box aria-hidden="true" sx={{ position: 'absolute', left: 6, right: 6, bottom: 1.5, height: 2, borderRadius: 1, bgcolor: active ? 'rgba(255,255,255,0.35)' : 'action.selected', overflow: 'hidden' }}>
              <Box sx={{ width: `${Math.min(100, (stage.progress.done / stage.progress.total) * 100)}%`, height: '100%', bgcolor: active ? '#fff' : tone.bar }} />
            </Box>
          )}
        </ButtonBase>
      </Tooltip>
      {!last && <Box aria-hidden="true" data-link="row" sx={{ flex: `0 0 ${LINK}px`, height: 2.5, borderRadius: 2, bgcolor: linkColor(stage) }} />}
    </>
  );
}

/* The student journey: nine connected stage tabs in one slim row, with
   Overview (home), Previous and Next on either side. Locked stages are visible
   but inert; each tab's tooltip gives its state, progress and next action. */
export default function StudentJourney({ stages, active = 'overview', onOpenStage }) {
  const current = stages.find(stage => stage.id === active);
  const prev = neighbour(stages, active, -1);
  const next = neighbour(stages, active, 1);
  const done = stages.filter(stage => stage.state === 'completed').length;

  const navButton = (target, dir) => {
    const blocked = !target || !target.accessible;
    const tip = !target ? '' : blocked ? target.reason || 'Not available yet' : `${dir < 0 ? 'Back to' : 'Continue to'} ${target.label}`;
    return (
      <Tooltip key={dir} title={tip} arrow>
        <span>
          <ButtonBase
            disabled={blocked} onClick={() => onOpenStage(target.id)} data-journey-nav={dir < 0 ? 'prev' : 'next'}
            aria-label={target ? `${dir < 0 ? 'Previous' : 'Next'} stage: ${target.label}` : dir < 0 ? 'Previous stage' : 'Next stage'}
            sx={{
              display: 'inline-flex', alignItems: 'center', p: 0.4, borderRadius: 1.25, color: 'primary.main', border: 1, borderColor: 'primary.main',
              '&.Mui-disabled': { color: 'text.disabled', borderColor: 'divider' }, '&:hover': { bgcolor: 'primary.soft' },
            }}
          >
            {dir < 0 ? <NavigateBeforeIcon sx={{ fontSize: 17 }} /> : <NavigateNextIcon sx={{ fontSize: 17 }} />}
          </ButtonBase>
        </span>
      </Tooltip>
    );
  };

  return (
    <Box data-journey sx={{ px: { xs: 1, md: 1.5 }, py: 0.75, display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
      <Tooltip title="Student overview" arrow>
        <ButtonBase onClick={() => onOpenStage('overview')} aria-label="Student overview" aria-current={active === 'overview' ? 'page' : undefined}
          sx={{ p: 0.5, borderRadius: 1.25, flexShrink: 0, color: active === 'overview' ? '#fff' : 'text.secondary', bgcolor: active === 'overview' ? 'primary.main' : 'action.hover' }}>
          <HomeIcon sx={{ fontSize: 17 }} />
        </ButtonBase>
      </Tooltip>
      {navButton(prev, -1)}
      <Box role="navigation" aria-label="Student journey" data-journey-map
        sx={{ flex: '1 1 auto', minWidth: 0, display: 'flex', alignItems: 'center', gap: 0, overflowX: 'auto', py: 0.5, '&::-webkit-scrollbar': { height: 0 } }}>
        {stages.map((stage, i) => <Tab key={stage.id} stage={stage} active={active === stage.id} onSelect={onOpenStage} last={i === stages.length - 1} />)}
      </Box>
      {navButton(next, 1)}
      <Typography aria-live="polite" sx={{ flexShrink: 0, fontSize: 11, fontWeight: 700, color: 'text.secondary', display: { xs: 'none', lg: 'block' }, minWidth: 64, textAlign: 'right' }}>
        {current ? `${current.index + 1} of ${stages.length}` : `${done} of ${stages.length} done`}
      </Typography>
    </Box>
  );
}
