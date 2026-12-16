# Agent workflow

Why the workflow in `AGENTS.md` is shaped as it is.

**What:** AI agents (Claude Code, Codex and Antigravity) build a project ticket by ticket, often several at once in separate git worktrees.

**Rules file:** `AGENTS.md` holds all the rules. Codex and Antigravity read it directly; Claude Code reads it through `CLAUDE.md`. Any of them can pick up any ticket.

**The brain:** a separate git branch called `brain` holding:
- `TASKS.md`: who's on which ticket, and its status.
- `LOG.md`: decisions and notes agents leave for each other.
- `beats.json`: "I'm alive, doing X" heartbeats.

`scripts/brain.mjs` writes to it without checking it out:
- it builds the new commit directly from git objects;
- if another agent pushed first, it re-reads and retries;
- so 5 agents can write at once without conflicts, and main stays clean.

**Hooks:** all three tools run the brain for the agent, so nobody forgets.
- Session start → `show` (board, questions, recent log).
- Every prompt and after supported tool calls → `watch` (others' new log lines); after tool calls also `beat` (heartbeat, throttled to every 5 min).
- Config: `.claude/settings.json` (Claude Code), `.codex/hooks.json` (Codex), `.agents/hooks.json` (Antigravity). Codex runs new hooks only after you trust them once in `/hooks`.
- Antigravity has no prompt hook: `watch` runs before every model call instead, which also covers new log lines after a tool call. Its hooks answer in JSON, so `hook.mjs --inject` turns brain output into a system message.
- Codex runs hooks from wherever the session started, so its commands find the repo root with `git rev-parse --show-toplevel` first. Antigravity runs them from `.agents/`, so they call `../scripts/hook.mjs`.
- Claude Code marks its sessions with `CLAUDECODE`; Codex and Antigravity set nothing, so hooks pass `--as <agent>` and commands typed by an agent find the nearest `codex` or `agy`/`antigravity` process above them ([ADR 0004](decisions/0004-third-harness.md)).
- Hooks off or untrusted? Run `node scripts/brain.mjs watch --force` before each step and `beat` every 10 min by hand.

**Worktrees:** a worktree is a second working folder on the same repo, so parallel features don't collide.
- `scripts/worktree.mjs new "<feature>"` makes `.trees/<feature>` from freshly pulled main. The root stays on `main`.
- `new` prunes first: merged worktrees, deleted folders, and servers still running from a deleted folder (holding ports).
- Never deleted: unpushed work, uncommitted or ignored files (`.env`, `data/`).
- On Windows a deleted folder leaves only its path in a command line, so such a process is stopped only if it holds a port: freeing ports outweighs the small false-positive risk.
- How prune finds leftover processes: it lists every process (on Windows via PowerShell, as JSON) and matches the executable, working folder or command line against `.trees/<feature>`. If that list can't be read, prune stops nothing and keeps every merged worktree. Deleting a folder while an unseen process still writes to it would lose its work.
- Gotcha: PowerShell writes in the console's old code page unless told otherwise. That page turns characters like `→` and `•` in someone's command line into control bytes, which breaks JSON parsing. The script forces UTF-8 output.

**Workarounds become tickets:** if an agent hits a bug outside its ticket, it doesn't hack around it. `brain.mjs fix` reserves a fix ticket and parks the original one. Claude Code hands the fix to a subagent; Codex and Antigravity do it in a separate worktree; the owner merges guard-file fixes. Once the fix is merged, the original ticket continues on the fixed code. Why: a workaround hides the bug from everyone else, and nobody comes back to remove it.

**Follow-ups live on tickets, not in the log:** a follow-up is a note for later work, like "test X when you build Y".
- `followup add <ticket|phase> "<text>"` stores it on the brain branch; `claim` prints the open ones for that ticket and its phase.
- `followup close <n> "<reason>"` removes it and logs why (fixed, ticket created, dropped).
- Why not the log: agents read only the newest log lines, so a note for a ticket weeks away scrolls out of sight before anyone claims it (tropos lost 81 this way in three weeks). Attached to the ticket, it reaches exactly the agent that needs it, when it needs it.

**Self-review first:** before the first push the author reviews its own diff for bugs, not just style. Each cross-review round costs a full check and a fresh reviewer, and tropos PR #35's first round found plain logic bugs the author could have caught. 

**Least code:** an agent writes thousands of lines as easily as ten, but every line is read, reviewed and maintained. So review treats duplication, unused or speculative code and comments that restate the code as blocking findings whose fix is a deletion; deletions converge, so they don't drag review out.

**Cross-review:** another tool reviews each PR: Codex reviews Claude's work, Claude reviews Antigravity's, Antigravity reviews Codex's. Different models catch different mistakes, and the cycle keeps all three reviewing. A missing or signed-out reviewer passes to the third tool; only when both are unavailable does a fresh session of the author's tool review. Review rules (from Codex's own review rubric and Google's code-review standard):
- **Pass if it improves the repo**, even if it is not perfect.
- **Only problems this PR introduced** count. Old problems are not reported.
- **Only P0/P1 are reported** (P0 critical: broken build, data or invariant; P1 major: wrong result, wrong claim others will build on), most severe first, each as problem, why and fix. Nothing below P1 is reported: a PASS reads "Looks good." and nothing else. Test: "would I block if this were the only problem?" Why: reviews that also listed P2/P3s and follow-ups ran long, mixed nits and what-ifs in with real bugs, and authors spent rounds on them.
- **No what-ifs.** P0/P1 needs a failure in normal use. One that needs an unusual platform, a race, hostile input or a contrived sequence is not reported. Always counts: excess code (below), breaking an invariant, races between agents running at once (brain, worktrees, review state), and irreversible data loss or exposed secrets. Why: thorough reviewers always find another edge case, so a review without this rule never passes.
- **Missing tests** block only for new behaviour in foundation paths; elsewhere they are not reported. A fix's test must fail on the pre-fix code; one that passes either way cannot catch the bug, so the reviewer counts it as missing.
- **Each finding says how to fix it** and points to the line, so the author applies it instead of re-deriving it.
- **The first review is exhaustive:** every P0/P1 in one pass.
- **Re-reviews block only on the delta.** They check the earlier findings (fixed means the normal-use failure is gone; what remains counts only if it meets the rules above), then a new P1 counts only if it is in what changed since the last reviewed commit (P0 always counts). Why: each round starts a fresh reviewer, and a fresh reader of the whole PR always notices something new, so full re-reviews never converge (tropos PR #11 took 5 rounds).
- **Where "last reviewed" comes from:** `xreview.sh` stores each review with its pinned head and base commits in `.git/xreview/<pr>`, which only it writes. Delta mode needs the new head to descend from the old one and the same merge base; any base change (a merge of main, a retarget) means a full review. PR comments come from one shared account and can't be trusted to narrow scope, so with no stored state (another machine, or rewritten history) the review is full again.
- **Pinned model, scaled effort (Codex and Antigravity reviewers).** Their models are fixed in the script, so the gate doesn't drift with someone's default. Effort follows what the reviewer must read (the delta on a re-review): under 100 changed lines low, under 500 medium, else high, one level up for code. A **risk floor** forces high whatever the size: foundation paths (CI, git hooks, the gate scripts and the brain, `AGENTS.md`, `guard.toml`, ARCHITECTURE, ADRs; a generated repo adds its own), and the first review of a P0/P1 ticket. Why: a few lines in a gate can break every later change, a long note can't. Other `scripts/` are local tooling, so they get size-based effort. `XREVIEW_EFFORT` overrides. The footer records the effort and why. The Claude reviewer runs on its defaults. Antigravity reviews a copy of main without `.agents/hooks.json`, because it has no switch to turn workspace hooks off and a PR must not change its reviewer; session deny rules keep it from writing or running anything.
- **One reviewer, focused by path.** Scripts, hooks (including agent hook configs) or CI add a security check (secrets, shell injection). Why not parallel specialist reviewers: in tropos one reviewer already found every category, and each extra fresh reader per round brings new nits and inflated severities, so review stops converging. Code size is the one quality gate: duplication, unused or speculative code and comments that restate code block without a failure, because the fix is a deletion and deletions converge. Other simplifications are not reported. Agents launch the root checkout's copy of the script (main), so a PR can't edit its own reviewer.
- Docs-only PRs get a plan checklist: implementation detail is not reported, the ticket settles it, because tests settle detail better than prose.

**Merge gate:** `scripts/merge.sh` merges only if all of these hold:
- the latest review says PASS;
- the review is for the exact latest commit (a review of old code doesn't count);
- CI is green;
- there are no conflicts.
