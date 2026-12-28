#!/usr/bin/env bash
# .harness/init.sh — the gate. Run it before editing anything.
#   0  HARNESS GATE: OPEN     proceed
#   1  HARNESS GATE: CLOSED   a check failed; fix it and rerun
#   2  HARNESS GATE: BROKEN   the harness itself is incomplete
# No network and no installs. Logs go to .harness/.logs/ (ignored by git).
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 2

LOGS=.harness/.logs
mkdir -p "$LOGS"
failures=0

check() { # check "<label>" <command...>
  local label="$1" log="$LOGS/${1//[^a-zA-Z0-9]/-}.log"
  shift
  if "$@" >"$log" 2>&1; then
    echo "✓ $label"
  else
    echo "✗ $label — see $log" >&2
    failures=$((failures + 1))
  fi
}

for path in AGENT.md features.json agents/orchestrator.md agents/coder.md agents/reviewer.md progress/history.md; do
  if [[ ! -s ".harness/$path" ]]; then
    echo "✗ missing or empty .harness/$path" >&2
    echo "HARNESS GATE: BROKEN"
    exit 2
  fi
done
echo "✓ harness files present"

if command -v node >/dev/null 2>&1; then
  for file in .harness/features*.json; do
    check "$(basename "$file") is valid JSON" node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8").replace(/^\uFEFF/, ""))' "$file"
  done
fi

# --- project checks -----------------------------------------------------------
check "dependencias instaladas" test -d node_modules/chess.js
check "tipos" bun run check
check "pruebas" bun test

# --- verdict ------------------------------------------------------------------
[[ -z "$(git status --porcelain 2>/dev/null)" ]] || echo "! working tree has uncommitted changes (informational)"
if ((failures == 0)); then
  echo "HARNESS GATE: OPEN"
else
  echo "HARNESS GATE: CLOSED — $failures failing check(s)"
  exit 1
fi
