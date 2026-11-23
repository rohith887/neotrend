const crypto = require('crypto');

/**
 * Small server logger for process-level and infrastructure events. One line per event with an ISO
 * timestamp and a short id, so a log line can be matched with what a user or another log reports.
 * Messages and stacks are scrubbed of tokens, MongoDB connection strings, e-mail addresses and
 * phone-like numbers before they are written.
 */
const SCRUBBERS = [
  [/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]'],
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[jwt]'],
  [/mongodb(\+srv)?:\/\/[^\s"'`]+/gi, 'mongodb://[redacted]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
  [/\+?\d[\d\s()-]{7,}\d/g, '[number]'], // no dots in the pattern, so IP addresses stay readable
];

const scrub = (value) => {
  if (value === undefined || value === null) return '';
  let text = String(value);
  for (const [pattern, replacement] of SCRUBBERS) text = text.replace(pattern, replacement);
  return text;
};

const newId = () => crypto.randomBytes(4).toString('hex');
const stamp = () => new Date().toISOString();

const contextText = (context) => {
  const parts = Object.entries(context || {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${scrub(v)}`);
  return parts.length ? ` ${parts.join(' ')}` : '';
};

/** Logs an error; returns the id written in the line. Pass `context.id` to reuse an existing id. */
const logError = (event, err, context = {}) => {
  const { id = newId(), ...rest } = context;
  const name = err && typeof err === 'object' ? err.name || 'Error' : 'Error';
  const message = err && typeof err === 'object' ? err.message : err;
  // eslint-disable-next-line no-console
  console.error(`[${stamp()}] [${event}] id=${id}${contextText(rest)} ${scrub(name)}: ${scrub(message)}`);
  if (err && err.stack) {
    // eslint-disable-next-line no-console
    console.error(scrub(err.stack));
  }
  return id;
};

const logWarn = (event, message, context) => {
  // eslint-disable-next-line no-console
  console.warn(`[${stamp()}] [${event}]${contextText(context)} ${scrub(message)}`);
};

const logInfo = (event, message, context) => {
  // eslint-disable-next-line no-console
  console.log(`[${stamp()}] [${event}]${contextText(context)} ${scrub(message)}`);
};

module.exports = { logError, logWarn, logInfo, scrub, newId };
