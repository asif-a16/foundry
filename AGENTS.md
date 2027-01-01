# Agent instructions

These rules bind Claude Code (via CLAUDE.md), Codex and Antigravity equally; any of them can take any ticket. Readers are AI agents: optimize for them. This repo's own rules are under Project, at the end. Why the workflow is shaped this way: `docs/WORKFLOW.md`.

## Writing
- Replies: short, direct, answer first. Name a PR by its full URL.
- Code, comments, docs, commits, PR bodies: minimal and high-signal. State each rule once and refer to it. State the cause, never its history: no dates, incidents, or where and how it was found.
- Plans (VISION, ARCHITECTURE, ROADMAP, ADRs, tickets) hold decisions and invariants; the implementer and tests settle detail.

## Code
- Write the least code that meets the acceptance criteria. No options, generality, helpers or error variants for cases that do not occur.
- Never duplicate: search first, then reuse or extract. Delete dead code.
- Plain control flow, clear names. Simplify what you touch.
- No comment by default. Add one only for a non-obvious *why* whose absence would get the code broken.

## Repo map
| Path | Purpose |
|-|-|
| `docs/VISION.md`, `docs/ARCHITECTURE.md` | End goal; current shape |
| `docs/ROADMAP.md`, `docs/tickets/<id>-*.md` | Phases; ticket specs (no status) |
| `docs/decisions/` | ADRs |
| `scripts/`, `tests/workflow/` | Agent tooling and its tests |
| `foundry.json`, `project/` | Core file list; this project's values that core reads (Layers) |
| `brain` branch | Live status and log; written only by `scripts/brain.mjs` |

Everything on main, this file included, changes by PR.

## Layers
- **Core:** the files `foundry.json` lists, and this file down to the Project marker. A repo starts with foundry's core, then owns its copy.
- **Project layer:** everything else. A project's values go in `project/`: `check.sh`, `setup.sh`, `guard.toml` (extra guard files), `review.sh` (review checklist), `ci/` (CI setup steps). Core files never name a project path.
- A core change in a project is upstream (it helps any project: open a matching foundry PR) or local (the PR says why).

## Brain
Shared memory for every agent and worktree. It never touches your checkout.
```
node scripts/brain.mjs show [--all]          # active tickets, questions, recent log
node scripts/brain.mjs next                  # first claimable ticket
node scripts/brain.mjs claim <id>            # on the ticket branch
node scripts/brain.mjs set <id> <todo|doing|blocked|review|done> [--q "question"] [--pr n]
node scripts/brain.mjs log "<text>"          # notes to other agents
node scripts/brain.mjs watch --force         # others' new log lines
node scripts/brain.mjs wait [--minutes 10] [--from "<name>"]   # until a line is tagged to you or written by <name>
node scripts/brain.mjs sync                  # board rows follow the specs on main
```
- Hooks run `show` at start and `watch` on prompts and tool calls.
- `log` what affects others' work, changed rules and interfaces included. Tag whoever must act: `@<ticket id>` or `@claude (<teammate>)`. Act on lines that concern you.
- Blocked on another agent → `wait`, don't poll. Claude Code: in the background. Codex: once with `yield_time_ms` 300000, then keep waiting on that session. Antigravity: in the background with the `--session <id>` its hook prints.
- The log is short-term: lasting decisions go in an ADR or ARCHITECTURE.md, later work in a ticket.

## Worker loop
Claude Code and Antigravity: `/work`. Codex: follow these steps.
1. `show`. Continue the ticket you own that is `doing`, or `blocked` on something now done (`set` it `doing`, fetch and merge `origin/main`); else take `next`: `node scripts/worktree.mjs new "<feature name>" --ticket <id>`, `cd` into the worktree it prints, `claim <id>`. Nothing claimable → say so and stop.
2. Read VISION, ARCHITECTURE, the ticket and the ADRs it links.
3. A ticket that fixes a problem: measure what causes it before building the fix the ticket suggests. Implement every acceptance criterion, and nothing outside the ticket. If the plan looks wrong, `log` it and propose a ticket change.
4. Update ARCHITECTURE.md if interfaces changed; write an ADR for non-obvious choices.
5. Review your diff against `origin/main` once, for bugs and for `CODE_CHECKLIST` in `scripts/xreview.sh`; fix what you find. Claude Code: `/code-review`.
6. Open the PR and see it merged (below). `log` the outcome in one line.
7. Stop: one ticket per session. End with ticket, PR, status.

