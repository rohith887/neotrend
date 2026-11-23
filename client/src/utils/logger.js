/**
 * Client logger. One small interface (`logger.error / warn / info`) with pluggable sinks, so an external
 * reporter (Sentry, etc.) can be added later with `addLogSink(fn)` without touching any call site.
 *
 * Privacy: nothing here ever sends data anywhere. Messages and stacks are scrubbed of tokens, e-mail
 * addresses and phone-like numbers before they reach any sink, URLs lose their query string (search
 * terms can hold names or numbers), and callers pass a small whitelisted `context` (route, component
 * stack, status, ...), never request or response bodies, headers or user objects.
 */

const SCRUBBERS = [
  [/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]'],
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[jwt]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
  [/\+?\d[\d\s().-]{7,}\d/g, '[number]'],
];

export const scrub = (value) => {
  if (value == null) return value;
  let text = String(value);
  for (const [pattern, replacement] of SCRUBBERS) text = text.replace(pattern, replacement);
  return text;
};

// Path only: no query string, no hash.
export const pathOf = (url) => scrub(String(url || '').split(/[?#]/)[0]);

const ALLOWED_CONTEXT = ['source', 'route', 'componentStack', 'scope', 'status', 'method', 'url', 'kind', 'code', 'requestId'];

const cleanContext = (context = {}) => {
  const out = {};
  for (const key of ALLOWED_CONTEXT) {
    if (context[key] === undefined || context[key] === null) continue;
    out[key] = key === 'url' ? pathOf(context[key]) : scrub(context[key]);
  }
  return out;
};

const describe = (err) => {
  if (err && typeof err === 'object') {
    return { name: scrub(err.name || 'Error'), message: scrub(err.message || String(err)), stack: scrub(err.stack || '') };
  }
  return { name: 'Error', message: scrub(String(err)), stack: '' };
};

const consoleSink = (entry) => {
  const method = entry.level === 'error' ? 'error' : entry.level === 'warn' ? 'warn' : 'info';
  // eslint-disable-next-line no-console
  console[method](`[${entry.event}] ${entry.id}`, entry.error ? `${entry.error.name}: ${entry.error.message}` : '', entry.context, entry.error?.stack || '');
};

const sinks = [consoleSink];

/** Register an extra sink, e.g. `addLogSink((entry) => reporter.capture(entry))`. Returns an unsubscribe function. */
export const addLogSink = (fn) => {
  sinks.push(fn);
  return () => { const i = sinks.indexOf(fn); if (i >= 0) sinks.splice(i, 1); };
};

const newId = () => Math.random().toString(36).slice(2, 10);

const emit = (level, event, err, context) => {
  const entry = {
    id: newId(),
    level,
    event,
    time: new Date().toISOString(),
    error: err === undefined || err === null ? null : describe(err),
    context: cleanContext(context),
  };
  for (const sink of sinks) {
    try { sink(entry); } catch { /* a broken sink must never break the app */ }
  }
  return entry.id; // lets the UI show a reference the user can quote
};

export const logger = {
  error: (event, err, context) => emit('error', event, err, context),
  warn: (event, err, context) => emit('warn', event, err, context),
  info: (event, context) => emit('info', event, null, context),
};

export default logger;
