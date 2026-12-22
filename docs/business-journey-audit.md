# TASA Agent → Counselor → Supervisor business journey audit

Date: 27 October 2026 (Asia/Kolkata). This audit extends, rather than replaces, `full-system-audit.md`, `phase2-workflow-audit.md` and `counselor-needs-attention.md`. Earlier working-tree changes were retained.

**P0 follow-up:** The disposition race is fixed. Current results are 148 backend tests and 88 Chromium cases passing, plus a successful production build. The P0 section below records the retry contract, changed files, failure-recovery evidence and operational limits; original audit results are retained as history.

## Isolation and identity

The user explicitly approved creating an isolated Agent fixture with the exact email `rohith.reddy@grsssl.net`. This is a newly created synthetic test identity, **not verification of that person's production account**. Before creating leads, the fixture checks the persisted account is active, its role is Agent, the role is active, the connected host is loopback, and the database name starts with `test_e2e_`.

Each run owns a new MongoMemoryServer 7.0.14 database and a loopback Express listener. It imports `server/src/app.js`, never the configured server startup or production seed. It creates separate Agent, second Agent, Counselor, second Counselor and Supervisor identities; it does not elevate an existing account. Staff sessions come from the real OTP endpoints, and browser sign-in uses the real UI. The existing shared-code sign-in behavior is retained; no email delivery is claimed.

Provider credentials/configuration are disabled in the fixture before importing the application. The browser phone module is replaced at the SIP/media boundary. Call start/status/end, records, interactions, authentication and CRM APIs remain real. Browser requests to non-loopback hosts are blocked. The AI gateway uses an in-process provider response stub and verifies its input against persisted answers/scores, without contact fields. No live Gemini, SIP/PBX, provisioning, messaging, gateway payment or visa-provider call is part of this run.

Lead creation uses the supported Supervisor workflow: the primary Interested lead is created in the browser's existing Add Lead dialog; the other scenarios use the existing authenticated lead-creation API. The creation dialog has no country control, so the primary lead's required country preference is prepared through the supported Supervisor profile API. No production schema field is added to mark test data. Names/notes carry a unique `TEST-E2E-…` prefix; generated `GR-…` references are preserved.

The Playwright attachment `business-journey-manifest.json` records the database name, fixture account IDs, generated lead IDs/references, initial and later states, ownership/lease identities, stage fields, mirror statuses and linked-record counts. It omits session/invitation tokens, credentials, student answers, protected scores and free-text contact data. Cleanup closes only this run's listener and its owned memory-server database/process. No general deletion against an existing database is used.

## Source trace and scenario design

| Workflow | Existing implementation / contract exercised |
| --- | --- |
| Supervisor intake | `LeadManagement.jsx` → `api/leads.js` → `lead.routes.js` / `lead.controller.js`; generated Counter reference and optional Agent assignment |
| Agent caller | `AgentDashboard.jsx`, `Layout.jsx`, `AgentContext.jsx`, `AgentWorkspace.jsx`, `DispositionForm.jsx`; Fetch Next → `/activity/fetch-call` → the existing caller desk |
| Fetch / dispositions | `activity.service.js` owns atomic fresh reservation; `interaction.service.js` validates ownership, profile/callback rules, stores Interaction and updates Lead/history/lifecycle/Activity |
| Telephony records | `call.controller.js`, `call.service.js`, `Call.js`; real start/connected/end/back-link, fake SIP media only |
| Counselor intake | `counselorQueue.service.js`, `counselorAccess.service.js`, `counselorFetchRules.js`; qualification, FIFO claim, lease, renewal, release and stale-claim fencing |
| Student workspace | `CounselorMyStudents.jsx` / `StudentDetailView.jsx`, `CounselorWorkspaceShell.jsx`, `CounselorActionPanel.jsx`; workspace remark/completion and the existing journey forms |
| Assessment | `CounselorAssessments.jsx`, `StudentAssessmentPage.jsx`, `assessment.service.js`, shared deterministic questions/scoring and `AssessmentAssignment`; private invitation, server-validated fixture draft, browser editing/pause/review/submission, private Counselor report |
| University/application | Existing finder/shortlist/application components and services; Country/University master, confirmed Shortlist, Application, Lead mirror, Activity and Task |
| Registration/visa | `counselorStages.service.js` and existing forms/API; counseling prerequisite, independent agreement/fee fields, registration completion without enrollment, offer prerequisite for visa |
| Documents/payments | Existing canonical services/controllers and journal; checklist metadata/verification, required-document summary, synthetic payment ledger, exact-student pages and safe audit events |
| Supervisor | `SupervisorWorkspace.jsx` reuses the Agent workspace in Supervisor mode; `Reports.jsx`, `supervisor.controller.js`, role-scoped explorer and existing Lead APIs. No Supervisor assessment-report permission is added. |

