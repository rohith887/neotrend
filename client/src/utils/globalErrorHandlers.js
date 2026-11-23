import { logger } from './logger.js';

let installed = false;

// Browser noise that is not an app bug.
const BENIGN = /ResizeObserver loop/i;

/**
 * Route errors that escape React (event handlers, timers, un-awaited promises) into the same logger as the
 * ErrorBoundary. Log only: the default browser behaviour is untouched.
 */
export function installGlobalErrorHandlers() {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  window.addEventListener('error', (event) => {
    // Resource load failures (<img>, <script>) arrive with a non-window target; they are not script errors.
    if (event.target && event.target !== window) return;
    if (BENIGN.test(event.message || '')) return;
    logger.error('window-error', event.error || event.message, { source: 'window.onerror', route: window.location.pathname });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    if (reason && reason.__CANCEL__) return; // cancelled axios request
    logger.error('unhandled-rejection', reason, { source: 'unhandledrejection', route: window.location.pathname });
  });
}
