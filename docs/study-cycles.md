# Study cycles

A **study cycle** is one admission journey for a candidate (for example "Fall 2027"). Applications belong to a cycle. The feature is controlled by `STUDY_CYCLES_ENABLED` and is **off by default**: with the flag off, application creation, uniqueness and every route behave as before, and the cycle API returns 404 `FEATURE_DISABLED`.

## Ownership (unchanged hierarchy)

Agent qualifies → Counselor owns the admission journey → Supervisor oversees and can reassign.

- A cycle has **no owner**. Access always follows the candidate's current owner at request time, so a handover or Supervisor reassignment moves every cycle, application, document and payment with the candidate. The previous owner loses write access immediately.
- Agents keep their lead-management and viewing permissions. They can **read** cycles and applications of their own students but cannot create or change cycles or applications (`ROLE_NOT_PERMITTED`). Shortlist behaviour is unchanged and cannot create applications.
- Documents and payments stay candidate-level under their existing guards. Nothing about them is per cycle.
- Temporary queue claims (`counselorClaimExpiresAt` set) stay separate from permanent ownership.

### Promotion at the first cycle

A queue lease is only a lease. Creating a cycle is the moment a **valid** lease becomes a durable assignment:

| Situation | Result |
|---|---|
| Counselor holds a valid lease (`counselorClaimExpiresAt` in the future) | Promoted: expiry cleared, `ownershipPromotedAt/ByCycle/FromExpiry` recorded. |
| Lease expired (even if nobody else claimed the student) | `409 HANDOFF_REQUIRED`. An explicit Supervisor handoff is needed (Agents cannot hand off once a counselor is recorded). |
| Durable assignment already exists | Unchanged, no promotion. |
| Another counselor is assigned | `403`. |
| Supervisor, student has only a lease | `409 ASSIGN_COUNSELOR_FIRST`: assign a counselor first. |
| Supervisor, durable counselor exists | Allowed; the cycle inherits that owner. |
| Agent | `403 ROLE_NOT_PERMITTED`. |
| Student closed/paused/enrolled | `409`; a Supervisor must reopen the student first. |

Promotion is one compare-and-set on the Lead (assignee, `counselorAssignedAt` and a strictly-future expiry must still match), so two counselors can never both become owners.

**Prerequisite fix (expired leases only):** `counselorHandoff.handoff()` used to return early when a Supervisor assigned the counselor who already held a lease, leaving the lease untouched. It now converts an **expired** lease into a durable assignment (an already-durable assignment is still a no-op). A **live** lease is still refused with `409` ("Release the active queue claim…"), even when the Supervisor names the same counselor. Converting a live lease through a handoff is **deferred** to the transfer-hardening package (Package B); until then the leased counselor makes it durable by creating the first cycle. This is covered by the handoff scenario test.

### Idempotency and recovery

Cycle writes use the existing `WorkflowOperation` journal (`model: 'StudyCycle'`), so every write takes an `Idempotency-Key`, replays return the stored result, and the same key with a different payload is rejected.

Promotion runs immediately before the cycle is saved:

- **Replica set:** both writes sit in one transaction; a failure rolls both back.
- **Standalone MongoDB:** a definite failure, an interrupted commit or recovery of an abandoned receipt calls `compensatePromotion`, which restores the original lease. The compensation data is written to the receipt *before* the promotion. It only reverts while the Lead still names *this* cycle as the promoter and no cycle exists for the student, so a valid promotion is never undone. A retry with a new key adopts an orphaned promotion rather than racing the recovery.
- The residual risk on standalone is a crash between the two writes: the counselor holds durable ownership without a cycle until the receipt lease (30 s) expires and the recovery worker (15 s tick) reverts it, roughly 30-45 s. If the compensation itself fails, the receipt is deliberately left recoverable (never settled as failed) so the worker retries it. The audit script lists such students.

## Cycle lifecycle

Statuses: `Open`, `OnHold`, `Completed`, `Closed`, `Deferred`. Creation is always explicit; a cycle is never inferred from `Lead.intake`.

