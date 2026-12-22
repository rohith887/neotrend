# Package A (Study Cycles) deployment manifest, flag OFF

Status: **prepared, not executed.** Nothing here has been deployed, committed, or run against production. `STUDY_CYCLES_ENABLED` stays unset/`false`. Package B is not part of this manifest.

## 0. The central finding

Package A cannot be deployed on its own on top of Git history. `HEAD` is a single "Initial commit", and the code Package A is built on (the idempotent operation journal, the counselor ownership/queue stack, the assessment/counselor UI work) exists **only as uncommitted or untracked files in this working tree**. Package A's runtime closure contains 110 files, of which 63 differ from `HEAD`:

| Group | Files | Meaning |
|---|---|---|
| **Package A (to deploy)** | 32 | New files plus files Package A edited. See section 1. |
| **Baseline prerequisite** | 31 differ from `HEAD`, 47 identical to `HEAD` | Required by Package A but not changed by it. Must already be on the target, byte for byte. See section 2. |

So the deployment is only safe if the target already runs the baseline. That is verified with `verify-baseline.sh` (section 5, step 3). If it reports any `DIFF` or `MISSING`, **stop**: the baseline must be deployed (and approved) first, which is a much larger change than Package A.

## 1. Files to deploy (32), listed in `package-a.files`

**New files (13)**

| File | Purpose |
|---|---|
| server/src/models/StudyCycle.js | cycle model, `openKey` partial unique index |
| server/src/services/studyCycle.service.js | cycles, ownership promotion, compensation |
| server/src/controllers/studyCycle.controller.js | HTTP layer |
| server/src/utils/applicationIdentity.js | identity normalization and `v2` key |
| server/scripts/audit-application-identity-readonly.js | read-only audit |
| server/scripts/inspect-mongo-topology-readonly.js | read-only topology/env report |
| client/src/api/studyCycles.js, client/src/hooks/useStudyCycles.js | client data layer |
| client/src/components/application/StudyCyclePanel.jsx, ApplicationIdentity.jsx | UI |
| docs/study-cycles.md | documentation |

**Existing files edited by Package A (19). Shared-file risk is explained in section 3.**

| File | Git state | Package A change |
|---|---|---|
| server/src/models/Application.js | modified | cycle/identity/deferral fields, `Deferred`, dual-format `activeKey` hook |
| server/src/models/Lead.js | modified | 3 promotion fields |
| server/src/models/WorkflowOperation.js | **untracked** | `StudyCycle` in model enum (1 line) |
| server/src/services/application.service.js | modified | identity, `defer`, `recordIdentity`, Agent block, mirror, delivery fence |
| server/src/services/workflowOperation.service.js | **untracked** | `beforeCommit` hook, compensation calls, StudyCycle delivery |
| server/src/services/counselorStages.service.js | **untracked** | `Deferred` counted as finished (1 line) |
| server/src/services/counselorHandoff.service.js | **untracked** | prerequisite fix: same-counselor handoff converts a lease |
| server/src/middleware/counselorStudent.js | **untracked** | `study-cycles` added to the processing-route test (1 line) |
| server/src/controllers/application.controller.js | modified | pass body; `defer`, `recordIdentity` handlers |
| server/src/routes/lead.routes.js | modified | study-cycle routes |
| server/src/routes/application.routes.js | modified | `defer`, `identity` routes |
| server/src/config/index.js | modified | `studyCycles.enabled` (default off) |
| server/src/config/database.js | modified | non-production remote-DB index/collection guard |
| client/src/api/applications.js | modified | details param, `deferApplication`, `recordApplicationIdentity` |
| client/src/components/application/ApplicationDetailDialog.jsx, ApplicationsPanel.jsx | modified | Deferred status, identity block |
| client/src/components/counselor/CounselorApplications.jsx | modified | cycle panel |
| client/src/components/supervisor/ApplicationsOverview.jsx | modified | Deferred status/tone |
| client/src/components/university/ShortlistPanel.jsx | modified | identity fields in Start Application |
| docs/counselor-shared-queue.md, docs/counselor-application-workflow.md | untracked (whole `docs/`) | notes |

`server/src/models/Referral.js` and `SystemLog.js` have **no diff** and are excluded.

## 2. Dependencies

