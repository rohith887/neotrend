# Counselor shared FIFO queue

Qualification and Counselor ownership are separate. Saving an eligible Agent
disposition automatically sets `Lead.counselorEligibleAt` the first time. It does
not assign a Counselor and never changes `assignedTo`.

## Ordering and claims

- One queue for all active Counselors: `counselorEligibleAt ASC, _id ASC`.
- `POST /api/counselor/fetch-student` reserves a student server-side. Timestamped
  records use a sorted atomic MongoDB `findOneAndUpdate` with eligibility and
  available/expired-claim guards. Concurrent losers reload and retry.
- Legacy records use their earliest Interested/Callback/priority Interaction or
  Interested disposition-history date. Where history is absent, the existing
  counselor assignment, counseling completion, lifecycle update, last call,
  Agent assignment or creation date is the deterministic fallback, in that
  order. The first explicit Fetch initializes missing queue timestamps on
  already eligible legacy records using guarded updates, then reloads the queue
  and performs the same sorted atomic reservation. These updates change only
  queue metadata, without changing owners, stages, history or closed records.
  GET requests do not initialize timestamps; no offline migration is required.
- The reservation uses existing `counselorAssigned` and `counselorAssignedAt`
  plus `counselorClaimExpiresAt`. `assignedTo`, raw status, lifecycle, dispositions,
  callback/RNR limits, identity and prior history remain intact.
- Repeated Fetch resumes the current Counselor's ready claim before claiming
  another student. Counselors added through normal user management join the same
  queue immediately; there are no hardcoded users or per-Counselor pools.
- Existing explicit assignments without an expiry remain assignments. They are
  preserved as an exception to the shared pool, rather than silently reassigned.

## Release and abandonment

Claims expire after **30 minutes**. Mounted student workspaces renew every minute
while visible and used within the last five minutes, or while a call is active.
Navigation away, inactivity, closing the browser or losing connectivity stops
renewal. The queue treats expiry as available; no cleanup job is necessary.

`POST /api/counselor/claims/:leadId/renew` and `/release` require the current
`counselorAssignedAt` timestamp. This fences delayed requests from an earlier
claim, including an earlier claim by the same Counselor. Back to Queue releases
an active dynamic claim. Release never resets `counselorEligibleAt`, so the
student returns to the original FIFO position.

A live call protects the student from release or expiry-based reoffering for up
to two hours from call start. Older abandoned call records lose this protection
without deletion or telephony changes. Normal call completion removes the
protection immediately; continuous workspace renewal protects longer active
work. Closed students remain outside all active queues regardless of a claim.

## Promotion to durable ownership (study cycles)

When `STUDY_CYCLES_ENABLED` is on, the **first study cycle** a Counselor creates for a student they hold under a **valid** lease clears `counselorClaimExpiresAt`, turning the claim into a durable assignment. From then on lease expiry no longer returns the student to the shared queue, and only an explicit handover or Supervisor reassignment changes the owner. An **expired** lease is never promoted: an explicit Supervisor handoff is required first. The Supervisor handoff to the counselor who already holds a lease now converts that lease into a durable assignment. See [Study cycles](study-cycles.md).

## Eligibility, pages and authorization

The shared access service defines eligibility once. Not Interested, Lost,
Rejected, Dropped, pending drops, enrolled students and paused students are
excluded. Not Reachable/raw `in-progress` alone does not establish initial
qualification. Already-qualified active students remain eligible after normal
callback/RNR dispositions and stage progression.

My Students, Home, Fetch preview, follow-ups, stage lists and their counts use
available eligible students plus the current Counselor's valid claims. Another
Counselor's valid claims are omitted. Available students can be viewed read only;
calls, edits, assessments, documents, payments and follow-up actions require a
valid claim or an existing explicit assignment. Fetch claims the next FIFO
student, even when invoked from a different student's read-only workspace.

`GET /api/counselor/my-students?next=true` remains a read-only preview; the client
uses the POST reservation to fetch. GET/list/preview requests never claim leads.

Existing counseling/registration/document/application/visa predicates and enums
continue to determine the next stage. Completing counseling enables registration
for the current claim holder. The claim can continue through subsequent stages;
release or expiry makes the student available to the shared queue at that stage.
All earlier student history and linked resources remain on the existing records.

## Changes and verification

Queue-specific implementation files:

- `server/package.json`
- `server/src/models/Lead.js`
- `server/src/services/counselorQueue.service.js`
- `server/src/services/counselorAccess.service.js`
- `server/src/services/counselor.ops.service.js`
- `server/src/services/counselorHandoff.service.js`
- `server/src/services/interaction.service.js`
- `server/src/services/application.service.js`
- `server/src/services/assessment.service.js`
- `server/src/services/workqueue.service.js`
- `server/src/controllers/counselor.controller.js`
- `server/src/controllers/lead.controller.js`
- `server/src/controllers/payment.controller.js`
- `server/src/controllers/workqueue.controller.js`
- `server/src/middleware/counselorStudent.js`
- `server/src/routes/counselor.routes.js`
- `client/src/api/counselor.js`
- `client/src/hooks/useCounselorClaim.js`
- `client/src/components/counselor/CounselorQueueNotice.jsx`
- `client/src/components/counselor/CounselorCallWorkspace.jsx`
- `client/src/components/counselor/CounselorWorkspaceShell.jsx`
- `client/src/components/counselor/CounselorMyStudents.jsx`
- `client/src/components/CounselorWorkspace.jsx`
- `server/test/counselor-queue.test.js`
- `server/test/counselor-portal.test.js`
- `client/tests/counselor-portal.spec.js`

Queue tests call actual authenticated Express routes against isolated MongoDB
records with two Counselors, a newly added Counselor and an eight-Counselor race.
They cover automatic qualification, FIFO/ties, unique simultaneous claims, final
student races, renewal, stale request fencing, release, expiry, active/stale call
protection, history, terminal exclusions, stage/resource counts, authorization,
callback ownership and Agent KPI/drawer preservation. Live configured-database
audits use GET only and fingerprint records before and after.

Run `npm run test:counselor` in `server` for the portal and shared queue API
tests. The full server suite also includes Agent buckets, assessment and search
regressions; run `npx playwright test` in `client` for browser checks.