- One `Open`/`OnHold` cycle per student per target intake (`openKey`, partial unique index).
- `hold`, `resume`, `complete` (no in-progress applications), `close` (reason required, no active applications), `defer`, `reopen` (Supervisor only).
- `kind`: `initial`, `reapplication`, `returning`, `deferral`. A `deferral` cycle must continue an Open/OnHold cycle.
- `defer` requires every application in the cycle to be finished or deferred and a successor `deferral` cycle whose `predecessor` is this cycle; it sets `successorCycle`.
- The target intake can only change while the cycle is Open/OnHold and has no applications.
- Cycle completion/deferral never writes the student's lifecycle stage (`ENROLLED`, `DEFERRED`, `ON_HOLD` would remove the student from every queue).

## Application identity

With the flag on, a new application needs `cycleId`, `programme`, `campus` and `intake {term, year}`, stored as entered with a normalized comparison form (trimmed, case-folded, whitespace collapsed). There is no university programme/campus catalogue.

- Uniqueness scope: student + cycle + university + programme + campus + intake, for active applications (`activeKey` format `v2|…`). Different programmes at the same university are allowed; an exact repeat returns `409 APPLICATION_EXISTS` with the existing application id.
- The application intake must equal the cycle target (`422 INTAKE_CYCLE_MISMATCH`) unless `intakeOverride.reason` (5+ characters) is sent; the override, actor and time are recorded.
- **Legacy applications** (no cycle) keep their id, data and `lead:university` `activeKey` byte-for-byte; nothing is back-filled. A new application next to an unrecorded legacy one is allowed and the response carries a `LEGACY_APPLICATION_UNRECORDED` warning. `PATCH /api/applications/:id/identity` records a legacy application's identity **once** (never overwritten).

## Deferral

`POST /api/applications/:id/defer { successorCycleId, reason? }` (allowed from `Submitted`, `Under Review`, `Offer Received`; identity must be recorded):

1. The predecessor commits as `Deferred` with `successor` set to a deterministic id and `closedAt`/`closureReason`.
2. The journal's delivery step creates the successor (`deferredFrom` set, same programme/campus, intake = successor cycle target, same status) with `$setOnInsert`, then re-syncs the legacy mirror.

No multi-document transaction is used, so behaviour is identical on standalone and replica sets: until delivery completes the response is `202` and the application reports propagation `pending`; retries and the recovery worker finish it. A successor-identity collision found at delivery time is reported as an error for Supervisor review (the pre-check makes it unlikely).

