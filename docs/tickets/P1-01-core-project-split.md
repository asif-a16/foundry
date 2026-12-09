# P1-01: Split core and project layers

**Depends on:** none · **Phase goal:** core and project layers are separate, versioned and upgradable

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
Foundry holds the core as a distinct set of files. Every project-specific value those files use comes from the project layer. A repo records which core version it carries.

## Why (link to vision)
Upgrades (P1-02) and generation (P2) both need a clear line between files foundry owns and files the project owns.

## Context
ARCHITECTURE §Two layers. Today's project-specific values in core files include `xreview.sh` foundation paths and checklist additions, `AGENTS.md` invariants and repo map, `check.sh` steps, `guard.toml` entries, CI setup steps and `setup.sh` tool checks.

## Interfaces
- Produces: the core file list; the project-layer format and location; the core version stamp.
- Consumes: today's scripts.

## Acceptance criteria
- [ ] Every core file is free of project-specific values; foundry's own values live in its project layer.
- [ ] AGENTS.md is composed of a core part and a project part, and agents still read one file.
- [ ] Foundry runs on its own split layout and `bash scripts/check.sh` passes.
- [ ] A test fails if a core file is edited into a project-specific shape (e.g. it names a project path).
- [ ] ADR for the layout and version stamp.

## Out of scope
The upgrade command (P1-02). Generation (P2).

## Teaching
`docs/learn/core-and-project.md`: the two layers and why.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
- [ ] Teaching note written
