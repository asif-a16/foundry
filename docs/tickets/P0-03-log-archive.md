# P0-03: Log archive and heartbeat cleanup

**Depends on:** P0-01 · **Phase goal:** agents' default view stays small and follow-ups are never lost

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
Old log lines move out of `LOG.md` into archive files on the brain branch, and heartbeats of finished tickets are deleted, so the files every command reads and rewrites stay small.

## Why (link to vision)
`LOG.md` and `beats.json` only grow. Every write rewrites `LOG.md`, and git output is read into a fixed buffer, so an unbounded log eventually breaks the brain. Archived lines stay searchable.

## Context
`scripts/brain.mjs` (`log`, `beat`, `close-merged`, `commitBrain`).

## Interfaces
- Produces: archive files on the brain branch; the rule that decides what is archived.

## Acceptance criteria
- [ ] `LOG.md` keeps only recent lines; older ones are in archive files on the brain branch, none lost.
- [ ] Archiving happens as part of normal brain writes, with no separate command to remember.
- [ ] A ticket's heartbeat is removed when it goes done.
- [ ] `watch` never reports archived lines as new.
- [ ] Tests in `tests/workflow/brain.test.mjs`.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Rewriting brain git history.

## Teaching
`docs/learn/agent-workflow.md`: what is archived, when, and where to find it.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
- [ ] Teaching note written
