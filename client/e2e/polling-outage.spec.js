import { test, expect } from '@playwright/test';

// Part B: with the server down, pollers must not stack retries on top of their own interval.
// Every /api request answers 500 after SLOW_MS (a slow, failing server), so a retry chain lasts longer
// than the 5 s / 10 s pollers. We record per endpoint: total requests and the most that were in flight
// at the same time, plus how many connection banners were on screen.
// E2E_SLOW_MS=40000 simulates a hanging server (longer than the 30 s client timeout).
// Usage:  npx vite build --outDir e2e/.preview-dist --emptyOutDir
//         E2E_PREVIEW=1 npx playwright test -c e2e/playwright.config.js polling-outage
//         E2E_PREVIEW=1 E2E_SLOW_MS=40000 E2E_WINDOW_MS=75000 npx playwright test -c e2e/playwright.config.js polling-outage --timeout=200000
const SLOW_MS = Number(process.env.E2E_SLOW_MS || 3000);
const WINDOW_MS = Number(process.env.E2E_WINDOW_MS || 60000);

const SUPERVISOR = { _id: 's1', name: 'Test Supervisor', role: { code: 'supervisor', name: 'Supervisor' }, status: 'active' };

// Needs a production build (E2E_PREVIEW=1): dev-mode React StrictMode runs effects twice, which doubles
// the first requests and would hide what this check measures.
test('server down: no overlapping requests per endpoint, one banner', async ({ page }) => {
  test.skip(process.env.E2E_PREVIEW !== '1', 'run with E2E_PREVIEW=1 against a production build');
  test.setTimeout(WINDOW_MS + 60000);
  await page.addInitScript((user) => {
    localStorage.setItem('tasa_token', 'stub-token');
    localStorage.setItem('tasa_user', JSON.stringify(user));
  }, SUPERVISOR);

  const stats = {};
  let maxBanners = 0;
  // A request counts as in flight until it is answered or the browser abandons it (client timeout).
  const open = new Map(); // request -> stats row
  const settle = (req) => { const row = open.get(req); if (row) { row.inFlight -= 1; open.delete(req); } };
  page.on('requestfailed', settle);
  await page.route((url) => url.pathname.startsWith('/api/'), async (route) => {
    const req = route.request();
    const key = `${req.method()} ${new URL(req.url()).pathname}`;
    // Hanging-server mode: the session check answers, everything else hangs, so the pollers start at once.
    if (process.env.E2E_SLOW_MS && key === 'GET /api/auth/profile') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: SUPERVISOR }) });
    }
    const s = (stats[key] ||= { total: 0, inFlight: 0, maxInFlight: 0, overlapsAt: [] });
    s.total += 1; s.inFlight += 1; s.maxInFlight = Math.max(s.maxInFlight, s.inFlight);
    if (s.inFlight > 1) s.overlapsAt.push(Math.round((Date.now() - (globalThis.__t0 || Date.now())) / 1000));
    open.set(req, s);
    await new Promise((r) => setTimeout(r, SLOW_MS));
    if (!open.has(req)) return; // already abandoned by the browser
    settle(req);
    await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'down' }) }).catch(() => {});
  });

  globalThis.__t0 = Date.now();
  await page.goto('/dashboard');
  const started = Date.now();
  while (Date.now() - started < WINDOW_MS) {
    const n = await page.locator('[role="status"]', { hasText: /Reconnecting…|Can't reach the server|couldn't be loaded/ }).count();
    maxBanners = Math.max(maxBanners, n);
    await page.waitForTimeout(1000);
  }

  const rows = Object.entries(stats).sort((a, b) => b[1].total - a[1].total);
  console.log(`\nRequests over ${WINDOW_MS / 1000} s with the server down (each answers 500 after ${SLOW_MS} ms):`);
  for (const [key, s] of rows) console.log(`  ${String(s.total).padStart(4)} total, max ${s.maxInFlight} at once  ${key}${s.overlapsAt.length ? `  (overlap at ${s.overlapsAt.join(', ')} s)` : ''}`);
  console.log(`  connection banners on screen at once (max): ${maxBanners}`);

  expect(maxBanners).toBeLessThanOrEqual(1);
  for (const [key, s] of rows) expect.soft(s.maxInFlight, `overlapping requests for ${key}`).toBeLessThanOrEqual(1);
});
