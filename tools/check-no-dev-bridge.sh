#!/usr/bin/env bash
# Fails if an exported or built app bundle contains the developer bridge.
#   tools/check-no-dev-bridge.sh <folder or bundle file>...
set -euo pipefail
[ $# -gt 0 ] || { echo "usage: $0 <folder or bundle file>..." >&2; exit 2; }
for t in "$@"; do
  [ -e "$t" ] || { echo "not found: $t" >&2; exit 2; }
  # Check the search itself first: this text is in every build.
  grep -rqa "Report a problem" "$t" || { echo "no app bundle found in $t" >&2; exit 2; }
  if grep -rlaE "pref_dev_bridge|127\.0\.0\.1:8765|Developer bridge" "$t"; then
    echo "the developer bridge is in $t" >&2; exit 1
  fi
  echo "no developer bridge in $t"
done
