# P0-01: Follow-ups attached to tickets

**Depends on:** none · **Phase goal:** agents' default view stays small and follow-ups are never lost

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
A follow-up (a review P2/P3, a note for later work) is stored against the ticket or phase it belongs to, shown to whoever claims that ticket, and stays open until closed.

## Why (link to vision)
Today follow-ups are log lines like `@P2C ...`. Agents see only the last 10 log lines and new ones since their last check, so a note for a ticket weeks away is never seen again (tropos logged 81 in three weeks). Every generated repo inherits this.

## Context
`scripts/brain.mjs`, `docs/learn/agent-workflow.md`, AGENTS.md §Pull requests step 6.

## Interfaces
- Produces: brain commands to add, list and close follow-ups for a ticket or phase; follow-up storage on the brain branch.
- Consumes: the existing commit-and-retry write path.

## Acceptance criteria
- [ ] A follow-up can target a ticket id or a phase (e.g. `P2`); adding one is one atomic brain write, safe under concurrent writers.
- [ ] `claim <id>` prints the open follow-ups for that ticket and its phase.
- [ ] A follow-up is closed with a reason (fixed, ticket created, dropped) and no longer shown.
- [ ] AGENTS.md §Pull requests step 6 and §Brain use the new command instead of `log` for follow-ups.
- [ ] Tests in `tests/workflow/brain.test.mjs`: add, show on claim, close, two agents adding at once.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Migrating old tropos log lines. Board display changes (P0-02).

## Teaching
`docs/learn/agent-workflow.md`: why follow-ups are attached to tickets instead of the log.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
- [ ] Teaching note written
