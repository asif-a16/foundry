# Architecture

Decisions only; detail lives in tickets and code.

## Two layers
- **Core:** tooling and rules every repo starts with: brain, worktrees, cross-review, merge gate, guard overlay, hooks, `/work`, the generic part of AGENTS.md, ticket and ADR templates, `docs/WORKFLOW.md`. `foundry.json` lists its files ([ADR 0001](decisions/0001-core-and-project-layers.md)) and, in a generated repo, the foundry commit it started from ([ADR 0003](decisions/0003-core-changes-flow-up.md)).
- **Project layer:** everything else, starting as foundry's defaults: VISION, ARCHITECTURE, ROADMAP, tickets, ADRs, and the values core files read from `project/`: extra checks, tool checks, guard files, review foundation paths and checklist, CI setup.
- AGENTS.md is one file: core above the `<!-- project:` marker, the project's own rules below it.
- Core files read project values from the project layer; project values are not edited into them. A test fails if a core file names a project path.

## Brain
- A `brain` branch with the board, log and heartbeats, written with git plumbing and retried on races. Never checked out.
- Hooks run main's copy of `brain.mjs`, so fixes reach every worktree at once.
- `watch` (hooks) and `wait` (an agent blocked on another) share one read position per harness session, so a line is shown once. Antigravity gives its session id to hooks only, so the hook prints it and the agent passes it to `wait --session`.
- Agents are named by harness and teammate (git `user.name`): `claude (Asif)`. The board's owner column keeps the bare harness so older copies still resume their claims; the teammate of each claim lives in `beats.json` under `people`. Only the recorded branch and teammate resume a claim or beat it. An older copy ignores `people` until its worktree rebases.
- Follow-ups target a ticket or a phase, are printed by `claim` for the ticket and its phase, and stay open until closed with a reason, which goes to the log. They live in `beats.json` under `followups`, because older `brain.mjs` copies rewrite only the files they know.
- What agents load by default stays small as the project grows: active tickets, a summary of finished phases, recent log (P0-02, P0-03).
- `show` lists doing, blocked and review tickets, the next three claimable ones, one count line per finished phase and the recent log; `show --all` lists every ticket.
- `sync` makes board rows follow the ticket specs on main: it adds new ones, updates unstarted ones, and removes unstarted, unowned rows whose spec was deleted. Started tickets and reserved fix rows stay.
- The log is short-term messaging; lasting decisions go to ADRs or ARCHITECTURE.
- Every brain write bounds `LOG.md` to the recent log, moves older lines unchanged to monthly `LOG-YYYY-MM.md` archives on the brain branch, and deletes heartbeats of done tickets. Archives dropped by an older `brain.mjs` copy are restored before more lines are archived.

## Harnesses
- Claude Code, Codex and Google Antigravity are equal: each reads AGENTS.md, runs the brain hooks, authors and reviews. Claude Code and Antigravity have `/work`; Codex follows the worker loop by hand.
- A PR is reviewed by a harness other than its author's when one is available, else by a fresh session of the author's. Each harness has a preferred reviewer, in a cycle, so all three review ([ADR 0004](decisions/0004-third-harness.md)).
- Hooks name their harness; `brain.mjs` and `worktree.mjs` otherwise identify Codex and Antigravity from their ancestor processes (ADR 0004).

## Gates
- `check.sh` is the merge gate, locally and in CI.
- Cross-review by another harness (Harnesses), blocking only on P0/P1 this PR introduced; re-reviews block only on the delta. The reviewer gets the ticket spec named in the PR body (`Ticket: <id>`, or `Ticket: <owner>/<repo> <id>` upstream) and the author's comments since the last review; a finding it marks `[owner]` goes to the owner instead of another round.
- `merge.sh` merges only with a PASS review of the head commit, green CI and no conflicts, and never a PR touching a guard file or one the reviewer marks `UI change: yes` (the owner checks UI by hand).
- `check-base` runs the gate with the base revision's guard files, so a PR cannot weaken its own check.

## Generation
- `node scripts/new.mjs <path> "<description>"` creates a repo from foundry's committed HEAD: core, the default project layer and `template/`. Foundry holds no stack templates.
- The new `foundry.json` records `base`, that commit; outside local-only mode it must be on foundry's `origin/main`.
- It refuses an existing folder or GitHub repo, and pushes only after the new repo's `check.sh` passes. `--origin <url>` pushes there instead of creating a private GitHub repo (local-only, for tests). The GitHub repo deletes a PR's branch when it merges, so branches the owner merges by hand go too.
- Foundry's `check.sh` runs it end to end in local-only mode (`tests/workflow/new.test.mjs`, git limited to local paths): a core or template change that breaks a new repo's check or brain fails foundry's.
- New repos are created in the `asif0xb-projects` organization, whose one self-hosted Windows runner serves every private project; `WINDOWS_RUNNER` points them at it. Linux CI and foundry's own CI use GitHub's runners.
- Owner actions it cannot do (`gh auth`, setup per machine, Codex hook trust) are printed.
- The starter tickets specialise the repo: planning with the owner, then the stack's empty project, checks and CI in the project layer.
- `template/` holds files only new repos get, at their paths there: the starter tickets, the plan docs and AGENTS.md's project part, with `{{name}}`, `{{description}}` and `{{owner}}` filled in. It sits outside foundry's own `docs/tickets/`, so foundry's board never syncs them.
- Creation ends with the repo pushed and the brain initialised and synced. The first commit passes the new repo's `check.sh`; CI first runs on its first PR.

## Core changes from projects
- A project owns its copy of core after creation; foundry never pushes changes into it ([ADR 0003](decisions/0003-core-changes-flow-up.md)).
- A project PR that changes a core file is upstream, with a matching PR on foundry through foundry's own gates, or local, with its reason. The agent opens the foundry PR by hand; there is no tooling or gate for it.

## CI
- The check workflows run the project's CI setup (`project/ci`) before `check.sh`.
- Workflows pick runners from repo variables `LINUX_RUNNER` and `WINDOWS_RUNNER`; unset, GitHub-hosted runners.