The controlled cases are Interested, Not Interested, Callback, RNR, Incomplete, Duplicate, Blocker and untouched Control. A further fresh FetchRace record isolates the two-agent race. The manifest captures each initial state before business mutations. The configured fixture's enabled dispositions are enumerated through `/dispositions`: Interested, Not Interested, Callback, RNR, Drop Lead and Switched Off / Not Reachable. This enumerates **the isolated fixture's configuration**, not the production database's configurable master list.

| Initial case | Intended outcome |
| --- | --- |
| Interested: new, assigned to the exact-email Agent fixture | Qualification → FIFO Counselor claim → submitted assessment → registration → offer → permitted visa filing; original Agent ownership retained |
| NotInterested: new, assigned to the other Agent | Completed raw status / terminal `NOT_INTERESTED`; no manufactured Counselor conversion |
| Callback: new, assigned to the other Agent | Persisted future Kolkata appointment and callback queue entry |
| RNR: new, assigned to the other Agent | Assigned retry state, one daily RNR attempt; no invented appointment |
| Incomplete: new, required profile fields absent | Rejected Interested/malformed callback requests without record mutation |
| Duplicate: new, assigned to the other Agent | One logical outcome from simultaneous submissions; **observed failure: two** |
| Blocker: new, assigned to the other Agent | Qualify and explicitly hand off; reject premature progression, reject an expired invitation, verify keyed application retries and closed application outcomes |
| Control: new, assigned to the other Agent | Equivalent persisted Lead before/after and no linked business records |
| FetchRace: fresh and unassigned | One Agent reservation; one Counselor claim; stale claim actions denied; ownership retained after release |

The primary lead is followed through Agent fetch/call/Interested, Counselor FIFO claim, assessment assignment and submission, counseling remark/completion, registration, document verification, payment creation/status/pagination, university search/shortlist/confirmation, canonical application creation/submission/review/offer, permitted visa filing, reopening and Supervisor visibility. Related IDs, actors, mirrors, events/tasks, API counts and the unchanged Control lead are checked. Registration precedes the application where the actual prerequisites require it; no universal stage order is invented.

The assessment starts with actual invitation redemption in a separate browser context. A complete answer fixture is submitted to the real draft-validation endpoint, then the browser changes an answer, flags it, navigates, pauses/resumes, reviews and submits. This does not claim that a person typed every answer in all 34 questions. AI provider behavior is mocked; saved scores and contact exclusion are asserted. Student, Agent and Supervisor report denials remain enforced, including access by another Counselor.

The other Agent drives Not Interested, Callback and RNR through the real caller UI. The UI's existing required Not Interested reason/remark and scheduled date inputs are respected. Separate real API checks cover missing/unknown disposition, incomplete Interested profile, invalid/past callbacks, missing Drop reason and cross-owner access. RNR retry markers are not treated as appointments. Callback instants use the UI's existing 09:00 Asia/Kolkata default. Future fixture dates are deliberate synthetic inputs, not a statement about an operational appointment.

Additional API cases verify a single two-agent reservation, competing Counselor claims, lease renewal, stale-release rejection, expiration/reclaim, denied writes after losing ownership and unchanged records after rejected registration/visa progression. Another qualified lead verifies an expired invitation cannot expose a form or mutate answers, concurrent keyed application creation/replay/payload conflict, repeated keyed submission, rejection, subsequent reapplication and withdrawal. A university rejection does not terminate the whole student's forward-only lifecycle.

## Reproduced findings and targeted changes

