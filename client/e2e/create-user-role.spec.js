import { test, expect } from '@playwright/test';
import { stubApi, json } from './stubs.js';

// Users > Create User: the Role choice must reach the server. (It used to stay "agent" whatever was picked,
// so supervisors could not create counselors or supervisors.)
const SUPERVISOR = { _id: 'u-sup', name: 'Test Supervisor', role: { code: 'supervisor', name: 'Supervisor' }, status: 'active' };
const ok = (r, data) => json(r, 200, { success: true, data });

for (const [label, value] of [['Counselor', 'counselor'], ['Supervisor', 'supervisor'], ['Agent', 'agent']]) {
  test(`Create User sends role "${value}" when ${label} is picked`, async ({ page }) => {
    await page.addInitScript((u) => {
      localStorage.setItem('tasa_token', 'stub-token');
      localStorage.setItem('tasa_user', JSON.stringify(u));
    }, SUPERVISOR);
    let sent = null;
    await stubApi(page, {
      'GET /api/auth/profile': (r) => ok(r, SUPERVISOR),
      'POST /api/users': (r) => { sent = JSON.parse(r.request().postData() || '{}'); return ok(r, { _id: 'new', sipExtension: 1050 }); },
    });
    await page.goto('/users');
    await page.getByRole('button', { name: 'Create User' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('First name').fill('Test');
    await dialog.getByLabel('Email address').fill(`${value}@example.test`);
    await dialog.getByLabel('Role').selectOption(value);
    await expect(dialog.getByLabel('Role')).toHaveValue(value);
    await dialog.getByRole('button', { name: 'Create User' }).click();
    await expect.poll(() => sent?.role, { timeout: 10000 }).toBe(value);
  });
}
