// Shared API stubs for the e2e checks. Every /api call is answered here; nothing reaches a real backend.
export const AGENT = { _id: 'u1', name: 'Test Agent', role: { code: 'agent', name: 'Agent' }, status: 'active' };

const inHours = (h) => new Date(Date.now() + h * 3600e3).toISOString();

export const DATA = {
  'GET /api/auth/profile': AGENT,
  'GET /api/breaks/active': null,
  'GET /api/calls/active': null,
  'GET /api/calls/sip-config': null,
  'GET /api/agent/dashboard/summary': {
    totalAssignedLeads: 12, readyToCall: 7, pendingCallbacks: 1, rnrLeads: 2, notReachableLeads: 1,
    p1Leads: 0, qualifiedLeads: 3, readyForRegistration: 0, droppedLeads: 0,
  },
  'GET /api/agent/dashboard/next-action': { action: 'fetch', title: 'Fetch next ready lead' },
  'GET /api/agent/dashboard/callbacks': {
    overdue: [], dueNow: [], upcoming: [],
    today: [{ id: 'l1', studentName: 'Stub Student', referenceId: 'GR-000001', dueAt: inHours(1) }],
  },
  'GET /api/agent/dashboard/assigned-leads': { rows: [{ id: 'l2', studentName: 'Stub Rnr', referenceId: 'GR-000002', lastAttemptAt: inHours(-24) }], total: 1 },
  'GET /api/agent/dashboard/ready-to-call': [],
  'GET /api/agent/dashboard/report': { periods: null, todayDayKey: 'day1' },
};

export const json = (route, status, body) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** Stub every /api request. `overrides['METHOD /api/path'] = (route, ok) => ...` replaces one endpoint
 *  (call `ok()` inside an override to send the default stub). `down: () => responder|null` fails every
 *  non-overridden endpoint while it returns a responder (backend outage). Returns a hit counter. */
export async function stubApi(page, overrides = {}, { down = null } = {}) {
  const hits = {};
  await page.route((url) => url.pathname.startsWith('/api/'), async (route) => {
    const req = route.request();
    const key = `${req.method()} ${new URL(req.url()).pathname}`;
    hits[key] = (hits[key] || 0) + 1;
    const data = key in DATA ? DATA[key] : (req.method() === 'GET' ? [] : {});
    const fallback = () => json(route, 200, { success: true, data });
    if (overrides[key]) return overrides[key](route, fallback);
    if (down && down()) return down()(route); // simulate the whole backend failing
    return fallback();
  });
  return hits;
}

export async function signInAsAgent(page) {
  await page.addInitScript((user) => {
    localStorage.setItem('tasa_token', 'stub-token');
    localStorage.setItem('tasa_user', JSON.stringify(user));
  }, AGENT);
}
