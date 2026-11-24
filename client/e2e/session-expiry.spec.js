import { test, expect } from '@playwright/test';
import { stubApi, signInAsAgent, json, AGENT } from './stubs.js';

// Session expiry without losing work: a 401 mid-session opens "Your session expired." instead of signing out.
// The page stays (typed text and a live call survive); re-login as the same user lets the user save again;
// a re-login as someone else signs out normally with an explanation. A wrong code is just an error.
const ok = (r, data) => json(r, 200, { success: true, data });
const LEAD = { _id: 'l1', studentName: 'Original Name', referenceId: 'GR-000777', mobile: '9000000777', status: 'new' };

async function setup(page, { verifyUser = AGENT } = {}) {
  await signInAsAgent(page);
  await page.addInitScript(() => sessionStorage.setItem('tasa:agentCurrentLead', 'l1'));
  const state = { expired: false, patches: [], statusPolls: 0 };
  page.on('request', (req) => { if (new URL(req.url()).pathname === '/api/calls/c1') state.statusPolls += 1; });
  await stubApi(page, {
    'GET /api/calls/active': (r) => ok(r, { callId: 'c1', status: 'connected', lead: 'l1', startedAt: new Date(Date.now() - 30000).toISOString() }),
    'GET /api/calls/c1': (r) => (state.expired ? json(r, 401, { success: false, message: 'Not authorized, token invalid or expired' }) : ok(r, { callId: 'c1', status: 'connected' })),
    'GET /api/leads/l1': (r) => ok(r, { lead: LEAD }),
    'PATCH /api/leads/l1': (r) => {
      state.patches.push(r.request().headers().authorization);
      if (state.expired) return json(r, 401, { success: false, message: 'Not authorized, token invalid or expired' });
      return ok(r, { lead: { ...LEAD, studentName: JSON.parse(r.request().postData() || '{}').studentName } });
    },
    'POST /api/auth/otp/request': (r) => ok(r, { sent: true }),
    'POST /api/auth/otp/verify': (r) => {
      const { otp } = JSON.parse(r.request().postData() || '{}');
      if (otp !== '123456') return json(r, 401, { success: false, message: 'Invalid or expired code' });
      state.expired = false;
      return ok(r, { token: 'fresh-token', user: verifyUser });
    },
  });
  return state;
}

test('a 401 mid-save keeps the page, the typed text and the live call; re-login lets the user save again', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/agent/workspace');
  const name = page.getByLabel('Student Name');
  await expect(name).toHaveValue('Original Name', { timeout: 20000 });
  await name.fill('Typed While Expired');

  state.expired = true; // the token expires now
  await page.getByRole('button', { name: 'Save profile' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your session expired.' });
  await expect(dialog).toBeVisible({ timeout: 10000 });
  expect(new URL(page.url()).pathname).toBe('/agent/workspace');
  await expect(name).toHaveValue('Typed While Expired');
  const pollsBefore = state.statusPolls;
  await page.waitForTimeout(5000);
  expect(state.statusPolls, 'the call context is still running (status polling continues)').toBeGreaterThan(pollsBefore);
  await page.screenshot({ path: `${process.env.E2E_SHOTS || 'test-results'}/session-expired-dialog.png` });

  await dialog.getByLabel('Email address').fill('agent@test.invalid');
  await dialog.getByRole('button', { name: 'Send code' }).click();
  await dialog.getByLabel('One-time code').fill('000000');
  await dialog.getByRole('button', { name: 'Sign in' }).click();
  await expect(dialog.getByText('Invalid or expired code')).toBeVisible();
  expect(new URL(page.url()).pathname, 'a wrong code does not sign out').toBe('/agent/workspace');

  await dialog.getByLabel('One-time code').fill('123456');
  await dialog.getByRole('button', { name: 'Sign in' }).click();
  await expect(dialog).toHaveCount(0, { timeout: 10000 });
  await expect(name).toHaveValue('Typed While Expired');

  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Student profile updated successfully')).toBeVisible({ timeout: 10000 });
  expect(state.patches.at(-1), 'the retry uses the new token').toBe('Bearer fresh-token');
  expect(new URL(page.url()).pathname).toBe('/agent/workspace');
});

test('re-login as a different user signs out normally and explains why', async ({ page }) => {
  const other = { ...AGENT, _id: 'someone-else', name: 'Other Agent' };
  const state = await setup(page, { verifyUser: other });
  await page.goto('/agent/workspace');
  await expect(page.getByLabel('Student Name')).toHaveValue('Original Name', { timeout: 20000 });
  state.expired = true;
  await page.getByRole('button', { name: 'Save profile' }).isDisabled(); // nothing typed: trigger via polling instead
  const dialog = page.getByRole('dialog', { name: 'Your session expired.' });
  await expect(dialog).toBeVisible({ timeout: 15000 }); // the next call-status poll gets the 401
  await dialog.getByLabel('Email address').fill('other@test.invalid');
  await dialog.getByRole('button', { name: 'Send code' }).click();
  await dialog.getByLabel('One-time code').fill('123456');
  await dialog.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/signin/, { timeout: 10000 });
  await expect(page.getByText('You signed in as a different user, so the previous session was closed.', { exact: false })).toBeVisible();
});
