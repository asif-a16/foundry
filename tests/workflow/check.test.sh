#!/usr/bin/env bash
# Guard file: it tests scripts/check.sh, so check-base runs both from one revision.
set -uo pipefail
here="$(git rev-parse --show-toplevel)"
work="$(mktemp -d)" || exit 1; trap 'rm -rf "$work"' EXIT
cd "$work" && git init -q && mkdir -p scripts tests/workflow .githooks project || exit 1
cp "$here/scripts/check.sh" scripts/
touch scripts/a.mjs tests/workflow/a.test.mjs tests/workflow/a.test.sh .githooks/pre-push
echo "exit 3" > project/check.sh
out="$(bash scripts/check.sh 2>&1)"; status=$?
if [ $status = 3 ] && [[ "$out" != *"check passed"* ]]; then echo "ok   project check failure fails the gate"
else echo "FAIL project check failure fails the gate: status $status"; exit 1; fi
# Each kind of workflow test fails the gate, though they run at once and the project check passes.
echo "exit 0" > project/check.sh
gate() { NODE_TEST_CONTEXT=child-v8 bash scripts/check.sh > out 2>&1; }
gate && grep -q "check passed" out && echo "ok   gate passes" || { echo "FAIL gate passes"; cat out; exit 1; }
for t in "a.test.sh:exit 1" "a.test.mjs:throw 1"; do
  f="tests/workflow/${t%%:*}"; echo "${t#*:}" > "$f"
  if gate || grep -q "check passed" out; then echo "FAIL a failing $f fails the gate"; exit 1; else echo "ok   a failing $f fails the gate"; fi
  : > "$f"
done
# Linux and macOS git run only executable hooks.
if git -C "$here" ls-files -s .githooks/pre-push | grep -q '^100755 '; then echo "ok   pre-push hook is executable"
else echo "FAIL pre-push hook is executable"; exit 1; fi
