# Architecture

Decisions only; detail lives in tickets and code.

## Two layers
- **Core:** tooling and rules identical in every repo: brain, worktrees, cross-review, merge gate, guard overlay, hooks, `/work`, the generic part of AGENTS.md, ticket and ADR templates, `docs/WORKFLOW.md`. `foundry.json` lists its files and carries the core version ([ADR 0001](decisions/0001-core-and-project-layers.md)).
- **Project layer:** everything else, starting as foundry's defaults: VISION, ARCHITECTURE, ROADMAP, tickets, ADRs, and the values core files read from `project/`: extra checks, tool checks, guard files, review foundation paths and checklist, CI setup.
- AGENTS.md is one file: core above the `<!-- project:` marker, the project's own rules below it.
- Core files read project values from the project layer; they are never edited per project. A test fails if a core file names a project path.

## Brain
- A `brain` branch with the board, log and heartbeats, written with git plumbing and retried on races. Never checked out.
- Hooks run main's copy of `brain.mjs`, so fixes reach every worktree at once.
- Follow-ups target a ticket or a phase, are printed by `claim` for the ticket and its phase, and stay open until closed with a reason, which goes to the log. They live in `beats.json` under `followups`, because older `brain.mjs` copies rewrite only the files they know.
- What agents load by default stays small as the project grows: active tickets, a summary of finished phases, recent log (P0-02, P0-03).
- `show` lists doing, blocked and review tickets, the next three claimable ones, one count line per finished phase and the recent log; `show --all` lists every ticket.
- `sync` makes board rows follow the ticket specs on main: it adds new ones, updates unstarted ones, and removes unstarted, unowned rows whose spec was deleted. Started tickets and reserved fix rows stay.
- The log is short-term messaging; lasting decisions go to ADRs or ARCHITECTURE.
- Every brain write bounds `LOG.md` to the recent log, moves older lines unchanged to monthly `LOG-YYYY-MM.md` archives on the brain branch, and deletes heartbeats of done tickets. Archives dropped by an older `brain.mjs` copy are restored before more lines are archived.

## Harnesses
- Claude Code, Codex and Google Antigravity are equal: each reads AGENTS.md, runs the brain hooks, authors and reviews. Claude Code and Antigravity have `/work`; Codex follows the worker loop by hand.
- A PR is reviewed by a harness other than its author's when one is available, else by a fresh session of the author's.

## Gates
- `check.sh` is the merge gate, locally and in CI.
- Cross-review by another harness (Harnesses), blocking only on P0/P1 this PR introduced; re-reviews block only on the delta.
- `merge.sh` merges only with a PASS review of the head commit, green CI and no conflicts, and never a PR touching a guard file.
- `check-base` runs the gate with the base revision's guard files, so a PR cannot weaken its own check.

## Generation
- A foundry command creates a repo from a name and a description: core, the default project layer and the starter tickets. Foundry holds no stack templates.
- The starter tickets specialise the repo: planning with the owner, then the stack's empty project, checks and CI in the project layer.
- Creation ends with the repo pushed, the brain initialised and synced, and CI green.

## Upgrade
- An `upgrade` command in a generated repo replaces core files with a foundry release, as a normal PR through the normal gates ([ADR 0002](decisions/0002-upgrade-from-release-tags.md)).
- A release is a foundry tag `v<version>` on a commit whose `foundry.json` carries that version.

## CI
- The check workflows run the project's CI setup (`project/ci`) before `check.sh`.
- Workflows pick runners from repo variables `LINUX_RUNNER` and `WINDOWS_RUNNER`; unset, GitHub-hosted runners.
