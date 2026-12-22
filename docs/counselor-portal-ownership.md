# Counselor portal ownership and stage correction

The shared FIFO business rules supersede the manual-handoff-only policy below.
See [Counselor shared queue](counselor-shared-queue.md) for current eligibility,
claims, expiry, read-only visibility, authorization and verification details.

## Root causes and implementation phases

The former counselor pool selected raw completed/documents-pending/offer-received/visa-process leads globally. Its userId parameter did not constrain ownership. Not Interested saves used raw completed; genuine Interested, Callback, and RNR saves could remove students from the pool. Calls and profile edits instead checked assignedTo, while documents/payments/follow-ups used yet other scopes. Registration saved through two APIs with different guards. Progress checks used generic in-progress/completed values rather than the supported registration/application/document/payment/visa enums. Applications and Fetch Student used only the first fetched page. Registration search stripped all digits from text and matched every phone with an empty regex.

Implemented phases:

1. Shared ownership and eligibility; explicit handoff on the existing Lead PATCH API.
2. Counselor-specific authorization guards and one validated Lead-stage update; supported enum mappings.
3. Consistent page queries/counts, server-side selection/filtering/pagination, and scoped linked tasks/alerts/reports.
4. Real HTTP API tests with isolated MongoDB records, browser integration tests, configured-database read-only audits, and Agent regressions.

No duplicate student records or new collections were introduced. The portal layout, Agent/Supervisor defaults, authentication implementation, RNR limits, drop approval mechanism, and telephony transport are not redesigned.

## Ownership and handoff

- assignedTo remains the Agent owner. Counselor reads and actions use counselorAssigned exclusively.
- Agent workspace has a **Hand off to counselor** action. It reads active counselor choices from the existing lookup router and sends `PATCH /api/leads/:id` with only `{ counselorAssigned: counselorUserId }`.
- The owning Agent or a Supervisor may hand off a qualified active student. The target must be an active counselor with an active role. Current Interested/priority or genuine positive lifecycle evidence is required; current RNR/Not Reachable/Not Interested outcomes cannot establish a new handoff.
- The update compares the current assignment/status/disposition/drop/lifecycle fields to prevent stale competing handoffs. It changes only counselorAssigned and counselorAssignedAt, and records an Activity event. It preserves assignedTo, raw status, lifecycle, student identity, and prior history.
- Repeating the same handoff is idempotent. Agents cannot replace another counselor; an explicit Supervisor handoff can change that assignment.
- Fetch Student is a read-only next-student query, never an ownership claim. It searches all eligible owned records before limiting to one. It respects existing lock ownership, callback due times, and RNR/Not Reachable daily allowances. RNR schedule fields do not become a new retry window.

No existing records were assigned, migrated, or cleaned up automatically. The configured database currently has no counselorAssigned students, so the corrected counselor queue is empty until an authorized explicit handoff is performed.

## Eligibility, stages, and history

Active lists require counselor ownership and exclude current/latest Not Interested, terminal or paused lifecycle states, raw lost/dropped/submitted, and dropped/pending-drop markers. Historical Not Interested entries alone do not disqualify a legitimately reopened student. Normal raw in-progress/callback/assigned changes do not remove an already handed-off active student.

Counseling, registration, documents, payments, applications, and visa retain their existing supported states. Progress validation runs before mutation. Unchanged/default profile fields remain editable; changing a dependent phase requires its prerequisite. Registration completion does not invent enrollment or deposit completion. Stage fields and any associated lifecycle marker are saved in the same Lead update. The Registration form sends one save request and refreshes its local student state from the committed response.

The My Students Stage column uses a computed counselorStage based on existing workflow fields and financial records, rather than labelling raw Agent completed as successful student completion. These labels are existing portal sections, not new persisted lifecycle stages. Pending drop and historical rejection/closure remain visibly distinct.

The **Student History** filter allows an owner to read archived records; it does not return them to active queues or authorize closed-student progression. The existing lifecycle API supports an owner's explicit pause/resume. Rejected/terminal reopening remains an explicit Supervisor workflow. Related owned assessment/application/document/payment history remains stored and accessible through guarded reads.

## Page and count consistency

