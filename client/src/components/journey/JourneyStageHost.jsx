import { useEffect, useState } from 'react';
import { Box } from '@mui/material';

/* Renders each stage the viewer has opened and keeps it mounted while hidden,
   so unsaved form input, filters and scroll position survive stage changes.
   Remount it with a new `key` when the student changes. */
export default function JourneyStageHost({ active, renderStage }) {
  const [visited, setVisited] = useState(() => [active]);
  useEffect(() => { setVisited(prev => (prev.includes(active) ? prev : [...prev, active])); }, [active]);
  const mounted = visited.includes(active) ? visited : [...visited, active];
  return mounted.map(id => (
    <Box key={id} hidden={id !== active} data-journey-stage={id}
      sx={{ display: id === active ? 'flex' : 'none', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }}>
      {renderStage(id)}
    </Box>
  ));
}
