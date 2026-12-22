# Student assessment integration

The supplied assessment form and counselor dossier were moved from `student_assessment/src/components` into `client/src/features/assessment/components`. Definitions, scoring, and scoring reference data now live in `shared/assessment`. The production client does not import the scoring engine, demo dashboard, sample results, or student report screens. The historical prototype is not a deployment target.

## Run and use

Use the existing client and server commands. The server requires Node 20 or newer for the optional HTTP AI adapter. Set `CLIENT_URL` to the actual CRM origin (the client development port is 5155); optionally set `ASSESSMENT_PORTAL_URL` to the externally accessible CRM origin. Both invitation entry and the counselor portal are served by the existing client build. Shared assessment files must be included when deploying the server.

1. Sign in as a counselor, open **My Students**, select a student, and open **Assessments**.
2. Ensure the CRM record has a valid email. Choose an optional deadline and assign the assessment.
3. Copy and manually send the generated invitation link to the student. No external messages are sent automatically.
4. Student opens the link, completes the questionnaire, and submits. Draft answers, the current question and review flags save to the existing assessment record in MongoDB.
5. Counselor refreshes the assessment panel and opens the report; the detailed dossier, raw answers, review notes, and optional AI briefing are available there.

The default deadline is seven days; custom deadlines must be in the next 90 days. An invitation is a bearer credential and authenticates the student through possession of the private link. There is no additional email/phone verification. The invitation is single-use, its hash is stored in MongoDB, and the token is carried in a URL fragment rather than the query string. A seven-day assignment-scoped session is saved in sessionStorage. Resume works in the same browser tab/session; if the session is lost, regenerate the link. Regenerating retains answers and invalidates old sessions. Revoking prevents further access. Submitted responses are immutable; assign a new assessment for a reassessment. Student endpoints never return scores or AI reports.

Student accounts use the existing User and Role models, have no password or SIP extension, and are linked to the Lead via `studentUser`. Creating the first assignment upserts the student role. `npm run seed:student-role` in `server` can create the role ahead of time without resetting the database. Staff account management continues to manage staff; student accounts are provisioned through assignments. Students cannot use the existing shared staff OTP or access APIs guarded only by `protect`.

Counselors can create assessments directly from an authorized student profile without fetching or claiming the student. Creation reuses the existing profile access rules: eligible available students and students the counselor already manages are accessible, while another counselor's live claim/explicit ownership remains protected. Closed or paused students cannot receive a new assessment. Authorization runs on every assignment request, including retries; unauthorized requests return a permission error. Assessment creation does not claim, renew, release, transfer or reassign the student. Existing call/edit and assessment-management operations retain their claim/ownership requirements. Closed history remains readable under the existing history rules. Agent ownership in assignedTo remains unchanged. Student-completion alerts follow the current counselor assignment, while original assessment assignment provenance is preserved. See `docs/counselor-shared-queue.md` for eligibility and claim rules.

The assignment drawer sends an `Idempotency-Key` header for each assignment attempt
and reuses it on retry. A partial unique index on the existing assignment collection
and an atomic upsert prevent concurrent retries from creating duplicate assessments.
Keys are scoped to counselor and lead, stored hashed and bound to the requested
deadline. A server-keyed HMAC recovers the original invitation after a lost response
without storing plaintext tokens. Replays never reset a consumed, regenerated,
revoked or expired invitation. Changing the deadline on an already committed
request returns a conflict rather than silently creating another assessment.
Older clients can continue assigning without this optional header; they do not
receive keyed retry guarantees. No existing records are migrated.

The drawer blocks repeated submits while a request is pending, preserves the
student and deadline on failure, and inserts the confirmed assignment into the
list before refreshing it. A failed list refresh shows a warning that assignment
succeeded, rather than presenting the save as a total failure. Starting a new
assignment explicitly creates a new request key and retains the existing ability
to assign another assessment.

## Scoring and reference data

`reused-v1` retains the supplied frontend engine's rules and thresholds (80 / 65 / 50). Nine dimension weights are 18%, 14%, 14%, 14%, 10%, 10%, 10%, 5%, and 5%. These formulas are existing prototype rules, not newly validated interpretations of the incomplete PDF. A notice accompanies counselor reports. Business review remains necessary before relying on scores for operational decisions.

Integration corrections:

- Fresh assessments start empty, with no sample academic records or psychological preferences.
- Rating questions require an explicit selection.
- Emotional resilience has its own saved field. International readiness averages Q25–Q28 and scales to 100, without double-counting cooking or communication aliases.
- Bachelor's results require percentage or an institution-issued percentage equivalent; raw CGPA is rejected rather than incorrectly compared against percentage thresholds.
- Intake options are generated from the current year.
- Server validation checks choices, selection limits, ratings, required academic inputs, and final submission completeness. Client-supplied scores are ignored.

Country/career reference data and matching logic are reused from the prototype. Destination costs, visa descriptions, and career mappings are illustrative and have not been verified for current accuracy. This is not an admission, visa, employment guarantee, or a clinical assessment. Review those data before using matches as recommendations.

The assessment and scoring version is stored with each assignment, with computed results persisted at submission. Do not edit published `reused-v1` rules in place for production; introduce a new version and retain old definitions/engines for unfinished assignments. This release does not include a question-authoring interface or multiple published versions.

## Optional assessment AI

Configure credentials only in the ignored `server/.env`, then restart the API server. Never add AI keys to `client/vite.config.js` or a `VITE_` environment variable. Student scoring stays in the existing scoring engine; AI only writes the Counselor-only briefing from saved scores.

