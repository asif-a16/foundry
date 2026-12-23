#!/usr/bin/env bash
# Merge gate: must pass locally before a PR, and in CI.
#   bash scripts/check.sh          # E2E=1 adds the end-to-end new-project test, which CI always runs
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
for f in scripts/*.mjs; do node --check "$f"; done
for f in scripts/*.sh project/*.sh tests/workflow/*.sh .githooks/pre-push; do bash -n "$f"; done
logs="$(mktemp -d)"; trap 'rm -rf "$logs"' EXIT
pids=()
for t in tests/workflow/*.test.sh; do bash "$t" > "$logs/$(basename "$t")" 2>&1 & pids+=($!); done
failed=0
# Inside another node --test (new.test.mjs) this variable makes node skip every file and exit 0.
env -u NODE_TEST_CONTEXT node --test tests/workflow/*.test.mjs || failed=1
for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
cat "$logs"/*
[ "$failed" = 0 ] || { echo "check failed" >&2; exit 1; }
bash project/check.sh
echo "check passed"
