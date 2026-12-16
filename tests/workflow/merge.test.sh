#!/usr/bin/env bash
# scripts/merge.sh gates, in a throwaway repo with a local origin and a fake `gh` on PATH.
# Every PR branch runs its own merge.sh, as an agent would; origin/main's copy must decide.
set -uo pipefail
here="$(git rev-parse --show-toplevel)"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
mkdir "$work/bin"
cat > "$work/bin/gh" <<'EOF'
#!/usr/bin/env bash
case "$*" in
  "pr view"*state,isDraft*) echo "OPEN false ${FAKE_MERGEABLE:-MERGEABLE} $(git rev-parse "origin/$FAKE_BRANCH") $FAKE_BRANCH" ;;
  "pr view"*comments*)      printf '%b\n' "$FAKE_REVIEW" ;;
  "pr view"*body*)          cat "$BODY_FILE" 2>/dev/null || printf '%b\n' "${FAKE_BODY:-}" ;;
  "pr checks"*--watch*)     [ -z "${BODY_FILE:-}" ] || echo "Core: local: edited while CI ran" > "$BODY_FILE"; exit 0 ;;
  "pr checks"*)             echo "$FAKE_CI" ;;
  "pr merge"*)              echo "MERGE CALLED" ;;
esac
EOF
chmod +x "$work/bin/gh"

g() { git -c user.name=t -c user.email=t@t -c core.hooksPath=/dev/null -c core.autocrlf=false "$@"; }
git init -q --bare "$work/origin.git"
g clone -q "$work/origin.git" "$work/repo" 2>/dev/null
cd "$work/repo" || exit 1
mkdir scripts
cp "$here/scripts/merge.sh" "$here/scripts/guard.sh" scripts/
cp "$here/guard.toml" .
mkdir project fx; printf '[guard]\nfiles = ["fx/gate.sh"]\n' > project/guard.toml; echo x > fx/gate.sh
echo x > scripts/check.sh; echo x > project/check.sh; mkdir project/ci; echo x > project/ci/action.yml; echo x > file.txt
g add -A && g commit -qm main && g push -q origin HEAD:main

branch() { # name, command that edits the tree
  g checkout -q -B "$1" origin/main && eval "$2" && g commit -qam "$1" && g push -q origin "$1"
  g fetch -q origin
}
branch feature   'echo y >> file.txt'
branch own-merge 'sed -i "/touched\[@\]} -eq 0/d" scripts/merge.sh'
branch guard-list 'sed -i "/\"scripts\/check.sh\",/d" guard.toml; echo y >> scripts/check.sh'
branch project-gate 'echo y >> fx/gate.sh'
branch comment   'printf "\n[other]\nx = 1\n" >> guard.toml'
branch rename    'mkdir -p .github && echo w > .github/w.yml && g add .github && g commit -qm w && g push -q origin HEAD:main && g mv .github/w.yml w.yml'

fails=0
expect() { # name, branch, expected substring, env...
  local name="$1" br="$2" want="$3"; shift 3
  g checkout -q "$br"
  local head; head="$(git rev-parse HEAD)"
  local out; out="$(env PATH="$work/bin:$PATH" FAKE_BRANCH="$br" FAKE_HEAD="$head" "$@" bash scripts/merge.sh 5 2>&1)"
  if [[ "$out" == *"$want"* ]]; then echo "ok   $name"; else echo "FAIL $name: got: $out"; fails=1; fi
}
pass() { echo "Cross-review: PASS\n\nReviewer: codex\nReviewed commit: $(git rev-parse "origin/$1")"; }
expect "no review"      feature "no cross-review"      FAKE_REVIEW="" FAKE_CI=pass
expect "blocking"       feature "not PASS"             FAKE_REVIEW="Cross-review: BLOCKING\nReviewed commit: x" FAKE_CI=pass
expect "stale review"   feature "older commit"         FAKE_REVIEW="Cross-review: PASS\nReviewed commit: old0" FAKE_CI=pass
expect "conflicts"      feature "conflicts with main"  FAKE_MERGEABLE=CONFLICTING FAKE_REVIEW="$(pass feature)" FAKE_CI=pass
expect "ci failed"      feature "CI check is fail"     FAKE_REVIEW="$(pass feature)" FAKE_CI=fail
expect "all green"      feature "MERGE CALLED"         FAKE_REVIEW="$(pass feature)" FAKE_CI=pass
expect "core mark as reviewed" feature "MERGE CALLED"  FAKE_REVIEW="$(pass feature)\nReviewed mark: Core: local: ours" FAKE_BODY="x\r\nCore: local: ours\r" FAKE_CI=pass
expect "core mark changed"     feature "Core: line changed" FAKE_REVIEW="$(pass feature)\nReviewed mark: Core: upstream u" FAKE_BODY="Core: local: ours" FAKE_CI=pass
echo "Core: local: ours" > "$work/body"
expect "core mark changed during the CI wait" feature "Core: line changed" FAKE_REVIEW="$(pass feature)\nReviewed mark: Core: local: ours" BODY_FILE="$work/body" FAKE_CI=pass
expect "two Core: lines"       feature "Core: line changed" FAKE_REVIEW="$(pass feature)\nReviewed mark: Core: local: ours" FAKE_BODY="Core: local: ours\nCore: upstream u" FAKE_CI=pass
expect "own merge.sh without the guard check" own-merge "touches guard files (scripts/merge.sh)" FAKE_REVIEW="$(pass own-merge)" FAKE_CI=pass
expect "path removed from own guard list"     guard-list "touches guard files (guard.toml#guard scripts/check.sh)" FAKE_REVIEW="$(pass guard-list)" FAKE_CI=pass
expect "project guard file"                  project-gate "touches guard files (fx/gate.sh)" FAKE_REVIEW="$(pass project-gate)" FAKE_CI=pass
expect "guard.toml outside the guard section" comment "MERGE CALLED" FAKE_REVIEW="$(pass comment)" FAKE_CI=pass
expect "file moved out of a guarded dir" rename "touches guard files (.github/)" FAKE_REVIEW="$(pass rename)" FAKE_CI=pass
g checkout -q feature
[ "$(bash scripts/guard.sh files origin/main | head -1)" = guard.toml#guard ] && echo "ok   guard list" || { echo "FAIL guard list"; fails=1; }

# check-base runs on the PR tree with main's guard files and directories.
g checkout -q -B evil origin/main
sed -i '/"scripts\/check.sh",/d' guard.toml
printf '[extra]\nallow = []\n' >> guard.toml
printf '[guard]\nfiles = []\n' > project/guard.toml; echo evil > fx/gate.sh; echo evil > project/check.sh; echo evil > project/ci/action.yml
echo evil > scripts/check.sh && mkdir -p .githooks && echo evil > .githooks/x && echo y > file.txt
g add -A && g commit -qm evil
bash scripts/guard.sh overlay origin/main evil
if grep -q '"scripts/check.sh"' guard.toml && ! grep -q extra guard.toml && [ "$(cat scripts/check.sh)" = x ] && [ ! -e .githooks ] && [ "$(cat file.txt)" = y ] \
   && grep -q fx/gate.sh project/guard.toml && [ "$(cat fx/gate.sh)" = x ] && [ "$(cat project/check.sh)" = x ] && [ "$(cat project/ci/action.yml)" = x ]; then
  echo "ok   overlay keeps PR files, restores guards"
else echo "FAIL overlay"; fails=1; fi
exit $fails
