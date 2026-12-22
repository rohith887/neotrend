import { alpha, createTheme } from '@mui/material/styles';

const FONT_FAMILY =
  "'Manrope', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

/* ── Design tokens (single source of truth) ─────────────────────── */
const TOKENS = {
  light: {
    primary: '#0f766e',
    primaryHover: '#0b5f59',
    primarySoft: '#e8f4f2',
    primaryBorder: '#a9d6d0',
    violet: '#6d4fc2',
    violetSoft: '#f0ecfa',
    success: '#17935a',
    successSoft: '#e7f6ee',
    successBorder: '#b5e3cb',
    warning: '#d97706',
    warningSoft: '#fff3df',
    warningBorder: '#f6d49a',
    danger: '#dc3c3c',
    dangerSoft: '#fdeded',
    dangerBorder: '#f5b5b5',
    info: '#0e8aa8',
    infoSoft: '#e2f4f9',
    infoBorder: '#a6dbe8',
    bg: '#f3f5f9',
    surface: '#ffffff',
    surface2: '#f7f9fc',
    surface3: '#eef1f6',
    border: '#e4e8ef',
    borderStrong: '#cbd2de',
    text1: '#0f172a',
    text2: '#475569',
    text3: '#64748b',
  },
  dark: {
    primary: '#2dd4bf',
    primaryHover: '#5eead4',
    primarySoft: 'rgba(45, 212, 191, 0.15)',
    primaryBorder: 'rgba(45, 212, 191, 0.35)',
    violet: '#a78bfa',
    violetSoft: 'rgba(167, 139, 250, 0.14)',
    success: '#34d399',
    successSoft: 'rgba(52, 211, 153, 0.14)',
    successBorder: 'rgba(52, 211, 153, 0.35)',
    warning: '#fbbf24',
    warningSoft: 'rgba(251, 191, 36, 0.14)',
    warningBorder: 'rgba(251, 191, 36, 0.35)',
    danger: '#f87171',
    dangerSoft: 'rgba(248, 113, 113, 0.14)',
    dangerBorder: 'rgba(248, 113, 113, 0.35)',
    info: '#38bdf8',
    infoSoft: 'rgba(56, 189, 248, 0.14)',
    infoBorder: 'rgba(56, 189, 248, 0.35)',
    bg: '#0b1120',
    surface: '#131b2e',
    surface2: '#1a2438',
    surface3: '#1f2b42',
    border: '#243049',
    borderStrong: '#35456a',
    text1: '#e8ecf5',
    text2: '#a3adc5',
    text3: '#7283a6',
  },
};

// Soft, layered, slate-tinted shadows: depth without a heavy edge.
const SHADOWS = {
  xs: '0 1px 2px rgba(15, 23, 42, 0.04), 0 1px 1px rgba(15, 23, 42, 0.03)',
  sm: '0 1px 3px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04)',
  md: '0 6px 14px -4px rgba(15, 23, 42, 0.10), 0 2px 5px -2px rgba(15, 23, 42, 0.05)',
  lg: '0 18px 36px -10px rgba(15, 23, 42, 0.18), 0 6px 12px -6px rgba(15, 23, 42, 0.08)',
};

/**
 * Build the app-wide MUI theme for the given mode.
 * @param {'light'|'dark'} mode
 */