| Finding | Evidence and correction |
| --- | --- |
| Supervisor live-call indicator was false | The browser established a real connected Call while `/supervisor/users` returned `isOnCall: false`. It read `User.isOnCall`, which the browser call lifecycle never maintains. The read now derives busy state from authoritative live Call statuses in one batched aggregation using the existing Agent/status index. No call/session state is rewritten. Focused tests cover all four live statuses, ended calls, a stale true User flag and permission denial. |
| Registration reopened with incorrect defaults | A real registration save persisted `completed`/agreement/fee values, but reopening displayed `not-started`. `JourneyRegistration` read flat fields although the API returns `registration.status`, `registration.agreementStatus`, etc. The form now consumes the existing nested response and notifies the existing student-detail update handler after a confirmed save, preserving populated identity data. |
| New verified documents lacked verification evidence | Creating a checklist record directly as `verified` stored that status without `verifiedAt`/`verifiedBy`; the update path already stamped them. Creation now uses the authenticated actor/server timestamp. A real API regression verifies forged stamp fields are ignored, retries preserve the original stamp/ID, and the safe audit event contains the actual actor. Historical verification stamps are not erased or rewritten. |
| **Historical P0: concurrent disposition duplication** | At the original audit, two simultaneous real `/interactions` requests both returned 201 and created two Interactions and two `DISPOSITION_SAVED` events. The four-second read-before-write check was not atomic. The strict regression remains unchanged and enabled. The P0 follow-up below records its correction and new verification separately from the original results. |

## Evidence levels and limitations

| Area | Evidence level |
| --- | --- |
| Main shared-record business journey | Browser → actual Express → disposable MongoDB; validated answer fixture and payment pagination setup use real APIs |
| Non-conversion caller outcomes | Browser → actual Express → disposable MongoDB, plus negative API assertions |
| Agent/Counselor concurrency, claim expiry/fencing, app keyed retries, rejection/withdrawal | Real isolated API/database; lease expiration is a controlled clock-boundary fixture |
| Supervisor student identity/history and activity report reopening | Actual UI/backend, with operational counts/ownership additionally checked through real APIs |
| Supervisor live-call indicator | Real Call lifecycle/API and focused API tests; no live PBX media |
| AI briefing | Real persisted assessment and application service, mocked external provider response; no live Gemini verification |
| Document/payment partial saves, lost acknowledgements, journal recovery | Existing focused real API/database and browser suites rerun; these are separate isolated records, not every fault injected into the primary journey |
| Physical document file transfer | Unsupported in the inspected checklist routes; no upload/storage success claimed |
| Payments/visa | Test ledger/stage fields only; no financial transaction, external filing, approval or completion |

The Supervisor reports count disposition Interactions as calls/attempts; the test does not rename them unique telephone sessions or converted students. The primary Interested outcome has P1, while non-conversion cases do not. Dedicated Supervisor assessment operational tracking and a complete Counselor performance dashboard are not established by the inspected Supervisor endpoints. Counselor-only report restrictions are preserved; absent tracking is reported as a gap, not implemented as a new module.

The visa form exposes the overall visa status separately from its process-stage/details fields. The browser verifies overall `filed` survives reopening; it does not assert that an independent process stage, country, visa type, appointment or decision was supplied. The final screenshot was inspected. No synchronization rule between those separate fields was invented.

This run does not establish production-account configuration, production disposition masters, live provider behavior, historical-data repair, full production-scale performance, every custom role, or every possible failure window. The original run failed the disposition concurrency check; the P0 follow-up below supersedes that blocker, subject to its stated verification and operational limits.

## Verification results

| Executed command / check | Actual result |
| --- | --- |
| `server`: `node --test test/full-system.test.js test/supervisor-call-visibility.test.js` | 33 passed, 0 failed |
| `server`: `npm.cmd run test:audit` | **128 passed, 0 failed** in the Node suite (68.85 seconds); standalone browser-origination controller assertions also passed, with zero AMI originate/hangup calls |
| `client`: `npm.cmd run test:assessment -- tests/business-journey.spec.js --grep "same student:" --workers=1` | The complete positive cross-role browser journey passed (2.6 minutes for the focused run) |
| `client`: `npm.cmd run test:assessment -- --workers=2` | **85 passed, 1 failed**, 86 total, 4.9 minutes in Chromium. All 81 preexisting scenarios passed; the five new cases produced four passes and the real concurrent-disposition failure. No scenario was skipped or marked expected-failure. |
| `client`: `npm.cmd run build` | **Passed**, 3,938 modules, 14.84 seconds. Existing bundle warning remains: main JavaScript 2,305.09 kB / 642.32 kB gzip. |
| Scoped tracked-file `git diff --check` and untracked edit whitespace scan | Passed; Git reported only a Windows LF/CRLF conversion warning |
| Lint | No lint script configured; not claimed as executed |

