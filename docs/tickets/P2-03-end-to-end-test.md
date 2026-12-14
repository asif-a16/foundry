# P2-03: End-to-end new-project test

**Depends on:** P2-02 · **Phase goal:** from a name and a description to a private repo on the default template

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
Foundry's `check.sh` creates a project in local-only mode and runs the new repo's own `check.sh` and workflow tests.

## Why (link to vision)
A core or template change that breaks new repos must fail in foundry, before any new project starts on it.

## Context
P2-02 local-only mode.

## Interfaces
- Consumes: the new-project command.

## Acceptance criteria
- [ ] The test fails if the new repo's check fails or its brain cannot init and sync against a local origin.
- [ ] Runs without network or GitHub.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Creating against real GitHub in CI.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
