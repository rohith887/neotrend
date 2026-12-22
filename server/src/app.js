const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const path = require('path');
const config = require('./config');
const routes = require('./routes');
const { errorHandler } = require('./middleware/errorHandler');
const { rejectOperatorKeys } = require('./middleware/rejectOperatorKeys');
const { requestTimeout } = require('./middleware/requestTimeout');
const systemLogMiddleware = require('./middleware/systemLogMiddleware');
const ApiError = require('./utils/ApiError');
const { trustProxySetting } = require('./utils/trustProxy');

const app = express();
// Behind nginx: req.ip (and the public forms' rate limiter) use X-Forwarded-For. TRUST_PROXY; default 1 in production.
app.set('trust proxy', trustProxySetting(process.env.TRUST_PROXY, config.nodeEnv));

app.use(helmet());
// CORS is path-aware: the public WhatsApp intake endpoints (POST /api/leads/whatsapp,
// POST /api/whatsapp-students, duplicate-mobile GET /api/leads/check-mobile, and the
// /api/referrals/public pages) and the website enquiry form (POST /api/leads/website) must
// accept requests from any origin (standalone forms opened from WhatsApp, the public website,
// any static host, Meta webhooks). All other routes stay
// restricted to the CRM client origin.
app.use((req, res, next) => {
  const isPublicIntake = req.path === '/api/leads/whatsapp'
    || req.path === '/api/leads/website'
    || req.path === '/api/leads/check-mobile'
    || req.path === '/api/whatsapp-students'
    || req.path.startsWith('/api/referrals/public');
  cors(isPublicIntake ? {} : { origin: config.corsOrigins, credentials: true })(req, res, next);
});
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
// No `$`-prefixed keys (Mongo operators) at any depth in body/query; bodies nested deeper than 20 -> 400.
app.use(rejectOperatorKeys);
// Unanswered after 60 s (3 min for imports/uploads): reply with a clear "taking too long" message.
app.use('/api', requestTimeout);

if (config.nodeEnv !== 'test') app.use(morgan('dev'));

// Audit trail — records every /api request into the SystemLog store.
app.use(systemLogMiddleware);

app.get('/api/health', (req, res) =>
  res.json({ success: true, message: 'TASA CRM API is healthy', data: { uptime: process.uptime() } })
);

app.use('/api', routes);

/* ── SPA fallback ─────────────────────────────────────────────── */
const clientDist = path.resolve(__dirname, '../../client/dist');
app.use(express.static(clientDist));
app.get('*', (req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api')) {
    return next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
  }
  res.sendFile(path.join(clientDist, 'index.html'));
});

app.use((req, res, next) => next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`)));
app.use(errorHandler);

module.exports = app;
