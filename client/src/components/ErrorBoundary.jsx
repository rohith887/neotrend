import { Component, forwardRef } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { Box, Drawer, Typography } from '@mui/material';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlineOutlined';
// Direct imports, not the ui/mui index: DataTable (in that index) imports this file, and the cycle
// would leave `forwardRef` uninitialised when DataTable calls withSectionBoundary at load time.
import PrimaryButton from '../ui/mui/PrimaryButton.jsx';
import SecondaryButton from '../ui/mui/SecondaryButton.jsx';
import { logger } from '../utils/logger.js';

/**
 * ErrorFallback — what the user sees when a render error is caught. It uses only MUI and (when a router
 * exists) a router Link, so it still renders when the app's own contexts are broken.
 */
function ErrorFallback({ scope, reference }) {
  const inRouter = useInRouterContext();
  const fullScreen = scope === 'app';
  return (
    <Box
      role="alert"
      sx={{
        flex: 1,
        minHeight: fullScreen ? '100vh' : 240,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        gap: 1,
        p: 4,
        bgcolor: 'background.default',
      }}
    >
      <ErrorOutlineIcon sx={{ fontSize: 40, color: 'error.main' }} />
      <Typography component="h2" sx={{ fontSize: 18, fontWeight: 700 }}>Something went wrong</Typography>
      <Typography sx={{ fontSize: 13, color: 'text.secondary', maxWidth: 420 }}>
        This page hit an unexpected problem. Reloading usually fixes it. If it keeps happening, tell your supervisor
        {reference ? ` and quote reference ${reference}` : ''}.
      </Typography>
      <Box sx={{ display: 'flex', gap: 1, mt: 1.5 }}>
        <PrimaryButton size="small" onClick={() => window.location.reload()}>Reload</PrimaryButton>
        {inRouter
          ? <SecondaryButton size="small" component={Link} to="/">Back to dashboard</SecondaryButton>
          : <SecondaryButton size="small" component="a" href="/">Back to dashboard</SecondaryButton>}
      </Box>
    </Box>
  );
}

/** SectionFallback — compact in-place message for one card/table, so the rest of the page keeps working. */
function SectionFallback({ reference, onRetry }) {
  return (
    <Box
      role="alert"
      sx={{
        display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap',
        p: 2, border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper',
      }}
    >
      <ErrorOutlineIcon sx={{ fontSize: 20, color: 'error.main' }} />
      <Typography sx={{ fontSize: 13, color: 'text.secondary', flex: 1, minWidth: 200 }}>
        This section couldn&apos;t be shown.{reference ? ` Reference ${reference}.` : ''}
      </Typography>
      <SecondaryButton size="small" onClick={onRetry}>Try again</SecondaryButton>
    </Box>
  );
}

/**
 * ErrorBoundary — catches render/lifecycle errors in its subtree.
 *   scope="app"     top-level: wraps the whole app.
 *   scope="route"   per-route: wraps the page area so the header/shell stays alive.
 *   scope="section" one card/table: shows a compact message in its place; "Try again" re-renders it.
 * `resetKey` (e.g. the route path): when it changes the boundary clears itself and tries rendering again.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, reference: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    const reference = logger.error('render-error', error, {
      scope: this.props.scope || 'route',
      route: window.location.pathname,
      componentStack: info?.componentStack,
    });
    this.setState({ reference });
  }

  componentDidUpdate(prevProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null, reference: null });
    }
  }

  render() {
    if (this.state.error && this.props.scope === 'section') {
      const fallback = <SectionFallback reference={this.state.reference} onRetry={() => this.setState({ error: null, reference: null })} />;
      return this.props.wrapFallback ? this.props.wrapFallback(fallback) : fallback;
    }
    if (this.state.error) return <ErrorFallback scope={this.props.scope || 'route'} reference={this.state.reference} />;
    return this.props.children;
  }
}

/**
 * Wraps a component so a render error inside it shows SectionFallback instead of taking down the page.
 * Refs are passed through (e.g. DispositionForm's submit handle). `{ drawer: true }` is for right-hand
 * drawers taking `open`/`onClose`: the message then shows inside a plain drawer, and closing it resets.
 * `{ floating: true }` is for overlays (dialer, pop-ups, modals) that have no place in the page flow: the
 * message shows in a small fixed card at the bottom right instead.
 */
export function withSectionBoundary(WrappedComponent, { drawer = false, floating = false } = {}) {
  const SectionBoundary = forwardRef(function SectionBoundary(props, ref) {
    const wrapFallback = drawer
      ? (node) => (
        <Drawer anchor="right" open={!!props.open} onClose={props.onClose} slotProps={{ paper: { sx: { width: 420, maxWidth: '90vw' } } }}>
          <Box sx={{ p: 2 }}>{node}</Box>
        </Drawer>
      )
      : floating
        // A closed dialog shows nothing; closing it also resets the boundary (resetKey below).
        ? (node) => (props.open === false ? null : <Box sx={{ position: 'fixed', right: 16, bottom: 16, zIndex: 1400, width: 360, maxWidth: 'calc(100vw - 32px)', boxShadow: 3, borderRadius: 1 }}>{node}</Box>)
        : undefined;
    const tracksOpen = drawer || (floating && 'open' in props);
    return (
      <ErrorBoundary scope="section" resetKey={tracksOpen ? !!props.open : undefined} wrapFallback={wrapFallback}>
        <WrappedComponent {...props} {...(ref ? { ref } : {})} />
      </ErrorBoundary>
    );
  });
  SectionBoundary.displayName = `withSectionBoundary(${WrappedComponent.displayName || WrappedComponent.name || 'Component'})`;
  return SectionBoundary;
}
