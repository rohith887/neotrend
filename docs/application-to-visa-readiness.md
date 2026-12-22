# Application to visa release assessment — 27 October 2026

Decision: **NO-GO for unconditional production sign-off.** The local workflow is being verified with real Express, Chromium and disposable MongoDB. This is not verification of a deployed build, production recovery worker, external university/visa submission, financial settlement or provider delivery. Deploy the corrections below before allowing the affected Counselor visa writes. The release conditions and remaining policy decisions are explicit below.

## Empty tracker: verified account and data

The supplied account `lokesh.counselor@grstudyabroad.com` matched an active Counselor in the configured remote `tasa_crm` database. The sanitized [read-only evidence](application-readiness-configured.json) records the time, counts, authenticated HTTP response summaries, topology, indexes and observed database commands. No student contact details, credentials, tokens or private receipt commands are included.

At 2026-10-27 11:41:42 UTC (17:11:42 Asia/Kolkata):

| Read | Actual result |
| --- | --- |
| Canonical `applications` | **0** records |
| Legacy `Lead.applications[]` | **0** rows on **0** students |
| Shortlists | 2: one Considering, one Removed, **0 Confirmed** |
| Counseling | 510 not-started; 2 in-progress; **0 completed** |
| Registration | All 512 not-started |
| Document / payment records | 0 / 0 |
| Application workflow receipts | 0 |
| Lokesh's `GET /api/counselor/my-students?area=applications&page=1&limit=25` | **200**, `students: []`, `total: 0`, every summary count 0; canonical applications in the permitted read scope 0 |
| Supervisor `GET /api/applications?page=1&limit=10` | **200**, total 0, empty canonical status counts |
| Agent request to the Supervisor overview | **403** |

The root cause in this configured database is **no confirmed shortlist/application creation and no students meeting the registration/application-workflow predicate**. This is not evidence of an assignment or pagination defect hiding existing applications: the entire canonical collection and legacy mirrors are empty. Orphan-link checks have no records to evaluate, rather than proving populated historical references correct. Synthetic populated tests provide that separate evidence.

The Counselor tracker calls the student-list API, not the Supervisor-only application overview. It shows **one row per permitted student workflow**, with the Lead's aggregate application status; it is not one row per university Application. Counseling completion plus started registration normally admits a new student; existing application/visa evidence also admits later cases according to `applicationsEligible`. Assignment alone does not create or display an Application. Individual university decisions are in the student's Applications tab. Supervisor overview totals are canonical **application record counts**; Counselor dashboard/tracker counts are generally **student counts**. Rejection of one university intentionally does not set the whole student's aggregate status to rejected.

The HTTP reads used the current Express routes and real JWT verification for existing persisted roles, with short-lived audit tokens held only in memory. They did not log in or update account sessions. This was not a capture from Lokesh's existing browser or an unidentified deployed API. The user has not identified which deployed environment, if any, serves that browser; that environment may use a different build/database.

Only `aggregate`, `find`, `getMore`, `hello` and `listIndexes` commands were observed. Auto-index and auto-create were disabled. No production fixture, migration, seed, repair, provider request or recovery worker was run. The source database is standalone; the Application active-key unique index and receipt actor/scope/key unique + TTL indexes were present. The report is a sequence of reads, not a transactionally consistent snapshot if another client changes data concurrently.

Reproduce read-only inspection from `server` (never include a URI/credential in a shared log):

```powershell
$env:AUDIT_COUNSELOR_EMAIL = 'lokesh.counselor@grstudyabroad.com'
node scripts/audit-application-tracker-readonly.js --configured --output ../docs/application-readiness-configured.json
```

## Creation entry point and transition map

**My Students → select student → Universities → Add → Shortlist → Confirm Shortlist → Start Application → Create Application** is the actual creation path. The last button sends **`POST /api/leads/:id/applications` with `{shortlistId}` and `Idempotency-Key`**. Confirming a shortlist, editing a Lead status or logging Application Status Follow-up does not create a canonical Application.

```mermaid
flowchart LR
  Search[University search] --> Considering[Considering / Shortlisted]
  Considering --> Confirmed[Confirmed shortlist]
  Confirmed -->|explicit Create Application| Draft
  Draft <--> Preparing
  Preparing <--> Docs[Documents Pending]
  Docs <--> Ready[Ready to Submit]
  Draft -->|Submit action| Submitted
  Preparing -->|Submit action| Submitted
  Docs -->|Submit action| Submitted
  Ready -->|Submit action| Submitted
  Submitted --> Review[Under Review]
  Review --> Offer[Offer Received]
  Review --> Rejected
  Offer -->|recorded-offer prerequisite| Visa[Visa statuses]
```

