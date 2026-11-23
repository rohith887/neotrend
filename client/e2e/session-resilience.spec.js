import { test, expect } from '@playwright/test';
import { stubApi, signInAsAgent, json } from './stubs.js';

// Item 1: only a real auth failure signs the user out; reads are retried, writes never are.
const SHOTS = process.env.E2E_SHOTS || 'test-results';
const OFFLINE = "Can't reach the server";
const DEGRADED = "Some information couldn't be loaded";

test.beforeEach(async ({ page }) => { await signInAsAgent(page); });

const fail500 = (r) => json(r, 500, { success: false, message: 'boom' });
const timedOut = (r) => r.abort('timedout');

test('backend 500: stays signed in, 3 tries, Reconnecting then Retry', async ({ page }) => {
  const hits = await stubApi(page, {}, { down: () => fail500 });
  await page.goto('/agent/dashboard');
  await expect(page.getByText('Reconnecting…')).toBeVisible({ timeout: 5000 });
  await expect(page.getByText(DEGRADED)).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole('button', { name: 'Retry' }).last()).toBeVisible();
  await expect(page).not.toHaveURL(/signin/);
  // 3 tries per request; dev-mode React StrictMode starts the session check twice, hence 3 or 6.
  expect([3, 6]).toContain(hits['GET /api/auth/profile']);
  await page.screenshot({ path: `${SHOTS}/item1-profile-500.png` });
});

test('backend network timeout: stays signed in and offers Retry', async ({ page }) => {
  await stubApi(page, {}, { down: () => timedOut });
  await page.goto('/agent/dashboard');
  await expect(page.getByText(OFFLINE)).toBeVisible({ timeout: 15000 });
  await expect(page).not.toHaveURL(/signin/);
  await page.screenshot({ path: `${SHOTS}/item1-profile-timeout.png` });
});

test('profile 401: signs out', async ({ page }) => {
  await stubApi(page, { 'GET /api/auth/profile': (r) => json(r, 401, { success: false, message: 'Token expired' }) });
  await page.goto('/agent/dashboard');
  await expect(page).toHaveURL(/signin/, { timeout: 10000 });
  expect(await page.evaluate(() => localStorage.getItem('tasa_token'))).toBeNull();
});

test('profile 403 (account deactivated): signs out', async ({ page }) => {
  await stubApi(page, { 'GET /api/auth/profile': (r) => json(r, 403, { success: false, message: 'Account is deactivated' }) });
  await page.goto('/agent/dashboard');
  await expect(page).toHaveURL(/signin/, { timeout: 10000 });
});

test('Retry recovers once the server answers again', async ({ page }) => {
  let fail = true;
  await stubApi(page, {}, { down: () => (fail ? timedOut : null) });
  await page.goto('/agent/dashboard');
  await expect(page.getByText(OFFLINE)).toBeVisible({ timeout: 15000 });
  fail = false;
  await page.getByRole('button', { name: 'Retry' }).last().click();
  await expect(page.getByText(OFFLINE)).toBeHidden({ timeout: 10000 });
  await expect(page.getByText('Stub Student').first()).toBeVisible({ timeout: 10000 });
  await expect(page).not.toHaveURL(/signin/);
});

test('writes are never auto-retried; reads are tried 3 times', async ({ page }) => {
  // Imports the API client from /src, which only the dev server serves (a production build has no /src).
  test.skip(process.env.E2E_PREVIEW === '1', 'dev server only: imports /src/api/client.js');
  const hits = await stubApi(page, {
    'POST /api/e2e-write': (r) => json(r, 500, { success: false }),
    'GET /api/e2e-read': (r) => json(r, 503, { success: false }),
  });
  await page.goto('/agent/dashboard');
  await expect(page.getByText('Stub Student').first()).toBeVisible({ timeout: 15000 });
  await page.evaluate(async () => {
    const { default: client } = await import('/src/api/client.js');
    await client.post('/e2e-write', {}).catch(() => {});
    await client.get('/e2e-read').catch(() => {});
  });
  expect(hits['POST /api/e2e-write']).toBe(1);
  expect(hits['GET /api/e2e-read']).toBe(3);
});