Of the 86 Playwright cases, 18 drive a browser with real Express/MongoDB (including controlled failure injection/provider isolation where specified), two new cases exercise real APIs/database within Playwright without browser navigation, and 66 use mocked CRM API responses. The failing case is one of those two real API cases. Successful Node/browser runs do not override that failed concurrency result.

The checked-in [manifest](business-journey-manifest.json) is from the final complete browser run, `TEST-E2E-13c961b2`. It includes all nine scenario records and every recorded checkpoint from the same disposable database. The primary Interested lead is `6ae03f4bfd81ad258e101fde` / `GR-000008`; its Agent → Counselor → Supervisor checkpoints all use that ID. The [concurrency evidence](business-journey-concurrency.json), extracted from the actual failed assertion, records the same run's Duplicate lead, both 201 responses, two Interactions and two disposition events. Both files contain synthetic evidence only. Every test checks the Control remains unchanged in its relevant path, and cleanup completed through the fixture's `afterAll`.

The first browser/build attempts hit sandbox directory-read restrictions and were rerun with approved escalation. Intermediate fixture fixes are not product findings: the first memory-server URI omitted its explicit database name; the test HTTP proxy initially intercepted source modules whose path contained `/api/`; reopening a locally selected My Students record requires selecting its row again; unsupported application-create fields are ignored rather than part of the accepted payload; withdrawal uses the existing dedicated action; newly added documents are optional until Required is selected; payment creation accepts `leadId`, not `lead`.

Windows also produced one initial worker crash. No production process or record was modified to resolve it.

## Files edited in this audit

| File | This audit's change |
| --- | --- |
| `server/src/controllers/supervisor.controller.js` | Derive live-call presence from Call records |
| `server/src/services/document.service.js` | Stamp verified document creation with the authenticated actor/server clock |
| `client/src/components/CounselorWorkspace.jsx` | Read the canonical nested registration response and publish confirmed registration updates |
| `client/src/components/counselor/StudentDetailView.jsx` | Reuse its existing update handler after registration saves |
| `server/test/supervisor-call-visibility.test.js` | Two focused live/ended/stale-flag and authorization regressions |
| `server/test/full-system.test.js` | One verified-create/stamp/replay/audit regression; earlier tests preserved |
| `client/tests/business-journey.spec.js` | Five same-record browser/API audit scenarios, including the enabled failing concurrency regression |
| `docs/business-journey-audit.md` | Trace, findings, evidence levels, actual results and limitations |
| `docs/business-journey-manifest.json` | Sanitized final-run record/checkpoint/cleanup manifest |
| `docs/business-journey-concurrency.json` | Sanitized observed failure evidence |

The original audit recommended extending durable receipts and database fencing to dispositions. That work is recorded below; the earlier failure evidence and original test results above are retained as history.

## P0 disposition concurrency follow-up (27 October 2026)

### Request path and root cause

`DispositionPanel` / `DispositionForm` delegates to `AgentContext.submitCall`, which closes any still-live server call before POST `/api/interactions`. Counselor remark forms use the same API. `protect` supplies the current persisted actor and role; the controller calls `interaction.service`. The service checks Agent assignedTo/fetchedBy ownership, Counselor claim ownership/expiry, referenced Call identity, profile prerequisites, pending-drop rules, callback clock validity and the shared RNR/Not Reachable daily limits.

The old four-second Interaction lookup and subsequent `Interaction.create` were separate operations. Both requests could observe no duplicate before either inserted. Separate Lead history/status/qualification updates, Call backlinks, lifecycle events and `DISPOSITION_SAVED` writes then repeated. The disabled UI button and that preliminary lookup provided no database serialization. The existing Call partial unique index prevents multiple live calls per agent; it does not serialize disposition writes. Existing WorkflowOperation receipts covered Application/Document/Payment but not Interaction.

