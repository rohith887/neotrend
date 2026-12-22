# TASA Phase 2 workflow and recovery audit

This continues [the integrated audit](full-system-audit.md). Earlier working-tree changes were retained. No configured CRM database, production records, seed script, live call, AI request or message delivery was used. New databases were disposable MongoDB 7.0.14 instances, including a one-member replica set.

## Findings and implemented changes

| Finding | Reproduction / consequence | Correction |
| --- | --- | --- |
| Application commits before mirror/history/task propagation | Injecting a mirror write failure returned 500 after the Application existed; the original retry encountered an active-application conflict. | Durable actor-scoped receipts, an atomic marker on the authoritative entity, repeatable downstream delivery, explicit HTTP 202 with `primaryCommitted: true` and `status: pending`, and a bounded recovery worker. Application transitions, mirrors, lifecycle events and self-assigned tasks participate. |
| Concurrent application edits could overwrite each other | Previously, status changes loaded and saved without a version predicate. | Updates compare and increment the canonical record version. Competing commands return one successful change and one 409. Mirror writers use a separate version comparison so an older projection cannot overwrite a newer projection. Active-key release for withdrawal/rejection is preserved. |
| Lost create responses cause duplicate documents/payments | Reusing a payment create key previously created another payment. | Keys bind authenticated actor, operation/resource and canonical payload hash. Replaying a committed request reuses its entity. Changed payload returns 409; identical payments with different intent keys remain separate charges. Bulk documents use deterministic child receipts and report acknowledged IDs if a later primary fails. |
| Missing document/payment audit history | A real create/update produced no corresponding Activity events. | `DOCUMENT_CHANGED` and `PAYMENT_CHANGED` record safe state, actor and original commit time. Their delivery is retryable. Deletion completes audit delivery before physical removal; an outage explicitly reports pending deletion. |
| Committed mutations misreported through refresh failure; application history became stale | Hooks awaited a separate list refresh as part of mutation success; the detail history effect depended only on the application ID. | A failed follow-up read no longer converts a committed mutation into a failed write. Existing read errors remain visible. History reloads when the application changes; pending propagation is shown explicitly. |
| Work queue loads every historical interaction | At 600 students and 30,000 interactions, the original query returned all 30,000 to choose the latest 600. | One aggregation uses indexed latest-interaction lookups, with stable timestamp/ID ordering. It examines 600 interaction documents in the measured plan. No per-student HTTP/database request loop was added. |

The first application-recovery, payment-duplicate and document-audit regressions failed before their fixes. Additional failure tests exposed and corrected immediate journal-write failure handling and recovery starvation behind abandoned receipts. A legacy record without `__v` also caught a new fencing regression: missing initial versions now participate safely in the first versioned update. Test-only issues were kept separate: browser locators initially assumed an exact dialog accessible name and unique offer label; a database-status poll could precede downstream completion, so the journey now waits for the actual PATCH acknowledgement. No stage prerequisite was relaxed for a fixture.

## Receipt and recovery contract

