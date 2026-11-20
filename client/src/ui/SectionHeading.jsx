import { Box } from '@mui/material';

/**
 * SectionHeading: the one heading style for the Call Workspace panels
 * (CALL OUTCOME, REMARK HISTORY, CALL SCRIPT and the profile form sections).
 * 12px / 700 / uppercase, 14px primary icon, 8px gap, hairline rule to the
 * right. Callers set vertical spacing through `sx` (24px between sections,
 * 8-16px under the heading).
 */
export default function SectionHeading({ icon, children, optional = false, rule = true, sx }) {
  return (
    <Box
      role="heading"
      aria-level={3}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        mb: 1,
        fontSize: 12,
        fontWeight: 700,
        letterSpacing: '0.06em',
        textTransform: 'uppercase',
        color: 'text.secondary',
        lineHeight: 1.2,
        ...sx,
      }}
    >
      {icon && (
        <Box component="span" aria-hidden="true" sx={{ display: 'inline-flex', color: 'primary.main', '& svg': { fontSize: 14 } }}>
          {icon}
        </Box>
      )}
      {children}
      {optional && (
        <Box component="span" sx={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0, color: 'text.disabled' }}>
          (Optional)
        </Box>
      )}
      {rule && <Box aria-hidden="true" sx={{ flex: 1, height: '1px', bgcolor: 'divider', ml: 0.5 }} />}
    </Box>
  );
}
