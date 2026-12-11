#!/usr/bin/env bash
# Merge gate: must pass locally before a PR, and in CI.
#   bash scripts/check.sh
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
for f in scripts/*.mjs; do node --check "$f"; done
for f in scripts/*.sh project/*.sh tests/workflow/*.sh .githooks/pre-push; do bash -n "$f"; done
node --test tests/workflow/*.test.mjs
for t in tests/workflow/*.test.sh; do bash "$t"; done
bash project/check.sh
echo "check passed"
