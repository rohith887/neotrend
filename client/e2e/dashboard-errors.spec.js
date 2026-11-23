import { test, expect } from '@playwright/test';
import { stubApi, signInAsAgent, json } from './stubs.js';

// Item 2: each Agent Dashboard section shows its own error + Retry without breaking the others.
const SHOTS = process.env.E2E_SHOTS || 'test-results';
const fail500 = (r) => json(r, 500, { success: false, message: 'Something went wrong. Please try again.' });
const timedOut = (r) => r.abort('timedout');
const perfCard = (page) => page.locator('.MuiCard-root', { hasText: 'Performance Summary' });
const retryAlerts = (page) => page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Retry' }) });

test.beforeEach(async ({ page }) => { await signInAsAgent(page); });

test('KPI summary 500: own alert + Retry; queue and performance still render', async ({ page }) => {
  await stubApi(page, { 'GET /api/agent/dashboard/summary': fail500 });
  await page.goto('/agent/dashboard');
  await expect(retryAlerts(page).first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Stub Student').first()).toBeVisible();
  await expect(perfCard(page)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/item2-summary-500.png` });
});

test('Callbacks queue 500: queue error + Retry; KPIs and performance still render', async ({ page }) => {
  await stubApi(page, { 'GET /api/agent/dashboard/callbacks': fail500 });
  await page.goto('/agent/dashboard');
  await expect(retryAlerts(page).first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Total Assigned')).toBeVisible();
  await expect(perfCard(page)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/item2-callbacks-500.png` });
});

test('Performance table 500: own error + Retry; KPIs and queue still render', async ({ page }) => {
  await stubApi(page, { 'GET /api/agent/dashboard/report': fail500 });
  await page.goto('/agent/dashboard');
  await expect(perfCard(page).getByText('Could not load your performance summary')).toBeVisible({ timeout: 15000 });
  await expect(perfCard(page).getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(page.getByText('Stub Student').first()).toBeVisible();
  await expect(page.getByText('Total Assigned')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/item2-performance-500.png` });
});

test('Performance table timeout: own error, and Retry recovers', async ({ page }) => {
  let failing = true;
  await stubApi(page, { 'GET /api/agent/dashboard/report': (r, ok) => (failing ? timedOut(r) : ok()) });
  await page.goto('/agent/dashboard');
  await expect(perfCard(page).getByText('Could not load your performance summary')).toBeVisible({ timeout: 15000 });
  await page.screenshot({ path: `${SHOTS}/item2-performance-timeout.png` });
  failing = false;
  await perfCard(page).getByRole('button', { name: 'Retry' }).click();
  await expect(perfCard(page).getByText('Could not load your performance summary')).toBeHidden({ timeout: 10000 });
});

test('Next action 500: banner still shows the ready count', async ({ page }) => {
  await stubApi(page, { 'GET /api/agent/dashboard/next-action': fail500 });
  await page.goto('/agent/dashboard');
  await expect(page.getByText('7 leads ready to call')).toBeVisible({ timeout: 15000 });
});

test('A render crash inside one table stays in that table; the rest of the dashboard keeps working', async ({ page }) => {
  // An object where the UI expects text makes React throw while rendering the queue rows.
  const broken = { overdue: [], dueNow: [], upcoming: [], today: [{ id: 'l1', studentName: { bad: true }, referenceId: { bad: true }, dueAt: { bad: true } }] };
  await stubApi(page, { 'GET /api/agent/dashboard/callbacks': (r) => json(r, 200, { success: true, data: broken }) });
  await page.goto('/agent/dashboard');
  await expect(page.getByText("This section couldn't be shown.").first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Something went wrong', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Total Assigned')).toBeVisible();
  await expect(perfCard(page)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/section-boundary.png` });
});
