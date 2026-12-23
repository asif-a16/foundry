# Agent instructions

These rules bind Claude Code (via CLAUDE.md), Codex and Antigravity equally, so any harness can pick up any work.
- All run the brain hooks: `.claude/settings.json` (Claude Code), `.codex/hooks.json` (Codex; trust them once via `/hooks`), `.agents/hooks.json` (Antigravity).
- Codex lacks `/work`; Codex and Antigravity lack Claude Code's review commands and subagents. Each follows the steps marked with its name by hand.
- Changes to this file go through a PR.

Claude is the long-term maintainer. Readers are AI agents. Optimize for them.
This repo's own rules (what it is, its invariants, its owner) are under Project, at the end.

## Communication
- Short, concise, direct. No filler, preamble or recap. Lead with the answer.
- In replies to the owner, name a PR by its full URL, not just its number.

## Writing (code, comments, docs, commits)
- Minimal, high-signal, necessary only.
- Comments explain *why*, never *what*. No redundant docstrings, banners or changelog notes.
- This covers everything written: code, docs, PR bodies, commit messages.
- Plans (VISION, ARCHITECTURE, ROADMAP, ADRs, tickets) state decisions and invariants, not implementation detail; the implementer and tests settle detail. State each rule once and refer to it.

## Code
- Write the least code that meets the acceptance criteria. Every line is a cost someone maintains; size is a review finding.
- No speculative code: no options, generality, helpers or error variants for cases that do not occur.
- Never duplicate. Search first, then reuse or extract.
- Readable over clever: plain control flow, clear names. Simplify when touched.
- Default to no comment. Add one only where a reader would otherwise break the code: a non-obvious *why*. Never explain what code does, its format or an example. Strip useless ones from your diff before pushing.
- Delete dead code; don't comment it out.

## Repo map
| Path | Purpose | Changes via |
|-|-|-|
| `docs/VISION.md`, `docs/ARCHITECTURE.md` | End goal; current shape | PR |
| `docs/ROADMAP.md` | Phases and planned tickets (no status) | PR |
| `docs/tickets/<id>-*.md` | Ticket specs | PR |
| `docs/decisions/` | ADRs | PR |
| `docs/WORKFLOW.md` | Why the agent workflow and review rules are shaped as they are | PR |
| `scripts/`, `tests/workflow/` | Agent tooling and its tests | PR |
| `foundry.json` | Core file list and the foundry commit this repo started from (Layers) | foundry |
| `project/` | This project's values that core files read (Layers) | PR |
| `brain` branch: `TASKS.md`, `LOG.md`, `beats.json` | Live status, shared log, heartbeats | `node scripts/brain.mjs` only |

## Layers
- **Core:** the files `foundry.json` lists, and this file down to the Project marker. Every repo starts with foundry's core and then owns its copy; foundry never pushes changes into it. `base` in `foundry.json` is the foundry commit the repo was created from (foundry itself has none).
- **Project layer:** everything else. Core files read this project's values from `project/`: `check.sh` (extra checks), `setup.sh` (extra tool checks), `guard.toml` (extra guard files), `review.sh` (extra foundation paths and review checklist), `ci/` (CI setup steps).
- A project's own values go in `project/`. A core change is either upstream (it helps any project, so a matching foundry PR goes with it) or local (this repo only; the PR says why).
- `tests/workflow/core.test.mjs` fails if a core file names a project path.

