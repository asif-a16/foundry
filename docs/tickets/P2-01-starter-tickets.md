# P2-01: Starter phase 0 tickets

**Depends on:** P1-01 · **Phase goal:** from a name and a description to a private repo on the default template

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
Every new repo starts with the same phase 0 ticket specs, through which its own agents specialise the template: plan the project with the owner, then set up the stack.

## Why (link to vision)
Decisions about the project are made in the project, by its agents and owner, through the normal gates, so foundry needs no knowledge of any stack.

## Context
VISION, ARCHITECTURE §Two layers, `docs/tickets/_TEMPLATE.md`.

## Interfaces
- Produces: the starter ticket specs P2-02 writes into every new repo.

## Acceptance criteria
- [ ] A planning ticket: the agent asks the owner until the decisions that shape the project are pinned down, with a recommended answer for each question, then writes VISION, ARCHITECTURE, ROADMAP, the project's invariants in AGENTS.md and the next phase's ticket specs.
- [ ] A stack ticket, depending on planning: the empty project that builds, its checks in `check.sh`, CI setup and `setup.sh` tool checks, all in the project layer; guard-file changes go to the owner.
- [ ] The specs name no stack, language or project, and fit `_TEMPLATE.md`.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Ready-made stack templates.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
