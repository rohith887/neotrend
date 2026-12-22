# Counselor Applications and document handoff

Implemented against the existing dirty working tree on 2026-10-27. Earlier changes were preserved. Tests use synthetic students and disposable MongoDB instances; no configured CRM database or live provider was used.

## Resulting workflow

Registration retains **Save Changes** and adds **Save & Continue to Applications**. The latter acknowledges the registration save before opening that student's Applications detail.

Applications retains its student queue and has its own detail at `/counselor/applications?student=<leadId>`. The detail shows student identity, independently editable university applications, and the existing shortlist component. Manage Shortlist stays on this page. Application creation still requires a confirmed shortlist and calls `POST /api/leads/:id/applications` with `{ shortlistId }` and the existing idempotency key.

Application status and next-action drafts are keyed by canonical Application ID and survive filtering/pagination. **Save application** saves one record; **Save & Continue to Documents** saves all dirty applications, resolves retained uncertain operations, checks student-wide propagation, explicitly starts document collection, and then opens `/counselor/documents?student=<sameLeadId>`. Submit, Reject, and Withdraw remain explicit actions using their existing APIs. Other consumers of ApplicationsPanel retain immediate status updates.

Applications and Documents remain overlapping queues. No existing predicate removes a student merely because document collection started. The client invalidates cached queues/counts and follows server eligibility rather than hiding rows.

## Study cycles (behind `STUDY_CYCLES_ENABLED`)

With the flag on, the Applications detail shows a **Study cycles** panel above the application list. Applications are created inside an open cycle with programme, campus and intake (see [Study cycles](study-cycles.md)); legacy applications show "Identity not recorded" with a one-time "Complete details" action; submitted applications can be deferred into a successor cycle. Each cycle also has an append-only **Notes** list and an **Edit…** dialog (label always; target intake only while the cycle is Open/On hold with no applications). Agents cannot create or change applications while the flag is on. The Documents handoff does not depend on any application existing: **Save & Continue to Documents** works with zero applications, as before.

## Persistence and recovery

- Application writes retain the existing actor/operation/key-scoped WorkflowOperation journal, payload consistency checks, database uniqueness and version fencing, seven-day completed-receipt retention, and reconciliation of incomplete operations. No schema, status-transition, scoring, payment or visa rule changed.
- Client retries retain an immutable payload and the original key until acknowledged completion. Unresolved operations are tracked individually; another successful application cannot clear them. Navigation warns before losing drafts or uncertain work. Browser unload uses the native unsaved-work warning; this is not offline draft storage.
- Existing application GET responses now include safe propagation state. List responses also indicate unfinished application operations for the student, including outside the current page/filter. Reads batch journal lookups and do not return private keys, hashes or commands. No new endpoint was introduced.
- The existing Counselor stage PATCH accepts optional `expectedDocumentStatus` only with `{ documentStatus: "gathering" }`. This is a backward-compatible precondition for this handoff. The server verifies current ownership and prerequisites, conditionally starts empty/pending collection, and acknowledges gathering/submitted/verified without downgrading or emitting another no-op stage event.
- The conditional write fences the actual document status as well as existing ownership/claim/version-related fields. A regression preserving `updatedAt` during a competing verification initially reproduced an erroneous downgrade to gathering; the explicit field comparison fixes it.
- Partial saves remain visible: already-saved applications stay committed when another fails. A failed handoff retains saved application edits. A lost handoff acknowledgement is reported as unconfirmed, then safely checked by retry. Application primary commits with pending downstream propagation are distinguished from failed primary writes.
- History failures are retryable rather than displayed as empty history. Failed rejection/withdrawal inputs are retained. Application dialogs remain attached to the selected record when filters change. Documents rejects stale detail responses and blocks edits while its authoritative source is unavailable.
- A real-browser regression reproduced successful claim resumption leaving the dedicated page's controls disabled. An optional callback on the existing claim notice now refreshes local permissions in Applications and Documents. Other consumers keep their existing behavior. The test verifies both pages without a reload after resuming, with no new Application/Document records.

## Changed files for this implementation

| File | Change |
| --- | --- |
| `client/src/components/counselor/CounselorApplications.jsx` | Dedicated detail, shared application drafts, own-page shortlist, coordinated handoff, unsaved-work navigation guard |
| `client/src/components/application/ApplicationsPanel.jsx` | Optional staged editor, stable selected application, per-record errors and recovery |
| `client/src/components/application/ApplicationDetailDialog.jsx` | Draft editing, explicit actions, retryable history, retained failed decision reason |
| `client/src/hooks/useApplications.js` | Per-operation immutable retry receipts, recovery and targeted cache invalidation |
| `client/src/context/CacheContext.jsx` | Predicate invalidation for related cache entries, snapshot iteration safe against subscriber reinsertion |
| `client/src/components/university/ShortlistPanel.jsx` | Busy/unresolved reporting, retained creation key and recovery control, optional read-only mode |
| `client/src/components/Layout.jsx` | Query-addressable student selection while preserving state-based callers |
| `client/src/components/counselor/CounselorRegistration.jsx` | Explicit save-and-continue action preserving existing save behavior |
| `client/src/components/counselor/CounselorDocuments.jsx` | Same-student opening, retryable source errors, obsolete-response protection and read-only controls |
| `client/src/components/counselor/CounselorQueueNotice.jsx` | Optional callback after the existing claim and authorized Lead reload, so dedicated pages receive fresh permissions |
| `server/src/services/application.service.js` | Safe per-record and student-wide propagation reads through existing endpoints |
| `server/src/services/counselor.ops.service.js` | Conditional, ownership-checked, retry-safe document-start handoff |
| `server/test/full-system.test.js` | Four handoff/authorization/recovery regressions, including unchanged-clock race |
| `client/tests/counselor-data-flow.spec.js` | Five new real-backend browser cases, existing journey adapted to explicit saves and query navigation; distinct backend worker and reuse of a real issued login session to avoid exhausting the unchanged login limiter; wait for panel expansion before clicking moving action targets |
| `client/tests/counselor-portal.spec.js` | Query links; preserve preexisting sidebar label/order in hover and keyboard assertions |
| `client/tests/counselor-workspace-refresh.spec.js` | Drain forwarded HTTP requests during teardown |
| `client/tests/business-journey.spec.js` | Fresh synthetic Counselors isolate the lease race from a preceding student's legitimate held/due-callback behavior; preserve FIFO, expiry and stale-owner assertions |
| `docs/counselor-application-workflow.md` | Implementation, evidence, deviations and limitations |

