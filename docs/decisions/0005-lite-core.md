# 0005: Lite core

**Status:** accepted · 2026-12-23; supersedes the identity and hook parts of 0004

## Decision
Removed from core, and not to be added back without new evidence that a project needs it:
- **Brain:** follow-ups, fix reservations, log archives, PR-conflict and shared-doc notices, heartbeats, and support for older copies of `brain.mjs`, including `hook.mjs`, which ran main's copy in every worktree.
- **Worktrees:** finding and stopping processes, and saving detached HEADs. A folder in use, or with a detached HEAD, is kept.
- **Harness detection by ancestor process.** Codex sets `CODEX_THREAD_ID`; Antigravity is what remains.
- **Review:** the separate quality pass, dispute marks, rounds three to five, effort scaled by size and path, the local review record, and reading another repo's ticket for an upstream PR.
- **Guarding one section of a TOML file.** `guard.toml` is guarded whole.

## Why
- P4-01, a change to one script, took four full gate runs, five self-review agents and at least three review rounds. The process cost more than the change.
- Later work and blocking bugs fit ordinary tickets; a second mechanism for each needed its own rules, storage and tests.
- Log lines stay in the brain branch's git history, so archives only duplicated them. `merge.sh` already reports conflicts.
- Process hunting was the largest part of `worktree.mjs`, for a case where keeping the folder is enough: a rename fails whole on Windows while a folder is in use, before anything is deleted.
- `merge.sh` already trusts the review comment for the verdict, so a second record of the reviewed commit protected nothing.

- Heartbeats cost a process on every tool call to show what a branch's last commit shows roughly.

## Consequences
- A dead session is noticed by its branch going quiet, not by a stale mark.
- A rule change on main reaches an agent when it merges main, or by a log line.
- An upstream PR says `Ticket: none`, so its body must carry the reason.
- A worktree uses its own `brain.mjs`; a fix reaches it when it takes in main.
- A server left running in a merged worktree keeps running, and its folder stays, until someone stops it.
- An Antigravity command run inside a Codex session is taken for Codex; `BRAIN_AGENT` overrides.
- Small code PRs are now reviewed at high effort, and small docs PRs at medium.
