# Switching the CRM client to a production build

Today nginx forwards every request to the **Vite dev server** (`127.0.0.1:5155`). That exposes dev-only paths
such as `/@fs/…`, adds the HMR WebSocket, and is slow. After this switch nginx serves the built files
directly and forwards only `/api/` to the backend. The backend itself is not changed or restarted.

Placeholders are in CAPS. Replace them as you go:

| Placeholder | Meaning |
|---|---|
| `SERVER` | SSH login, e.g. `user@host` |
| `SITE_FILE` | the current nginx site file, e.g. `/etc/nginx/sites-available/tasa` |
| `SERVER_NAME`, `SSL_CERTIFICATE_PATH`, `SSL_CERTIFICATE_KEY_PATH` | copy them from the current site file |
| `BACKEND_PORT` | the API port (`PORT` in `server/.env`; the code default is 5000) |
| `RELEASE` | a new folder name for every upload, e.g. `2026-11-23-1` |
| `VITE_PM2_NAME` | the pm2 process that runs the Vite dev server today (see `pm2 ls`) |

Nothing here deletes files. Old releases stay in `/var/www/tasa-client/releases/` until you remove them by hand.

## 1. Build (on your machine)

Build from a **clean checkout of the exact commit you ship**, not from a working folder. A working folder
builds whatever uncommitted changes it holds, including other people's work in progress.

```bash
git worktree add --detach ../tasa-build COMMIT_OR_BRANCH   # a separate, clean folder; your working folder is untouched
cd ../tasa-build/client
npm ci
npx vite build            # VITE_API_BASE_URL must NOT be set: the app then calls relative /api/...
                          # VITE_ASSESSMENT_ENABLED must NOT be set until the server has the assessment API:
                          # unset, every assessment entry point is hidden and /student/assessment says "not available yet"
tar -czf ../../release-RELEASE.tar.gz -C dist .              # optional: one file to upload
sha256sum ../../release-RELEASE.tar.gz                       # note it; compare on the server
```

When the release is uploaded: `git worktree remove ../tasa-build` (run from your normal folder).

Result: `client/dist/` (about 3.4 MB: `index.html`, `assets/`, `fonts/`). No sourcemaps are emitted.

## 2. Back up the nginx site (on the server)

```bash
sudo cp SITE_FILE SITE_FILE.bak-$(date +%F-%H%M)
```

## 3. Upload the build (one new folder per release)

```bash
ssh SERVER 'sudo mkdir -p /var/www/tasa-client/releases/RELEASE && sudo chown $USER /var/www/tasa-client/releases/RELEASE'
scp -r client/dist/* SERVER:/var/www/tasa-client/releases/RELEASE/
scp deploy/deploy.sh deploy/rollback.sh SERVER:/var/www/tasa-client/
ssh SERVER 'chmod +x /var/www/tasa-client/*.sh'
```

Or, with the tarball from step 1 (check the sha256 first; it must match the one you noted):

```bash
scp release-RELEASE.tar.gz SERVER:/tmp/
ssh SERVER 'sha256sum /tmp/release-RELEASE.tar.gz && tar -xzf /tmp/release-RELEASE.tar.gz -C /var/www/tasa-client/releases/RELEASE'
```

nginx must be able to read the folder (`sudo chmod -R a+rX /var/www/tasa-client/releases/RELEASE` if needed).

## 4. First time only: install the new nginx site

1. Open `deploy/nginx-site.conf.example` and replace every CAPS placeholder.
   Keep the SSL lines that are in the current site file.
2. Copy it over `SITE_FILE` on the server. Do **not** reload by hand: `deploy.sh` does `nginx -t` first.

Later releases skip this step.

## 5. Go live

```bash
cd /var/www/tasa-client
sudo ./deploy.sh RELEASE
```

It checks `index.html` and `assets/` exist and switches the `current` link. It then runs `nginx -t`, and
reloads nginx only if that passes. It prints the previous release for rollback. If `nginx -t` fails, nothing
is reloaded and the old link is restored.

## 6. Verify (in this order)

- [ ] Log in as an Agent. The dashboard loads, the KPI tiles have numbers, and there's no "Reconnecting…" banner.
- [ ] Log in as a Counselor and as a Supervisor. Their dashboards load.
- [ ] Make one real call: Fetch Next, start, end, save the disposition.
- [ ] Refresh the browser on a deep link (e.g. `/agent/dashboard` or a student page `/leads/<id>`). The same page comes back, not a 404.
- [ ] Open a `/student/assessment?…` link from an invitation. It loads.
- [ ] Upload a document (up to 10 MB). It works.
- [ ] The browser console has no `wss://…?token=` / HMR WebSocket errors.
- [ ] `curl -I https://SERVER_NAME/@fs/etc/passwd` returns **404**.
- [ ] `curl -I https://SERVER_NAME/src/main.jsx` returns **404**.
- [ ] `curl -I https://SERVER_NAME/` shows `Cache-Control: no-cache`. An `/assets/index-*.js` file shows `max-age=31536000, immutable`.

## 7. Roll back

- **After a later release** (a `previous` link exists):
  ```bash
  cd /var/www/tasa-client && sudo ./rollback.sh
  ```
- **First release** (no previous build): put the old nginx site back. The Vite dev server is still running, so
  the old setup works immediately.
  ```bash
  sudo cp SITE_FILE.bak-<date> SITE_FILE && sudo nginx -t && sudo systemctl reload nginx
  ```

## 8. After one good day

```bash
pm2 ls                          # find the Vite dev process (the one serving port 5155)
pm2 stop VITE_PM2_NAME          # stop it; keep it in the list for a week in case you need it
pm2 save
ss -ltnp | grep 5155            # should print nothing now
```

Leave the backend process alone.

## Notes

- **No CSP from nginx.** helmet in the API sends a CSP on API responses only. `index.html` served by nginx has
  none, which is the same as today with the dev server. If one is added later it must allow
  `wss://…grcti.com` (softphone).
- **Rate limiting behind nginx.** The API doesn't set Express `trust proxy`. So the public forms' rate limiter
  (30 per 15 minutes) sees every visitor as `127.0.0.1` and shares one bucket. express-rate-limit also logs an
  `X-Forwarded-For` warning. It most likely behaves the same today through the Vite proxy. The fix is a
  one-line server change (`app.set('trust proxy', 1)`) to make separately.
- **Dev server config.** `client/vite.config.js` now reads `VITE_ALLOWED_HOSTS`. If the dev server is ever run
  on the server with the repo's config, set `VITE_ALLOWED_HOSTS=SERVER_NAME` or the domain gets 403.
