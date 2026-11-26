import { test, expect } from '@playwright/test';
import { stubApi, json } from './stubs.js';

// Leads > Add Lead > New Lead: "Country interested" is offered for new leads (from the server's country list)
// and sent as countryInterested; left on "Select country", no country is sent.
const SUPERVISOR = { _id: 'u-sup', name: 'Test Supervisor', role: { code: 'supervisor', name: 'Supervisor' }, status: 'active' };
const ok = (r, data) => json(r, 200, { success: true, data });

async function openNewLead(page) {
  await page.addInitScript((u) => {
    localStorage.setItem('tasa_token', 'stub-token');
    localStorage.setItem('tasa_user', JSON.stringify(u));
  }, SUPERVISOR);
  const sent = [];
  await stubApi(page, {
    'GET /api/auth/profile': (r) => ok(r, SUPERVISOR),
    'GET /api/lookups/countries': (r) => ok(r, [{ id: 'c1', name: 'Canada' }, { id: 'c2', name: 'Germany' }, { id: 'c3', name: 'Ireland' }]),
    'POST /api/leads': (r) => { sent.push(JSON.parse(r.request().postData() || '{}')); return ok(r, { lead: { _id: 'n1', studentName: 'New Student' } }); },
  });
  await page.goto('/leads');
  await page.getByRole('button', { name: 'Add Lead' }).click();
  await page.getByRole('menuitem', { name: 'Add Lead' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Capture a new student enquiry.')).toBeVisible();
  await dialog.getByPlaceholder('e.g. Priya Verma').fill('New Student');
  await dialog.getByPlaceholder('+91 9xxxx xxxxx').fill('9876500111');
  return { dialog, sent };
}

test('New Lead offers Country interested and sends the chosen country', async ({ page }) => {
  const { dialog, sent } = await openNewLead(page);
  const country = dialog.locator('select').filter({ has: page.locator('option', { hasText: 'Select country' }) });
  await expect(country).toHaveValue('');
  await expect(country.locator('option')).toHaveText(['Select country', 'Canada', 'Germany', 'Ireland']);
  await country.selectOption('Germany');
  await page.screenshot({ path: `${process.env.E2E_SHOTS || 'test-results'}/new-lead-country.png` });
  await dialog.getByRole('button', { name: 'Create Lead' }).click();
  await expect.poll(() => sent.length, { timeout: 10000 }).toBe(1);
  expect(sent[0].countryInterested).toBe('Germany');
});

test('New Lead without a country sends none (no silent default)', async ({ page }) => {
  const { dialog, sent } = await openNewLead(page);
  await dialog.getByRole('button', { name: 'Create Lead' }).click();
  await expect.poll(() => sent.length, { timeout: 10000 }).toBe(1);
  expect('countryInterested' in sent[0]).toBe(false);
});
