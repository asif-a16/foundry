# P1-05: Work from any machine

**Depends on:** P1-01 · **Phase goal:** core and project layers are separate, and core improvements made in projects come back to foundry

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
Any of the owner's machines can work on a repo, or serve as its CI runner, after one setup command, without assuming anything is already installed or on its PATH.

## Why (link to vision)
The owner works from several machines. A gate that depends on one machine's state (PR #12: a self-hosted Windows runner lost `bash` from its PATH) blocks every PR until someone fixes that machine by hand.

## Context
VISION Principles, AGENTS.md Setup, ARCHITECTURE CI, `scripts/setup.sh`, `.github/workflows/`.

## Interfaces
- Consumes: `project/setup.sh` (the project's own prerequisites).
- Produces: the setup command for a working machine; the command that makes the current machine a runner for `LINUX_RUNNER` or `WINDOWS_RUNNER`.

## Acceptance criteria
- [ ] Setup installs each missing core prerequisite (git with bash, node, gh) where it can without admin rights, and otherwise names the exact install command for this OS; then it is ready or says what is left.
- [ ] A runner command registers the current machine for this repo under the label the workflows use, from a download whose checksum it verifies, and starts it at logon without admin rights.
- [ ] CI jobs find bash and every tool they use without relying on the runner machine's PATH.
- [ ] Re-running either command is safe; a second machine registering the same label adds capacity, not a conflict.
- [ ] Nothing machine-specific (paths, host names, tokens) is committed.
- [ ] Tests: setup reports a missing tool with its fix, on a PATH without it.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Installing software that needs admin rights; a project's own stack tools beyond what `project/setup.sh` checks.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
