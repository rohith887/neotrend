# Counselor Needs Attention queue

## Architecture and scope

Home is `CounselorQueueDashboard`, rendered by the existing counselor workspace when no student is loaded. Its dashboard API already obtains the authorized student snapshot through `counselorAccess.owned`, including accessible shared FIFO students and owned active cases. Private claims belonging to another counselor and closed/paused cases are excluded by those existing rules.

This implementation adds `attention` to `GET /api/counselor/dashboard`. It reuses that snapshot and the existing dashboard document/payment reads. Four additional batched reads load scheduled personal tasks, meaningful Activity timestamps, canonical Application activity, and Task start/completion timestamps. No extra endpoint, external service, AI prioritization, stored queue, ownership changes, or workflow transitions were added.

The existing callback API has overlapping today/upcoming populations, and its bucketing depends on host-local date boundaries. Needs Attention instead reads the latest interaction/legacy callback from the authorized snapshot once and classifies dates using `dateKeyInTz` and the configured `BUSINESS_TIMEZONE`. The existing callback API and KPI counting rules remain intact. Lead `updatedAt` is unsuitable for inactivity because claim renewal also updates it.

## Rules

Priority order, highest first:

1. Pending callback, personal scheduled task, or pending payment commitment with an exact due instant before now.
2. A scheduled action at or after now on today's business calendar date.
3. Explicit current-stage requirements: required student-level missing/rejected Document records in the Documents stage, or recorded pending agreement/fee states in the Registration stage. This projection uses existing stage eligibility/phase functions. It does not create new prerequisites or prevent existing transitions.
4. Inactivity review after `COUNSELOR_ATTENTION_INACTIVITY_DAYS` elapsed 24-hour days (default 7). This uses the newest real interaction, last call, lifecycle change, document/payment/application work, meaningful Activity, or Task start/completion. Missing history produces no inactivity claim. Future/inconsistent history, incomplete activity sources, live calls, and known future appointments suppress inactivity hints. Claim/resume/release events and Lead `updatedAt` are excluded.
5. Future scheduled actions after today.

Callback completion and newer interactions supersede older callback reminders. RNR timestamps are retry markers, not scheduled appointments. A callback-type task at the same student's exact appointment time is merged into that appointment; other tasks retain separate identities. Missing/rejected student document records are grouped into one action per student. A dated registration-fee payment replaces the matching generic fee-pending hint; a paid canonical registration payment suppresses a stale Lead fee-pending hint. Resolved tasks/payments/documents/agreements are excluded on refresh.

Only persisted due dates are used; no suggested/default due dates are inferred. Task commitments without a student or due date remain in the existing My Tasks panel. Application-linked document requirements are deliberately not inferred to be student-level blockers. No university/admission/visa requirements are guessed. General lifecycle next-action suggestions are not promoted into deadlines.

## API contract

Existing dashboard fields are preserved. Optional query parameters:

- `attentionPage`: positive integer, default 1, maximum 10000.
- `attentionLimit`: positive integer, default 5, maximum 25.
- `attentionPriority`: optional `all`, `overdue`, `today`, `blocker`, `inactive` or `upcoming`. The category filter applies before server pagination, after the existing authorization, deduplication and priority ordering.

Invalid or structured pagination/category parameters return 400. Authentication and counselor-only routing are unchanged. Client-supplied counselor identifiers do not affect scoping.

The additive `attention` object contains:

- `items`: `id`, `studentId`, `studentName`, `referenceId`, `stage`, `actionType`, `priority`, `reason`, source metadata, and an allowlisted existing destination tab/action label. Scheduled items include `dueAt`; inactivity items include `lastActivityAt` and `elapsedDays`.
- `summary.totalActions`: deduplicated action count across all evaluated pages, not document/payment records or student population.
- `summary.uniqueStudents`: distinct students represented by those actions.
- `summary.byPriority`: action counts in each mutually exclusive priority category.
- `total`: matching action count for the selected category, across its pages. `summary` always describes all evaluated categories, so selecting a chip does not relabel actions as students or replace the overall counts.
- `priority`: selected category (`all` by default).
- `page`, `pages`, `limit`, `timezone`, `generatedAt`, `partial`, `warnings`.

Sorting is priority, due/last-work instant, then stable action ID. Out-of-range pages clamp to the last available page. Empty results use page/pages 1.