- `Idempotency-Key` accepts 8–128 ASCII letters, digits, colons, underscores and hyphens. The server scopes it to actor and operation/resource and compares a SHA-256 hash of the accepted payload. Changed payload and concurrent in-flight use return 409. Authentication and current student access are checked again before receipt replay. No similarity-based merging is performed.
- Complete receipts have a seven-day TTL starting at completion. MongoDB removes them asynchronously; callers must treat seven days as the supported replay period. Business records and Activity history do not share this TTL. Prepared/unresolved receipts have **no automatic expiry**: discarding possible commit proof would be unsafe. They require operational monitoring/review if permanently abandoned.
- Requests without a key remain accepted for compatibility and receive an internal random key. They cannot deduplicate a later independent request without that original key. Current create forms retain an intent key through transport/manual retries and prevent concurrent click handlers. Keys are held in component memory; no authentication/session storage was changed. Reloading reads canonical records and does not automatically resend a create.
- A primary write atomically stores `lastMutation`. If the process dies before the separate journal acknowledgement, the marker proves the commit. Recovery never executes an abandoned, uncommitted business command. A later mutation must first finish outstanding delivery for the previous marker.
- Replica sets/mongos are detected using `hello`; Mongoose transactions enlist primary+journal writes, and separately enlist downstream delivery+completion. Standalone MongoDB uses the same write-ahead proof and repeatable sinks. There is no silent fallback from an arbitrary transaction failure to a nontransactional write.
- Application events, document/payment events and application tasks use stable IDs. Lifecycle transitions made by these application operations atomically retain a pending event on the Lead until its Activity acknowledgement exists. This closes the stage-write/event-write interruption window for this path. Existing forward-only stage rules remain in use.
- The server worker runs every 15 seconds, reads at most 25 receipts per batch and uses 30-second leases. Batches rotate by last attempt so older abandoned receipts or failing sinks do not repeatedly monopolize recovery. Uncommitted prepared receipts are deferred rather than repeatedly executing commands. Recovery retries stored propagation without requiring the original caller to remain logged in; it cannot change ownership or replay the original business command.
- Normal complete requests retain their existing 200/201 statuses. A committed primary with incomplete delivery returns 202 and additive `propagation` metadata. A failed primary returns an error. A deleted entity's old create receipt returns 410 rather than creating a replacement or returning an empty successful record. A partially committed bulk create returns an error with committed IDs and instructions to reuse the unchanged batch/key.

Deploy the receipt unique index and TTL index before serving writes; also deploy the new Interaction and Payment indexes. Normal startup waits for the receipt model's index initialization. Environments that disable automatic index creation need their existing index-deployment process. No production index operation was executed during this audit. Monitor `workflowoperations` for unresolved states and increasing attempts; do not delete those receipts as a cleanup shortcut. A prolonged outage has no promised recovery SLA.

## Browser and API evidence

The added browser journey uses real OTP sign-in, the actual university finder, shortlist confirmation, application creation, Documents Pending, submission, Under Review, Offer Received and permitted visa filing. The fixture starts with legitimate completed counseling/registration; these are setup prerequisites, not claims that their forms were driven again. Missing document metadata does not invent a new visa gate: the existing offer prerequisite governs this fixture.

Assertions cover rendered statuses/history, canonical Shortlist/Application/Lead values, university country mirrors, preparation/document/follow-up tasks, dashboard application/offer/visa counts, document and visa queues, intermediate reload/reopening, and an untouched control student. Existing real API authorization tests cover inaccessible students and actor/session restrictions. The added receipt tests additionally revoke access between a create and replay.

Two added browser recovery scenarios let Express commit real document/payment creates, discard the first response and its transport retry, and then use the form's manual retry. Each yields one canonical create and one create audit event. Another real-backend browser scenario injects an application-task outage, verifies the visible pending state, restores the sink and reconciles without duplicating the application. Browser request interception only injects the lost response; CRM reads/writes still use real Express/MongoDB. Telephony SIP configuration is disabled in these fixtures.

Standalone/replica API and service tests cover failed primaries, lost database acknowledgement, failed mirror/task/lifecycle/receipt/audit writes, repeated and concurrent commands, version conflicts, changed payloads, actor scoping, revoked ownership, deletion replays, partial bulk retry and TTL settings. A child writer is actually killed after its entity commits but before journal acknowledgement; a new recovery invocation completes the prepared receipt and emits one event. Replica tests confirm transaction rollback and separate downstream retry. These tests do not claim arbitrary filesystem/power-loss durability or a distributed exactly-once guarantee.

## Historical assessment: read-only tooling, real records pending

[`server/scripts/phase2-readonly-report.js`](../server/scripts/phase2-readonly-report.js) requires an explicit `--uri` and output path; it never connects implicitly to the configured CRM URI. Use a database account limited to reads, for example from `server`:

