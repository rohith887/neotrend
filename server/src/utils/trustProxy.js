/**
 * Express `trust proxy` value from TRUST_PROXY (see .env.example).
 *   unset / empty      -> 1 when NODE_ENV=production (nginx in front), otherwise false
 *   false, 0, off, no  -> false (trust no proxy: req.ip is the direct peer)
 *   a whole number     -> that many proxy hops (1 = nginx on the same machine)
 *   true, on, yes      -> true (trusts every hop; lets clients spoof their IP; not recommended)
 *   anything else      -> passed to Express as-is (e.g. "loopback", "127.0.0.1", a CIDR list)
 */
const trustProxySetting = (raw, nodeEnv) => {
  if (raw === undefined || raw === null || String(raw).trim() === '') return nodeEnv === 'production' ? 1 : false;
  const value = String(raw).trim();
  const lower = value.toLowerCase();
  if (['false', '0', 'off', 'no'].includes(lower)) return false;
  if (['true', 'on', 'yes'].includes(lower)) return true;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
};

module.exports = { trustProxySetting };
