# TASA integrated counselor audit

## Inspection and test plan (recorded before production fixes)

The repository has React/Vite/MUI with role routes in `client/src/App.jsx`, page selection/navigation in `Layout`, Axios clients in `client/src/api`, and cached reads/hooks in `CacheContext`, `useApplications`, `useShortlist`, and `useCounselorClaim`. Express mounts `/api` routers in `server/src/routes/index.js`; controllers call Mongoose-backed services. `protect` validates JWT, current account/role state, and restricts student-assessment sessions. Counselor access is centralized in `counselorAccess.service`; queue CAS/leases are in `counselorQueue.service`. Stage field validation is separate from the lifecycle engine and canonical application workflow.

Node's test runner, Supertest, mongodb-memory-server, and Playwright/Chromium are already installed. Existing tests create disposable MongoDB instances; server startup/seed scripts and the configured CRM database must not be used for destructive testing. External telephony, AI, provisioning and messaging must be stubbed/disabled in fixtures. Existing working-tree changes belong to earlier work and must be preserved.

### Workflow / source-of-truth / consumer inventory

| Workflow | Authoritative records and fields | Dependent APIs / UI |
| --- | --- | --- |
| Authentication / roles | User.status, User.role, Role.code/isActive/permissions, JWT purpose/session | `/auth/*`, `protect`, PrivateRoute, AuthContext, sign-in |
| Agent ownership / counselor claims | Lead.assignedTo; counselorAssigned, counselorAssignedAt, counselorClaimExpiresAt; qualification Interaction/history; live Call | Fetch/renew/release, My Students, linked access, dashboard, resume notice |
| Profile / history | Lead referenceId, profile fields; Interaction; Activity | `/leads/:id`, lifecycle/timeline, student detail, search/export |
| Calls / dispositions / remarks | Call status/provider/timestamps; Interaction.calledAt/dispositionName/callbackDateTime; Lead lastCallAt/status/lifecycle | Caller workspace, RNR daily cap, callbacks, reports/history |
| Tasks / alerts | Task assignedTo/lead/application/status/dueAt/completedAt; Notification.user/lead/taskId/read | My Tasks, Needs Attention, notifications, SLA consumers |
| Assessment | AssessmentAssignment lead/student identity/invitation hash/session version/deadline/answers/reviewFlags/version/submission/scores | Private invitation, student autosave/resume/submit, counselor reports; AI is supplementary |
| University / shortlist | University master; Shortlist lead/university/owner/status/priority/notes; compound unique key | University finder, confirmed shortlist, canonical application creation; SHORTLIST_UPDATED events |
| Application | Application lead/university/shortlist/status/activeKey; mapped Lead.applications/applicationStatus mirror | Applications panel, dashboard/stage derivation, timeline, workflow Task creation |
| Registration / visa | Lead counselingStatus, registrationStatus/agreementStatus/feeStatus, applicationStatus, visaStatus; existing stage predicates | Registration queue/detail, student journey, visa page; completing registration is not enrollment |
| Documents | Document lead/application/required/status/category/documentName/remarks/verification stamps; Lead.documentStatus is separate | Document checklist/queue/summary, Needs Attention and application document reads |
| Payments | Payment lead/type/amount/status/dueDate/paidDate; Lead.feeStatus is separate | Payment list/summary, dashboard record counts, due commitments; paying does not invent a stage transition |
| Dashboard / filters | Scoped Lead population + canonical linked resources and per-user call reports | Home KPIs, attention action/student counts, filtered/paged lists, navigation |

```mermaid
flowchart LR
  Auth[User + Role + JWT] --> Access[Existing access predicates]
  Access --> Claim[Atomic counselor claim / lease]
  Claim --> Lead[Canonical Lead]
  Lead --> Interaction[Interaction / Call]
  Interaction --> Callback[Latest pending callback + RNR rules]
  Lead --> Assessment[AssessmentAssignment + student session]
  Assessment --> Report[Deterministic scores + counselor report]
  University[University master] --> Shortlist[Confirmed Shortlist]
  Lead --> Shortlist
  Shortlist --> Application[Canonical Application]
  Application --> Mirror[Legacy Lead application mirror]
  Application --> Task[Task + Notification]
  Lead --> Document[Document records]
  Lead --> Payment[Payment records]
  Lead --> Stage[Registration / document / visa stage fields]
  Interaction --> Activity[Activity / history]
  Application --> Activity
  Shortlist --> Activity
  Mirror --> Dashboard[Scoped dashboards / queues / student UI]
  Document --> Dashboard
  Payment --> Dashboard
  Task --> Dashboard
  Callback --> Dashboard
```