### Concurrency and recovery strategy

- Extend the existing WorkflowOperation journal, its unique `(actor, scope, key)` index, 30-second worker leases, bounded reconciliation worker and topology-aware transactions. Dispositions use scope `interaction:create`, one frozen Interaction ID and a hash of accepted request fields. A permanent private `Lead.dispositionOperation` marker, original Lead version/state and ownership/claim identity form the atomic compare-and-set. A timed lease alone cannot authorize a stale writer. The preceding accepted disposition must finish propagation before another is prepared. That check uses the actual Lead snapshot supplying the CAS fence; an injected preparation/acceptance overlap verified that a pending command cannot be replaced before its Interaction exists.
- On a replica set/mongos, Lead acceptance, Interaction insertion and receipt commit acknowledgement share a transaction. On standalone MongoDB, the journal first durably stores a private validated command; atomic Lead acceptance is the commit boundary and proof for reconstructing the fixed Interaction ID. An interruption between those writes returns **202 accepted/pending**, possibly with `interaction: null`, rather than claiming the Interaction/event projections are complete. A failed Lead acceptance returns an error, not success. Reconciliation never executes an abandoned command without proof of prior acceptance.
- Call links accept only the fixed Interaction ID. `DISPOSITION_SAVED` uses the receipt ID; mentions and drop-review notifications use deterministic operation/recipient IDs with insert-only writes, preserving read/decision state. The existing durable lifecycle event mechanism is reused. A further injected expired-lease overlap reproduced a stale Not Interested delivery overwriting a newer Interested stage; the lifecycle read and conditional write now also check the accepted disposition marker and an applied-operation stamp. That stamp also prevents a stale worker from reapplying the same disposition after a later manual stage change, including when its original lifecycle decision was a no-op. Other lifecycle callers retain their existing behavior.
- Authentication and ownership are checked before every replay and again before acceptance. The conditional write fences owner, fetched reservation, Lead state, Counselor claim identity and unexpired claim time. Call validation, RNR/Not Reachable caps, callback instants, status mappings, profile gating, qualification and reporting definitions remain in use. Distinct actual Call IDs are separate attempts even seconds apart. No similarity-based unique index or historical duplicate merging was introduced.

### Retry contract, retention and compatibility

New UI submissions carry `Idempotency-Key`; the existing form/provider retains its key and original payload (including duration) until confirmed completion. One transport/5xx retry uses the same key. An unresolved manual retry also reuses it; editing the form/lead/call starts a new intent. A successful response clears the intent. A 202 keeps the form and displays the accepted/pending message. Keys are 8?128 permitted characters, actor-scoped and operation-scoped. Reuse with different accepted fields, including another lead, returns 409. Concurrent receipt ownership can also return 409/in-progress; retry the unchanged key after the in-flight request finishes. A changed Lead fence returns 409 and requires reloading before a new intent. Lost ownership still returns 403, even for a previously committed key. An owning Counselor with a live claim can replay a committed outcome that itself closed the student (Not Interested/Drop); preparing a new action still enforces the closed-student gate, and an expired claim cannot replay it.

Headerless requests with a real Call ID use `call:<id>` as a natural key; an already-dispositioned call cannot accept another outcome through a different key. Headerless manual requests without a Call ID retain the old four-second rejection rule, now protected by the Lead CAS. Such legacy payloads cannot identify an arbitrarily delayed retry unambiguously; the seven-day retry contract requires a retained explicit key. Completed receipts expire seven days after completion; pending/prepared receipts do not expire automatically. Private recovery commands are removed atomically on completion and never returned in normal queries or Activity metadata. Unaccepted abandoned commands are not run by the worker and require operational review; their unresolved private data is intentionally not silently deleted while an old writer might still be active. No credentials/invitation tokens are stored in these commands.

### Database assertions and evidence levels

