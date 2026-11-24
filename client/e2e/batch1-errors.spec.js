import { test, expect } from '@playwright/test';
import { stubApi, signInAsAgent, json } from './stubs.js';

// Error-handling fixes (batch 1): header/call widgets have their own boundary, failed loads show an error
// instead of looking empty, and an oversized import is refused before upload.
const SHOTS = process.env.E2E_SHOTS || 'test-results';
const SECTION_MSG = "This section couldn't be shown.";
const ok = (r, data) => json(r, 200, { success: true, data });
const fail500 = (r) => json(r, 500, { success: false, message: 'Something went wrong. Please try again.', requestId: 'deadbeef' });
const signInAs = (page, user) => page.addInitScript((u) => {
  localStorage.setItem('tasa_token', 'stub-token');
  localStorage.setItem('tasa_user', JSON.stringify(u));
}, user);
const SUPERVISOR = { _id: 'u-sup', name: 'Test Supervisor', role: { code: 'supervisor', name: 'Supervisor' }, status: 'active' };
const COUNSELOR = { _id: 'u-c', name: 'Test Counselor', role: { code: 'counselor', name: 'Counselor' }, status: 'active' };

test('a header crash during a live call stays in the header; the call context keeps running', async ({ page }) => {
  await signInAsAgent(page);
  let statusPolls = 0;
  page.on('request', (req) => { if (new URL(req.url()).pathname === '/api/calls/c1') statusPolls += 1; });
  await stubApi(page, {
    'GET /api/calls/active': (r) => ok(r, { callId: 'c1', status: 'connected', lead: 'l1', startedAt: new Date(Date.now() - 60000).toISOString() }),
    'GET /api/calls/c1': (r) => ok(r, { callId: 'c1', status: 'connected' }),
    // An object where the header expects the student's name makes it throw while rendering.
    'GET /api/leads/l1': (r) => ok(r, { lead: { _id: 'l1', studentName: { bad: true }, referenceId: 'GR-000001' } }),
  });
  await page.goto('/agent/dashboard');
  await expect(page.getByText(SECTION_MSG).first()).toBeVisible({ timeout: 15000 });
  await page.screenshot({ path: `${SHOTS}/batch1-header-crash.png` });
  // The call context (above every boundary) is still mounted: its call-status polling keeps going.
  const before = statusPolls;
  await page.waitForTimeout(9000);
  expect(statusPolls - before, 'call-status polling continues after the crash').toBeGreaterThanOrEqual(1);
});

test('counselor: failed follow-ups and My Tasks show an error with Retry, not an empty list', async ({ page }) => {
  await signInAs(page, COUNSELOR);
  await stubApi(page, {
    'GET /api/auth/profile': (r) => ok(r, COUNSELOR),
    'GET /api/agent/dashboard/callbacks': fail500,
    'GET /api/tasks/mine': fail500,
  });
  await page.goto('/counselor/workspace');
  await expect(page.getByText('Could not load your follow-ups, so the list below may be incomplete.')).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Could not load your tasks.')).toBeVisible();
  await expect(page.getByText('No open tasks.')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/batch1-counselor-errors.png` });
});

test('supervisor: a failed attention snapshot is named in the dashboard error banner', async ({ page }) => {
  await signInAs(page, SUPERVISOR);
  await stubApi(page, { 'GET /api/auth/profile': (r) => ok(r, SUPERVISOR), 'GET /api/supervisor/attention': fail500 });
  await page.goto('/dashboard');
  await expect(page.getByText(/Unassigned and stalled counts\./)).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Could not load some dashboard data.', { exact: false })).toBeVisible();
});

test('profile form: failed drop-down lists show a notice; Retry clears it once they load', async ({ page }) => {
  await signInAs(page, SUPERVISOR);
  let failing = true;
  await stubApi(page, {
    'GET /api/auth/profile': (r) => ok(r, SUPERVISOR),
    'GET /api/leads/l1': (r) => ok(r, { lead: { _id: 'l1', studentName: 'Lookup Student', referenceId: 'GR-000002' } }),
    'GET /api/lookups/lead-sources': (r) => (failing ? fail500(r) : ok(r, [{ id: 's1', name: 'Website' }])),
  });
  await page.goto('/leads/l1');
  const notice = page.getByText('Some drop-down lists could not be loaded. Retry before saving.');
  await expect(notice).toBeVisible({ timeout: 20000 });
  failing = false;
  await page.getByRole('alert').filter({ hasText: 'Some drop-down lists' }).getByRole('button', { name: 'Retry' }).click();
  await expect(notice).toHaveCount(0, { timeout: 10000 });
});

test('lead import: a file over 10 MB is refused before upload with the server\'s message', async ({ page }) => {
  await signInAs(page, SUPERVISOR);
  let uploads = 0;
  page.on('request', (req) => { if (new URL(req.url()).pathname === '/api/leads/import') uploads += 1; });
  await stubApi(page, { 'GET /api/auth/profile': (r) => ok(r, SUPERVISOR) });
  await page.goto('/leads');
  await page.getByRole('button', { name: 'Add Lead' }).click();
  await page.getByRole('menuitem', { name: 'Bulk Upload' }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: 'big.csv', mimeType: 'text/csv', buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 'a') });
  await expect(page.getByText('File is too large (max 10 MB).')).toBeVisible({ timeout: 10000 });
  expect(uploads).toBe(0);
});