### Execution stages

1. Run the existing complete safe server/browser suites as the baseline.
2. Add cross-module API tests for one owned student plus an untouched control student: claim, prerequisites, shortlist, applications/mirrors/events/tasks, document records, payment validation/counts and visa. Verify records and downstream reads after mutations and denied operations.
3. Add targeted failing regressions for confirmed data-flow/security/date defects before fixes. Validate invalid input, duplicates, lease expiry and unrelated-record isolation.
4. Add browser-to-real-Express/MongoDB scenarios for sign-in/navigation/document editing/reload and dashboard propagation, with external services isolated.
5. Apply narrow fixes, rerun affected tests, then run complete safe regression suites and production build. Record live-service, upload capability and coverage limitations explicitly.

## Confirmed defects and corrections

| ID / severity | Reproduction and observed failure | Root cause and targeted correction |
| --- | --- | --- |
| A01 High: cross-student access | An unassigned Agent GET to another student's document list returned 200 instead of 403. The same failure reproduced for a different student's Lead detail; related shortlist/application/remark reads also used the incomplete guard. | `assertForReq` protected Counselors only, while several authenticated read routes had no Agent ownership check. Applied the existing assignedTo/fetchedBy Agent contract to that shared guard and Lead middleware, plus document CRUD/bulk/read access. Kept its non-Counselor return value null so Counselor-only stage checks do not start applying to Agents. Verified positive assigned-Agent/Supervisor/Counselor access and expired-claim write denial. |
| A02 High: business clock / day drift | The same business date on UTC and Kolkata hosts produced different day/week/month bounds and callback instants. A Kolkata 10:30 callback became 10:30Z on a UTC host instead of 05:00Z. | Helpers parsed localized strings back in the host timezone, lost milliseconds in offset math, omitted explicit timezone arguments in nested windows, and workqueue used local `setHours`. Use Intl parts, UTC offset resolution and next-local-midnight day ends; construct callbacks and workqueue buckets with the same configured business timezone. Date/calendar validation rejects invalid callback clocks. Added cross-host, DST-day and API create/reschedule/complete tests. No persisted callback dates were rewritten. |
| A03 High: document data round-trip | Real browser sign-in -> document detail showed an empty name although MongoDB had `documentName: "Original name"`. | JourneyDocuments read/sent `name`, `documentCategory`, `notes`; canonical APIs use `documentName`, `category`, `remarks`. Corrected reads, edits and writes to use canonical fields. Browser tests verify MongoDB values, verification identity, reload and disappearance of the resolved attention action. |
| A04 Medium: document partial save / retry / source errors | Document writes can succeed while the parent stage PATCH fails. The editor ignored the parent's false result and proceeded toward success; acknowledged new IDs were retained only after the entire operation. A failed initial fetch also fell back to embedded Lead documents. | Honor a false parent save, show a partial-save explanation, preserve acknowledged canonical IDs during the save loop, and keep edits blocked when the canonical source is unavailable until Retry succeeds. Browser tests cover rejected parent PATCH, canonical source failure/recovery and retry without duplicate acknowledged records. This does not make several REST requests a transaction. |
| A05 Medium: document filter mismatch | One under-review student yielded `summary.underReview: 1`, but filtering with the UI's `status=under-review` returned zero students. | The derived queue state uses `underReview`; the filter compared it directly to the raw status. Normalize the accepted filter spelling while preserving existing response/count keys. |
| A06 Medium: false inactivity | Add a real shortlist note after old call/lifecycle timestamps: the persisted SHORTLIST_UPDATED event existed, but Needs Attention still showed inactivity. | Meaningful-work whitelist omitted SHORTLIST_UPDATED. Included it without treating claims/resumes as work or changing the inactivity threshold. |
| A07 Medium: missing university country | Creating an application produced an empty country in the Lead mirror. Additional assertions found no country name in shortlist/canonical application responses. | Country is a reference on the populated University. Separate dotted populate calls did not populate that nested reference. Use nested population in shortlist/application reads and mirror synchronization; assert the master Country name in API responses and persisted mirror. |
| A08 Medium: withdrawn application counted as active | Withdraw the only canonical application: its status was Withdrawn, but the dashboard still reported one application in progress. | The legacy mirror's unknown-status fallback mapped Withdrawn to draft. Map it to existing `not-started`, retain the historical row and withdrawal remark, and preserve the student's forward-only lifecycle. Verified the active count falls and the unique active-key lock permits a new application while keeping the old record. |
| A09 Medium: incomplete payment workspace | Exact-student query tests initially returned sibling-student records/counts. JourneyPayments searched by reference text and loaded only the first 50 matches, then filtered locally, with no way to reach later student payments. | Add an optional validated/scoped `leadId` filter to the existing payments endpoint. The workspace now requests that exact student, uses stable sorting/server pagination, exposes Previous/Next, handles load errors, and ignores obsolete responses. Verified page two of 51 real records and persistence after reload. |
| A10 Medium: visa false success | Without an offer, selecting filed fails backend prerequisites; the form previously ignored the false parent-save result and could show success/Saved. | Honor the result, clear previous success, and show an error. Real browser regression verifies denied progression and unchanged MongoDB visaStatus. Existing offer prerequisites remain enforced. |
| A11 Low: unsupported delivery claim | OTP request returns a configured shared-code login response; there is no email-sending action in that service. Sign-in claimed an email had been sent. | Change only the prompt to “Enter your sign-in code to continue.” Shared-code authentication behavior is preserved; no email-delivery implementation or new authentication rule was invented. |