Focused real Express/disposable MongoDB tests assert: one Interaction, one Lead history row, one disposition event, one applicable lifecycle event and one Call backlink after eight parallel retries; same ID after a lost HTTP response; 409 for changed payloads and conflicting outcomes; two legitimate separate calls with two outcomes; exactly three daily RNRs after competing attempts; one Kolkata callback instant; zero mutations on denied ownership/expired claims or failed primary acceptance. Injected event and notification failures return pending, then recover to the exact event/notification counts without resetting read state. Tests kill a standalone writer after Lead acceptance and verify restart recovery, simulate lost Interaction and receipt-completion acknowledgements plus a journal outage, and verify replica-set rollback of both Lead and Interaction. A lost completion acknowledgement must not resurrect a completed receipt after its private recovery command has been removed. A stale delivery cannot rewind a later disposition, and preparation spanning another acceptance cannot replace its pending recovery head.

The original Playwright concurrency regression was not weakened, skipped or marked expected-failure. Before the fix its two requests returned `[201, 201]`, with **2 Interactions and 2 disposition events**. After the fix it passes with **1 Interaction and 1 disposition event**, one 201 and one rejected request. The sanitized [after-fix evidence](business-journey-concurrency-fixed.json) from the full 88-case run records `[201, 409]`, one Interaction and one event; the [original failure evidence](business-journey-concurrency.json) is preserved. A new actual-browser/Express/MongoDB case discards two already-committed HTTP responses, keeps the form open, manually retries with the same key/payload, and confirms one persisted outcome/event. SIP/media and AI remain isolated; live external provider behavior is unverified.

### P0 files changed

| Files | Change |
| --- | --- |
| `server/src/models/WorkflowOperation.js`, `Lead.js`, `Interaction.js` | Private recovery command, accepted/applied-command CAS markers, Interaction commit proof |
| `server/src/services/workflowOperation.service.js` | Interaction receipt commit/recovery/delivery; clear private commands on completion; fence completion against lost acknowledgements/stale leases; replay indicator |
| `server/src/services/interaction.service.js` | Validated frozen command, atomic acceptance, ownership fencing, stable Interaction/event/Call/notification delivery |
| `server/src/services/lifecycle.service.js` | Optional disposition marker guards stale delivery at the actual lifecycle write |
| `server/src/services/notification.service.js` | Optional deterministic insert-only delivery and frozen drop recipients |
| `server/src/controllers/interaction.controller.js` | Validate request key, distinguish 201 complete / 202 pending, suppress replay request-event logging |
| `client/src/api/leads.js`, `client/src/context/AgentContext.jsx` | Retain disposition intent/key/payload across transport and manual retries |
| `client/src/components/CounselorWorkspace.jsx`, `CounselorPanel.jsx`, `counselor/CounselorActionPanel.jsx`, `counselor/StudentDetailView.jsx` | Retain each existing remark form's retry identity |
| `server/test/disposition-concurrency.test.js`, `server/test/workflow-recovery.test.js` | Standalone/replica-set API, failure, authorization, notification, lease and process-interruption regressions |
| `client/tests/business-journey.spec.js` | Keep original concurrency regression; add real browser lost-response retry and wait for the existing Added UI acknowledgement before moving from university search to shortlist |
| `client/tests/agent-workspace.spec.js` | Mocked pending-propagation UI regression: retain form and key until completion |
| `docs/business-journey-audit.md`, `docs/business-journey-concurrency-fixed.json` | Root cause, contract, before/after evidence, verification and risks |

### P0 verification

| Executed command / check | Actual result |
| --- | --- |
| Before fix: `client`: `npm.cmd run test:assessment -- tests/business-journey.spec.js --grep "concurrent dispositions" --workers=1` | 1 failed; two 201 responses, 2 Interactions, 2 disposition events |
| `server`: `node --test test/disposition-concurrency.test.js test/workflow-recovery.test.js` | 21 passed, 0 failed; real standalone and single-member replica-set MongoDB |
| `client`: `npm.cmd run test:assessment -- tests/business-journey.spec.js tests/agent-workspace.spec.js --workers=1` | 13 passed, 0 failed (3.9 minutes); six cross-role cases and seven caller UI cases |
| `server`: `node --test --test-concurrency=2 test/*.test.js` | **148 passed, 0 failed**, 0 skipped (41.37 seconds) |
| `server`: `node tests/browser-origination.call.test.js` | All controller assertions passed; zero AMI originate/hangup calls |
| `client`: `npm.cmd run test:assessment -- --workers=1 --reporter=line,json` (JSON output via `PLAYWRIGHT_JSON_OUTPUT_NAME=test-results/p0-results.json`) | **88 passed**, 0 skipped, 0 flaky, 0 unexpected, no global errors (6.2 minutes); see wrapper note below |
| `client`: `npm.cmd run build` | **Passed**, 3,938 modules, 13.85 seconds; existing main-bundle warning (2,305.53 kB / 642.43 kB gzip) |
| Scoped tracked-file `git diff --check`, new/edited untracked-file whitespace scan and changed backend syntax checks | Passed; Windows LF/CRLF notices only in scoped diff |

