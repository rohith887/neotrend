import { test, expect } from '@playwright/test';
import { stubApi, signInAsAgent, json } from './stubs.js';

// "Bullets" view for long remarks in Remark History (call workspace). Everything below is made-up data.
const ok = (r, data) => json(r, 200, { success: true, data });
const SHOTS = process.env.E2E_SHOTS || 'test-results';

const LONG_LABELLED = [
  'Academic Background: Student completed B.Com from Sample College with 62% in 2024. He scored 2.5 GPA equivalent in the last semester. Dr. Rao from the college confirmed the transcripts.',
  'Course Guidance: Wants MS in Data Analytics. Open to MBA as a second option. Explained the difference between the two.',
  'Preferred Destination and Intake: Prefers Germany or the U.S. for the September intake. Parents are fine with the U.K. as a backup.',
  'Budget and Financial Background: Family budget is approx. ₹30–40 lakhs in total. Father runs a small business and can show 3 years of returns.',
  'Next Steps: Call back at 10:30 a.m. tomorrow. Share the university list on WhatsApp.',
].join(' ');
const LONG_PLAIN = 'Spoke to the student about the MS options. He holds a B.Tech from a sample institute and scored 7.8 CGPA. '
  + 'Mr. Kumar, his father, joined the call and asked about scholarships. The family can arrange approx. ₹25–30 lakhs. '
  + 'Student is unsure about the intake and wants to compare Germany, Ireland and Canada. He asked us to call again on Friday.';
const SHORT = 'Student asked for a callback.';

const agent = { firstName: 'Diya', lastName: 'Katti' };
const at = (hoursAgo) => new Date(Date.now() - hoursAgo * 3600e3).toISOString();
const LEAD = { _id: 'l1', studentName: 'Bullets Student', referenceId: 'GR-000777', mobile: '9000000777', status: 'new' };
const CALLS = [
  { _id: 'i1', lead: 'l1', remarks: LONG_LABELLED, dispositionName: 'Interested', agent, calledAt: at(1) },
  { _id: 'i2', lead: 'l1', remarks: LONG_PLAIN, dispositionName: 'Connected', agent, calledAt: at(2) },
  { _id: 'i3', lead: 'l1', remarks: SHORT, dispositionName: 'Connected', agent, calledAt: at(3) },
];

const open = async (page, interactions = CALLS) => {
  await signInAsAgent(page);
  await page.addInitScript(() => sessionStorage.setItem('tasa:agentCurrentLead', 'l1'));
  await stubApi(page, {
    'GET /api/leads/l1': (r) => ok(r, { lead: LEAD }),
    'GET /api/interactions': (r) => ok(r, interactions),
    'GET /api/leads/l1/counselor-notes': (r) => ok(r, { notes: [] }),
  });
  await page.goto('/agent/workspace');
  await expect(page.getByRole('heading', { name: 'Remark History' })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Interested').first()).toBeVisible({ timeout: 20000 });
};

const bulletsSwitch = (page) => page.getByRole('switch', { name: 'Bullets' });

test('long remarks show as bullets by default; short ones are untouched', async ({ page }) => {
  await open(page);
  await expect(bulletsSwitch(page)).toBeChecked();
  await expect(page.getByText('Academic Background', { exact: true })).toBeVisible();
  await expect(page.getByText('Preferred Destination and Intake', { exact: true })).toBeVisible();
  await expect(page.locator('[data-remark-bullets] [data-remark-paragraph]').filter({ hasText: 'Student completed B.Com from Sample College with 62% in 2024.' })).toHaveCount(1);
  await expect(page.locator('[data-remark-bullets]')).toHaveCount(2); // the two long remarks; the short one is not formatted
  await expect(page.getByText(SHORT)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/remarks-bullets-on.png` });
});

test('switching Bullets off shows every remark as originally written, and the choice survives a reload', async ({ page }) => {
  await open(page);
  await bulletsSwitch(page).uncheck();
  await expect(page.locator('[data-remark-bullets]')).toHaveCount(0);
  await expect(page.getByText(LONG_LABELLED, { exact: true })).toBeVisible();
  await expect(page.getByText(LONG_PLAIN, { exact: true })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/remarks-bullets-off.png` });

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Remark History' })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Interested').first()).toBeVisible({ timeout: 20000 });
  await expect(bulletsSwitch(page)).not.toBeChecked();
  await expect(page.locator('[data-remark-bullets]')).toHaveCount(0);

  await bulletsSwitch(page).check();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Remark History' })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Interested').first()).toBeVisible({ timeout: 20000 });
  await expect(bulletsSwitch(page)).toBeChecked();
  await expect(page.locator('[data-remark-bullets]')).toHaveCount(2);
});

test('"Show original" / "Show bullets" works per remark, and the switch resets it', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('button', { name: 'Show original' })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Show bullets' })).toHaveCount(0); // none for the short remark

  await page.getByRole('button', { name: 'Show original' }).first().click();
  await expect(page.getByText(LONG_LABELLED, { exact: true })).toBeVisible();
  await expect(page.locator('[data-remark-bullets]')).toHaveCount(1); // the other long remark is still bullets
  await expect(page.getByRole('button', { name: 'Show bullets' })).toHaveCount(1);

  await page.getByRole('button', { name: 'Show bullets' }).click();
  await expect(page.locator('[data-remark-bullets]')).toHaveCount(2);

  // A per-remark choice is dropped when the panel switch changes.
  await page.getByRole('button', { name: 'Show original' }).first().click();
  await bulletsSwitch(page).uncheck();
  await bulletsSwitch(page).check();
  await expect(page.locator('[data-remark-bullets]')).toHaveCount(2);
});