The initial verification-stamp test assumed rejection should clear verifiedAt/verifiedBy. Inspection did not establish that rule: those stamps can represent historical verification. The assertion was corrected to verify the rejection status/reason while preserving the earlier evidence. No production change erased that history.

## Data integrity and authorization results

- Controlled integration fixtures trace a student through university search, shortlist identity/idempotent repeat, confirmation, stage prerequisites, canonical application creation/repeat, document-pending task, submission/repeated submission, under-review, offer, application timeline/mirror/dashboard and permitted visa filing. A separate control Lead is compared before/after and remains unchanged; no linked records or Activity events are created for it.
- Document required completion percentages, verification identity, missing/verified statuses, optional requirements and payment ledger totals are checked separately. Two document records count as one pending student; two payments count as two payment records. Paying a record and verifying documents do not silently rewrite the independent Lead fee/document/visa/lifecycle fields.
- Task assignment produces the user's task and notification; another user cannot complete it or mark its alert read. Completing the task removes its corresponding attention action and leaves Lead ownership unchanged.
- Authentication tests use real password/OTP endpoints, reject wrong credentials/OTP, enforce deactivated accounts and expired JWTs, and use current persisted roles rather than trusting a role claim. Existing suites cover student-session isolation, assessment invitation invalidation and Counselor-only results.
- Existing FIFO race/lease/fencing/live-call tests, assessment scoring/submission/deadline tests, RNR caps, search/filter/pagination tests and source-failure retry tests remain in the complete run.
- No authentication code, claim algorithm, assessment scoring/deadlines, stage gates, or telephony transport was relaxed to satisfy tests. No schema fields, dependencies or new endpoints were introduced. The additive payments `leadId` query parameter is the only new public request option.

## Files changed during this audit

Earlier working-tree changes were retained; this list describes this audit's edits only.

