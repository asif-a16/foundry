# P1-04: Core changes flow back to foundry

**Depends on:** P1-01 · **Phase goal:** core and project layers are separate, and core improvements made in projects come back to foundry

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
In a generated repo, a PR whose core change would help any project also opens a matching PR on foundry, carrying the change and its reason, so foundry's core improves from the projects that use it.

## Why (link to vision)
One core, many projects: projects find core gaps first. Without this, an improvement stays in the one repo that made it.

## Context
[ADR 0003](../decisions/0003-core-changes-flow-up.md), [ADR 0001](../decisions/0001-core-and-project-layers.md), AGENTS.md Layers and Pull requests.

## Interfaces
- Consumes: `foundry.json` (`core`, `base`); where the repo finds foundry (this ticket decides; P2-02 records it at creation).
- Produces: the step that opens the foundry PR, and the link between the two PRs.

## Acceptance criteria
- [ ] A project PR that changes a core file (AGENTS.md: only above the project marker) is marked upstream or local. Upstream does not merge until it links a foundry PR with the same change; local states its reason.
- [ ] Cross-review blocks a local change that would help other projects, belongs in `project/`, or weakens a gate.
- [ ] The foundry PR carries the change, the project PR's reason and the change's fingerprint; the project PR links to it, not back ([ADR 0005](../decisions/0005-upstream-marking.md)). It is an ordinary foundry PR through foundry's gates.
- [ ] A project PR that changes no core file is unaffected.
- [ ] In foundry itself the step does nothing.
- [ ] Nothing personal beyond the git author goes into the project's tracked files.
- [ ] The foundry PR's title, body and commits carry no project-specific or personal detail beyond the core change itself, since foundry may be visible to people who cannot see the project.
- [ ] Tests: in throwaway local repos, a core change is detected and its foundry change is prepared; a project-only change is not.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Pushing foundry changes into existing projects (ADR 0003). Merging the foundry PR: foundry's own loop does that.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
