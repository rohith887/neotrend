const app = require('./app');
const config = require('./config');
const { connectDB } = require('./config/database');
const { ensureDefaultDispositions } = require('./services/disposition.service');
const telephonyService = require('./services/telephony.service');
const mongoose = require('mongoose');

const start = async () => {
  try {
    await connectDB();
    console.log("Registered Models:");
console.log(mongoose.modelNames());
    await ensureDefaultDispositions();
    await require('./models/WorkflowOperation').init();
    require('./services/workflowOperation.service').startWorker();

    // Outbound calls are placed by the agent's OWN browser softphone over WSS
    // (default), so no server-side PBX socket is opened at all. Set
    // CALL_ORIGINATOR=ami to boot the legacy Asterisk AMI bridge instead
    // (non-blocking — it reconnects in the background forever).
    if (config.telephony.originator === 'ami') {
      if (config.telephony.isConfigured) {
        telephonyService.init();
        console.log(`AMI telephony bridge starting (${config.telephony.ami.host}:${config.telephony.ami.port})`);
      } else {
        console.log('CALL_ORIGINATOR=ami but AMI is not configured — call origination will be unavailable');
      }
    } else {
      console.log('Browser-originated calls (CALL_ORIGINATOR=browser) — no AMI bridge is started');
    }

    app.listen(config.port, () => {
      // eslint-disable-next-line no-console
      console.log(`TASA CRM API running on http://localhost:${config.port} (${config.nodeEnv})`);
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Failed to start server:', err.message);
    process.exit(1);
  }
};

const shutdown = (signal) => {
  // eslint-disable-next-line no-console
  console.log(`${signal} received — shutting down AMI telephony bridge...`);
  try {
    telephonyService.shutdown();
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('AMI shutdown error:', err.message);
  }
  process.exit(0);
};

/* Process-level safety net: anything that escapes request handling (timers, event emitters, un-awaited
   promises) is logged with an id instead of disappearing or killing the process silently.
   EXIT_ON_UNCAUGHT=true (default off) exits with code 1 after logging, so a process manager (pm2) restarts
   a clean process. Leave it off unless something is confirmed to restart the server. */
const { logError } = require('./utils/logger');

const EXIT_ON_UNCAUGHT = String(process.env.EXIT_ON_UNCAUGHT || '').trim().toLowerCase() === 'true';
const exitAfterLogging = () => {
  if (!EXIT_ON_UNCAUGHT) return;
  // A short delay lets the log line reach pm2's log pipe before the process ends.
  setTimeout(() => process.exit(1), 200);
};

process.on('unhandledRejection', (reason) => {
  logError('unhandledRejection', reason, { requestId: reason && reason.requestId, exiting: EXIT_ON_UNCAUGHT });
  exitAfterLogging();
});

process.on('uncaughtException', (err, origin) => {
  logError('uncaughtException', err, { origin, requestId: err && err.requestId, exiting: EXIT_ON_UNCAUGHT });
  exitAfterLogging();
});

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start();
