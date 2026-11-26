import { test, expect } from '@playwright/test';
import { stubApi, signInAsAgent, json } from './stubs.js';
import { createFakeSip } from './fakeSip.js';

// Softphone reconnect: when the phone server goes away the phone chip shows "Phone reconnecting…", and when
// it comes back the phone registers again by itself (backoff timer, or at once on the browser `online` event),
// with exactly one live connection (no duplicate registrations). Uses a tiny fake SIP registrar (fakeSip.js).
const ok = (r, data) => json(r, 200, { success: true, data });
const LEAD = { _id: 'l1', studentName: 'Reconnect Student', referenceId: 'GR-000321', mobile: '9000000321', status: 'new' };

test('phone reconnects after the phone server drops and returns', async ({ page }) => {
  test.setTimeout(120000);
  const sip = createFakeSip();
  const port = await sip.start();
  await signInAsAgent(page);
  await page.addInitScript(() => sessionStorage.setItem('tasa:agentCurrentLead', 'l1')); // open lead -> phone chip shows
  await stubApi(page, {
    'GET /api/calls/sip-config': (r) => ok(r, { enabled: true, wss_url: `ws://127.0.0.1:${port}`, username: '1001', extension: '1001', password: 'x', domain: '127.0.0.1' }),
    'GET /api/leads/l1': (r) => ok(r, { lead: LEAD }),
  });

  try {
    await page.goto('/agent/workspace');
    await expect(page.getByText('Phone 1001')).toBeVisible({ timeout: 20000 });
    expect(sip.open).toBe(1);

    // 1. The phone server disappears: the chip says so instead of a dead error.
    await sip.stop();
    await expect(page.getByText('Phone reconnecting…')).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: `${process.env.E2E_SHOTS || 'test-results'}/softphone-reconnecting.png` });

    // 2. It comes back and the browser reports "online": the phone registers at once, not after the backoff.
    await sip.start();
    const t0 = Date.now();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.getByText('Phone 1001')).toBeVisible({ timeout: 8000 });
    expect(Date.now() - t0, 'online event triggers an immediate attempt').toBeLessThan(8000);
    await page.waitForTimeout(1500);
    expect(sip.open, 'exactly one live connection after reconnecting').toBe(1);

    // 3. Drop again and return WITHOUT an online event: the backoff timer (5 s first) brings it back.
    await sip.stop();
    await expect(page.getByText('Phone reconnecting…')).toBeVisible({ timeout: 10000 });
    await sip.start();
    await expect(page.getByText('Phone 1001')).toBeVisible({ timeout: 25000 });
    await page.waitForTimeout(1500);
    expect(sip.open, 'still exactly one live connection').toBe(1);
  } finally {
    await sip.stop();
  }
});

test('phone server down at page load: shows reconnecting, then connects without a reload', async ({ page }) => {
  test.setTimeout(120000);
  const sip = createFakeSip();
  const port = await sip.start();
  await sip.stop(); // the port is known, but nothing answers when the page loads
  await signInAsAgent(page);
  await page.addInitScript(() => sessionStorage.setItem('tasa:agentCurrentLead', 'l1'));
  await stubApi(page, {
    'GET /api/calls/sip-config': (r) => ok(r, { enabled: true, wss_url: `ws://127.0.0.1:${port}`, username: '1001', extension: '1001', password: 'x', domain: '127.0.0.1' }),
    'GET /api/leads/l1': (r) => ok(r, { lead: LEAD }),
  });
  try {
    await page.goto('/agent/workspace');
    await expect(page.getByText('Phone reconnecting…')).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/Phone error:/)).toHaveCount(0);
    await sip.start();
    await expect(page.getByText('Phone 1001')).toBeVisible({ timeout: 30000 }); // backoff timer, no reload
    await page.waitForTimeout(1500);
    expect(sip.open, 'exactly one live connection').toBe(1);
    expect(sip.stats.registers, 'registered once, not by two loops').toBe(1);
  } finally {
    await sip.stop();
  }
});
