#!/usr/bin/env bash
# Read-only. Prints OK / DIFF / MISSING per file. Never prints file contents or secrets.
# Usage (from the repository root on the machine being checked): bash docs/study-cycles-deployment/verify-baseline.sh
cd "$(dirname "$0")/../.." || exit 1
list="docs/study-cycles-deployment/baseline.sha256"
ok=0; diff=0; miss=0
while read -r first second third; do
  case "$first" in \#*|'') continue;; esac
  if [ "baseline" = "files" ]; then want="$first"; f="$second"; else want="$first"; f="$third"; fi
  if [ ! -f "$f" ]; then echo "MISSING  $f"; miss=$((miss+1)); continue; fi
  got=$(tr -d '\r' < "$f" | sha256sum | cut -d' ' -f1)
  if [ "$got" = "$want" ]; then ok=$((ok+1)); else echo "DIFF     $f"; diff=$((diff+1)); fi
done < "$list"
echo "identical: $ok | different: $diff | missing: $miss"
[ "$diff" -eq 0 ] && [ "$miss" -eq 0 ]
