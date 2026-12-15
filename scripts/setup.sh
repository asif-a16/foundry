#!/usr/bin/env bash
# One-time setup per clone (worktrees share it). Safe to re-run.
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"
fail=0
ok()   { echo "ok    $1"; }
miss() { echo "FIX   $1"; fail=1; }
note() { echo "note  $1"; }

git config core.hooksPath .githooks && ok "git hooks on (pre-push guards main)"
git config pull.rebase true && ok "git pull rebases"
command -v node >/dev/null && ok "node $(node --version)" || miss "node missing: install Node 22+"
if command -v gh >/dev/null; then
  gh auth status >/dev/null 2>&1 && ok "gh logged in" || miss "gh not logged in: gh auth login"
else miss "gh missing: https://cli.github.com"; fi
command -v claude >/dev/null && ok "claude found" || note "claude missing: Antigravity PRs get another reviewer"
bash scripts/xreview.sh --which >/dev/null 2>&1 && ok "codex found" || note "codex missing: Claude PRs get another reviewer"
if command -v agy >/dev/null; then
  agy login --status >/dev/null 2>&1 </dev/null && ok "agy signed in" || note "agy not signed in: agy login"
else note "agy missing: Codex PRs get another reviewer (https://antigravity.google/docs/cli/install)"; fi
git ls-remote --exit-code origin brain >/dev/null 2>&1 && ok "brain branch exists" || note "no brain branch: node scripts/brain.mjs init && node scripts/brain.mjs sync"
bash project/setup.sh || fail=1

[ $fail -eq 0 ] && echo "Ready." || echo "Fix the FIX lines, then re-run."
exit $fail