- Home, My Students, Counseling, Registration, Applications, Visa, Assessments and profile/call/interaction actions share counselorAccess.service.
- Counseling tabs and Applications use server-side filtering and counts before pagination. Applications no longer counts only 25 rows. Fetch Student no longer selects arbitrary cached rows or only the first 100 records.
- Registration eligibility requires completed counseling and relevant unfinished workflow, not raw completed. Text search matches literal names/references/email and includes a phone branch only for phone-like inputs.
- Document queues and KPIs share stage eligibility and document classification. Payment list/summary/KPIs use the same owned active lead population; amounts/payment rows remain distinct from student counts. Pending, link-sent and partially-paid retain their separate valid states.
- Callback views and counts reuse the existing latest-interaction resolver with counselor-owned IDs. Stored legacy callbacks are read-only fallbacks when no newer interaction supersedes them. No callback/RNR records or limits were changed.
- Personal counselor reports use owned student populations; Agent/Supervisor report defaults remain unchanged. Linked tasks/alerts are scoped to student ownership; their records are not automatically deleted or reassigned. Assessment completion alerts target the student's current counselor.
- Ownership is checked for alternate reads/exports/selectors and related child-record actions, not just the visible My Students route.

## Verification

Commands:

```text
cd server
npm run test:counselor
node --test test/counselor-portal.test.js test/agent-dashboard-buckets.test.js test/counselor-filters.test.js test/assessment.test.js
node scripts/verify-counselor-portal-readonly.js
node scripts/verify-agent-buckets-readonly.js

cd client
npm run test:assessment
npm run build
```

Positive handoff, transfer, view/edit/call authorization, progression and counts are tested through actual Express routes against isolated real MongoDB records. The phone test creates a browser-originated Call record and does not dial an external number. Browser tests validate the required controls and request contracts with mocked HTTP responses.

The configured-database audit uses authenticated GET requests, disables index/collection creation, does not call login/handoff/write endpoints, and fingerprints student/history/resource records before and after. It checks list/KPI populations, next selection, documents, payments, callback counts, reports and unauthorized registration reads. The live data has one active counselor, zero explicit student handoffs, and 306 unassigned legacy completed records; all those records remain untouched. Positive existing-live-record handoff is intentionally not performed without approval.

## Files changed

Shared services/middleware:

- server/src/services/counselorAccess.service.js
- server/src/services/counselorHandoff.service.js
- server/src/services/counselorStages.service.js
- server/src/middleware/counselorStudent.js
- server/src/services/counselor.ops.service.js

Existing API adapters and counselor-specific guards:

- server/src/routes/counselor.routes.js
- server/src/routes/lead.routes.js
- server/src/routes/lookup.routes.js
- server/src/controllers/counselor.controller.js
- server/src/controllers/lead.controller.js
- server/src/controllers/call.controller.js
- server/src/controllers/dashboard.controller.js
- server/src/controllers/document.controller.js
- server/src/controllers/payment.controller.js
- server/src/controllers/application.controller.js
- server/src/controllers/interaction.controller.js
- server/src/controllers/task.controller.js
- server/src/services/application.service.js
- server/src/services/shortlist.service.js
- server/src/services/interaction.service.js
- server/src/services/document.service.js
- server/src/services/assessment.service.js
- server/src/services/dashboard.service.js
- server/src/services/workqueue.service.js
- server/src/services/task.service.js
- server/src/services/notification.service.js

Client behavior and enum mappings:

- client/src/components/CounselorHandoffButton.jsx
- client/src/components/DispositionPanel.jsx
- client/src/components/CounselorWorkspace.jsx
- client/src/components/counselor/CounselorCallWorkspace.jsx
- client/src/components/counselor/CounselorMyStudents.jsx
- client/src/components/counselor/CounselorCounseling.jsx
- client/src/components/counselor/CounselorApplications.jsx
- client/src/components/counselor/CounselorVisaProcess.jsx
- client/src/components/counselor/CounselorReports.jsx

Tests, audit and documentation:

- server/test/counselor-portal.test.js
- server/test/counselor-filters.test.js (fixtures now explicitly assigned)
- server/test/assessment.test.js (explicit assignment fixtures and transfer notification coverage)
- client/tests/counselor-portal.spec.js
- server/scripts/verify-counselor-portal-readonly.js
- server/package.json (targeted test command)
- docs/counselor-portal-ownership.md
- docs/student-assessment.md (ownership policy updated)
