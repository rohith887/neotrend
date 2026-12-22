import { Box, Tab, Tabs } from '@mui/material';

/**
 * AppTabs — MUI tab bar. `tabs`: [{ id, label, icon, disabled, iconPosition }].
 * `pills` renders compact rounded buttons instead of underlined tabs (list filters).
 * Controlled via `value`/`onChange`. Any `children` render below the tabs as a
 * panel container.
 */
const PILL_SX = {
  minHeight: 32,
  '& .MuiTabs-indicator': { display: 'none' },
  '& .MuiTabs-flexContainer': { gap: 0.75 },
  '& .MuiTab-root': {
    minHeight: 28, height: 28, minWidth: 0, px: 1.25, py: 0,
    border: 1, borderColor: 'divider', borderRadius: 999,
    textTransform: 'none', fontSize: 12.5, fontWeight: 500, color: 'text.secondary', bgcolor: 'background.paper',
    '&:hover': { borderColor: 'primary.main', color: 'text.primary' },
  },
  '& .MuiTab-root.Mui-selected': { bgcolor: 'primary.main', borderColor: 'primary.main', color: 'primary.contrastText', fontWeight: 700 },
};

export default function AppTabs({ tabs = [], value, onChange, children, ariaLabel, pills = false, sx, ...rest }) {
  return (
    <Box>
      <Tabs
        value={value}
        onChange={(_, next) => onChange?.(next)}
        variant="scrollable"
        scrollButtons="auto"
        aria-label={ariaLabel}
        sx={pills ? { ...PILL_SX, ...sx } : sx}
        {...rest}
      >
        {tabs.map((t) => (
          <Tab
            key={t.id}
            value={t.id}
            label={t.label}
            icon={t.icon}
            iconPosition={t.iconPosition ?? (t.icon ? 'start' : undefined)}
            disabled={t.disabled}
          />
        ))}
      </Tabs>
      {children && <Box sx={{ pt: 2 }}>{children}</Box>}
    </Box>
  );
}