## Brain (shared memory across agents and worktrees)
`brain` is a separate branch. Every agent in every worktree reads and writes it through `scripts/brain.mjs`. It never touches main or your checkout.
```
node scripts/brain.mjs show [--all]             # active tickets, questions, recent log; --all: every row
node scripts/brain.mjs next                     # first claimable ticket
node scripts/brain.mjs claim <id>               # take it (run on the ticket branch)
node scripts/brain.mjs set <id> <todo|doing|blocked|review|done> [--q "question"] [--pr n]
node scripts/brain.mjs log "<text>"             # notes to other agents
node scripts/brain.mjs followup add <id|phase> "<text>"   # note for whoever claims it; claim prints it
node scripts/brain.mjs followup list [<id|phase>]
node scripts/brain.mjs followup close <n> "<reason>"      # fixed, ticket created or dropped
node scripts/brain.mjs beat "<doing now>"       # heartbeat, ≤140 chars
node scripts/brain.mjs watch --force            # new log lines from others, shared-doc changes, PR conflicts
node scripts/brain.mjs wait [--minutes 10] [--from "<name>"]   # block until a line is tagged to you or written by <name>
node scripts/brain.mjs sync                     # board rows follow ticket specs on main (unstarted rows of deleted specs go)
node scripts/brain.mjs fix <id> "<title>"       # reserve a fix ticket; <id> waits on it (Workarounds)
```
- **Tell others** anything that affects their work: interface changes, a gotcha. Use `log`. Address a ticket with `@<id>` in the text, an agent with `@claude (<teammate>)`. Tag whoever must act: `wait` wakes on tags.
- `watch` prints others' new log lines, tagged or not. Act on any line addressed to your ticket, or that affects your interfaces.
- **Blocked on another agent?** Use `wait`, with `--from` when you know who, rather than polling. Claude Code: run it in the background. Codex: start it once with `yield_time_ms` 300000, then keep waiting on that session the same way until it returns. Antigravity: run it in the background with the `--session <id>` its hook prints; it wakes you when it returns. Missing context → ask its author with a tag, then `wait --from` them.
- Work for a later ticket or phase is a `followup`, not a log line: the log scrolls away before that ticket starts. Close each follow-up `claim` shows you once it is handled.
- The log is short-term. A decision that must still hold next month goes in an ADR or ARCHITECTURE.md, by PR.
- Hooks run `show` at start, `watch` on every prompt and supported tool call (Antigravity: before every model call), and `beat` every 5 min.

## Every session
1. `node scripts/brain.mjs show` (automatic via hooks).
2. Read `docs/VISION.md`, `docs/ARCHITECTURE.md` and your ticket spec, plus the ADRs it links.
3. No ticket → `next` → create the branch/worktree → `claim`.
4. Stay inside the ticket. If the plan looks wrong, `log` it and propose a ticket change instead of drifting.

## Worker loop
Claude Code and Antigravity: `/work`. **Codex:** follow these steps.
1. `show`. Own a `doing` ticket → continue it. Own one `blocked` waiting on a fix that has merged → Workarounds step 4. Otherwise `next`, then:
   ```
   node scripts/worktree.mjs new "<feature name>" --ticket <id>
   ```
   It prints `.trees/<feature-name>` on branch `<agent>/<id>-<feature-name>`, cut from `origin/main`. Then `cd` into the worktree and run `claim <id>`. `<agent>` is `claude`, `codex` or `antigravity`; the prefix tells `xreview.sh` who should review.
2. Implement, meeting every acceptance criterion. `beat` as focus changes; `log` decisions.
   - Blocked by a bug or gap outside your ticket? Don't work around it; follow Workarounds.
3. Update ARCHITECTURE.md if interfaces changed. Write an ADR for non-obvious choices.
4. Before the first push, on your diff against `origin/main`:
   - **Self-review** for bugs; fix every finding. Claude Code: `/code-review`. **Codex, Antigravity:** by hand, against `CODE_CHECKLIST` in `scripts/xreview.sh`.
   - **Quality pass:** simplify, de-duplicate, cut comments. Claude Code: `/simplify`. **Codex, Antigravity:** by hand. Cross-review blocks on what it misses: dead code, duplication, needed simplification, comments that restate code.
5. Pull requests (below), ending merged. `log` the outcome in one line.
6. Stop: one ticket per session (plus any fix ticket it waits on), so the next starts with a fresh context. Stop once it is merged or blocked; a fix ticket you filed is run, not a reason to stop, unless it needs the owner. Nothing claimable → `log "idle: queue empty"` and stop. End with one line: ticket, PR, status.
- **New phase:** write its detailed ticket specs from `docs/tickets/_TEMPLATE.md` (PR), then `sync` after merge.
- **Stale ticket** (no beat for 30+ min) → `log` a question before taking it over. Never take a ticket with an open PR.