test('copying a whole remark from the bullet view gives the original text', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, [CALLS[0]]);
  const copied = await page.evaluate(async () => {
    const el = document.querySelector('[data-remark-bullets]');
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('copy');
    return navigator.clipboard.readText();
  });
  expect(copied).toBe(LONG_LABELLED);
});

test('copying only part of a remark copies just that part', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, [CALLS[0]]);
  const copied = await page.evaluate(async () => {
    const node = document.querySelector('[data-remark-bullets] [data-remark-paragraph]').firstChild;
    const range = document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, 'Student completed B.Com from Sample College with 62% in 2024.'.length);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('copy');
    return navigator.clipboard.readText();
  });
  expect(copied.trim()).toBe('Student completed B.Com from Sample College with 62% in 2024.');
});

test('bad data: non-text, empty and missing remarks never break the panel', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message)));
  await open(page, [
    ...CALLS,
    { _id: 'b1', lead: 'l1', remarks: null, dispositionName: 'Connected', agent, calledAt: at(4) },
    { _id: 'b2', lead: 'l1', remarks: 12345, dispositionName: 'Connected', agent, calledAt: at(5) },
    { _id: 'b3', lead: 'l1', remarks: { a: 1 }, dispositionName: 'Connected', agent, calledAt: at(6) },
    { _id: 'b4', lead: 'l1', remarks: ['x'], dispositionName: 'Connected', agent, calledAt: at(7) },
    { _id: 'b5', lead: 'l1', remarks: '   ', dispositionName: 'Connected', agent, calledAt: at(8) },
    { _id: 'b6', lead: 'l1', remarks: 'word '.repeat(6000), dispositionName: 'Connected', agent, calledAt: at(9) },
    { _id: 'b7', lead: 'l1', remarks: `${'. '.repeat(400)}`, dispositionName: 'Connected', agent, calledAt: at(10) },
  ]);
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
  await expect(page.getByText('This section couldn')).toHaveCount(0);
  expect(errors).toEqual([]);
  await expect(page.locator('[data-remark-bullets]')).toHaveCount(2);
});

for (const size of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
  test(`screenshots before/after at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page, [CALLS[0], CALLS[2]]);
    await bulletsSwitch(page).uncheck(); // "before": the long remark exactly as written
    await expect(page.getByText(LONG_LABELLED, { exact: true })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/remark-${size.width}x${size.height}-before.png` });
    await bulletsSwitch(page).check();
    await expect(page.getByText('Academic Background', { exact: true })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/remark-${size.width}x${size.height}-after.png` });
  });
}

// ── Supervisor student page (/leads/:id): its own "Remarks History" list uses the same Bullets view ──
test('supervisor student page: long remarks and notes show as bullets, with the same switch and per-remark button', async ({ page }) => {
  const SUPERVISOR = { _id: 'u-s', name: 'Test Supervisor', role: { code: 'supervisor', name: 'Supervisor' }, status: 'active' };
  const NOTE = 'Supervisor: please make sure the family is on the next call. Mr. Kumar wants the fee structure explained. '
    + 'Share the scholarship list before the call. Confirm whether the student will apply for the September or the January intake. '
    + 'Ask about the education loan status and whether the co-applicant documents are ready for the review.';
  await page.addInitScript((u) => {
    localStorage.setItem('tasa_token', 'stub-token');
    localStorage.setItem('tasa_user', JSON.stringify(u));
  }, SUPERVISOR);
  await stubApi(page, {
    'GET /api/auth/profile': (r) => ok(r, SUPERVISOR),
    'GET /api/leads/l1': (r) => ok(r, { lead: { ...LEAD, dispositionHistory: [] } }),
    'GET /api/interactions': (r) => ok(r, [CALLS[0], CALLS[2]]),
    'GET /api/leads/l1/counselor-notes': (r) => ok(r, { notes: [{ _id: 'n1', text: NOTE, category: 'general', createdBy: { firstName: 'Lokesh', lastName: 'Devaraj' }, createdAt: at(0.5) }] }),
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message)));
  await page.goto('/leads/l1');
  await expect(page.getByText('Remarks History')).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Academic Background', { exact: true })).toBeVisible({ timeout: 20000 });
  await expect(bulletsSwitch(page)).toBeChecked();
  await expect(page.locator('[data-remark-bullets]')).toHaveCount(2); // the call remark and the supervisor note
  await expect(page.getByText(SHORT)).toBeVisible(); // a short remark is left alone
  await page.screenshot({ path: `${SHOTS}/supervisor-remarks-bullets-on.png` });

  await page.getByRole('button', { name: 'Show original' }).first().click();
  await expect(page.locator('[data-remark-bullets]')).toHaveCount(1);
  await bulletsSwitch(page).uncheck();
  await expect(page.locator('[data-remark-bullets]')).toHaveCount(0);
  await expect(page.getByText(LONG_LABELLED, { exact: true })).toBeVisible();
  await expect(page.getByText(NOTE, { exact: true })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/supervisor-remarks-bullets-off.png` });
  expect(errors).toEqual([]);
});
