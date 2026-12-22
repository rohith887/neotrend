# Agent dashboard lead buckets

The fix changes eligibility reads and KPI request parameters, not the visual layout, disposition names, stored statuses, assignments, interaction history, counselor queues, or drop approval process. No migration or cleanup is included. Existing legacy rejection records are handled as they are.

## Before the fix

- Saving Not Interested writes raw `completed` plus lifecycle `NOT_INTERESTED`. Older records can still have stage `ASSIGNED`. The registration KPI admitted all completed/documents-pending/offer-received/visa-process records.
- Qualified checked only in-progress/callback/follow-up; Not Reachable fell through to in-progress.
- Hot used disposition P1 OR retained interest P1, but the drawer used disposition-priority-first fallback and lacked equivalent exclusions.
- Ready to Call counted actionable new/assigned/callback records; its drawer requested only new records. The count also had a 10,000-row ceiling.
- Total Assigned excluded dropped/pending-drop records; its drawer included them.
- Registration/Qualified/Hot drawer raw-status filters could not enforce outcome or stage eligibility.

## Current rules

`agentLeadBucketRules.js` defines pure eligibility; `agentDashboardBuckets.service.js` returns owned lead IDs used by both summary counts and named bucket drawers. Drawer search, status, priority, country, intake, and pagination narrow the bucket rather than replace it. Header totals and filter options are scoped to the bucket.

Pagination uses `_id` as a final sort tie-breaker so imported leads with identical assignment/creation timestamps do not repeat or disappear between pages.

Not Interested is detected from the stored lifecycle stage, current disposition, OR latest interaction. Historical Not Interested entries alone do not exclude a genuinely reopened lead. No existing record needs to be rewritten.

| Bucket | Rule |
| --- | --- |
| Total Assigned | All owned records except dropped/pending-drop records; closed leads remain visible for ownership/history. |
| Ready to Call | Existing actionable new/assigned/callback resolver, with explicit Not Interested exclusion, callback due time, ownership lock, and existing daily RNR limit. No artificial count ceiling. |
| Qualified | Open owned in-progress/callback/follow-up records; exclude Not Interested, terminal/paused lifecycle states, dropped/pending-drop, RNR, Not Reachable, and other explicit no-answer outcomes. |
| Ready for Registration | Completed counseling (the existing counselor registration queue gate), registration not-started/registration-pending/agreement-pending/fee-pending, and an open record. Raw completed alone is insufficient. Exclude documents-pending/offer/visa raw statuses, downstream lifecycle milestones, received deposits, active or rejected applications (including embedded records), active visa fields, and completed/cancelled/failed registration. |
| Hot P1 | Preserve current disposition P1 OR retained interest P1; exclude Not Interested, terminal/paused states, dropped/pending-drop. |
| Pending Callbacks | Existing workqueue resolver, unchanged. |
| RNR KPI | Existing six-or-more lifetime RNR attempts by this agent, unchanged. This is a historical tracking bucket and can contain rejected or dropped leads; it does not establish eligibility for any sales bucket or call. |
| Not Reachable | Existing latest-disposition and independent daily-limit resolver, unchanged. |
| Dropped | Existing dropStatus=dropped marker, unchanged. |

Closed/paused lifecycle exclusions are NOT_INTERESTED, LOST, REJECTED, ON_HOLD, DEFERRED, and ENROLLED. Registration additionally excludes application/deposit/submitted/offer/visa milestones. The three-attempt RNR and Not Reachable allowances, ownership, and callback scheduling rules are untouched. The shared call-actionability predicate rejects Not Interested so a lead excluded from Ready to Call cannot be automatically fetched through that predicate.

Files changed for this fix:

- `server/src/utils/agentLeadBucketRules.js`: explicit eligibility predicates.
- `server/src/services/agentDashboardBuckets.service.js`: shared bucket populations.
- `server/src/services/dashboard.service.js`: summary/group/drawer integration and stable pagination.
- `server/src/services/activity.service.js`: reject Not Interested in the shared call-actionability gate.
- `server/src/controllers/dashboard.controller.js`: named bucket parameter.
- `client/src/pages/AgentDashboard.jsx`: named bucket presets; existing layout retained.
- `client/src/components/workqueue/AssignedLeadsDrawer.jsx`: forward and retain bucket context.
- `server/test/agent-dashboard-buckets.test.js`, `client/tests/agent-dashboard-buckets.spec.js`: regression coverage.
- `server/scripts/verify-agent-buckets-readonly.js`: reproducible configured-database verification.
- `server/package.json`: targeted test command.
- `docs/agent-dashboard-buckets.md`: rules and verification documentation.

The legacy dashboard group endpoints and workqueue Qualified/Registration/Hot counts use the same resolved populations. Historical call/performance reports remain interaction-based and are not redefined by this workload fix. Completed Today continues to describe completed handling, not successful registration.

## Verification

- Run `npm run test:agent-buckets` from `server` for isolated MongoDB plus authenticated GET API tests, including positive registration records, legacy rejections, no-answer outcomes, callback timing, locks, daily caps, all nine count/drawer comparisons, pagination, and preserved stored history/assignment.
- Run `node scripts/verify-agent-buckets-readonly.js` from `server` to check the configured database through the changed GET routes. It disables schema/index creation, uses existing active agent read permissions, never calls login/write endpoints, emits aggregate counts without names/contact details/tokens, and fingerprints lead/interaction records before and after.
- Run `npm run build` from `client` and the browser tests in `client/tests`.

There is no live-data fixture creation. If the configured database contains no genuinely eligible registration handoffs, the live verification should report zero; positive handoffs are verified separately in the isolated API/database tests.
