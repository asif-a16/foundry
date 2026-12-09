# P1-03: Antigravity as a third harness

**Depends on:** none · **Phase goal:** core and project layers are separate, versioned and upgradable

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
Google Antigravity is a harness like Claude Code and Codex: it reads AGENTS.md, runs the brain hooks, has `/work`, authors tickets, and reviews other harnesses' PRs.

## Why (link to vision)
A third model adds an independent reviewer and more parallel workers. Every generated repo inherits it through the core.

## Context
- Antigravity reads AGENTS.md: https://antigravity.google/docs/rules/
- Hooks (`.agents/hooks.json`; `SessionStart`, `PreInvocation`, `PostToolUse`; output via `injectSteps`): https://antigravity.google/docs/hooks/
- Skills as slash commands (`.agents/skills/<name>/SKILL.md`): https://antigravity.google/docs/migration/workflows-to-skills/
- Headless reviewer (`agy -p`, `--model`, `--effort`): https://antigravity.google/docs/cli/headless/
- `scripts/brain.mjs` (`agent()`), `scripts/hook.mjs`, `scripts/xreview.sh`, `tests/workflow/codex-hooks.test.mjs`.

## Interfaces
- Produces: agent name `antigravity` (branch prefix `antigravity/`); `.agents/hooks.json`; Antigravity `/work`; reviewer choice across three harnesses.

## Acceptance criteria
- [ ] Brain and worktree commands identify an Antigravity session as `antigravity`; Claude Code and Codex are still identified as before.
- [ ] `.agents/hooks.json`, through `scripts/hook.mjs`: `show` at `SessionStart` and `watch` at `PreInvocation`, both injected as system messages; `beat` at `PostToolUse`, returning `{}`.
- [ ] A test checks the three hook configs run the same brain commands, and that Antigravity hooks work from a subdirectory.
- [ ] Antigravity's `/work` and Claude Code's `/work` have one source text, so they cannot drift.
- [ ] `xreview.sh` never picks the author's harness when another is installed and signed in. Default pairs: Codex reviews Claude, Claude reviews Antigravity, Antigravity reviews Codex; if that one is missing, the remaining harness; if neither, a fresh session of the author's.
- [ ] Antigravity reviews read-only from the root checkout (main), with workspace hooks off, so a PR cannot change its reviewer; pinned model and the same size and risk-based effort as Codex; tests use a fake `agy`.
- [ ] `setup.sh` reports whether `agy` is installed and signed in.
- [ ] AGENTS.md and `docs/learn/agent-workflow.md` describe three harnesses.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Gemini API keys or any switch between subscription and API use.

## Teaching
`docs/learn/agent-workflow.md`: three harnesses, and why the reviewer is a different model when one is available.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
- [ ] Teaching note written
