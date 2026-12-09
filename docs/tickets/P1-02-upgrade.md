# P1-02: Upgrade command

**Depends on:** P1-01 · **Phase goal:** core and project layers are separate, versioned and upgradable

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
In a repo that carries foundry's core, one command brings its core files to a chosen foundry version on a branch, ready to open as a normal PR.

## Why (link to vision)
Without upgrades every generated repo drifts, and each fix has to be made once per repo.

## Context
ADR from P1-01.

## Interfaces
- Produces: the upgrade command; what it reports (changed core files, new version).

## Acceptance criteria
- [ ] Upgrading changes only core files and the version stamp; project-layer files are untouched.
- [ ] A core file edited locally is reported, not silently overwritten.
- [ ] The result goes through the repo's normal gates (worktree, check, cross-review, merge); guard-file changes go to the owner.
- [ ] Tests: upgrade between two versions in a throwaway repo; local core edit detected.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Automatic or scheduled upgrades.

## Teaching
`docs/learn/core-and-project.md`: how an upgrade flows.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
- [ ] Teaching note written