| File | Reason |
| --- | --- |
| `server/src/services/counselorAccess.service.js` | Enforce the existing Agent ownership contract on linked requests |
| `server/src/middleware/counselorStudent.js` | Apply that Agent guard to Lead-scoped routes |
| `server/src/controllers/document.controller.js` | Authorize document reads/writes/bulk operations for all relevant roles |
| `server/src/utils/dateTime.js` | Correct host-independent business clock, date, week/month and DST bounds |
| `server/src/services/interaction.service.js` | Construct validated callbacks using the configured business clock |
| `server/src/services/workqueue.service.js` | Share business-calendar bucket boundaries |
| `server/src/services/shortlist.service.js` | Populate the referenced university country correctly |
| `server/src/services/application.service.js` | Populate country in canonical/mirror reads and correct Withdrawn mirror state |
| `server/src/services/document.service.js` | Normalize the under-review queue filter |
| `server/src/services/counselorAttention.service.js` | Treat real shortlist work as activity |
| `server/src/controllers/payment.controller.js` | Add validated, authorized exact-student filtering |
| `client/src/components/CounselorWorkspace.jsx` | Canonical document fields, honest save/load states, acknowledged-ID retry, payment scoping/pagination/errors and visa failure state |
| `client/src/pages/SignIn.jsx` | Remove the unsupported email-delivery claim |
| `server/test/full-system.test.js` | 15 isolated cross-module API/record/authorization/negative scenarios |
| `server/test/date-time.test.js` | Two subprocess tests forcing different host timezones, with DST coverage |
| `server/tests/browser-origination.call.test.js` | Update its legacy fake ID/query fixture to exercise the added real ownership guard; keep telephony stubs |
| `client/tests/counselor-data-flow.spec.js` | Six browser -> real Express -> isolated MongoDB scenarios |
| `server/package.json` | Add `test:audit` to run all Node tests and the existing call-controller assertion script |
| `docs/full-system-audit.md` | Inventory, plan, reproductions, changes, evidence and limitations |

## Executed verification

| Run | Actual result |
| --- | --- |
| Baseline `server`: `node --test test/*.test.js` | 87 passed, 0 failed |
| Baseline `client`: `npm.cmd run test:assessment -- --workers=2` | 67 passed, 0 failed in Chromium |
| Final `server`, with host `TZ=UTC`: `npm.cmd run test:audit` | 104 Node tests passed, 0 failed; browser-origination controller assertions passed; zero AMI originate/hangup calls |
| Final `client`: `npm.cmd run test:assessment -- --workers=2` | 73 passed, 0 failed in Chromium (2.4 minutes); includes all six new real-backend counselor scenarios |
| Final `client`: `npm.cmd run build` | Passed, 3,938 modules; existing main-bundle warning remains (~2.294 MB before gzip) |
| Edited tracked files: `git diff --check` | Passed; only Windows LF/CRLF conversion warnings |
| Lint | No lint script is configured in either package; not claimed as run |

The meaningful initial red tests identified cross-student access, business-clock drift, wrong canonical document fields, country loss, under-review mismatch, false inactivity, withdrawal counting and payment scoping. The visa negative-browser test also failed before its correction. Final results, rather than those intermediate failures, determine the status above.

Test-harness issues were kept separate from product defects: a hard reload already retained the Documents destination, so its test should inspect the restored field instead of clicking a button named as inactive; a single failed StrictMode fetch could immediately recover on the second fetch, so the source-failure fixture now stays unavailable until Retry; Supertest query ObjectIds were serialized as structured objects and were corrected to actual string HTTP parameters. The visa denial fixture originally assumed `not-started`, but the model stores a legitimate null default; the assertion now compares the unchanged before/after value. The legacy standalone call fixture used a non-ObjectId fake ID and needed a proper thenable query stub after ownership validation was added. No production validation was bypassed for these fixtures.

One Playwright run left its Vite process on port 5166. The exact workspace Vite command/PID was inspected and stopped before rerunning; no unrelated process was terminated. Build/browser runs needed sandbox escalation. Test data was confined to disposable MongoDB instances throughout.

## Coverage / scenario status