**Code baseline (31 changed files that must already be on the target; hashes in `baseline.sha256`).** Server: `controllers/lead.controller.js`, `middleware/auth.js`, `models/{Activity,Disposition,Document,Interaction,Payment,Task}.js`, `services/{counselor.ops,counselorAccess,counselorAttention,counselorFetchRules,counselorQueue,disposition,interaction,lifecycle,notification,rnr,shortlist,task,workqueue}.service.js` (the counselor ones untracked), `utils/{ApiError,dateTime,agentLeadBucketRules}.js`. Client: `api/{client,counselor,leads,storage}.js`, `context/CacheContext.jsx`, `hooks/useApplications.js`, `ui/mui/FilterSelect.jsx`. The remaining 47 baseline files are identical to `HEAD`.

**npm:** none new. Package A imports only `mongoose`, `express`, `dotenv`, `react`, `react-router-dom`, `@mui/material`, `@mui/icons-material` (all in `HEAD`'s package.json) and the built-in `crypto`. No `npm install` is needed for Package A. Do **not** run it just because the working tree's package.json files differ (those are unrelated changes).

**Runtime:** Node with `node:crypto`; Mongoose 8.x (the code relies on `transactionAsyncLocalStorage`, already used by the journal); MongoDB with no transaction requirement (standalone is supported).

**Schema / index / configuration / migration**

- No data migration and no backfill.
- Collections/indexes Package A needs **already exist on production** (created earlier by a development backend): `studycycles` (`lead_1`, `status_1`, `lead_1_createdAt_-1`, unique partial `openKey_1`) and `applications` indexes `cycle_1`, `cycle_1_status_1`. `activeKey_1` is unchanged. Deploying with `NODE_ENV=production` therefore creates nothing for Package A.
- Pre-existing, unrelated: startup will also log (not apply) index problems for `referrals` (two `$ne` partial indexes MongoDB rejects, one missing) and `systemlogs` (TTL declared, live index has none). Do not touch them as part of this deployment.
- Configuration: **no new required variable.** `STUDY_CYCLES_ENABLED` must be unset or `false`. `NODE_ENV` must be `production` on the live server (otherwise the new database guard disables automatic index/collection creation when the database is not local). Optional: `MONGO_ALLOW_REMOTE_INDEX_BUILD` (leave unset).
- Optional documentation only: add `STUDY_CYCLES_ENABLED=false` to `server/.env.example` (that file has unrelated edits, so it is not in the deploy list).

## 3. Shared-file risks (why selective deployment is unsafe)

Every file in section 1 that existed before Package A also carries **unrelated user changes**; git cannot tell whose hunks are whose, and several files are untracked, so there is no pre-Package-A snapshot to diff against. Keyword-based estimate of hunks vs `HEAD` (approximate):

| File | Package A hunks | Other hunks |
|---|---|---|
| application.service.js | ~18 | ~27 |
| application.controller.js | ~2 | ~9 |
| models/Application.js, Lead.js | 3 / 1 | 3 / 3 |
| lead.routes.js | 2 | 1 |
| ApplicationDetailDialog.jsx / ApplicationsPanel.jsx | 5 / 1 | 22 / 18 |
| CounselorApplications.jsx | 2 | 17 |
| ShortlistPanel.jsx | 6 | 16 |
| api/applications.js | 2 | 4 |
| config/index.js, config/database.js, application.routes.js, ApplicationsOverview.jsx | all | 0 |
| 5 untracked server files (journal model/service, stages, handoff, counselorStudent) | a few lines each inside whole user files | the rest |

Consequences:

1. These files can only be deployed **whole**. Deploying them brings along the user's other changes in the same files, which is safe only if the target already has those (the baseline check proves it, section 5 step 3).
2. `counselorHandoff.service.js` carries a behaviour change on production (a Supervisor handoff to the counselor who already holds a lease now makes it durable). It is approved, and it is active even with the flag off.
3. `config/database.js` changes startup behaviour independent of the flag (guard described above). It only matters when `NODE_ENV` is not `production` and the host is not local.
4. With the flag off, the visible effects of Package A are: one extra `GET .../study-cycles` per Applications view returning 404 `FEATURE_DISABLED` (harmless, expected, shows in the browser console), `cycle: null` on application list rows, and `Deferred` as a known (unreachable) status value.

**Recommended way to remove the ambiguity (needs your approval; nothing done):** commit the baseline as its own commit(s) on a new branch, then commit Package A as a separate commit, and deploy by commit hash. That makes "Package A only" a reviewable `git diff baseline..packageA`. I have not committed anything.

## 4. Explicitly excluded (unrelated to Package A)

Do not deploy these as part of Package A: every other modified/untracked file, including `shared/` and `client/src/features/assessment` plus the server assessment files (assessment feature), the counselor workspace and telephony UI files (`client/src/components/*`, `telephony/browserPhone.js`, `pages/*`, `App.jsx`, `context/AgentContext.jsx`), `server/tests/**` (deleted, stay deleted), `server/package*.json`, `client/package*.json`, `client/vite.config.js`, `client/playwright.config.js`, `server/.env.example`, `.gstack` files, the other docs, and `server/.env` (never deploy). `Referral.js` and `SystemLog.js` are untouched.

## 5. Flag-off deployment procedure

Placeholders: `<ROOT>` deployment root on the server (contains `server/` and `client/`), `<APP>` process name. Run read-only checks as the backend's user. Never paste `printenv`, `pm2 env` or `.env`.

**On this machine (no production contact)**

```bash
cd /c/Users/Rohith/Desktop/tasa
bash docs/study-cycles-deployment/verify-files.sh      # expect: identical: 32 | different: 0 | missing: 0
tar -czf package-a.tgz -T docs/study-cycles-deployment/package-a.files docs/study-cycles-deployment
```

**On the live server**

1. **Live checklist** from `docs/study-cycles.md` ("Live server verification checklist"): `NODE_ENV=production`, database name, topology, flag unset/false. Stop if any fails.
2. **Gates:** `FREEPBX_PROVISIONING_TOKEN` and the production MongoDB credential rotated and verified; scope approved.
3. **Baseline check.** Extract only the manifest folder, then verify:
   ```bash
   cd <ROOT> && tar -xzf /path/package-a.tgz docs/study-cycles-deployment
   bash docs/study-cycles-deployment/verify-baseline.sh   # must end: different: 0 | missing: 0
   ```
   Any `DIFF`/`MISSING` means the baseline is not on the server: stop.
4. **Back up** the 32 target files that already exist (and optionally a read-only `mongodump` of `applications`, `leads`, `workflowoperations` using the server's own environment, not a pasted URI):
   ```bash
   tar -czf ~/pre-package-a-$(date +%F-%H%M).tgz $(while read f; do [ -f "$f" ] && echo "$f"; done < docs/study-cycles-deployment/package-a.files)
   ```
5. **Copy** the 32 files, then confirm the copy:
   ```bash
   tar -xzf /path/package-a.tgz -C <ROOT>
   bash docs/study-cycles-deployment/verify-files.sh      # must end: different: 0 | missing: 0
   ```
6. **Restart the backend only** (`pm2 restart <APP>` or your service manager). No `npm install`. Client: if the live site serves a build, run `cd client && npm run build` and publish `dist` your usual way; if it serves the Vite dev server (as observed earlier) the changed source files are picked up on request, but that setup is the cause of the earlier 500s and should be replaced by a build.
7. Do **not** set `STUDY_CYCLES_ENABLED`.

## 6. Post-deployment checks (all read-only)

1. Process environment still shows the flag off: `tr '\0' '\n' < /proc/$PID/environ | grep '^STUDY_CYCLES_ENABLED='` prints nothing or `=false`.
2. Startup log: one `MongoDB connected: <host>/<db>` line and **no** `[database]` warning (a warning means `NODE_ENV` is not `production`).
3. Cycle API is inert: `curl -s -H "Authorization: Bearer $TOKEN" https://<site>/api/leads/<existing-lead-id>/study-cycles` returns HTTP 404 with `"code":"FEATURE_DISABLED"`.
4. Legacy reads unchanged: `GET /api/leads/<id>/applications` returns 200 with the same rows (plus `cycle: null`); the Applications tab and the Start Application dialog look as before (one expected 404 in the console).
5. `cd <ROOT>/server && node scripts/audit-application-identity-readonly.js` shows `activeKey` index unchanged, formats `legacy` only (no `v2`), and `database unchanged by this audit: true`.
6. No schema drift from this deployment: collection and index lists for `applications` and `studycycles` are the same as before (section 2 lists them).
7. Smoke test of existing behaviour with a **non-production** or approved test record only; do not create test data in production without approval.

Local evidence for "legacy behaviour unchanged, flag off": `flag-off-regression` (19 checks) passed on 2026-11-02: legacy create/duplicate rule/agent create/update/submit/withdraw/list/mirror unchanged, every cycle entry point returns `FEATURE_DISABLED`, no promotion, no cycle created.

## 7. Rollback

Restore the backup tarball from step 4 and restart. Safe at any time while the flag is off: no Package A data exists (no cycles, no `v2` keys, no promotions), and the two index sets above are inert. The handoff prerequisite fix reverts with its file.

## 8. Not done / needs your action

Live checklist, credential rotation, baseline verification on the server, the decision between file copy and baseline-then-Package-A commits, and the deployment itself.
