#!/usr/bin/env bash
# The only way agents merge: no guard files touched, latest cross-review is PASS for the
# current head commit, every `check` status is green, no conflicts.
#   bash scripts/merge.sh <pr>
# Always runs origin/main's copy with origin/main's guard list (scripts/guard.sh), so a PR
# cannot edit its way past these gates.
set -euo pipefail

if [ -z "${MERGE_SH_FROM_MAIN:-}" ]; then
  git fetch -q origin main
  MERGE_SH_FROM_MAIN=1 exec bash -c "$(git show origin/main:scripts/merge.sh)" merge.sh "$@"
fi

# shellcheck source=guard.sh
source <(git show origin/main:scripts/guard.sh)

PR="${1:?usage: merge.sh <pr>}"
fail() { echo "not merging PR #$PR: $*" >&2; exit 1; }

read -r STATE DRAFT MERGEABLE HEAD BRANCH < <(gh pr view "$PR" --json state,isDraft,mergeable,headRefOid,headRefName \
  --jq '"\(.state) \(.isDraft) \(.mergeable) \(.headRefOid) \(.headRefName)"')
[ "$STATE" = OPEN ] || fail "state is $STATE"
[ "$DRAFT" = false ] || fail "draft"

git fetch -q origin "$BRANCH"
[ "$(git rev-parse FETCH_HEAD)" = "$HEAD" ] || fail "origin/$BRANCH is not the PR head $HEAD: wait and re-run"
BASE="$(git merge-base origin/main "$HEAD")"
mapfile -t touched < <(guard_touched origin/main "$BASE" "$HEAD")
[ ${#touched[@]} -eq 0 ] || fail "it touches guard files (${touched[*]}). Agents never merge these: hand it to the owner, who merges it on GitHub (node scripts/brain.mjs set <id> blocked --q \"guard-file PR #$PR: owner merges by hand\")"

[ "$MERGEABLE" != CONFLICTING ] || fail "conflicts with main: git merge origin/main, resolve, push, re-run xreview.sh"

REVIEW="$(gh pr view "$PR" --json comments \
  --jq '[.comments[] | select(.body | startswith("Cross-review:"))] | last | .body // ""')"
[ -n "$REVIEW" ] || fail "no cross-review: bash scripts/xreview.sh $PR"
case "$REVIEW" in "Cross-review: PASS"*) ;; *) fail "latest cross-review is not PASS";; esac
grep -q "Reviewed commit: $HEAD" <<<"$REVIEW" || fail "cross-review is for an older commit: re-run xreview.sh $PR"
# A core change's upstream-or-local mark (scripts/upstream.mjs) is part of what was reviewed.
if REVIEWED_MARK="$(grep -m1 '^Reviewed mark: ' <<<"$REVIEW")"; then
  MARK="$(gh pr view "$PR" --json body --jq .body | { grep -m1 '^Core:' || true; } | tr -d '\r')"
  [ "$REVIEWED_MARK" = "Reviewed mark: $MARK" ] || fail "the Core: line changed since the cross-review: re-run xreview.sh $PR"
fi

# Statuses register a few seconds after a push. `check` runs on PR code, `check-base` from main.
ci() { gh pr checks "$PR" --json name,bucket --jq '[.[] | select(.name | startswith("check"))] | if length == 0 then "" elif all(.bucket == "pass") then "pass" elif any(.bucket == "pending") then "pending" else "fail" end' 2>/dev/null || true; }
for _ in $(seq 24); do [ -n "$(ci)" ] && break; sleep 5; done
[ -n "$(ci)" ] || fail "no 'check' CI job on this PR"
gh pr checks "$PR" --watch >/dev/null 2>&1 || true
[ "$(ci)" = pass ] || fail "CI check is $(ci): gh pr checks $PR"

gh pr merge "$PR" --merge --delete-branch --match-head-commit "$HEAD"
echo "merged PR #$PR"
