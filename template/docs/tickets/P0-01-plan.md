# P0-01: Plan the project with the owner

**Depends on:** none · **Phase goal:** the project is planned with its owner, and its empty project builds green

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
The decisions that shape the project are pinned down with the owner and written into the plan, so later tickets build on settled ground.

## Why (link to vision)
Questions before files: a wrong early decision costs every ticket built on it. The stack ticket (P0-02) and every later phase start from this plan.

## Context
`docs/VISION.md` (seeded from the project description), AGENTS.md (Writing; Project), `docs/tickets/_TEMPLATE.md`, `docs/decisions/_TEMPLATE.md`.

## Interfaces
- Consumes: the project name and description.
- Produces: VISION, ARCHITECTURE, ROADMAP, the project's invariants in AGENTS.md, and the next phase's ticket specs.

## Acceptance criteria
- [ ] The agent asks the owner until the decisions that shape the project are settled: users and purpose, scope and non-goals, constraints, stack, architecture, invariants, first phases.
- [ ] Each question carries a recommended answer and why, so the owner can accept or correct it; questions go a few at a time, the next round built on the answers. Owner away → `set P0-01 blocked --q "<questions>"`.
- [ ] VISION, ARCHITECTURE and ROADMAP state the owner's decisions only; a non-obvious choice gets an ADR.
- [ ] AGENTS.md's project part names the project, its owner and its invariants.
- [ ] The next phase's ticket specs exist, from `_TEMPLATE.md`; P0-02's spec names the chosen stack.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Code, tooling or CI (P0-02). Specs beyond the next phase.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
