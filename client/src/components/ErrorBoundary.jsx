import { Component } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { Box, Typography } from '@mui/material';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlineOutlined';
import { PrimaryButton, SecondaryButton } from '../ui/mui/index.js';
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
      return <SectionFallback reference={this.state.reference} onRetry={() => this.setState({ error: null, reference: null })} />;
    }
    if (this.state.error) return <ErrorFallback scope={this.props.scope || 'route'} reference={this.state.reference} />;
    return this.props.children;
  }
}

/** Wraps a component so a render error inside it shows SectionFallback instead of taking down the page. */
export function withSectionBoundary(WrappedComponent) {
  function SectionBoundary(props) {
    return <ErrorBoundary scope="section"><WrappedComponent {...props} /></ErrorBoundary>;
  }
  SectionBoundary.displayName = `withSectionBoundary(${WrappedComponent.displayName || WrappedComponent.name || 'Component'})`;
  return SectionBoundary;
}