For direct Gemini, set `ASSESSMENT_AI_PROVIDER=gemini`, `GEMINI_API_KEY`, and optionally `ASSESSMENT_AI_MODEL` (default `gemini-3.5-flash-lite`). The server uses Google's `generateContent` REST API with an `x-goog-api-key` header, system instructions, and a JSON response schema matching the existing report. Blocked, truncated, invalid and failed responses do not replace a previously saved report. See [Google's API reference](https://ai.google.dev/api/generate-content) and [structured output documentation](https://ai.google.dev/gemini-api/docs/generate-content/structured-output).

The existing gateway remains supported: omit `ASSESSMENT_AI_PROVIDER` or set it to `gateway`, then provide both `ASSESSMENT_AI_URL` and `ASSESSMENT_AI_API_KEY`. This URL is a provider-neutral internal HTTP gateway, not a direct Gemini API URL. `ASSESSMENT_AI_MODEL` is optional for gateways. Use HTTPS for an external gateway.

The server POSTs JSON containing `model`, `promptVersion`, `instructions`, `context`, `answers`, and fixed dimension `scores`, with a Bearer API key. Student name, email, mobile, city, and other studentInfo fields are omitted; only degree level and intake are included in context. The gateway must treat all student text as data, not instructions, and return:

```json
{
  "summary": "Counselor briefing",
  "strengths": ["..."],
  "gaps": ["..."],
  "nextSteps": ["..."],
  "discussionQuestions": ["..."]
}
```

AI generation starts after submission when configured. Reports include model/prompt provenance. Timeouts, malformed outputs, and gateway failures do not erase scores or responses; counselors can retry. A pending job interrupted by a server restart can be retried after two minutes. This is an in-process generator with persisted state, not a durable background queue.

## Verification

The flexibility submission correction stores unchecked options as `No`. The
reused form previously sent `Maybe`, which the validator rejected. Older `Maybe`
draft values now normalize to `No` on save or submission; this preserves the
existing score because neither value earned a `Yes` bonus. Arbitrary values are
still rejected, and no existing assessments are migrated or submitted by the
fix itself.

The student UI now has a compact branded layout, answered-question progress,
six section navigation, keyboard-selectable answer cards, associated input
labels, inline submission errors and a responsive layout. Progress counts
answered questions rather than the current question number. Completing the last
question opens a response review; students can edit any answer and return to the
review. Only the final Submit action sends the assessment. Missing responses
return to the first incomplete question, and responses remain in the form.
Selection limits no longer silently replace an earlier answer. Students receive
only the submission confirmation; scores and AI reports remain Counselor-only.

The student screen uses a viewport workspace with a compact header, horizontal
section tabs, question content and a persistent bottom action row. Only the
question area and desktop palette scroll; the action row reserves its own space
and does not overlap answers. Mobile uses the existing MUI Drawer for the palette.
The active section tab stays in view. Numbered questions distinguish answered,
unanswered, current and marked-for-review states using icons and a legend.
Progress counts come from the existing answer validator, including compound
questions. Review flags can be filtered and cleared in the final review.

Review flags are zero-based question indices stored in `AssessmentAssignment.reviewFlags`,
separate from scored answers, using the existing revision-protected draft and submit
APIs. Omitted flags preserve existing flags for older clients; invalid indices are
rejected before saving. No existing records are migrated.

Save & Next waits for a confirmed draft save before advancing. Save & Pause stays
on the form when a save fails. The header shows Saving, Saved with timestamp or
Save failed with Retry; an older save acknowledgement does not claim newer edits
are saved. Saved timestamps come from backend `updatedAt` (or acknowledgement
time for older payloads). Deadlines include seconds, UTC offset and browser timezone.
The existing student GET is called at the deadline and when returning to an
expired tab, using backend `serverTime` to account for clock differences. HTTP 410
locks the form and displays counselor-contact guidance. A failed availability
check pauses editing until Retry succeeds. A 409 response is checked using GET
to distinguish expiry from a draft conflict. Server expiry and 90-day assignment
rules remain unchanged; expired GET responses include the existing deadline for
display, without returning answers or scores.

The Counselor panel uses status cards and filters for active, completed and
archived assessments. An assignment drawer opens only on request; optional
deadlines continue to use the server's seven-day default and 90-day validation.
An invitation card supports copying and regenerating links. Reports have Summary,
Scores, Responses and Review Notes tabs; the existing detailed dossier, AI retry,
review and revoke APIs remain in use. Expired status is a display derived from
the existing deadline, and submitted/reviewed records retain their stored status.
An in-progress card shows the last saved question, rather than claiming an
answered-question percentage from the saved step position.

Files for this correction: `server/src/services/assessmentDefinition.service.js`,
`client/src/features/assessment/StudentAssessmentPage.jsx`,
`client/src/features/assessment/components/AssessmentFlow.jsx`,
`client/src/features/assessment/assessmentProgress.js`,
`client/src/features/assessment/assessment.css`, `server/test/assessment.test.js`,
`client/tests/assessment.spec.js`, and this document.

Additional UI files: `client/src/features/assessment/components/AssessmentReview.jsx`,
`client/src/features/assessment/components/AssessmentReportDialog.jsx`,
`client/src/features/assessment/CounselorAssessments.jsx`, and
`client/tests/counselor-assessments.spec.js`.

Run `npm run test:assessment` from `server` for isolated MongoDB integration tests. MongoDB Memory Server downloads a test MongoDB binary on first use and never connects to the configured CRM database. Run `npm run build` from `client`. Browser tests are in `client/tests/assessment.spec.js` and use mocked APIs with the real reused form; run `npm run test:assessment` from `client` after installing Playwright Chromium.

`client/tests/assessment-api.spec.js` also exercises the actual student UI against
Express and isolated MongoDB for saving, review flags, resuming, submission,
Counselor-only results and expiry. It uses the existing server test dependencies
and never connects to the configured CRM database. The client and server currently
have no lint script or ESLint configuration.
