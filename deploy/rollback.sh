#!/usr/bin/env bash
# Point the live client back at the previous release. Run ON THE SERVER:
#
#   sudo ./rollback.sh
#
# Swaps the `current` and `previous` symlinks, runs `nginx -t`, reloads nginx only if the test passes.
# Running it twice swaps back. Deletes nothing.
set -euo pipefail

BASE="${TASA_CLIENT_BASE:-/var/www/tasa-client}"
RELOAD_CMD="${NGINX_RELOAD_CMD:-systemctl reload nginx}"

# Only read a link if it exists: `readlink -f` on a missing path returns the path itself.
PREV=""; CUR=""
if [ -L "$BASE/previous" ]; then PREV="$(readlink -f "$BASE/previous")"; fi
if [ -L "$BASE/current" ]; then CUR="$(readlink -f "$BASE/current")"; fi

if [ -z "$PREV" ] || [ ! -f "$PREV/index.html" ]; then
  echo "ERROR: no usable previous release ($BASE/previous)." >&2
  echo "If this was the first release, restore the nginx backup instead (see deploy/README.md, Rollback)." >&2
  exit 1
fi

point() {
  ln -sfn "$2" "$BASE/$1.next"
  mv -Tf "$BASE/$1.next" "$BASE/$1"
}

point current "$PREV"

if nginx -t; then
  [ -n "$CUR" ] && point previous "$CUR"
  $RELOAD_CMD
  echo
  echo "ROLLED BACK. LIVE: $PREV"
  echo "The release you left is now 'previous': ${CUR:-none}"
else
  echo >&2
  echo "ERROR: nginx -t failed — nginx was NOT reloaded." >&2
  if [ -n "$CUR" ]; then
    point current "$CUR"
    echo "The 'current' link is back on: $CUR" >&2
  fi
  exit 1
fi