New reads evaluate at most 500 authorized students (stable ID order) and 1000 scheduled tasks; source queries have a five-second execution limit. Cap hits and optional-source failures return explicit partial warnings; counts then describe only evaluated actions. Activity/application/task history is aggregated to one timestamp per student, rather than materializing entire histories. The Activity index `(lead, type, createdAt)` supports the new meaningful-work query; existing Task/Application lead and assignment/status indexes are reused.

The preexisting dashboard/access/callback paths still load their full scoped student/resource populations. This change does not redesign those existing queries. For very large queues, a dedicated bounded authorization-aware aggregation would be follow-up work; the UI already labels capped results as partial rather than implying global completeness.

## UI and workflow

Home retains KPIs, Fetch Student, performance, follow-ups, and My Tasks. Needs Attention now starts collapsed. Its native header button exposes `aria-expanded` and `aria-controls`; Enter/Space toggle the MUI Collapse, with reduced-motion preferences honored. The header always shows separate overall action/student totals and compact category counts. Refresh and category chips are independent controls, rather than buttons nested inside the toggle.

Selecting a category chip expands the panel and requests page one of that category through the existing dashboard endpoint. Selected chips expose `aria-pressed`; All restores the complete queue. A compact MUI table shows student/reference, action/reason, stage, due/last-activity time, priority and the existing workspace button. It uses five rows per server page, an explicit matching total/range and Previous/Next controls; no current-page-only filtering or silent display cap is used. Priority, deadline and inactivity rules are unchanged.

On smaller screens the stage/date columns are hidden, dates remain available under the reason, and the essential columns scroll horizontally inside a focusable, bounded table container. Names and long reasons wrap. The dashboard keeps its existing vertical scroll region. Loading, empty-category, unavailable, stale-on-refresh-error, retry and partial-data states remain explicit. Counts and partial warnings remain visible while collapsed. Requests identify their category/page so a late response cannot populate a different selected table. Dashboard refreshes every 30 seconds while visible, on explicit Refresh/Retry, after a successful existing My Task completion, and when Home is remounted.

An action opens the existing My Students detail with an allowlisted initial tab. It issues reads only. It does not call Fetch Student, claim/renew/release, start a call, finish a task, change scores, or advance stages. Existing explicit workspace/resume and mutation access checks remain responsible for taking action. During an active call, queue navigation buttons are disabled.

Home uses one vertical scroll region; the existing follow-up/task panels no longer create competing inner scroll regions. Long action content wraps on mobile. Existing native buttons support keyboard activation. Background cache refresh failures are caught after the hook records its error, so retries remain available without unhandled browser rejections.

## Files changed for this feature

| File | Purpose |
| --- | --- |
| `server/src/services/counselorAttention.service.js` | Read-only bounded source loading, normalization, priority, deduplication, summaries, pagination |
| `server/src/services/counselor.ops.service.js` | Reuse dashboard scope/resources and attach attention response |
| `server/src/controllers/counselor.controller.js` | Forward pagination query to existing dashboard service |
| `server/src/models/Activity.js` | Supporting compound index; no new fields or record migrations |
| `server/.env.example` | Document configurable inactivity review threshold |
| `server/package.json` | Include attention unit tests in existing counselor test script |
| `server/test/counselor-attention.test.js` | Deterministic priority, timezone, deduplication, resolution and missing-data unit tests |
| `server/test/counselor-portal.test.js` | API authorization/scoping, read-only behavior, resolution, activity, source failure and limits tests |
| `client/src/api/counselor.js` | Optional dashboard query parameters |
| `client/src/components/counselor/CounselorQueueDashboard.jsx` | Inline attention section, pagination, refresh and responsive Home scrolling |
| `client/src/components/counselor/CounselorMyStudents.jsx` | Pass routed destination tab to existing student detail |
| `client/src/components/counselor/StudentDetailView.jsx` | Validate and select existing initial journey tab |
| `client/src/context/CacheContext.jsx` | Handle rejected background polling/visibility/invalidation refreshes |
| `client/tests/counselor-portal.spec.js` | Browser queue states, navigation, paging, task refresh, polling failure and mobile tests |
| `docs/counselor-needs-attention.md` | Architecture, contract, rules, limits and verification notes |

Existing unrelated working-tree changes were preserved. No new dependencies, endpoints, authentication mechanisms, assessment changes, or telephony changes were introduced.

## Verification

