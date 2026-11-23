import { test, expect } from '@playwright/test';
import { stubApi, signInAsAgent, json } from './stubs.js';

// A render crash inside one drawer or one workspace panel shows "This section couldn't be shown." in its
// place; the rest of the page keeps working and the full-page error screen never appears.
const SHOTS = process.env.E2E_SHOTS || 'test-results';
const SECTION_MSG = "This section couldn't be shown.";
const ok = (r, data) => json(r, 200, { success: true, data });

test('Assigned Leads drawer: a broken row shows the section message inside the drawer; the dashboard keeps working', async ({ page }) => {
  await signInAsAgent(page);
  // An object where the UI expects text makes React throw while rendering the drawer's rows.
  const badRow = { id: 'l9', studentName: { bad: true }, referenceId: { bad: true }, status: { bad: true } };
  await stubApi(page, {
    'GET /api/agent/dashboard/assigned-leads': (r) => ok(r, { rows: [badRow], total: 1 }),
  });
  await page.goto('/agent/dashboard');
  await page.getByText('Total Assigned').click();
  const drawer = page.locator('.MuiDrawer-paper');
  await expect(drawer.getByText(SECTION_MSG)).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Something went wrong', { exact: true })).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: 'Try again' })).toBeInViewport();
  await page.waitForTimeout(400); // let the slide-in finish before the screenshot
  await page.screenshot({ path: `${SHOTS}/section-drawer.png` });
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(page.getByText('Total Assigned')).toBeVisible();
});

test('Workspace: a malformed profile field breaks only the profile form; the rest of the student page keeps working', async ({ page }) => {
  const SUPERVISOR = { _id: 'u-sup', name: 'Test Supervisor', role: { code: 'supervisor', name: 'Supervisor' }, status: 'active' };
  await page.addInitScript((u) => {
    localStorage.setItem('tasa_token', 'stub-token');
    localStorage.setItem('tasa_user', JSON.stringify(u));
  }, SUPERVISOR);
  // preferredCountries as an object: the profile form calls .filter() on it while rendering.
  const lead = { _id: 'l1', studentName: 'Stub Workspace Student', referenceId: 'GR-000009', status: 'new', priority: 'P3', preferredCountries: { bad: true } };
  const interactions = [{ _id: 'i1', lead: 'l1', remarks: 'Stub remark text', calledAt: new Date().toISOString() }];
  await stubApi(page, {
    'GET /api/auth/profile': (r) => ok(r, SUPERVISOR),
    'GET /api/leads/l1': (r) => ok(r, { lead }),
    'GET /api/interactions': (r) => ok(r, interactions),
  });
  await page.goto('/leads/l1');
  await expect(page.getByText(SECTION_MSG).first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Something went wrong', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Stub Workspace Student').first()).toBeVisible();
  await expect(page.getByText('Stub remark text')).toBeVisible(); // remarks panel still works
  await page.screenshot({ path: `${SHOTS}/section-workspace.png` });
});
