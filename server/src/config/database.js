const mongoose = require('mongoose');
const config = require('./index');
const { logError, logInfo, logWarn } = require('../utils/logger');

/* Connection lifecycle logging, attached once per process. A disconnect is only logged: the driver
   reconnects by itself, and requests made meanwhile fail through the normal error handler. */
let connectionLoggingAttached = false;
const attachConnectionLogging = () => {
  if (connectionLoggingAttached) return;
  connectionLoggingAttached = true;
  const conn = mongoose.connection;
  conn.on('connected', () => logInfo('mongodb', 'connected', { host: conn.host, db: conn.name }));
  conn.on('disconnected', () => logWarn('mongodb', 'disconnected; the driver will keep trying to reconnect'));
  conn.on('reconnected', () => logInfo('mongodb', 'reconnected', { host: conn.host, db: conn.name }));
  conn.on('error', (err) => logError('mongodb-error', err));
};

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

// Hosts named in a mongodb:// or mongodb+srv:// URI (credentials never read).
const hostsOf = (uri) => {
  const authority = String(uri || '').replace(/^mongodb(\+srv)?:\/\//, '').split('/')[0].split('@').pop();
  return authority.split(',').map((entry) => entry.trim().replace(/^\[|\](:\d+)?$/g, '').replace(/:\d+$/, '')).filter(Boolean);
};

const connectDB = async () => {
  attachConnectionLogging();
  mongoose.set('strictQuery', true);
  // A process that is not running in production must never create collections
  // or build/alter indexes on a database that is not on this machine. This is
  // what stops a developer's local backend from changing a live database's
  // schema merely by loading new models. APP_URL is deliberately NOT consulted: a local process
  // may carry a live APP_URL and must still be unable to alter a remote database. Only
  // NODE_ENV=production (the live server) or an explicit MONGO_ALLOW_REMOTE_INDEX_BUILD=true
  // (a deliberate shared development/staging database) lifts the guard.
  const remote = hostsOf(config.mongoUri).some((host) => !LOOPBACK.has(host));
  const protect = config.nodeEnv !== 'production' && remote && process.env.MONGO_ALLOW_REMOTE_INDEX_BUILD !== 'true';
  if (protect) {
    // eslint-disable-next-line no-console
    console.warn('[database] NODE_ENV is not "production" and the database is not local: automatic index and collection creation is DISABLED for this process.');
  }
  const conn = await mongoose.connect(config.mongoUri, protect ? { autoIndex: false, autoCreate: false } : undefined);
  // eslint-disable-next-line no-console
  console.log(`MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
  return conn;
};

module.exports = { connectDB, hostsOf };
