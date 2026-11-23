import { test, expect } from '@playwright/test';
import { stubApi, json } from './stubs.js';

// Assessment feature switch (client/src/utils/featureFlags.js, build-time VITE_ASSESSMENT_ENABLED).
// E2E_ASSESSMENT=on  -> the app under test was built with VITE_ASSESSMENT_ENABLED=true
// E2E_ASSESSMENT=off -> built without it (the default): no assessment UI and no /api/assessments calls.
// Example: VITE_ASSESSMENT_ENABLED=true npx vite build --outDir e2e/.preview-dist --emptyOutDir
//          E2E_PREVIEW=1 E2E_ASSESSMENT=on npx playwright test -c e2e/playwright.config.js assessment-flag
const ON = process.env.E2E_ASSESSMENT === 'on';
const SHOTS = process.env.E2E_SHOTS || 'test-results';
const COUNSELOR = { _id: 'u-c', name: 'Test Counselor', role: { code: 'counselor', name: 'Counselor' }, status: 'active' };
const student = { _id: 'l1', studentName: 'Flag Student', referenceId: 'GR-000777', status: 'in-progress', counselingStatus: 'in-progress', counselorAssigned: 'u-c' };
const ok = (r, data) => json(r, 200, { success: true, data });

const countAssessmentCalls = (page) => {
  const seen = [];
  page.on('request', (req) => { const p = new URL(req.url()).pathname; if (p.startsWith('/api/assessments')) seen.push(p); });
  return seen;
};

test(`counselor student view: assessment stage ${ON ? 'shown' : 'hidden'}`, async ({ page }) => {
  const calls = countAssessmentCalls(page);
  await page.addInitScript((u) => { localStorage.setItem('tasa_token', 'stub-token'); localStorage.setItem('tasa_user', JSON.stringify(u)); }, COUNSELOR);
  await stubApi(page, {
    'GET /api/auth/profile': (r) => ok(r, COUNSELOR),
    'GET /api/counselor/my-students': (r) => ok(r, { students: [student], total: 1 }),
    'GET /api/leads/l1': (r) => ok(r, { lead: student }),
    'GET /api/assessments/leads/l1': (r) => ok(r, { assignments: [] }),
  });
  await page.goto('/counselor/students');
  await page.getByText('Flag Student').first().click();
  await expect(page.getByText('Registration').first()).toBeVisible({ timeout: 15000 }); // the journey stepper is up
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/assessment-flag-${ON ? 'on' : 'off'}-student.png` });
  await expect(page.getByText(`0 of ${ON ? 9 : 8} done`)).toBeVisible(); // the stage counter matches the stages shown
  if (ON) {
    await expect(page.getByText('Assessments').first()).toBeVisible();
    expect(calls.length, 'journey reads the assessment records').toBeGreaterThan(0);
  } else {
    await expect(page.getByText('Assessments', { exact: true })).toHaveCount(0);
    expect(calls, 'no /api/assessments request while the feature is off').toEqual([]);
  }
});

test(`/student/assessment: ${ON ? 'the assessment page' : '"not available yet" without any API call'}`, async ({ page }) => {
  const calls = countAssessmentCalls(page);
  await stubApi(page);
  await page.goto('/student/assessment?token=abc');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${SHOTS}/assessment-flag-${ON ? 'on' : 'off'}-student-page.png` });
  if (ON) {
    await expect(page.getByText('not available yet')).toHaveCount(0);
  } else {
    await expect(page.getByText('The student assessment is not available yet.', { exact: false })).toBeVisible();
    expect(calls).toEqual([]);
  }
});
