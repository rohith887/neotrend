#!/usr/bin/env bash
# Switch the live client to a release folder. Run ON THE SERVER, as a user allowed to reload nginx:
#
#   sudo ./deploy.sh RELEASE_NAME          # e.g. sudo ./deploy.sh 2026-11-23-1
#
# Expects the built client (the contents of client/dist) in  $BASE/releases/RELEASE_NAME/
# Moves the `current` symlink to it, runs `nginx -t`, and reloads nginx only if the test passes.
# If the test fails, `current` is put back to what it was and nginx is NOT reloaded.
# Prints the previous release so you can roll back (deploy/rollback.sh).
# Deletes nothing: only the `current` / `previous` symlinks are replaced.
set -euo pipefail

BASE="${TASA_CLIENT_BASE:-/var/www/tasa-client}"
RELOAD_CMD="${NGINX_RELOAD_CMD:-systemctl reload nginx}"

REL="${1:-}"
if [ -z "$REL" ]; then
  echo "Usage: $0 RELEASE_NAME   (a folder under $BASE/releases)" >&2
  exit 1
fi
case "$REL" in
  */*|.*) echo "ERROR: release name must be a plain folder name, got '$REL'" >&2; exit 1 ;;
esac

TARGET="$BASE/releases/$REL"
if [ ! -f "$TARGET/index.html" ]; then
  echo "ERROR: $TARGET/index.html not found — upload the contents of client/dist there first." >&2
  exit 1
fi
if [ ! -d "$TARGET/assets" ]; then
  echo "ERROR: $TARGET/assets/ not found — the upload looks incomplete." >&2
  exit 1
fi

# Only read the link if it exists: `readlink -f` on a missing path returns the path itself.
PREV=""
if [ -L "$BASE/current" ]; then PREV="$(readlink -f "$BASE/current")"; fi
TARGET_REAL="$(readlink -f "$TARGET")"
if [ -n "$PREV" ] && [ "$PREV" = "$TARGET_REAL" ]; then
  echo "Release '$REL' is already live. Nothing to do."
  exit 0
fi

# Atomic switch: build the new link beside the old one, then rename it over the old link.
point_current_at() {
  ln -sfn "$1" "$BASE/current.next"
  mv -Tf "$BASE/current.next" "$BASE/current"
}

point_current_at "$TARGET_REAL"

if nginx -t; then
  if [ -n "$PREV" ]; then
    ln -sfn "$PREV" "$BASE/previous.next"
    mv -Tf "$BASE/previous.next" "$BASE/previous"
  fi
  $RELOAD_CMD
  echo
  echo "LIVE:      $TARGET_REAL"
  echo "PREVIOUS:  ${PREV:-none (first release — roll back by restoring the nginx backup, see README)}"
  echo "Roll back with:  sudo $(dirname "$0")/rollback.sh"
else
  echo >&2
  echo "ERROR: nginx -t failed — nginx was NOT reloaded." >&2
  if [ -n "$PREV" ]; then
    point_current_at "$PREV"
    echo "The 'current' link is back on: $PREV" >&2
  else
    echo "There was no previous release; 'current' now points at $TARGET_REAL but nginx is still running its old config." >&2
  fi
  exit 1
fi
