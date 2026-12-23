# P5-01: Strip foundry to a lite core

**Depends on:** P4-01 · **Phase goal:** a small change costs little process

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
Core does the same job with about half the code, rules and waiting. An agent reads less before it starts, and a small change reaches the owner in one short session.

## Why (link to vision)
VISION: "Least infrastructure. Each file earns its place." P4-01, a change to one script, took four runs of the full gate, five self-review agents and at least three cross-review rounds. Measured on it (Windows, 2026-12-23):
- The full gate takes about 3 minutes; the end-to-end new-project test alone takes 127 s of that.
- Scripts are 1,364 lines and their tests 1,248. `brain.mjs` (491) and `worktree.mjs` (337) are the largest.
- AGENTS.md, WORKFLOW.md and ARCHITECTURE.md are 4,343 words.

## Context
AGENTS.md, `docs/WORKFLOW.md`, `scripts/`, `tests/workflow/`, [ADR 0001](../decisions/0001-core-and-project-layers.md), [ADR 0004](../decisions/0004-third-harness.md).

## Interfaces
- Consumes: nothing new.
- Produces: a smaller core. `brain.mjs` keeps `show`, `next`, `claim`, `set`, `log`, `watch`, `wait` and `sync`.

## Acceptance criteria
Kept, since they are what makes unattended agents safe:
- [ ] Another harness reviews each PR; `merge.sh` still needs a PASS on the head commit and green CI; the owner merges guard-file and UI PRs; `check-base` and the main-push block stay.

Process:
- [ ] One self-review pass before the first push. The separate quality pass goes; cross-review already blocks on what it covers.
- [ ] At most two cross-review rounds, then the owner decides. Dispute tracking (`[disputed]`, `[owner]`) goes, as two rounds make it redundant; the reviewer still gets the ticket and the author's replies.
- [ ] `check.sh` runs its tests in parallel and takes under 60 s locally. The end-to-end new-project test runs in CI on every PR, and locally only on request.

Code:
- [ ] `brain.mjs` loses follow-ups, fix reservations, heartbeats (owner's decision, 2026-12-23), log archives and support for older copies of itself. Open follow-ups are moved to tickets first. A blocking bug becomes an ordinary ticket.
- [ ] `worktree.mjs` loses process hunting. It still never deletes unpushed, uncommitted or ignored files, and keeps a folder it cannot delete.
- [ ] `scripts/` and `tests/workflow/` together are at most 1,300 lines, from 2,612, by removing features, not by compressing code or dropping tests of what stays.

Docs:
- [ ] AGENTS.md, WORKFLOW.md and ARCHITECTURE.md together are at most 2,200 words, each rule stated once.

Proof:
- [ ] A generated repo gets the lite core and passes its own `check.sh`.
- [ ] `bash scripts/check.sh` passes

## Out of scope
New features. Dropping a harness. Updating repos already generated (ADR 0003).

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for what was removed and why, so it is not added back
