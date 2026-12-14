# 0003: Core changes flow up, not down

**Status:** accepted · 2026-12-14

## Decision
- A generated repo owns its copy of core after creation. Foundry has no upgrade command and never pushes core changes into a project.
- A project PR that changes a core file also opens a matching PR on foundry. That PR goes through foundry's own gates; foundry's owner decides what becomes core.
- New projects start with foundry's core as it is then, so every accepted improvement reaches every later project.
- No release tags. `version` in `foundry.json` records the core a repo was created from, so a foundry PR from that repo knows its base.

## Why
- Upgrading every project kept them identical but cost a release process and a three-way merge tool, and blocked any project that had improved its own core. The owner chose not to keep old projects in step.
- Projects find core gaps first, by using core. Without an upward path those fixes stay in one repo.
- A foundry PR rather than an issue: the project agent already has the change and its reason, and foundry's cross-review and merge gate judge it like any other core change.

## Consequences
- Supersedes [ADR 0002](0002-upgrade-from-release-tags.md) and the upgrade parts of [ADR 0001](0001-core-and-project-layers.md).
- Projects created at different times carry different cores; a project never assumes it matches foundry's current core.
- P1-04 builds the upward path; generation (P2-02) records where foundry lives for it.