All four preparation states can move to any other preparation state; the diagram abbreviates those edges. Withdrawal uses its own endpoint and is allowed from any non-Withdrawn state, including an offer or rejection. Rejected/Withdrawn applications release the active lead/university key, preserving their history and allowing explicit reapplication. A university rejection/withdrawal does not terminate or rewind the student's lifecycle. There is no PATCH directly to Submitted/Withdrawn, no Draft → Offer jump, and no Offer → Rejected transition in the canonical status API.

| UI action / endpoint | Controller → service / canonical record | Required inputs and rules | Side effects / verification target |
| --- | --- | --- | --- |
| University search: `GET /api/universities?search=…` | University controller/service → University + Country masters | Existing authenticated search/filter/paging contract; no create | Returns master IDs; adds no Application |
| Add: `POST /api/leads/:id/shortlist/:universityId` | Shortlist controller → `shortlist.service.add` → Shortlist | Accessible student, valid active University; one student/university pair | Considering entry, SHORTLIST_UPDATED history, existing forward journey behavior; repeated add retains identity |
| Confirm: `POST /api/leads/:id/shortlist/confirm` | `shortlist.service.confirm` → Shortlist | Active owner/Supervisor; existing Considering/Shortlisted entries | Changes to Confirmed; one applicable confirmation event; next action Start Application; **no Application created** |
| Create Application: `POST /api/leads/:id/applications` | Application controller → `application.service.create` → Application | Correct student's Confirmed shortlist ID, active University, active access; Counselor `applicationsEligible` prerequisite; no active application for same student/university | Draft with Lead/University/Shortlist/creator-owner references; unique activeKey, receipt; mirror + APPLICATION_UPDATED(created), APPLICATION lifecycle, preparation Task |
| Update prep/status: `PATCH /api/applications/:applicationId` | `application.service.updateStatus/mutate` → Application | Existing permitted transition; optional nextAction; ownership checked | Version-fenced canonical update, mirror, applicable status event; Documents Pending creates document-follow-up Task |
| Submit: `POST /api/applications/:applicationId/submit` | `application.service.submit/mutate` → Application | Any of Draft/Preparing/Documents Pending/Ready to Submit; authenticated access and retry key | Submitted; submittedAt/submittedBy; mirror and submitted event; SUBMITTED lifecycle/waiting on University; university-follow-up Task |
| Review: PATCH status Under Review | Same canonical mutation path | Submitted only | Under Review + mirror/event; retains submission stamps |
| Offer: PATCH status Offer Received | Same canonical mutation path | Under Review only | offerReceivedAt + decidedAt; mirror offer status/country, offer event, OFFER_RECEIVED lifecycle |
| Reject: PATCH status Rejected + optional reason | Same canonical mutation path | Under Review only | decidedAt/closedAt/reason, rejection event, activeKey release; individual legacy row rejected, overall positive-state aggregate preserved |
| Withdraw: `POST /api/applications/:id/withdraw` + optional reason | `application.service.withdraw/mutate` → Application | Active management access; existing endpoint's state rules above | closedAt/reason, withdrawal event, release activeKey, retain historical row mapped not-started; next action based on remaining applications |
| Reopen: `GET /api/leads/:id/applications`, `GET /api/applications/:id`, `/timeline` | Same service access guards → Application + related masters + Activity | Current role/student read access | Canonical IDs/status/timestamps, populated University country, creator owner, application-specific timeline; server pagination |
| Registration: `PATCH /api/counselor/registration/:id`; Complete Counseling: `POST /api/counselor/counseling/:id/complete` | Counselor controller → `counselor.ops.saveStageFields` + `counselorStages.validatePatch` → Lead | Counseling completed before registration changes; enumerated stage/agreement/fee values; live claim | Lead registration fields and timestamps; registration completion is not enrollment |
| Documents: `POST /api/documents`, `PATCH /api/documents/:id`; lead list/summary GETs | Document controller → `document.service` + receipts → Document | Owned/scoped Lead; valid type/status; verification stamps use authenticated actor | Metadata/checklist records, required-only completion %, verifier/time, safe DOCUMENT_CHANGED events; independent Lead document status |
| Payments: `POST /api/payments`, `PATCH /api/payments/:id`; `GET /api/payments?leadId=…` | Payment controller + receipts → Payment | Accessible Lead, valid payment type and nonnegative amount; creates pending, then explicit status updates | Exact-student ledger, paidDate on paid, safe PAYMENT_CHANGED events and ledger totals; no invented fee-stage update or gateway settlement |
| Visa Save: `PATCH /api/leads/:id`; overall-only status API also `/counselor-status` | Lead/Counselor controllers → `counselorStages.validatePatch/transitionPatch` → Lead.visaDetails + Lead.visaStatus | Existing recorded offer/accepted evidence or already-progressed visa state; valid enums; current ownership/claim | Visa fields persist and overall status drives dashboard/queue/lifecycle; metadata and overall status remain separate; no external submission |