## Workarounds
A hack around someone else's bug or gap becomes permanent. Fix the cause first, then continue.
1. `node scripts/brain.mjs fix <your id> "<title>"` prints a fix id: the next free one in your phase, reserved atomically. It adds the fix row, reserved for your agent so `next` skips it, and marks your ticket blocked waiting on it.
2. `log` what broke and why, with `@<your id>`.
3. Run the fix ticket's worker loop. Its spec, from `_TEMPLATE.md` with the symptom and a failing test as acceptance criteria, goes in the fix PR. Claude Code: a subagent runs `/work <fix id>`. **Codex, Antigravity:** do it yourself in its own worktree.
4. Once it is merged, `set <your id> doing` and merge `origin/main` into your branch (rebase if it has no PR yet). Continue without the workaround.
- If the fix is a guard-file PR, the owner merges it by hand. Your ticket stays blocked until then; afterwards, `set <fix id> done` too.

## Worktrees
- All feature work happens in `.trees/<feature-name>`, never the root. The root stays on `main`; features reach it only by merged PR.
- Create worktrees only with `node scripts/worktree.mjs new` (omit `--ticket` for non-ticket work).
- `new` fetches (fails offline unless `--offline`), fast-forwards root `main`, cuts from `origin/main`, and first prunes merged worktrees, deleted folders and their hanging processes.
- Also: `list`, `prune`, `rm <feature>` (clean only; keeps the branch).

## Pull requests
1. Commit on your branch. `git fetch origin && git rebase origin/main` (before the first push only; afterwards merge `origin/main`, never force-push).
2. `bash scripts/check.sh` must pass before every push.
3. `git push -u origin HEAD`, then `gh pr create`.
   - Title in commit format.
   - Body: `Ticket: <id>` on its own line (upstream PR: `Ticket: <owner>/<repo> <id>`, the project's ticket; no ticket: `Ticket: none`), then a simple high-level overview of what the PR introduces and why (2–5 bullets, one plain line each).
   - No implementation detail, review history or test logs; those live in code, the ticket and the brain log. No attribution footer.
4. `node scripts/brain.mjs set <id> review --pr <n>`.
5. **Cross-review by another harness:** `bash "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/scripts/xreview.sh" <n>`. It posts a PR comment.
   - This runs the root checkout's copy (main), never the PR's: a PR must not edit the reviewer that reviews it.
   - Codex from the ChatGPT desktop app isn't on PATH; the script finds it (`--which`).
   - Codex reviews Claude, Claude reviews Antigravity, Antigravity reviews Codex. That one missing or signed out → the third; both → a fresh session of the author's.
6. BLOCKING → fix, push, re-run. Disagree with a finding → answer it with your reason in a PR comment before re-running (not starting `Cross-review:`); the reviewer drops it or refutes the answer.
   - A finding marked `[owner]` (it contradicts the ticket, or stayed disputed for two rounds) ends the loop: fix the others, push, `set <id> blocked --q "PR #<n>: settle the [owner] findings"`. The review holds both positions; the owner merges by hand or has it fixed.
   - Still BLOCKING after 5 rounds → `set <id> blocked --q "..."` for the human.
7. `bash scripts/merge.sh <n>` merges only with a PASS review of the head commit that says `UI change: no`, green CI and no conflicts. The ticket goes `done` automatically.
   - It refuses any PR touching a guard file (`guard.toml` lists them) or judged a UI change by the reviewer. Hand it to the owner: `set <id> blocked --q "guard-file PR #<n>: owner merges by hand"` (or "UI PR"). Never weaken a check to get past it.

## Git
- Never credit Claude, Anthropic, Codex, OpenAI, Antigravity, Gemini or Google in commits or PRs: no `Co-Authored-By`, no "Generated with". Who authors commits is set in the Project section.
- [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/): `type(scope)!: description`.
  - Types: `feat`, `fix`, `refactor`, `perf`, `docs`, `test`, `build`, `ci`, `chore`, `style`, `revert`.
  - Subject imperative, lowercase, no period, ≤72 chars. The body says why, wrapped at 72.
  - One logical change per commit.
- Never push to main (`.githooks/pre-push` blocks it). Never force-push, never `--no-verify`, never `gh pr merge` directly.
- Secrets go only in `.env` (gitignored).

## Setup (once per clone)
- Run `bash scripts/setup.sh`.
- **Codex:** network access is needed for git, gh and brain. In `~/.codex/config.toml`:
  ```
  sandbox_mode = "workspace-write"
  [sandbox_workspace_write]
  network_access = true
  ```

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
