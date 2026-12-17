#!/usr/bin/env bash
# Bring the app back in step with the website (LLM_WIKI).
#
# Regenerates the design tokens, rewrites CONTRACT_LOCK.json, then checks
# both. Run on the Mac after any LLM_WIKI commit that touches a file listed
# in CONTRACT_LOCK.json. It does not commit: review `git diff` first.
#
#   tools/refresh-contract.sh          # refresh, then check
#   tools/refresh-contract.sh --check  # check only, change nothing
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
# LLM_WIKI and PY usually come from .envrc.local (see .envrc.local.example).
if [ -f "$APP_DIR/.envrc.local" ]; then . "$APP_DIR/.envrc.local"; fi
LLM_WIKI="${LLM_WIKI:?set LLM_WIKI to the LLM_WIKI checkout (e.g. in .envrc.local)}"
PY="${PY:-python3}"

cd "$LLM_WIKI"
export PYTHONPATH=.

tokens=(-m scripts.roomkit.sites.mobile_tokens
        --out-json "$APP_DIR/tokens.generated.json"
        --out-ts "$APP_DIR/src/theme/tokens.ts")

# Reader vectors: the web engine's own answers for search, CSV parsing,
# spread pairing and cite wording. src/reader/contracts tests against them.
vectors_src="reading-room-reader/contract/mobile-vectors.json"
vectors_dst="$APP_DIR/fixtures/reader-vectors.golden.json"

if [[ "${1:-}" != "--check" ]]; then
  "$PY" "${tokens[@]}"
  cp "$vectors_src" "$vectors_dst"
  "$PY" -m scripts.roomkit.sites.mobile_contract write --app-dir "$APP_DIR"
fi

"$PY" "${tokens[@]}" --check
cmp -s "$vectors_src" "$vectors_dst" || { echo "fixtures/reader-vectors.golden.json differs from the engine's vectors" >&2; exit 1; }
"$PY" -m scripts.roomkit.sites.mobile_contract check --app-dir "$APP_DIR"

git -C "$APP_DIR" status --short