Visa enums are not-started, gathering, filed, interview, received and denied. The existing policy validates values and prerequisites, not a strict filed → interview → received sequence. Legacy recorded offers count as offer evidence. Appointment and several visa details are free text, not externally validated booking timestamps. Creation/status endpoints record staff assertions; no university/embassy confirmation transport exists on these paths.

## Reproduced defects and targeted corrections

| Finding | Before / reproduction | Correction and evidence |
| --- | --- | --- |
| **High: embedded visa stage bypass** | Owned Counselor PATCH with overall not-started and `visaDetails.stage: filed`, with no offer, returned **200** and wrote the advanced stage; expected 409. Unknown embedded stages also escaped the existing overall-field validator. | Apply the **existing** offer predicate and enum to changed embedded Stage values in `counselorStages.validatePatch`. Preserve independent fields, valid metadata edits, existing progressed-visa rules and Supervisor contracts. New API rejection leaves the complete Lead unchanged; actual UI denial checks both Stage-only and Overall Status attempts. Positive API/browser round-trips verify permitted fields/statuses. **Do not deploy the old service.** |
| **Medium: tracker total was page length** | A real rendered response with `total: 26` and one returned row showed Total **1**. The enabled new assertion failed with `1Total`. | Read total from API metadata, retain server pagination and summary counts. Verify 26 on both pages. |
| **Workflow usability: no tracker entry into an application's student** | Tracker rows had no existing action to inspect university records. Its empty message implied assignment creates applications. | Add Open applications using existing My Students route payload `{_id, tab:'applications'}`; clarify one-row-per-student scope and explicit creation/prerequisites. Real browser opens the existing detail view and completes the same canonical application. No duplicate UI/API or redesign. |

Production edits are limited to `server/src/services/counselorStages.service.js` and `client/src/components/counselor/CounselorApplications.jsx`. Supporting changes: four focused regressions in `server/test/full-system.test.js`; existing browser tests extended in `client/tests/counselor-data-flow.spec.js` and `client/tests/counselor-portal.spec.js`; the explicit read-only script and this report/evidence. Earlier working-tree changes were retained. No schema, dependency, scoring, deadline, telephony, authorization-scope, application-transition or fee/document prerequisite redesign was made.

## Business-policy boundaries that affect sign-off

1. **Submission does not enforce verified documents or a settled payment.** An isolated real API test creates a required missing Passport and a failed Application Fee, then successfully records Submitted while both source statuses remain unchanged. Registration completion also does not verify signed agreement/settled ledger records. This is the inspected current contract, not a passed test of a missing prerequisite-denial feature. **If these are required production gates, this is a deployment blocker until the business rule and implementation are approved.** No new gate was invented tonight.
2. Document routes manage checklist metadata, not physical file upload/storage. Document.application is a schema foundation; the current create/update APIs are Lead-scoped and do not provide a validated application-specific attachment workflow. Do not promise one.
3. Payment statuses are staff-maintained ledger data. Paid/received test values and visa decisions are synthetic fixtures, not financial transactions or provider confirmations. Application, payment and visa statuses must not be advertised as externally confirmed.
4. Application history/tasks and document/payment mutation audit use retained receipts and stable database sink IDs. Visa/registration/profile changes retain existing Lead timestamps and request logging; complete immutable before/after visa-decision audit and exactly-once external delivery are not established by these paths. Source history was preserved, not reconstructed.
5. Counselor access includes the existing shared available queue plus live owned cases. Foreign live-owned/closed cases remain restricted by existing guards; read visibility and permission to mutate are different. Application.owner is its creator, not a replacement for current Lead/Counselor access checks. Supervisor overview remains Supervisor-only.

## Verification

Fixtures exclusively use MongoMemoryServer; real Express and actual Chromium are used where identified. Provider boundaries are disabled/stubbed. No actual money, university submission or visa submission occurred. Tests inspect saved IDs, relationships, timestamps, per-step Application events, Task counts, Lead mirrors, Counselor queues/dashboard, Supervisor canonical reads/status counts, refresh and a separate untouched control student.

