import { test, expect } from '@playwright/test';
import { stubApi, signInAsAgent, json } from './stubs.js';

// A supervisor's comment on a lead (stored as a lead note, not a call interaction) must show in the agent's
// Remark History and the counselor's Call Notes, next to the call remarks.
const ok = (r, data) => json(r, 200, { success: true, data });
const NOTE_TEXT = 'Supervisor: call the student after 6 pm, he prefers Germany.';
const NOTES = [{ _id: 'n1', text: NOTE_TEXT, category: 'general', createdBy: { firstName: 'Lokesh', lastName: 'Devaraj' }, createdAt: new Date(Date.now() - 3600e3).toISOString() }];
const CALL = [{ _id: 'i1', lead: 'l1', remarks: 'Student asked for a callback.', dispositionName: 'Connected', agent: { firstName: 'Diya', lastName: 'Katti' }, calledAt: new Date(Date.now() - 7200e3).toISOString() }];
const LEAD = { _id: 'l1', studentName: 'Notes Student', referenceId: 'GR-000555', mobile: '9000000555', status: 'new', counselorAssigned: 'u-c' };

test('agent Remark History shows the supervisor comment and the call remark', async ({ page }) => {
  await signInAsAgent(page);
  await page.addInitScript(() => sessionStorage.setItem('tasa:agentCurrentLead', 'l1'));
  await stubApi(page, {
    'GET /api/leads/l1': (r) => ok(r, { lead: LEAD }),
    'GET /api/interactions': (r) => ok(r, CALL),
    'GET /api/leads/l1/counselor-notes': (r) => ok(r, { notes: NOTES }),
  });
  await page.goto('/agent/workspace');
  await expect(page.getByText(NOTE_TEXT)).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Lokesh Devaraj')).toBeVisible();
  await expect(page.getByText('Student asked for a callback.')).toBeVisible();
  await page.screenshot({ path: `${process.env.E2E_SHOTS || 'test-results'}/agent-remarks-with-note.png` });
});

test('counselor Call Notes shows the supervisor comment', async ({ page }) => {
  const COUNSELOR = { _id: 'u-c', name: 'Test Counselor', role: { code: 'counselor', name: 'Counselor' }, status: 'active' };
  await page.addInitScript((u) => { localStorage.setItem('tasa_token', 'stub-token'); localStorage.setItem('tasa_user', JSON.stringify(u)); }, COUNSELOR);
  await stubApi(page, {
    'GET /api/auth/profile': (r) => ok(r, COUNSELOR),
    'GET /api/counselor/my-students': (r) => ok(r, { students: [LEAD], total: 1 }),
    'GET /api/leads/l1': (r) => ok(r, { lead: LEAD }),
    'GET /api/interactions': (r) => ok(r, CALL),
    'GET /api/leads/l1/counselor-notes': (r) => ok(r, { notes: NOTES }),
  });
  await page.goto('/counselor/students');
  await page.getByText('Notes Student').first().click();
  await expect(page.getByText(NOTE_TEXT).first()).toBeVisible({ timeout: 20000 });
  await page.screenshot({ path: `${process.env.E2E_SHOTS || 'test-results'}/counselor-callnotes-with-note.png` });
});