```powershell
node scripts/phase2-readonly-report.js --uri '<approved-read-only-uri-with-database>' --output '../docs/approved-historical-report.json' --timezone Asia/Kolkata --limit 10000
```

Use a protected local output path for an actual report, and keep connection credentials out of shared logs/history. The report emits record IDs, classification, confidence and review requirements, rather than contact details or free-text remarks. Reads use bounded cursors/aggregations; each collection limit and truncation is reported. The output is not a point-in-time snapshot if records change while it runs.

| Evidence | Classification / confidence | Migration decision |
| --- | --- | --- |
| Raw callback date/time and stored instant agree under the explicit timezone | Consistent, high confidence in that comparison | No timestamp correction suggested |
| Difference equals the business UTC offset | Possible host-timezone drift, medium | Owner must confirm intended clock and historical timezone policy; rescheduling is another explanation |
| Other mismatch or malformed raw clock | Mismatch, medium; malformed input, high | Review original booking history; no automatic conversion |
| Only an instant remains, including legacy Callback records | Original wall clock unavailable, low | Cannot infer intent from UTC time alone |
| Canonical university/country exists and a single corresponding mirror has empty country | Empty country mirror, high confidence in the gap | Review identity/master changes before repairing |
| Missing master country, ambiguous/missing canonical match, or legacy-only mirror | Missing/ambiguous evidence, medium or low | Business-owner review required; never identify a university through approximate names |

[`phase2-historical-fixture.json`](phase2-historical-fixture.json) is explicitly a **synthetic disposable fixture**, not a report on historical CRM records. Native MongoDB command monitoring verifies that report execution issues reads only. No approved read-only historical URI/source was supplied, so real affected-record counts and migration candidates remain unverified. No historical records were rewritten.

## Performance evidence

[`phase2-performance.json`](phase2-performance.json) records explain plans and three warm local samples from [`server/scripts/phase2-performance.js`](../server/scripts/phase2-performance.js). The script always owns a disposable database and cannot accept a CRM URI. Volume: 600 students, 30,000 interactions, 9,000 documents, 37,940 payments and 600 applications; 100 students are unclaimed. One student has a 2,000-record payment ledger.

- Latest interaction: 50 examined documents per student before, one after adding `{lead, calledAt desc, createdAt desc, _id desc}`. The queue lookup examines 600 interaction documents, zero collection scans, rather than returning all 30,000 historical rows. The old history materialization samples were 521/487/419 ms; the revised complete work queue sampled 234/248/205 ms. These are different scopes of work, not a controlled endpoint speedup ratio.
- Payment page: 2,000 examined records and a blocking sort before; 50 examined/returned records with `{lead, createdAt desc, _id desc}` afterward. This justifies the new payment pagination index.
- Existing application lead/date and student reference indexes examine one record in their measured fixtures. The small 15-row document checklist sort did not justify another index. Shared-queue candidate plans are included; no new FIFO rule or broad index set was introduced.
- Access snapshots sampled 882/875/885 ms; dashboard including attention sampled 2299/2536/2239 ms. Needs Attention correctly warns that it evaluated 500 of 600 accessible students. These are local measurements, not production latency/load certification.

Remaining scale limits: access snapshots and dashboard/queue population still scale with all accessible students; resource reads still materialize scoped documents/payments, and some qualification-history lookups scan more than one event. Needs Attention retains its existing 500-student/1,000-task limits. The latest-interaction fix removes one confirmed unbounded history transfer; this audit does **not** claim all dashboard paths are bounded or meet a production load target. Replacing the shared scope/count model requires separate measured query design that preserves exact queue eligibility and counts.

## Required document/payment audit contract

Activity stores `user` (authenticated actor), `lead`, type, entity ID, action (`created`, `updated`, `deleted`), and original commit timestamp. Update/delete events retain safe before state; create/update retain safe after state. Updates also record accepted field names. Replay never changes the original actor or creates another event.

