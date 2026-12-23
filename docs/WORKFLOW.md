# Agent workflow

Why the workflow in `AGENTS.md` is shaped as it is.

**What:** AI agents (Claude Code, Codex, Antigravity) build a project ticket by ticket, often several at once in separate worktrees.

**Rules file:** `AGENTS.md` holds every rule. Codex and Antigravity read it directly; Claude Code through `CLAUDE.md`. Any agent can take any ticket.

**The brain:** the `brain` branch holds `TASKS.md` (ticket owners and status), `LOG.md` (notes between agents) and `beats.json` (heartbeats).
- `scripts/brain.mjs` commits to it from git objects without a checkout, re-reading and retrying if another agent pushed first. Many agents write at once without conflicts, and main stays clean.

**Hooks:** each tool runs the brain automatically.
- Session start → `show`. Every prompt and supported tool call → `watch`; tool calls also `beat` (at most every 5 min).
- Config: `.claude/settings.json`, `.codex/hooks.json` (trust once in `/hooks`), `.agents/hooks.json`.
- Antigravity has no prompt hook, so `watch` runs before every model call. Its hooks answer in JSON, so `hook.mjs --inject` turns output into a system message.
- Codex runs hooks from the session's start folder, so they find the repo root with `git rev-parse --show-toplevel`. Antigravity runs them from `.agents/`, so they call `../scripts/hook.mjs`.
- Only Claude Code marks its sessions (`CLAUDECODE`). Hooks pass `--as <agent>`; commands an agent types find the nearest `codex` or `agy`/`antigravity` ancestor process ([ADR 0004](decisions/0004-third-harness.md)).
- Hooks fire only when an agent acts, so one blocked on another agent runs `wait`, which costs no tokens until it returns.
- Hooks off: run `watch --force` before each step and `beat` every 10 min by hand.

**Worktrees:** parallel features each get their own folder.
- `scripts/worktree.mjs new "<feature>"` makes `.trees/<feature>` from freshly pulled main; the root stays on `main`.
- `new` first prunes merged worktrees, deleted folders and processes still running from them. It never deletes unpushed work or uncommitted or ignored files (`.env`, `data/`).
- Prune lists every process (Windows: PowerShell, as JSON) and matches it against `.trees/<feature>`. If the list can't be read, it stops nothing and keeps every worktree: deleting a folder a process still writes to loses work.
- On Windows a deleted folder survives only in a command line, so such a process is stopped only if it holds a port.
- PowerShell is forced to UTF-8: its default code page turns characters like `→` into control bytes that break JSON.

**Workarounds become tickets:** an agent blocked by a bug outside its ticket reserves a fix ticket with `brain.mjs fix`, parks its own, and continues once the fix merges. Why: a workaround hides the bug and is never removed.

**Follow-ups live on tickets:** a note for later work (`followup add <ticket|phase>`) is printed by `claim` for that ticket and phase until closed. Why: agents read only recent log lines, so a note in the log is gone before its ticket starts.

**Self-review first:** the author reviews its own diff for bugs before the first push. Each cross-review round costs a full check and a fresh reviewer.

**Least code:** agents write code cheaply, but every line is maintained. Review blocks dead code, duplication, needed simplification and comments that restate code, with no failure needed.

**Cross-review:** another tool reviews each PR: Codex reviews Claude, Claude reviews Antigravity, Antigravity reviews Codex. Different models catch different mistakes. If that reviewer is unavailable, the third tool; if both are, a fresh session of the author's tool.
- **Pass if it improves the repo**, even if imperfect.
- **Only P0/P1 problems this PR introduced are reported**, most severe first, each as problem, why and fix. P0: breaks the build, data or an invariant. P1: a wrong result in normal use, a wrong claim others build on, or a maintenance cost (dead code, duplication, a much simpler form). Nothing else is reported; a PASS reads "Looks good." Why: listing minor issues buried the real ones and cost rounds.
- **No what-ifs.** A bug needs a failure in normal use; an unusual platform, a race, hostile input or a contrived sequence doesn't count. Always counts: breaking an invariant, races between agents running at once, irreversible data loss, exposed secrets. Why: a reviewer can always find another edge case, so review would never pass.
- **Missing tests** block only for new behaviour in foundation paths. A fix's test must fail on the pre-fix code.
- **The first review is exhaustive;** re-reviews check earlier findings and add new P1s only from the delta since the last reviewed commit (P0 anywhere). Why: a fresh reader of the whole PR always finds something new, so review would not converge.
- **Review state:** `xreview.sh` stores each review with its head and base commits in `.git/xreview/<pr>`. Delta mode needs the new head to descend from the old and the same merge base; otherwise (a merge of main, a retarget, no stored state) the review is full. PR comments may come from one shared account, so they never narrow scope; they only answer findings.
- **The reviewer gets the ticket and the author's answers.** It judges the PR against the spec named in the body and lists each previous finding as fixed, answered or open. An answered finding returns only with a reason that refutes the answer. Why: without them it repeated settled points every round.
- **The owner settles disagreements:** a finding that contradicts the ticket, or stays disputed for two rounds, is marked `[owner]`, still blocks, and ends the loop. A ticket never excuses breaking an invariant. Why: more rounds between the same two positions change nothing.
- **Pinned model, scaled effort** (Codex, Antigravity): models are fixed in the script. Effort follows the lines to read: under 100 low, under 500 medium, else high, one level up for code. Foundation paths (CI, git hooks, gate scripts, brain, `AGENTS.md`, `guard.toml`, ARCHITECTURE, ADRs, plus a project's own) and the first review of a P0/P1 ticket are always high. `XREVIEW_EFFORT` overrides. Claude runs on its defaults.
- **One reviewer per round.** Scripts, hooks or CI add a security check (secrets, shell injection). Extra parallel reviewers add nits and inflate severities.
- **A PR can't change its reviewer:** agents run the root checkout's script (main). Antigravity reviews a copy of main without `.agents/hooks.json`, under deny rules that stop it writing or running anything.
- **Docs-only PRs** get a plan checklist; implementation detail is left to the ticket, where tests settle it.

**Merge gate:** `scripts/merge.sh` merges only if the latest review is PASS for the exact head commit and says `UI change: no`, CI is green and there are no conflicts. The reviewer judges UI for the whole PR; the owner checks and merges UI changes by hand.