| Command / evidence | Actual result |
| --- | --- |
| Read-only configured-account report | Passed; account matched; real authenticated GET 200/empty; zero non-read DB commands; configured standalone and required key/TTL indexes inspected |
| Before fix: `server`: `node --test --test-name-pattern="visa detail stage" test/full-system.test.js` | **1 failed**: expected 409, received 200 |
| After fix: `node --test --test-name-pattern="visa detail" test/full-system.test.js` | **2 passed**: no-offer/invalid-stage denial and full permitted detail/status round-trip |
| Before total correction: focused Applications paging browser test | **1 failed**: expected total 26, rendered 1 |
| After fixes: focused browser missing-offer and Applications paging cases | Both passed; actual backend for the visa case; mocked paged data for total case |
| Focused complete university → visa browser journey | **1 passed**, 20.0 seconds (29.8-second command); actual Express/MongoDB, tracker → student navigation and reloads, filed/interview/received fixture statuses |
| `server`: `node --test --test-concurrency=2 test/*.test.js` | **171 passed**, 0 failed, 0 skipped (59.45 seconds) |
| `server`: `node tests/browser-origination.call.test.js` | All controller assertions passed; zero AMI originate/hangup calls |
| Read-only report regression after adding topology inspection | **1 passed**; real isolated records and authenticated responses; no write commands |
| `client`: `npm.cmd run build` | **Passed**, 3,938 modules (21.62 seconds); existing 2,313.49 kB main-bundle warning remains |

The payment-failure fixture initially attempted to set status on create, but the real create contract deliberately starts pending. It now records failure with the existing PATCH endpoint. A browser reload initially tried to click Applications after deep-link navigation had already restored that active tab; the test now asserts the restored active destination. A subsequent focused worker exited natively with the previously documented Windows code 3221226505 before running the positive case; its isolated rerun passed. No status assertion, prerequisite or concurrency regression was weakened.

## Prioritized release checklist / remaining blockers

1. **P0 — deploy a reviewed, frozen build containing both corrections and the earlier journal/idempotency fixes.** The working tree contains extensive earlier work; this audit did not create a release commit or deploy it. Do not mix old unfenced writers with the new backend. Verify the actual deployed version and database against Lokesh's environment; this read-only report attests only the configured connection/current source.
2. **P0 — resolve the document/payment/registration gate policy above.** If the operation requires verified files, signed agreements or confirmed fees before submission, current code does not enforce that promise. Treat that mismatch as a blocker, not a successful negative test.
3. **P0 — verify standalone recovery in the intended environment.** Confirm durable MongoDB storage, Application activeKey unique index, receipt actor/scope/key unique + expiry TTL indexes, worker startup and pending-receipt monitoring. The configured source has those indexes, but no production worker failure/restart was injected. Standalone propagation is eventual, not a multi-document transaction; sustained failures need operational recovery.
4. **P0 — staging smoke test the exact release with approved Counselor/Supervisor accounts and rollback/backup evidence.** Verify authentic login, scoped ownership, create/submit/reopen, declined access and offered-case visa save. Do not use a production student as a test fixture. Existing shared-code staff authentication/security policy needs explicit release-owner acceptance; this audit does not redesign or certify that policy.
5. **P1 — verify only the external features enabled for tonight.** PBX/SIP, Gemini, WhatsApp/provider delivery, real payment settlement, university and embassy integrations are not live-verified here. Physical uploads/external application and visa submissions are absent on the inspected paths. Obtain staging/provider evidence or keep unsupported claims/features out of the rollout.
6. **P0 — verify the intended release runtime after native crashes.** Local Windows Node v24.15.0 has repeatedly produced native worker exits 3221226505, including during this audit. The real Express backend runs inside those test workers; the cause is unresolved, and this audit cannot prove it is isolated from a similarly configured production runtime. Repeat the cases on the exact intended staging/release runtime and investigate any native exit before promotion. Keep interrupted results distinct from assertion failures; do not skip tests to obtain green output.
7. **P1 — monitor counts and pending propagation after deployment.** A 202 means committed primary with incomplete downstream work, not rollback. Check canonical IDs and retained receipts before retrying an unknown outcome; never similarity-merge records or clear recovery commands as housekeeping. Existing bundle size and dashboard population/cap/performance limits remain; this audit is not load certification.

The reproduced visa prerequisite and tracker count defects are corrected in source. Business-policy approval, deployed-version verification, recovery operations and unexplained native runtime failures remain sign-off conditions. This audit does not establish the absence of every application-flow defect. A green build or local test run alone cannot satisfy the release conditions.