Document state includes type, category, required/status, upload/verification timestamps and verifier ID. Payment state includes type, amount, currency, status and due/paid dates. Free-text names, remarks, rejection explanations, transaction references, payment URLs, contact details, credentials, invitation tokens and raw request bodies are excluded from these new audit events. Field names can indicate that a sensitive field changed without retaining its contents. Existing application closure-reason history is preserved; no wider logging of that field was introduced.

These are mutation events, not a migration or reconstruction of old history. Physical document file uploads and payment-gateway settlement remain outside the existing metadata/ledger capabilities. Application tasks remain self-assigned under the existing contract, which emits no cross-user assignment notification for them; no new notification rule was invented.

## External staging verification

There is no distinct staging-mode switch in the inspected integrations. A separate deployment must explicitly override provider hosts/credentials; existing defaults must not be assumed to point to staging.

| Integration | Existing configuration / entry point | Still unverified without an approved staging account |
| --- | --- | --- |
| Browser PBX/SIP | `CALL_ORIGINATOR=browser`; `SIP_DOMAIN`, `SIP_WS_SERVER`, optional `SIP_SERVER`/`SIP_ID`, per-user SIP identity; `FREEPBX_PROVISIONING_URL`, `FREEPBX_PROVISIONING_TOKEN`, timeout, `BROWSER_DIAL_PREFIX`; `/api/calls/sip-config`, start/status/end | Provisioning, WSS/TLS trust, registration, outbound test-trunk routing, two-way audio, remote hangup, device permissions/reconnect and provider state callbacks |
| Legacy AMI | `CALL_ORIGINATOR=ami`; `AMI_HOST/PORT/USER/SECRET`, extension/context/channel tech, `TRUNK`, `ACCOUNT_PREFIX`, timeouts/reconnect settings | Staging AMI authentication, originate/hangup delivery, event correlation and actual call/media outcomes |
| Gemini / AI gateway | `ASSESSMENT_AI_PROVIDER=gemini`, server-only `GEMINI_API_KEY`, `ASSESSMENT_AI_MODEL`; or gateway URL/API key; existing counselor `POST /api/assessments/:id/ai` | Credential validity, configured model availability/quota, real response schema/latency/safety filtering and provider failure recovery. Existing tests mock provider responses and verify score/contact-data isolation |
| WhatsApp | Graph access token/phone/business/app IDs/version, or configured template API URL/key/org/language; existing `/api/whatsapp/templates*`, preview and send routes | Sandbox template availability, approved template/language parameters, recipient allowlisting, provider acceptance/delivery/rejection and any delivery-receipt behavior |
| Staff sign-in code | Existing configured `OTP_CODE`/`DEV_OTP` shared-code behavior | SMTP/email delivery does not exist on this path; no email-send test is claimed |

No supplied credential was assumed to be a safe staging credential. No new messaging, telephony or AI transport was built. For operational sign-off, use dedicated staging users, a test trunk/allowed destination and provider test recipients, then record actual provider IDs and outcomes in a restricted operational report. No live-service verification was executed here.

## Files changed in this phase

Earlier changes in these files were preserved; this is the Phase 2 edit inventory, not the entire dirty working tree.

