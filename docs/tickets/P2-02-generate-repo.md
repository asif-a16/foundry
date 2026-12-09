# P2-02: Generate a repo from a spec

**Depends on:** P2-01 · **Phase goal:** from a description to a working, empty, private repo

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
From a project spec, foundry creates a local repo with core files, the project layer, VISION, ARCHITECTURE outline, ROADMAP and phase 0 ticket specs; then creates a private GitHub repo, pushes, initialises and syncs the brain.

## Why (link to vision)
This is the factory's output.

## Context
P1-01 ADR, P2-01 spec format, AGENTS.md invariants.

## Interfaces
- Produces: the generate command; the order of steps and what it prints at the end (repo URL, owner actions left).
- Consumes: a stack template (P2-03).

## Acceptance criteria
- [ ] Generated repo contains no product code beyond the stack's empty project.
- [ ] Generation refuses to overwrite an existing folder or GitHub repo.
- [ ] The GitHub repo is private; brain branch exists with one board row per phase 0 ticket.
- [ ] A local-only mode (no GitHub) for tests.
- [ ] Owner actions that need a human (runner registration, `gh auth`, trusting Codex hooks) are printed, not guessed.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Stacks other than the one in P2-03. Upgrades.

## Teaching
`docs/learn/generating-a-project.md`: what generation creates, step by step.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
- [ ] Teaching note written