| Scenario | Status and evidence level |
| --- | --- |
| Password/OTP sign-in, inactive account, expired token, current role | Passed real API; real counselor browser OTP login; no email delivery assertion |
| Shared FIFO claim races, release/expiry, fencing, live-call protection, ownership | Passed real isolated API/database regressions; existing browser claim/resume/navigation tests use API mocks |
| Student search/history/filters/pagination | Passed real API tests and mocked browser filtering; new real student detail/reload checks |
| Call controller, RNR/disposition, callback create/reschedule/complete | Passed API/controller/browser-stub tests; live SIP/PBX audio is not verified |
| Tasks/notifications and ownership | Passed real API/database propagation and negative tests; browser task completion refresh test uses mocked APIs |
| Invitation, autosave/resume, draft conflicts, review flags, submission, scoring, deadlines/results privacy | Passed existing real API and real Express/MongoDB assessment browser tests plus broader mocked form tests |
| University -> shortlist -> application -> offer -> permitted visa filing | Passed one integrated real API/database/timeline/dashboard scenario; a complete positive browser journey across those forms was not executed |
| Document edit -> database -> verification -> reload -> attention resolution | Passed real browser/API/database; load-error and parent-stage-error recovery tested |
| Document physical-file upload/storage | Not available in inspected document routes/schema; they manage checklist metadata/status. No upload capability was invented or claimed |
| Import failure | Passed actual unsupported-extension rejection without University writes; real file-storage/provider failure is not applicable to that metadata workflow |
| Payment creation/status/collected totals and stage isolation | Passed real API/database; browser verifies exact-student pages beyond 50 and reload. Browser payment-entry/settlement is not claimed |
| Visa missing-offer denial | Real browser/API/database regression; positive filing is API-tested, full visa completion is not browser-tested |
| Needs Attention states/counts/navigation, sidebar/keyboard/mobile/agent redirects | Passed existing browser tests; most use mocked APIs, with real document -> attention propagation added here |
| Live Gemini, PBX/SIP media, SMTP, WhatsApp/provider delivery | Not tested; external calls were stubbed/disabled or no delivery capability exists |

## Remaining risks / next steps

1. **Operational sign-off remains separate.** No live-service credentials, calls, payment gateway transactions, deployed environment, or production data were used. Validate actual PBX registration/media and configured third-party providers in an approved staging environment before calling those integrations end-to-end verified.
2. **Legacy data was not repaired.** Old callback timestamps may have been generated under different host timezones; no safe automatic conversion can infer the author's intended clock. Existing incomplete country mirrors update on normal application synchronization, not through a migration here. Review affected historical records with read-only reports before any approved repair.
3. **Multi-record writes are not fully transactional.** Application/mirror/event writes and non-blocking workflow task/notification creation are separate operations; task triggers swallow failures. Healthy propagation is tested, but process crashes/database failures between those writes need outbox/reconciliation or transaction design. Do not claim exactly-once delivery.
4. **Lost acknowledgements for generic creates remain a risk.** Acknowledged document IDs are reused after partial save, and existing assessment assignment/submission has specific retry protection. Generic document/payment POSTs do not have equivalent request idempotency keys; unknown outcomes can still need reconciliation before retry. No arbitrary duplicate-merging rule was invented.
5. **Performance/load testing remains open.** Shared access/dashboard/resource reads and getWorkQueue's full interaction history still contain unbounded scoped loads. Needs Attention explicitly caps evaluation at 500 students/1,000 tasks. No production-scale explain plans, load benchmark or new broad query redesign was performed in this audit.
6. **Additional browser coverage remains useful.** Positive university/shortlist/application/visa and payment-entry workflows were traced through real APIs, but not every form was driven in a browser. Cross-page cache invalidation across every filtered dashboard view is not exhaustively verified; existing views use polling/TTL in places.
7. **Existing auth delivery/security policy is retained.** Staff OTP uses the configured shared-code mechanism; this audit does not redesign it or attest to per-user/time-limited email OTP delivery. A separate security review should address that policy, public intake surfaces, custom roles, dependency vulnerabilities and broader penetration testing.
8. **Usability/packaging:** the preexisting main bundle remains large. No cosmetic dashboard redesign or code-splitting refactor was performed. Document file upload is an absent capability, not a passing workflow.
9. **History completeness is not universal.** Inspection found current document/payment records and their timestamps/verification metadata, but those mutation paths do not emit corresponding Activity events. Their absence from a unified Activity timeline was not treated as a failed existing event contract or patched with invented event types. If a complete document/financial change history is required, define and persist that audit contract separately.

This audit establishes the stated automated coverage and fixes the reproduced defects. It does not establish that every module, external integration, historical record, failure mode or deployment is fully verified.
