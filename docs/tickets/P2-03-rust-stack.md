# P2-03: Rust stack template

**Depends on:** P2-02 · **Phase goal:** from a description to a working, empty, private repo

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
A Rust stack template: an empty Cargo workspace that builds, `check.sh` steps (format, lints, tests, dependency policy), CI setup, `setup.sh` tool checks and default foundation paths.

## Why (link to vision)
First stack, closest to tropos, whose Rust gates are proven.

## Context
tropos `xtask` gate, `deny.toml`, `clippy.toml` and CI workflows, as reference only.

## Interfaces
- Produces: the stack template format other stacks follow.

## Acceptance criteria
- [ ] A repo generated with this stack passes its own `check.sh` on Linux and Windows.
- [ ] CI on that repo goes green.
- [ ] No tropos-specific rules (determinism bans, fixed-point, vendor data) unless the spec's invariants ask for them.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Mutation testing and benchmark ratchets (a later ticket if wanted).

## Teaching
`docs/learn/stacks.md`: what a stack template provides.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
- [ ] Teaching note written
