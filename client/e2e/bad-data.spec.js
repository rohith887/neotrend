import { test, expect } from '@playwright/test';
import { json } from './stubs.js';

// Bad-data sweep: every page of every role is loaded while the API answers in unexpected shapes
// (data: null, data: {}, no data field, HTTP 500). A page passes when it never reaches an error-boundary
// fallback ("Something went wrong") and throws no uncaught error. Opt-in: E2E_BAD_DATA=1.
// E2E_ROLES / E2E_MODES (comma-separated) narrow the run.

const ROUTES = {
  agent: ['/agent/dashboard', '/agent/workspace', '/agent/alerts'],
  counselor: ['workspace', 'alerts', 'students', 'follow-ups', 'applications', 'registration', 'documents',
    'payments', 'visa-process', 'reports'].map((p) => `/counselor/${p}`),
  supervisor: ['dashboard', 'reports', 'reports/advisor-performance', 'reports/lead-conversion',
    'reports/call-analytics', 'reports/break-report', 'reports/activity-report', 'reports/quality-scores',
    'reports/time-share', 'users', 'leads', 'leads/l1', 'referrals', 'universities', 'manage-agents',
    'system-logs', 'alerts'].map((p) => `/${p}`),
};

const MODES = {
  null: (route) => json(route, 200, { success: true, data: null }),
  emptyObject: (route) => json(route, 200, { success: true, data: {} }),
  noData: (route) => json(route, 200, { success: true }),
  error500: (route) => json(route, 500, { success: false, message: 'Something went wrong. Please try again.', requestId: 'deadbeef' }),
};

const pick = (all, env) => (process.env[env] ? process.env[env].split(',') : Object.keys(all));
const user = (code) => ({ _id: `u-${code}`, name: `Test ${code}`, role: { code, name: code }, status: 'active' });

test.describe('bad-data sweep', () => {
  test.skip(process.env.E2E_BAD_DATA !== '1', 'opt-in: E2E_BAD_DATA=1');
  test.setTimeout(15 * 60 * 1000);

  for (const role of pick(ROUTES, 'E2E_ROLES')) {
    for (const mode of pick(MODES, 'E2E_MODES')) {
      test(`${role} / ${mode}`, async ({ page }) => {
        const me = user(role);
        await page.addInitScript((u) => {
          localStorage.setItem('tasa_token', 'stub-token');
          localStorage.setItem('tasa_user', JSON.stringify(u));
        }, me);
        await page.route((url) => url.pathname.startsWith('/api/'), (route) => {
          const path = new URL(route.request().url()).pathname;
          if (path === '/api/auth/profile') return json(route, 200, { success: true, data: me });
          if (path === '/api/health') return json(route, 200, { success: true });
          return MODES[mode](route);
        });

        const failures = [];
        let current = '';
        let lastRender = '';
        page.on('pageerror', (err) => failures.push(`${current} :: pageerror :: ${String(err.message).slice(0, 200)}`));
        page.on('console', (msg) => {
          const t = msg.text();
          if (t.startsWith('[render-error]')) lastRender = t.slice(0, 220);
        });

        for (const path of ROUTES[role]) {
          current = path;
          await page.goto(path);
          await page.waitForTimeout(2500);
          const fallback = await page.getByText('Something went wrong', { exact: true }).count();
          if (fallback) failures.push(`${path} :: error boundary :: ${lastRender}`);
          lastRender = '';
        }
        console.log(`[bad-data] ${role}/${mode}: ${failures.length ? `\n  ${failures.join('\n  ')}` : 'clean'}`);
        expect(failures, failures.join('\n')).toEqual([]);
      });
    }
  }
});
