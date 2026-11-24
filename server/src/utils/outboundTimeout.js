/**
 * Time limit for outbound HTTP calls to WhatsApp / Meta. Without one, Node's fetch can wait up to 5 minutes
 * on a stalled provider while the browser gives up after 30 s and the agent presses Send again.
 * WHATSAPP_TIMEOUT_MS overrides the default (used by tests).
 */
const DEFAULT_TIMEOUT_MS = 10000;

const whatsappTimeoutMs = () => {
  const n = parseInt(process.env.WHATSAPP_TIMEOUT_MS, 10);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_TIMEOUT_MS;
};

// AbortSignal.timeout() rejects fetch with a DOMException named "TimeoutError".
const isTimeoutError = (err) => err?.name === 'TimeoutError' || err?.cause?.name === 'TimeoutError';

module.exports = { whatsappTimeoutMs, isTimeoutError, DEFAULT_TIMEOUT_MS };