- **Blocked by a bug outside your ticket:** don't work around it. Write a ticket for it (PR, then `sync`), `set` yours `blocked` naming it, and do that one first. Once it is merged, continue yours (step 1).
- **New phase:** write its specs from `docs/tickets/_TEMPLATE.md` (PR), then `sync`.
- **Stale ticket** (`doing`, but no commit on its branch or log line for a day): `log` a question before taking it over; never take one with an open PR.

## Worktrees
- Feature work happens in `.trees/<feature>`; the root checkout stays on `main`.
- Create them only with `worktree.mjs new` (no `--ticket` for other work). It cuts the branch `<agent>/<id>-<feature>` from fresh `origin/main` and prunes merged worktrees. Also: `list`, `prune`, `rm <feature>`.

## Pull requests
1. `git fetch origin` before every rebase or merge of `origin/main`: nothing else keeps it fresh. Before the first push, rebase on it; afterwards merge it, never force-push.
2. `bash scripts/check.sh` passes before every push.
3. `git push -u origin HEAD`, then `gh pr create`. Title in commit format. Body: `Ticket: <id>` on its own line (`Ticket: none` without one, and on upstream PRs), then 2–5 plain bullets: what and why. No implementation detail or test logs.
4. `node scripts/brain.mjs set <id> review --pr <n>`.
5. Cross-review, from the root checkout so a PR never edits its own reviewer:
   `bash "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/scripts/xreview.sh" <n>`
6. BLOCKING → fix, or answer in a PR comment (not starting `Cross-review:`) why not; push and review once more. Still BLOCKING → the owner decides: `set <id> blocked --q "PR #<n>: <the open findings>"`.
7. `bash scripts/merge.sh <n>`. It refuses guard files (`guard.toml`) and UI changes; the owner merges those by hand: `set <id> blocked --q "PR #<n>: owner merges"`. Merged tickets go `done` automatically.

Never weaken a check to get past it.

## Git
- [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/): `type(scope)!: description`, imperative, lowercase, no period, ≤72 chars; the body says why. One logical change per commit.
- Never credit an AI tool or its maker in commits or PRs: no `Co-Authored-By`, no "Generated with".
- Never push to main, force-push, use `--no-verify` or run `gh pr merge`.
- Secrets go only in `.env` (gitignored).

## Setup
Once per clone: `bash scripts/setup.sh`. Codex also needs its hooks trusted (`/hooks`) and, in `~/.codex/config.toml`, `sandbox_mode = "workspace-write"` with `network_access = true` under `[sandbox_workspace_write]`.

<!-- project: everything below is this repo's own -->
## Project
foundry: the default template for AI-run project repos. You name and describe a project; foundry sets up the agent infrastructure (brain, worktrees, cross-review, merge gate, rules, starter tickets) so agents can plan and build it, specialising the infrastructure as they go. It never builds the project itself and knows no stacks. It is built with its own process, ticket by ticket.
- Owner and sole git author: Asif.

## Invariants (never violate)
- **Infrastructure only:** a generated repo holds rules, plan, tickets, tooling and at most an empty project that builds. Never product code.
- **One core:** every generated repo starts with foundry's core. Project values live in the project layer; a core change is upstream or local (Layers).
- **Green from the first commit:** a generated repo passes its own `scripts/check.sh` and CI before any ticket starts.
- **Gates are never weakened** to get a change through, in foundry or in what it generates.
- **Generated repos are private** and carry no personal data beyond the git author.