Of the final 88 Playwright cases, 19 drive actual browsers with real Express/disposable MongoDB, two use real APIs/database without browser navigation, and 67 use mocked CRM APIs. SIP/media and external AI/messaging stay isolated. The complete browser JSON report confirms 88 expected results and an empty global-errors array. PowerShell reported wrapper exit 1 because redirecting the harmless NO_COLOR/FORCE_COLOR stderr warning creates a NativeCommandError; the log itself ends with 88 passed. A separate warning-only Node probe reproduced wrapper exit 1, while explicitly returning the native exit code returned 0. No browser test failure was suppressed or retried in that final run.

Intermediate test-harness failures were kept separate from product regressions: an unconstrained Node run reported a file-worker failure in `counselor-filters.test.js`; the two-worker retry passed every backend test. One two-worker Playwright run exited with Windows worker code 3221226505. Browser tests now run with one worker. The new lost-response browser case initially exhausted its overall 30-second budget while the full backend suite was running concurrently; it passed independently with its explicit 90-second journey budget. A shortlist test switched tabs as soon as the database row existed, before the existing Add action's refetch/visible acknowledgement completed; it now asserts Added before switching, rather than using a sleep or changing shortlist behavior. No concurrency assertion was relaxed. An unscoped whitespace check also found an existing trailing space in `client/src/telephony/browserPhone.js:9`; that unrelated working-tree edit was preserved, and the scoped checks cover the P0 files only.

### Remaining operational and migration limits

No historical Interaction/event duplicates were deleted or merged. Existing WorkflowOperation unique/TTL indexes must be present before accepting traffic; no new call-uniqueness index requiring a legacy-data cleanup was added. Deploy all disposition writers with this backend version before claiming concurrency protection; a mixed deployment with old unfenced writers is not safe. New private fields are additive and existing Leads with no marker are supported.

Standalone writes are eventually consistent, not a cross-document transaction. Recovery depends on the existing worker and retained receipts; unresolved/permanently failing operations require monitoring and review. Replica-set primary writes are transactional, but downstream delivery is separately retryable. Fixed database sink IDs and tested fencing prevent duplicate logical records in these paths; this is not a claim of exactly-once external event delivery. Best-effort SystemLog request telemetry and optional referral synchronization retain their previous delivery guarantees; unrelated lifecycle writers are not globally serialized by this disposition fence. Live PBX/SIP audio, Gemini, messaging and production deployment/topology were not tested. Existing bundle-size limitations remain separate.

## Counselor LEAD_CONFLICT follow-up (27 October 2026)

An isolated real Express regression reproduced the reported 409 exactly: a live Counselor claim on a legacy Lead with missing `dropStatus`, `lifecycleStage`, and `counselingStatus` could not save RNR. Mongoose hydration supplied `active`, `NEW_LEAD`, and `not-started`, while the persisted fields were absent. The atomic acceptance filter compared those in-memory defaults with MongoDB and rejected an unchanged record. Structured diagnostics identified precisely these three mismatches. This reproduces a cause of the reported error; no production record or account was inspected or rewritten.

`interaction.service.js` now retains the raw, lean Lead snapshot for the acceptance guard and hydrates that same snapshot for existing business validation. Recovery of a preceding command refreshes both representations together. Missing fields therefore use MongoDB's existing null/missing matching semantics rather than hydrated defaults. No extra read, historical backfill, schema/index change, or relaxation of ownership and accepted-operation fencing was introduced. Existing claim-heartbeat, unrelated-edit, active-call protection and stale-receipt recovery changes in the working tree were preserved.

