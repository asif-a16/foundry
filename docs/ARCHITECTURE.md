# Architecture

Decisions only; rules are in `AGENTS.md`, their reasons in `docs/WORKFLOW.md`, detail in tickets and code. What was removed and must not return: [ADR 0005](decisions/0005-lite-core.md).

## Layers
- `foundry.json` lists core and the project files core reads ([ADR 0001](decisions/0001-core-and-project-layers.md)) and, in a generated repo, `base`: the foundry commit it started from.
- AGENTS.md is one file: core above the `<!-- project:` marker, the project's rules below.
- A project owns its core after creation; improvements come back to foundry as ordinary PRs, by hand ([ADR 0003](decisions/0003-core-changes-flow-up.md)).

## Brain
- The `brain` branch holds `TASKS.md` (board), `LOG.md` (the last 100 lines; older ones are in its git history) and `beats.json` (heartbeats).
- An agent is harness and git `user.name`: `claude (Asif)`. Only the recorded agent on the recorded branch resumes a claim or beats it.
- Harness: `--as` (hooks), `BRAIN_AGENT`, `CLAUDECODE`, `CODEX_THREAD_ID`, else Antigravity.
- `watch` and `wait` share one read position per session, so a line is shown once.
- `show` prints only active and next tickets, so its cost stays flat as the project grows.
- `sync` adds, updates and drops unstarted rows; started ones stay.
- On merge, CI marks the PR's ticket `done`, whether it was in review or blocked with that PR recorded, and syncs.

## Worktrees
- `prune` removes a worktree only if its branch was merged and deleted on origin, and it holds no uncommitted or ignored files. A folder in use is kept. Nothing looks for or stops processes.

## Gates
- `check.sh` is the merge gate, locally and in CI. The end-to-end new-project test runs in CI on every PR, locally with `E2E=1`.
- `xreview.sh` posts the review as a PR comment ending in the commit and base it covers; `merge.sh` and the next review read it there.
- `merge.sh` needs a PASS on the head commit, `UI change: no`, green CI, no conflicts and no guard file touched.
- `check-base` runs the gate with the base revision's guard files.

## Generation
- `node scripts/new.mjs <path> "<description>"` creates a repo from foundry's committed HEAD: core, the default project layer and `template/` (starter tickets, plan docs, AGENTS.md's project part).
- It refuses an existing folder or repo, and pushes only after the new repo's `check.sh` passes. `--origin <url>` skips GitHub, for tests.
- New repos are private, in the `asif0xb-projects` organization, whose one self-hosted Windows runner serves them all. Linux CI and foundry's own use GitHub's runners.
- The starter tickets plan the project with the owner, then set up its stack, checks and CI.
