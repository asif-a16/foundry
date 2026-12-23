# P0-02: Set up the stack

**Depends on:** P0-01 · **Phase goal:** the project is planned with its owner, and its empty project builds green

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
The empty project on the stack P0-01 chose builds, and its checks run in `check.sh` and CI, so every later ticket starts green.

## Why (link to vision)
Green from the first commit: the gates only protect what they check. Every product ticket builds on this project and its checks.

## Context
`docs/ARCHITECTURE.md` and the ADRs from P0-01; AGENTS.md Layers.

## Interfaces
- Consumes: the stack and layout decided in P0-01.
- Produces: the empty project and its checks, which every later ticket extends.

## Acceptance criteria
- [ ] The empty project builds, with no product code.
- [ ] `project/check.sh` builds it and runs its formatter, linter and tests.
- [ ] `project/ci/` installs what CI needs before `check.sh`; `project/setup.sh` fails, naming the tool, when a local tool is missing.
- [ ] `project/review.sh` names the paths whose new behaviour needs tests; `project/guard.toml` adds any new gate files.
- [ ] Every change is in the project layer; no core file is edited.
- [ ] The PR touches guard files, so the owner merges it by hand (AGENTS.md Pull requests).
- [ ] `bash scripts/check.sh` passes, locally and in CI.

## Out of scope
Product features. Deployment.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