| Files | Purpose |
| --- | --- |
| `server/src/models/WorkflowOperation.js`; `server/src/services/workflowOperation.service.js`; `server/src/server.js` | Receipt schema, topology-aware atomic writes, recovery leases/worker and startup initialization |
| `server/src/models/Application.js`, `Document.js`, `Payment.js`, `Lead.js` | Private commit markers, pending lifecycle proof and mirror version; payment page index |
| `server/src/models/Interaction.js`; `server/src/services/workqueue.service.js` | Measured latest-interaction index and bounded history lookup |
| `server/src/services/application.service.js`, `lifecycle.service.js`, `task.service.js` | Preserve business transitions while delivering mirrors, events and application tasks durably |
| `server/src/services/document.service.js`; application/document/payment controllers | Receipt-aware mutations, safe audit events, deletion replay and honest complete/pending/partial responses |
| `client/src/api/client.js`, `applications.js`, `documents.js`, `payments.js`; `client/src/hooks/useApplications.js` | Same-key transport retry, optional caller intent keys and committed-write/read separation |
| `client/src/components/CounselorWorkspace.jsx`, `counselor/CounselorDocuments.jsx`, `university/ShortlistPanel.jsx`, `application/ApplicationsPanel.jsx`, `application/ApplicationDetailDialog.jsx` | Retained form keys, click guards, bulk retry, pending messages and current application history |
| `server/test/full-system.test.js`, `workflow-recovery.test.js`, `phase2-report.test.js`; `client/tests/counselor-data-flow.spec.js` | Focused API/replica/process-kill/read-only/browser regressions |
| `server/scripts/phase2-readonly-report.js`, `phase2-performance.js`; this report and its two JSON artifacts | Reproducible historical classifications, query plans, measurements and coverage boundaries |

## Final verification

Earlier complete audit results remain in the original report and are not relabeled as new runs.

| Run | Actual result |
| --- | --- |
| `server`, `TZ=UTC`: `npm.cmd run test:audit` | **122 Node tests passed, 0 failed**, 42.27 seconds; standalone browser-origination controller assertions also passed with **zero AMI originate/hangup calls**. Includes the final recovery-fairness and legacy-version regressions. |
| `client`: `npm.cmd run test:assessment -- --workers=2` | **77 passed, 0 failed in Chromium**, 3.2 minutes. Includes all ten real-backend counselor data-flow scenarios; other existing suites include mocked browser/provider scenarios as described above. |
| `client`: `npm.cmd run build` | **Passed**, 3,938 modules, 11.67 seconds. Main bundle 2,297.34 kB before gzip / 640.08 kB gzip; the existing >500 kB chunk warning remains. |
| `server`: `node scripts/phase2-performance.js` | **Passed**, isolated 600-student fixture; explain plans and actual three-sample measurements recorded in the JSON artifact. |
| Phase 2 tracked edits: scoped `git diff --check` | **Passed**, only Windows LF/CRLF conversion warnings. New-file whitespace scan also passed. Whole-tree `git -c core.safecrlf=false diff --check` returns **1** for trailing whitespace in unrelated `client/src/telephony/browserPhone.js:9`; this phase did not edit that file or claim the entire prior tree was clean. |
| Lint | No configured lint script; not claimed as run. |

All final runs above exited successfully except the explicitly documented whole-tree whitespace check. Injected failure responses in regression logs are expected assertions, not passing claims about live providers. The test and build commands did not install dependencies or modify package manifests in this phase.

## Remaining blockers and boundaries

1. Real historical record assessment, deployed topology/index readiness and all live provider behavior need an approved source/staging environment. No live operational sign-off is claimed.
2. Durable recovery is scoped to canonical application mutations and document/payment mutations. Inspection also found existing separate-write windows in shortlist confirmation/events, general task assignment/reassignment/SLA notifications, and interaction/call/referral bookkeeping. Healthy paths remain covered by the safe regression suite; these other mutation paths have not been converted into the new receipt protocol or exhaustively crash-tested. This is not universal transaction/outbox coverage.
3. Standalone operation is eventually consistent during failures. Pending mirrors/history/tasks can lag the authoritative record. Permanent failures need operator remediation; there is no promise of exactly-once external delivery or recovery after loss of the database itself.
4. Existing dashboard scope materialization and attention caps remain scale limitations despite the measured history/pagination improvement. Production-scale distributed load testing was not run.
5. Existing deterministic assessment scoring, deadline handling, queue/claim fencing, authentication, telephony transport, permissions and visa/application prerequisites were not relaxed. Full assessment/results privacy and queue suites are rerun, but every unrelated workflow is not claimed as newly browser-verified.
