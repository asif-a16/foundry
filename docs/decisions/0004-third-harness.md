# 0004: Antigravity as a third harness

**Status:** accepted · 2026-12-15

## Decision
- **Identity:** Claude Code is known by `CLAUDECODE`. Codex and Antigravity set no environment marker, so hooks pass `--as <agent>`. A command an agent types finds the nearest `codex` or `agy`/`antigravity` process among its ancestors, else `codex`. `worktree.mjs` asks `brain.mjs whoami`, so both decide the same way.
- **Reviewer cycle:** Codex reviews Claude, Claude reviews Antigravity, Antigravity reviews Codex. If that harness is missing or signed out, the third reviews; if both are, a fresh session of the author's.
- **Antigravity reviewer:** `agy -p` runs in a temporary copy of the PR's base tree without `.agents/hooks.json`, and reads the prompt from a file there. Its model is pinned per effort level (`gemini-4-neon-<effort>`), and effort comes from the same size and risk rules as Codex.
- **Shared `/work`:** `.claude/commands/work.md` and `.agents/skills/work/SKILL.md` differ only in frontmatter; a test keeps their bodies equal.

## Why
- Identity: an ancestor walk costs about a second on Windows (PowerShell), so it runs only for typed commands. Hooks run on every tool call and already know their harness. Picking the nearest harness keeps Codex correct when it runs inside an Antigravity terminal. An instruction to set `BRAIN_AGENT` by hand lost: agents forget it, and each shell command starts a fresh environment.
- Cycle: with a fixed pairing such as "Codex reviews both others", one harness would never review. The cycle spreads reviews over all three. Falling back to the third harness before the author keeps reviews independent.
- Base-tree copy: Antigravity has no switch to turn workspace hooks off, and docs suggest `--add-dir` folders load their hooks too. A copy of main's tree gives the reviewer main's rules and code, so a PR cannot change its reviewer, and nothing the reviewer runs or writes touches a checkout. Headless runs cannot approve edits or commands, so the reviewer only reads. A prompt file avoids the Windows command-line limit, which a diff can exceed.
- One `/work` body: two copies that a test keeps equal cost less than a generator, and symlinks are unreliable on Windows.

## Consequences
- A harness binary named neither `codex`, `agy` nor `antigravity*` (a renamed install) is identified as `codex`. `BRAIN_AGENT` overrides.
- `AGY_MODEL` must name a model family that has a slug for each effort level used; Antigravity rejects an unknown slug with exit 1, and the review fails loudly.
