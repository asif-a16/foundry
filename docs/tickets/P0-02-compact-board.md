# P0-02: Compact board

**Depends on:** none · **Phase goal:** agents' default view stays small and follow-ups are never lost

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
`show` prints active work only: tickets doing, blocked or in review, the next few claimable tickets, and one summary line per phase whose tickets are all done. `show --all` prints the full board.

## Why (link to vision)
`show` runs at every session start and every `/work`. Listing every finished ticket costs context that grows with the project and tells the agent nothing.

## Context
`scripts/brain.mjs` (`show`, `next`).

## Interfaces
- Produces: `show` output format; `show --all`.

## Acceptance criteria
- [ ] Finished tickets do not appear in default `show`, except as a per-phase summary line with the count.
- [ ] Blocked tickets with questions, stale heartbeats and the next claimable tickets still appear.
- [ ] `show --all` matches today's output.
- [ ] Tests in `tests/workflow/brain.test.mjs`.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Changing `TASKS.md` storage.

## Teaching
`docs/learn/agent-workflow.md`: why the default view hides finished work.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
- [ ] Teaching note written
