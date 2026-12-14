# P2-02: New project from the template

**Depends on:** P2-01 · **Phase goal:** from a name and a description to a private repo on the default template

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
One foundry command takes a project name and a description and creates a repo on the default template: core files, the default project layer, the description as the seed of VISION, and the starter phase 0 tickets. It then creates a private GitHub repo, pushes, and initialises and syncs the brain.

## Why (link to vision)
This is foundry's output. Foundry knows no stacks; the new repo specialises its own infrastructure through its tickets.

## Context
VISION, ADR 0001 (core file list, project-layer format), ADR 0003 (`base` stamp), AGENTS.md invariants.

## Interfaces
- Consumes: the core and the default project layer (P1-01); the starter tickets (P2-01).
- Produces: the new-project command; what it prints at the end (repo URL, owner actions left).

## Acceptance criteria
- [ ] The new repo holds no product code and no stack-specific files; its `check.sh` and CI pass on the first commit.
- [ ] The new repo's `foundry.json` records `base`, the foundry commit it was created from.
- [ ] It refuses to overwrite an existing folder or GitHub repo.
- [ ] The GitHub repo is private; the brain branch exists with one board row per starter ticket.
- [ ] A local-only mode (no GitHub) for tests.
- [ ] Owner actions that need a human (`gh auth`, runner registration, trusting Codex hooks) are printed, not guessed.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Asking the owner about the project (the starter planning ticket does that).

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
