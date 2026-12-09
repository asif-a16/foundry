# P2-01: Interview and project spec

**Depends on:** P1-01 · **Phase goal:** from a description to a working, empty, private repo

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
A Claude Code command in foundry takes a project description, asks the owner questions until every decision generation needs is settled, and writes a project spec file. It writes no repo.

## Why (link to vision)
Stack, invariants and foundation paths decide every gate in the generated repo. Getting them from the owner up front is cheaper than fixing them after agents have built on them.

## Context
VISION §Principles. P1-01's project-layer format: the spec must hold every value it needs.

## Interfaces
- Produces: the project spec format; the command that writes it.

## Acceptance criteria
- [ ] The spec holds: name, one-line purpose, vision, stack, invariants, foundation paths, review checklist additions, guard entries, CI runner choice, phases with phase 0 ticket outlines.
- [ ] The command asks only about what the description leaves open, and proposes a recommended answer for each question.
- [ ] A spec missing a required value is rejected with what is missing.
- [ ] A sample spec for a small Rust library is committed and passes validation.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Writing the repo (P2-02).

## Teaching
`docs/learn/generating-a-project.md`: what the interview decides and why each answer matters.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
- [ ] Teaching note written
