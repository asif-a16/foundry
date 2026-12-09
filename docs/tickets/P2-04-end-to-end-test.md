# P2-04: End-to-end generation test

**Depends on:** P2-03 · **Phase goal:** from a description to a working, empty, private repo

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
Foundry's `check.sh` generates a repo from the committed sample spec in local-only mode and runs the generated repo's own `check.sh` and workflow tests.

## Why (link to vision)
A core or template change that breaks generated repos must fail in foundry, before any project upgrades to it.

## Context
P2-01 sample spec, P2-02 local-only mode.

## Interfaces
- Consumes: generate command, sample spec.

## Acceptance criteria
- [ ] The test fails if the generated repo's check fails or its brain cannot init and sync against a local origin.
- [ ] Runs without network or GitHub.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Generating against real GitHub in CI.

## Teaching
`docs/learn/generating-a-project.md`: how foundry tests its own output.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
- [ ] Teaching note written