Delivery fences the successor's cycle first (it bumps the cycle's version and requires it to still be Open/OnHold). A concurrent close then fails its version check, and a cycle that was ended by some other route (a manual database edit; no other code path changes a cycle's status) is reported instead of receiving an active application: the receipt stays pending until a Supervisor reopens the cycle, after which the worker finishes the deferral. Closing, completing or deferring a cycle is also refused (`DEFERRAL_PENDING`) while a deferral into it is still prepared, committing or committed but not yet delivered; failed or abandoned receipts do not block.

`Deferred` is not an active status. The legacy mirror treats it like `Withdrawn` (`not-started`), so only the successor counts toward the student's `applicationStatus`.

## API

| Route | Notes |
|---|---|
| `GET/POST /api/leads/:id/study-cycles` | list (with `canWrite`, ownership summary) / create |
| `GET/PATCH /api/leads/:id/study-cycles/:cycleId` | PATCH accepts `label`, `target` |
| `POST …/:cycleId/notes` | append-only notes |
| `POST …/:cycleId/{hold,resume,complete,close,reopen,defer}` | |
| `POST /api/leads/:id/applications` | body now accepts `cycleId, programme, campus, intake, intakeOverride` |
| `POST /api/applications/:id/defer`, `PATCH /api/applications/:id/identity` | |

## Client

The **Study cycles** panel (`StudyCyclePanel.jsx`, fed by `useStudyCycles`) renders above the application list in the Counselor Applications view and renders nothing while the server reports `FEATURE_DISABLED`. Per cycle it offers:

- **Create** (target intake, kind, optional predecessor and label), **Hold / Resume**, **Complete**, **Close…** (reason), **Defer…** (successor deferral cycle) and **Reopen** (Supervisor only; the server enforces it).
- **Notes**: an expandable, append-only list with an "Add note" box (1-1000 characters). Writers only; everyone who can read the cycle can read its notes.
- **Edit…**: label (always) and target intake. The target fields are disabled, with an explanation, unless the cycle is Open/OnHold and has no applications; only changed fields are sent (`PATCH …/study-cycles/:cycleId`).

Every write goes through the shared receipt helper: one `Idempotency-Key` per identical payload, kept across retries and dropped after an acknowledged success. `ApplicationIdentity.jsx` handles recording a legacy application's identity and deferring an application; `ShortlistPanel` collects programme, campus and intake when an application is started.

## Implementation status and tests

**Implemented** (this tree): the cycle model, service, controller and routes; ownership promotion with compare-and-set; the operation-journal integration (`beforeCommit`, compensation on definite failure, interrupted commit and abandoned-receipt recovery, delivery projection); application identity, `v2` active keys, legacy handling, set-once identity and application deferral with its delivery fence; the handoff prerequisite fix (expired leases only; live-lease conversion is deferred); the non-production database guard; the read-only audit and topology scripts; and the client panel, identity block and shortlist fields, including cycle notes and cycle editing. `STUDY_CYCLES_ENABLED` is unset in every environment file in this repository, so the feature is **off**.

**Not changed by design:** documents and payments are not tagged per cycle; Agents cannot create applications while the flag is on; there is no programme/campus catalogue. **Deferred:** a Supervisor handoff does not convert a *live* queue lease (see the prerequisite fix above); that belongs to the transfer-hardening package.

**Tests.** `npm run test:study-cycles` (in `server/`) starts a throwaway standalone `mongod` on a random local port, refuses to run against any other URI, and exercises the real services: 21 scenarios, **21 passing** (2026-11-03). Coverage: flag-off inertness (cycles and applications), Agent restrictions, first-cycle promotion, idempotent replay and key reuse, ownership rules (expired lease, other counselor, Supervisor without a durable owner), closed students, one open cycle per intake, notes, label/target updates and their guards, hold/resume/complete/close/reopen, cycle deferral, close with active applications, `compensatePromotion`, promotion compare-and-set, the recovery worker (`reconcileOne`) for an abandoned receipt and for a committed receipt with lost delivery, the handoff prerequisite fix (expired lease converted, live lease refused, durable assignment untouched), application identity and duplicate rules, intake mismatch and override, legacy warning and set-once identity, and application deferral with replay safety. `mongod` must be installed (set `MONGOD_PATH` if it is not in a standard location); the suite skips itself if it cannot find one. The client production build (`npm run build` in `client/`) passes; the existing large-chunk warning is unrelated.

**Not verified here (remaining before any release):**

- `npm run test:study-cycles` calls the services directly. The notes and edit controls were additionally checked at route level (add/list/order notes, edit label and target, the 409 once applications exist, empty or Agent requests refused; 11 checks over real HTTP against a throwaway in-memory database, run from scripts kept outside the repository). There is still no browser test of the new controls; the client was only compiled by the production build.
- `npm run test:study-cycles` uses a standalone `mongod`. The transactional (replica-set) path was exercised by a separate scenario harness kept outside the repository (60 checks), not by this suite. A crash between the two standalone writes is simulated by writing the receipt and promotion by hand, not by killing a process.
- The deployment manifest in `docs/study-cycles-deployment/` is **superseded**. The release branch ships regenerated file lists, patches and SHA-256 files; use those, not the old ones, for any deployment.
- The live-server checklist, credential rotation and the deployment itself are untouched and still required.

## Deployment and rollback

1. Run `node scripts/inspect-mongo-topology-readonly.js` **on the live server** (same environment as the backend). Treat production as standalone until it says otherwise.
2. Deploy with the flag off. At startup Mongoose creates the empty `studycycles` collection and non-unique `applications` indexes (`cycle_1`, `cycle_1_status_1`); the existing `activeKey_1` index is unchanged.
3. Run `node scripts/audit-application-identity-readonly.js` (reports index state, `activeKey` formats, unrecorded applications and lapsed-lease students who would need a Supervisor handoff). It writes nothing.
4. Supervisors explicitly hand off lapsed-lease students whose counselor should continue.
5. Set `STUDY_CYCLES_ENABLED=true` and restart. Re-run the audit.

Rollback: set the flag to `false` (always safe; data stays). Reverting code is safe until the first identity-scoped (`v2|`) application or first promotion exists; after that only roll back to a build that keeps the dual-format `activeKey` hook, because older code would rewrite a `v2|` key to `lead:university` and could collide.

## Live server verification checklist

Run these **on the live server**, as the user that runs the backend. None of them prints a credential or connection string, and none writes anything. Do not paste the output of `pm2 env`, `printenv` or `cat .env`.

```bash
# 1. Find the backend process (adjust the pattern, or use: pm2 pid <app-name>)
PID=$(pgrep -f "node.*src/server.js" | head -1); echo "pid: $PID"

# 2. NODE_ENV and the feature flags, exactly as the running process sees them
tr '\0' '\n' < /proc/$PID/environ | grep -E '^(NODE_ENV|STUDY_CYCLES_ENABLED|MONGO_ALLOW_REMOTE_INDEX_BUILD)=' || echo "(none of these are set in the process environment)"

# 3. Database host and name only, credentials and options stripped
tr '\0' '\n' < /proc/$PID/environ | grep -E '^MONGODB_URI=' \
  | sed -E 's#^MONGODB_URI=(mongodb(\+srv)?://)([^@/]*@)?#\1***@#; s#\?.*$#?<options hidden>#'
# If nothing prints, the backend falls back to server/.env (the variable is not in the process environment):
grep -E '^[[:space:]]*MONGODB_URI[[:space:]]*=' server/.env \
  | sed -E 's#^[^=]*=[[:space:]]*(mongodb(\+srv)?://)([^@/]*@)?#\1***@#; s#\?.*$#?<options hidden>#'

# 4. Where the running backend is really connected (addresses only)
ss -tnp 2>/dev/null | grep "pid=$PID," | grep -E ':27017' | awk '{print $5}' | sort | uniq -c

# 5. Topology, flag and database name through the SAME environment as the backend
cd server
while IFS= read -r -d '' kv; do case "$kv" in MONGODB_URI=*|NODE_ENV=*|STUDY_CYCLES_ENABLED=*) export "$kv";; esac; done < /proc/$PID/environ
node scripts/inspect-mongo-topology-readonly.js        # prints scheme, host, NODE_ENV, flag, database name, version, topology
node scripts/audit-application-identity-readonly.js    # read-only; fingerprints applications before and after
```

Expected before deployment: `NODE_ENV=production`; the database name is the one you intend (the development copy of this repo uses `tasa_dev`; production historically used `tasa_crm`); topology matches what you assume (standalone is handled); `STUDY_CYCLES_ENABLED` unset or `false`.

## Database safety

- A backend that is not running with `NODE_ENV=production` and whose `MONGODB_URI` is not on this machine starts with `autoIndex` and `autoCreate` **disabled** and logs a warning (`config/database.js`), so loading new models can no longer create collections or indexes on a shared or live database. Set `MONGO_ALLOW_REMOTE_INDEX_BUILD=true` only for a deliberate shared development/staging database. The live server should run with `NODE_ENV=production`.
- Local development should use a local database (for example `mongodb://127.0.0.1:27017/tasa_dev`). Note that a local replica set hides the standalone-only recovery paths; the scenario harness exercised both topologies.
- Deploying this feature creates no indexes beyond those already present if the earlier accidental creation of `studycycles` and the `applications` `cycle_1` / `cycle_1_status_1` indexes is left in place; compare with `Model.diffIndexes()` before deploying.

## Known limitations

- The only cross-document guarantees on standalone MongoDB are the journaled ones above.
- Cycle notes are append-only: they cannot be edited or deleted, and they show a date but not the author's name.
- Document and payment records are not tagged with a cycle.
- Agents cannot create applications while the flag is on (by design).
- Reports and exports that group by application status will show the new `Deferred` value.