export function createAppTheme(mode = 'light') {
  const c = TOKENS[mode] || TOKENS.light;
  const isDark = mode === 'dark';

  const shadows = isDark
    ? {
        xs: '0 1px 2px rgba(0, 0, 0, 0.30)',
        sm: '0 1px 3px rgba(0, 0, 0, 0.36)',
        md: '0 6px 14px -4px rgba(0, 0, 0, 0.45)',
        lg: '0 18px 36px -10px rgba(0, 0, 0, 0.55)',
      }
    : SHADOWS;

  const focusRing = `0 0 0 3px ${alpha(c.primary, 0.16)}`;
  // Primary buttons get a faint top-light gradient and inner highlight for depth.
  const primaryGradient = `linear-gradient(180deg, ${alpha('#ffffff', isDark ? 0.10 : 0.14)} 0%, ${alpha('#ffffff', 0)} 100%), ${c.primary}`;
  const primaryGradientHover = `linear-gradient(180deg, ${alpha('#ffffff', 0.08)} 0%, ${alpha('#ffffff', 0)} 100%), ${c.primaryHover}`;
  const innerHighlight = `inset 0 1px 0 ${alpha('#ffffff', isDark ? 0.14 : 0.20)}`;

  const theme = createTheme({
    palette: {
      mode,
      primary: { main: c.primary, hover: c.primaryHover, soft: c.primarySoft, border: c.primaryBorder, contrastText: '#ffffff' },
      secondary: { main: c.violet, soft: c.violetSoft, contrastText: '#ffffff' },
      success: { main: c.success, soft: c.successSoft, border: c.successBorder, contrastText: '#ffffff' },
      warning: { main: c.warning, soft: c.warningSoft, border: c.warningBorder, contrastText: '#ffffff' },
      error: { main: c.danger, soft: c.dangerSoft, border: c.dangerBorder, contrastText: '#ffffff' },
      info: { main: c.info, soft: c.infoSoft, border: c.infoBorder, contrastText: '#ffffff' },
      background: { default: c.bg, paper: c.surface },
      text: { primary: c.text1, secondary: c.text2, disabled: c.text3 },
      divider: c.border,
      action: { hover: c.surface2, selected: c.primarySoft, disabled: c.text3 },
    },

    shape: { borderRadius: 10 },

    spacing: 8,

    typography: {
      fontFamily: FONT_FAMILY,
      fontSize: 14,
      htmlFontSize: 14,
      h1: { fontSize: 24, fontWeight: 800, letterSpacing: '-0.022em' },
      h2: { fontSize: 20, fontWeight: 800, letterSpacing: '-0.02em' },
      h3: { fontSize: 18, fontWeight: 700, letterSpacing: '-0.015em' },
      h4: { fontSize: 16, fontWeight: 700, letterSpacing: '-0.012em' },
      h5: { fontSize: 14, fontWeight: 700, letterSpacing: '-0.008em' },
      h6: { fontSize: 13, fontWeight: 700, letterSpacing: '-0.005em' },
      subtitle1: { fontSize: 14, fontWeight: 500 },
      subtitle2: { fontSize: 12.5, fontWeight: 600 },
      body1: { fontSize: 14, lineHeight: 1.6 },
      body2: { fontSize: 13, lineHeight: 1.55 },
      button: { fontSize: 13, fontWeight: 600, textTransform: 'none' },
      caption: { fontSize: 12, fontWeight: 500 },
      overline: { fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' },
    },

    components: {
      /* ── Global baseline (former crm.css rules) ─────────────────── */
      MuiCssBaseline: {
        styleOverrides: {
          'html, body, #root': {
            height: '100%',
          },
          body: {
            color: c.text2,
            WebkitFontSmoothing: 'antialiased',
            MozOsxFontSmoothing: 'grayscale',
            textRendering: 'optimizeLegibility',
            // A barely-there vertical wash instead of a flat grey page.
            backgroundColor: c.bg,
            backgroundImage: isDark
              ? `linear-gradient(180deg, ${alpha('#ffffff', 0.015)} 0%, ${alpha('#000000', 0.10)} 100%)`
              : 'linear-gradient(180deg, #f8fafd 0%, #f1f4f9 100%)',
            backgroundAttachment: 'fixed',
          },
          '*': {
            scrollbarWidth: 'thin',
            scrollbarColor: `${c.borderStrong} transparent`,
          },
          a: {
            color: c.primary,
            textDecoration: 'none',
            transition: 'color 150ms ease',
            '&:hover': { color: c.primaryHover },
          },
          button: {
            fontFamily: 'inherit',
          },
          '::selection': {
            backgroundColor: c.primarySoft,
            color: c.primary,
          },
          ':focus-visible': {
            outline: `2px solid ${c.primary}`,
            outlineOffset: 2,
            borderRadius: 6,
          },
          '*::-webkit-scrollbar': {
            width: 6,
            height: 6,
          },
          '*::-webkit-scrollbar-track': {
            backgroundColor: 'transparent',
          },
          '*::-webkit-scrollbar-thumb': {
            backgroundColor: c.borderStrong,
            borderRadius: 999,
            '&:hover': { backgroundColor: c.text3 },
          },
        },
      },

      /* ── Button ─────────────────────────────────────────────────── */
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            textTransform: 'none',
            fontWeight: 600,
            borderRadius: 9,
            fontFamily: FONT_FAMILY,
            lineHeight: 1,
            whiteSpace: 'nowrap',
            letterSpacing: '-0.005em',
            transition: 'background-color 150ms ease, box-shadow 150ms ease, border-color 150ms ease, color 150ms ease, transform 80ms ease',
            '&:active': { transform: 'translateY(0.5px)' },
          },
          sizeSmall: { height: 30, paddingInline: 10, fontSize: 12.5 },
          sizeMedium: { height: 36, paddingInline: 14, fontSize: 13 },
          sizeLarge: { height: 44, paddingInline: 20, fontSize: 14 },
          containedPrimary: {
            backgroundColor: c.primary,
            backgroundImage: primaryGradient,
            boxShadow: `${innerHighlight}, ${shadows.sm}`,
            '&:hover': { backgroundColor: c.primaryHover, backgroundImage: primaryGradientHover, boxShadow: `${innerHighlight}, ${shadows.md}` },
            '&.Mui-disabled': { backgroundImage: 'none', boxShadow: 'none' },
          },
          outlined: { borderColor: c.border, backgroundColor: c.surface, boxShadow: shadows.xs },
          outlinedPrimary: {
            borderColor: c.primaryBorder,
            color: c.primary,
            '&:hover': { borderColor: c.primary, backgroundColor: c.primarySoft, color: c.primary },
          },
          text: {
            color: c.text2,
            '&:hover': { backgroundColor: c.surface2, color: c.text1 },
          },
        },
      },

      /* ── TextField / Select / Inputs ───────────────────────────── */
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: 9,
            fontFamily: FONT_FAMILY,
            fontSize: 13.5,
            backgroundColor: c.surface,
            transition: 'box-shadow 150ms ease, background-color 150ms ease',
            '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: c.borderStrong },
            '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
              borderColor: c.primary,
              boxShadow: focusRing,
            },
            '&.Mui-error .MuiOutlinedInput-notchedOutline': { borderColor: c.danger },
          },
          notchedOutline: { borderColor: c.border },
        },
      },
      MuiInputLabel: {
        styleOverrides: {
          root: {
            fontFamily: FONT_FAMILY,
            '&.Mui-focused': { color: c.primary },
          },
        },
      },
      MuiInputBase: {
        styleOverrides: {
          root: { fontFamily: FONT_FAMILY, fontSize: 13.5 },
        },
      },
      MuiTextField: {
        defaultProps: { size: 'small', variant: 'outlined' },
      },
      MuiSelect: {
        defaultProps: { size: 'small' },
      },

      /* ── Card / Paper ──────────────────────────────────────────── */
      MuiCard: {
        defaultProps: { elevation: 0 },
        styleOverrides: {
          root: {
            borderRadius: 14,
            border: `1px solid ${c.border}`,
            backgroundColor: c.surface,
            boxShadow: shadows.xs,
          },
        },
      },
      MuiPaper: {
        styleOverrides: {
          root: { backgroundImage: 'none' },
          rounded: { borderRadius: 14 },
          elevation1: { boxShadow: shadows.sm },
          elevation2: { boxShadow: shadows.md },
          elevation3: { boxShadow: shadows.lg },
        },
      },

      /* ── Dialog / Backdrop / Menus / Tooltip ───────────────────── */
      MuiDialog: {
        styleOverrides: {
          paper: {
            borderRadius: 16,
            boxShadow: shadows.lg,
            backgroundColor: c.surface,
            border: `1px solid ${alpha(c.border, isDark ? 0.9 : 0.7)}`,
          },
        },
      },
      MuiBackdrop: {
        styleOverrides: {
          root: {
            '&:not(.MuiBackdrop-invisible)': {
              backgroundColor: isDark ? 'rgba(2, 6, 18, 0.62)' : 'rgba(15, 23, 42, 0.38)',
              backdropFilter: 'blur(2px)',
            },
          },
        },
      },
      MuiMenu: {
        styleOverrides: {
          paper: {
            borderRadius: 12,
            border: `1px solid ${c.border}`,
            boxShadow: shadows.lg,
          },
        },
      },
      MuiPopover: {
        styleOverrides: {
          paper: { borderRadius: 12, border: `1px solid ${c.border}`, boxShadow: shadows.lg },
        },
      },
      MuiDrawer: {
        styleOverrides: {
          paper: { boxShadow: shadows.lg },
        },
      },
      MuiTooltip: {
        styleOverrides: {
          tooltip: {
            backgroundColor: isDark ? '#e8ecf5' : '#0f172a',
            color: isDark ? '#0f172a' : '#f8fafc',
            fontFamily: FONT_FAMILY,
            fontWeight: 500,
            borderRadius: 8,
            boxShadow: shadows.md,
          },
          arrow: { color: isDark ? '#e8ecf5' : '#0f172a' },
        },
      },

      /* ── Tabs ──────────────────────────────────────────────────── */
      MuiTabs: {
        styleOverrides: {
          indicator: { backgroundColor: c.primary, height: 3, borderRadius: '3px 3px 0 0', boxShadow: `0 -1px 6px ${alpha(c.primary, 0.35)}` },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            textTransform: 'none',
            fontFamily: FONT_FAMILY,
            fontSize: 13,
            fontWeight: 500,
            minHeight: 44,
            color: c.text3,
            transition: 'color 150ms ease, background-color 150ms ease',
            '&.Mui-selected': { color: c.primary, fontWeight: 600 },
          },
        },
      },

      /* ── Chip ──────────────────────────────────────────────────── */
      MuiChip: {
        styleOverrides: {
          root: {
            fontFamily: FONT_FAMILY,
            fontSize: 12.5,
            fontWeight: 500,
            height: 28,
            borderRadius: 999,
          },
          colorDefault: {
            backgroundColor: c.surface2,
            color: c.text3,
            '&:hover': { backgroundColor: c.surface3, color: c.text1 },
          },
          colorPrimary: { backgroundColor: c.primarySoft, color: c.primary },
          colorSecondary: { backgroundColor: c.violetSoft, color: c.violet },
          colorSuccess: { backgroundColor: c.successSoft, color: c.success, boxShadow: `inset 0 0 0 1px ${c.successBorder}` },
          colorError: { backgroundColor: c.dangerSoft, color: c.danger, boxShadow: `inset 0 0 0 1px ${c.dangerBorder}` },
          colorWarning: { backgroundColor: c.warningSoft, color: c.warning, boxShadow: `inset 0 0 0 1px ${c.warningBorder}` },
          colorInfo: { backgroundColor: c.infoSoft, color: c.info, boxShadow: `inset 0 0 0 1px ${c.infoBorder}` },
        },
      },

      /* ── IconButton ────────────────────────────────────────────── */
      MuiIconButton: {
        styleOverrides: {
          root: {
            borderRadius: 9,
            color: c.text3,
            transition: 'background-color 150ms ease, color 150ms ease',
            '&:hover': { backgroundColor: c.surface2, color: c.text1 },
          },
          sizeSmall: { width: 30, height: 30 },
          sizeMedium: { width: 34, height: 34 },
        },
      },

      /* ── Table ─────────────────────────────────────────────────── */
      MuiTable: {
        styleOverrides: {
          root: { backgroundColor: 'transparent' },
        },
      },
      MuiTableCell: {
        styleOverrides: {
          root: {
            fontFamily: FONT_FAMILY,
            borderColor: c.border,
            fontSize: 13.5,
          },
          head: {
            backgroundColor: c.surface2,
            fontSize: 12.5,
            fontWeight: 700,
            color: c.text3,
            padding: '10px 18px',
            whiteSpace: 'nowrap',
            letterSpacing: '0.015em',
            borderBottom: `1px solid ${c.borderStrong}`,
          },
          body: {
            fontSize: 14,
            fontWeight: 500,
            color: c.text1,
            padding: '12px 18px',
            fontVariantNumeric: 'tabular-nums',
          },
        },
      },
      MuiTableRow: {
        styleOverrides: {
          root: {
            transition: 'background-color 150ms ease',
            '&.MuiTableRow-hover:hover': { backgroundColor: alpha(c.primary, isDark ? 0.08 : 0.045) },
            '&:last-of-type .MuiTableCell-root': { borderBottom: 'none' },
          },
        },
      },
    },
  });

  return {
    ...theme,
    shadows: theme.shadows.map((shadow, index) => (index === 1 ? shadows.sm : shadow)),
  };
}

/** Prebuilt light theme (matches `data-theme="light"`). */
export const muiLightTheme = createAppTheme('light');

/** Prebuilt dark theme (matches `data-theme="dark"`). */
export const muiDarkTheme = createAppTheme('dark');

export default createAppTheme;