Changed files for this correction: `server/src/services/interaction.service.js`, `server/test/disposition-concurrency.test.js`, `client/tests/business-journey.spec.js`, `client/tests/counselor-workspace-refresh.spec.js`, and this report. The two added API regressions verify one Interaction/history/event after save and replay on a legacy Lead, and a genuine concurrent change from missing counseling status to `in-progress` still returning 409 with zero effects, followed by a safe freshly prepared retry. The new Chromium test saves through the actual Counselor form, reloads the remark, and checks exactly one persisted Interaction and disposition event. Unrelated missing fields remain unmodified.

| Executed check | Actual result |
| --- | --- |
| Before correction: `node --test --test-name-pattern="legacy leads missing" test/disposition-concurrency.test.js` | 1 failed; 409 `LEAD_CONFLICT`, three hydrated-default mismatches |
| Same focused regression after correction | 1 passed |
| `server`: `node --test --test-concurrency=2 test/disposition-concurrency.test.js test/workflow-recovery.test.js` | 31 passed, 0 failed, including standalone and replica-set recovery |
| `server`: `node --test --test-concurrency=2 test/*.test.js` | 167 passed, 0 failed, 0 skipped (81.81 seconds) |
| `server`: `node tests/browser-origination.call.test.js` | All assertions passed; zero AMI originate/hangup calls |
| `client`: `npm.cmd run test:assessment -- tests/business-journey.spec.js --grep "Counselor.*(claim heartbeat\|legacy student)" --workers=1` | 2 passed, 0 failed (53.9 seconds), actual browser/Express/disposable MongoDB |
| `client`: `npm.cmd run test:assessment -- tests/counselor-workspace-refresh.spec.js --workers=1` | 9 passed, 0 failed (53.0 seconds) after fixture isolation |
| `client`: complete Playwright suite, `--workers=1 --reporter=line,json` | 100 passed, 2 failed, 0 skipped, no global errors (7.1 minutes). Both failures were native worker exits 3221226505 in the long cross-role journey and the assessment/application blocker case; no JavaScript assertion failure was reported for either. The two Counselor save regressions and all nine refresh cases passed. |
| `client`: `npm.cmd run test:assessment -- --last-failed --workers=1 --reporter=line,json` | Both interrupted cases passed on rerun (2.4 minutes): complete Agent/Counselor/Supervisor browser journey and assessment/application blocker recovery. This does not turn the preceding complete run into an uninterrupted green run. |
| `client`: `npm.cmd run build` | Passed; 3,938 modules; existing large-bundle warning (2,313.09 kB main chunk) |

The first browser fixture attempt was rejected before disposition submission because the synthetic student was fresh intake; it was corrected to represent an already handled case before using the existing resume-by-ID route. No FIFO or access rule was bypassed. Production deployment, live PBX/SIP and external providers remain unverified. The running backend must load this updated service before the correction takes effect.

The first complete browser run recorded 92 passed, 2 failed and 8 not run. One failure was the Agent callback test's stale label locator, corrected to the existing passing textbox-role selector. The other was a Counselor refresh sign-in timeout after the preceding real-backend suite consumed the shared singleton Express login quota. A direct isolated Express probe, using invalid input so no database or account was accessed, confirmed validation 422 for the first 20 requests and rate-limit 429 for request 21. A dedicated worker fixture now isolates the refresh backend's Node module cache and limiter from other disposable databases. The two save-only Counselor regressions reuse the actual OTP-verified session created by their fixture, avoiding extra login attempts; the cross-role journey still performs real browser OTP logins. No production authentication or rate-limit setting changed. A subsequent focused worker start also encountered the previously observed native Windows exit 3221226505; this is recorded separately from assertion failures.

Final evidence: the complete-run JSON has 100 expected, 2 unexpected, 0 skipped, 0 flaky and an empty global-errors array; both unexpected results contain only native worker-exit errors. The separate `--last-failed` run has 2 expected and 0 unexpected. Complete-run JSON was retained as `client/counselor-save-full-results.log`; the rerun JSON is `client/test-results/counselor-save-interrupted-results.json`. No test was disabled, marked expected-failure or silently retried. All 102 scenarios passed across the complete run and its explicit interrupted-case rerun; native Windows worker stability remains a test-environment limitation. The correction is browser/API verified in isolated fixtures, not deployed or verified against a live account.