`counselorStages.service.js`, models, API client signatures and controllers did not need edits: existing predicates and payload forwarding already support the required service changes. This avoids unnecessary changes from the initial file-by-file plan. CacheContext and test teardown changes were added where inspection/execution demonstrated they were needed.

## Verification

| Command / scope | Actual result |
| --- | --- |
| Server: `node --test --test-name-pattern='document.*handoff\|application reads expose' test/full-system.test.js` | 4 passed, 0 failed after the field-CAS fix |
| Server: affected full-system, Counselor portal, queue and filter files, `--test-concurrency=2` | 83 passed, 0 failed in the initial affected run |
| Server: `node --test --test-concurrency=2 test/*.test.js` | Final 175 passed, 0 failed, 0 skipped; 80.0 seconds |
| Server: `node tests/browser-origination.call.test.js` | All assertions passed; 0 AMI originate/hangup calls |
| Client: initial four focused university/application/draft/handoff scenarios, one worker | 4 passed, 0 failed |
| Client: full suite, two workers, first complete run | 96 passed, 6 failed, 4 did not run; includes a Windows native worker exit (3221226505) and stale fixture/selector failures |
| Client: four relevant files, one worker | 51 passed, 1 failed; the lease-race fixture reused an actor holding an earlier case with a due callback |
| Client: lease-race regression after fresh-actor fixture correction | 1 passed, 0 failed |
| Client: full suite rerun, two workers | 93 passed, 5 failed, 8 did not run; 7.4 minutes. No uninterrupted full-suite pass is claimed |
| Client: final focused pass across the four relevant files, one worker | 9 passed, 0 failed; 1.4 minutes. Covers separate application drafts/lost response recovery, drafts across filters/pages, registration/handoff retry, mobile history/failed rejection, both-page claim resumption, parent-stage failure, Home polling failure recovery, workspace refresh, and Agent Connected behavior |
| Client: final `npm.cmd run build` | Passed; 3,938 modules, 28.03 seconds; existing bundle warning remains (main bundle 2,327.45 kB, gzip 649.77 kB) |
| Edited tracked source files: scoped `git diff --check` | Passed, with Windows line-ending warnings. Whole-tree checking also reports preexisting unrelated whitespace in `client/src/telephony/browserPhone.js:9`; that file was not edited here |

The last focused browser command was:

```powershell
npm.cmd run test:assessment -- tests/counselor-data-flow.spec.js tests/counselor-portal.spec.js tests/counselor-workspace-refresh.spec.js tests/business-journey.spec.js --grep 'Applications saves|drafts survive|registration continues|mobile application|resuming an expired claim|failed parent stage|attention polling failures|refreshing restores|Agent can submit Connected' --workers=1 --reporter=line
```

The final full-browser failures were the Agent Connected setup, two document-navigation setup assertions, Home polling setup, and a workspace-refresh route callback (`Route is already handled`). Each failed case passed in the final focused run. Document navigation setup now waits for authoritative attention counts and the expanding panel to settle. This is not proof that full-suite timing/worker instability has been eliminated. Eight cases from the final full run were not executed there; do not describe that run as complete coverage of all cases.

The claim-resumption regression initially failed after the database confirmed the new lease because the local Save & Continue control remained disabled. It passes after the optional notice callback fix, checking both Applications and Documents. Tests and build were run again after this last production-code change; no additional broad suite was started.

Logs (workspace-local, not production evidence): `server/counselor-workflow-backend-final.log`, `client/counselor-workflow-browser.log`, `client/counselor-workflow-relevant.log`, `client/counselor-workflow-browser-final.log`, and `client/counselor-workflow-focused-final.log`.

## Limits

The overall workflow spans separate requests; it is not a transaction across all Applications and the Lead handoff. Existing stage Activity/referral delivery remains best-effort, unlike the durable application journal. No exactly-once handoff audit delivery is claimed. Completed receipt retention is finite, and in-memory client retry descriptors do not survive a hard browser restart; canonical records and server recovery remain authoritative.

PBX/SIP audio, AI provider delivery, real payment settlement, university submission and external visa submission are unverified. UI visa/payment statuses in fixtures are internal records, not provider confirmations. The preexisting bundle-size warning and Windows native test-worker instability are outside this workflow change.
