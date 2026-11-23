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

const connectDB = async () => {
  attachConnectionLogging();
  mongoose.set('strictQuery', true);
  const conn = await mongoose.connect(config.mongoUri);
  // eslint-disable-next-line no-console
  console.log(`MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
  return conn;
};

module.exports = { connectDB };
