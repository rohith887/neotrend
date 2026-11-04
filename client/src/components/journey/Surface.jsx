import { Box, Typography } from '@mui/material';

/* The Home cockpit's one card style: white, rounded, softly lifted from the
   grey page. Everything on the desk sits on a Surface so the layers read as
   separate pieces (identity, journey, information, actions) instead of one
   flat sheet. */
export const SURFACE_SHADOW = '0 1px 2px rgba(15,23,42,0.06), 0 4px 14px rgba(15,23,42,0.05)';

export default function Surface({ children, sx, component = 'section', ...rest }) {
  return (
    <Box component={component} {...rest}
      sx={{ bgcolor: 'background.paper', borderRadius: 1.5, boxShadow: SURFACE_SHADOW, border: 1, borderColor: 'rgba(15,23,42,0.04)', minWidth: 0, ...sx }}>
      {children}
    </Box>
  );
}

/* Small, quiet card heading: label on the left, optional action on the right. */
export function SurfaceTitle({ icon, title, action, sx }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, minHeight: 28, ...sx }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
        {icon && <Box component="span" aria-hidden="true" sx={{ display: 'inline-flex', color: 'primary.main' }}>{icon}</Box>}
        <Typography component="h3" sx={{ fontSize: 12, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'text.secondary' }}>{title}</Typography>
      </Box>
      {action}
    </Box>
  );
}
