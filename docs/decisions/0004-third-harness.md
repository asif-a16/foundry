# 0004: Antigravity as a third harness

**Status:** accepted · 2026-12-15; its identity and `hook.mjs` parts superseded by 0005

## Decision
- **Identity:** Claude Code is known by `CLAUDECODE`. Codex and Antigravity set no environment marker, so hooks pass `--as <agent>`. A command an agent types finds the nearest `codex` or `agy`/`antigravity` process among its ancestors, else `codex`, using the process list worktree pruning already reads. `worktree.mjs` asks `brain.mjs whoami`, so both decide the same way.
- **Reviewer cycle:** Codex reviews Claude, Claude reviews Antigravity, Antigravity reviews Codex. If that harness is missing or signed out, the third reviews; if both are, a fresh session of the author's.
- **Antigravity reviewer:** `agy -p` runs in a temporary copy of `origin/main` without `.agents/hooks.json`, with session deny rules for writes, commands, MCP tools and URL reads and actions. It reads the prompt from a file there. Its model is pinned per effort level (`gemini-4-neon-<effort>`), and effort comes from the same size and risk rules as Codex.
- **Shared `/work`:** the worker loop in AGENTS.md is the only text; `.claude/commands/work.md` and `.agents/skills/work/SKILL.md` just point to it.
- **Antigravity hooks** run from `.agents/`, so they call `../scripts/hook.mjs` directly; Codex hooks need a launcher that finds the repo root first.

## Why
- Identity: an ancestor walk costs about a second on Windows (PowerShell), so it runs only for typed commands. Hooks run on every tool call and already know their harness. Picking the nearest harness keeps Codex correct when it runs inside an Antigravity terminal. An instruction to set `BRAIN_AGENT` by hand lost: agents forget it, and each shell command starts a fresh environment.
- Cycle: with a fixed pairing such as "Codex reviews both others", one harness would never review. The cycle spreads reviews over all three. Falling back to the third harness before the author keeps reviews independent.
- Copy of main: Antigravity has no switch to turn workspace hooks off, and docs suggest `--add-dir` folders load their hooks too. A copy of main gives the reviewer main's current rules and code, so a PR cannot change its reviewer, and nothing the reviewer writes touches a checkout. Headless `agy -p` defaults to auto mode and inherits the user's allow rules; deny rules win over both. A prompt file avoids the Windows command-line limit, which a diff can exceed.
- One `/work` text: the steps already live in AGENTS.md, which Codex follows by hand; command files that only point there cannot drift.

## Consequences
- A harness binary named neither `codex`, `agy` nor `antigravity*` (a renamed install) is identified as `codex`. `BRAIN_AGENT` overrides.