Backend tests use isolated MongoDB fixtures; browser Home tests use mocked API responses, while the assessment API browser suite uses isolated Express/MongoDB. No live student records or real telephone calls are exercised.

Executed from `server/`:

```text
node --test test/counselor-attention.test.js test/counselor-portal.test.js test/counselor-queue.test.js test/counselor-filters.test.js test/assessment.test.js test/agent-dashboard-buckets.test.js
87 passed, 0 failed

npm.cmd run test:counselor
48 passed, 0 failed (final rerun after the paid-fee/stale-Lead edge-case fix)
```

Executed from `client/`:

```text
npm.cmd run test:assessment -- tests/counselor-portal.spec.js tests/counselor-filters.spec.js tests/counselor-assessments.spec.js tests/assessment-api.spec.js --workers=2
30 passed, 0 failed in Chromium

npm.cmd run build
Passed; existing >500 kB bundle warning remains (main bundle approximately 2.29 MB before gzip).
```

Browser assertions cover loading, failed request/retry, partial and empty states, stale data after refresh failure, server paging/counts, existing document-tab navigation using only reads, My Task refresh, polling failure without an unhandled error, long mobile content without horizontal overflow, keyboard activation, sidebar hover/pin/touch, and existing claim/resume/assessment flows. The first navigation test attempt selected a hidden native `<option>`; the final test correctly checks the select value and selected Documents tab, and passes.

The initial Vite build/browser commands were blocked by sandbox directory access and were rerun successfully with approved escalation. No lint script is configured in either package. `git diff --check` passed for the edited tracked implementation/config files (Git emitted only LF/CRLF conversion warnings).

## Compact collapsible panel update — 27 October 2026

This update changes only the existing panel and its existing API projection. No dependency, endpoint, authorization predicate, prioritization rule or storage preference was added. Category/page failures preserve the last successful workload counts through the existing identity-scoped cache instead of resetting unrelated KPI values to zero; the attention panel labels stale counts and allows retrying the selected category. A focused browser test reproduced that zero-count regression before the correction.

Files edited in this update:

| File | Change |
| --- | --- |
| `client/src/components/counselor/CounselorQueueDashboard.jsx` | Accessible collapsed header, category chips, compact responsive MUI table, request matching, pagination and cached-count recovery |
| `server/src/services/counselorAttention.service.js` | Validated optional category filter, filtering before pagination, matching total while retaining global summaries |
| `server/test/counselor-attention.test.js` | Category parsing, filtering order, pagination and distinct/global count assertions |
| `server/test/counselor-portal.test.js` | Real isolated API/database check for filtered scope, unchanged KPIs/records, invalid filters and access denial |
| `client/tests/counselor-portal.spec.js` | Collapsed/expanded and keyboard states, all category filters, pagination/refresh, empty/error/partial/loading states, late responses, navigation and mobile overflow |
| `client/tests/counselor-data-flow.spec.js` | Expand the new default-collapsed panel before existing real-backend student navigation and empty-state checks |
| `docs/counselor-needs-attention.md` | Current contract, behavior, edit inventory and verification results |

Actual final verification for this update:

| Command / check | Result |
| --- | --- |
| `server`: `npm.cmd run test:counselor` | **51 passed, 0 failed**, including authorization, FIFO claims, timezone/priority rules and the new filtered API tests; disposable MongoDB only |
| `client`: `npm.cmd run test:assessment -- tests/counselor-portal.spec.js tests/counselor-data-flow.spec.js --workers=2` | **30 passed, 0 failed in Chromium**, 1.7 minutes: 20 mocked portal/navigation scenarios and 10 browser-to-real-Express/MongoDB counselor scenarios |
| `client`: `npm.cmd run build` | **Passed**, 3,938 modules, 51.91 seconds; existing chunk-size warning remains (main bundle 2,305.04 kB before gzip / 642.29 kB gzip) |
| Edited tracked component: `git diff --check`; changed untracked files: whitespace scan | **Passed** |

Browser checks exercise desktop columns, collapsed header counts, Enter/Space toggling and focus retention, category/page request parameters, visible selected chips, refresh/retry, stale response rejection, empty categories, real student document navigation and task completion. The mobile test verifies long text, the exact Kolkata date, section/page overflow bounds and keyboard workspace navigation; its screenshot was also inspected. Horizontal scrolling is deliberately confined to the table. Existing partial-evaluation caps and the production bundle warning remain. No live external service or production record was used, and earlier working-tree changes were retained.
