# 0003: Core changes flow up, not down

**Status:** accepted · 2026-12-14

## Decision
- A generated repo owns its copy of core after creation. Foundry has no upgrade command and never pushes core changes into a project.
- A project PR that changes a core file is upstream or local. Upstream (the default): it also opens a matching PR on foundry, through foundry's own gates; foundry's owner decides what becomes core. Local: the change suits only this repo, and the PR says why; no foundry PR.
- New projects start with foundry's core as it is then, so every accepted improvement reaches every later project.
- No releases and no version number: `foundry.json` drops `version`. Generation (P2-02) records `base`, the foundry commit a repo was created from, so a foundry PR from that repo knows what it changed.

## Why
- Upgrading every project kept them identical but cost a release process and a three-way merge tool, and blocked any project that had improved its own core. The owner chose not to keep old projects in step.
- Projects find core gaps first, by using core. Without an upward path those fixes stay in one repo.
- A version number needs a bump step, which went with releases; a commit is exact and needs none.
- Local changes: foundry is a starting template, so a project may specialise its core when the need is its own; forcing every tweak through foundry, or a new project hook, costs more than it saves.
- A foundry PR rather than an issue: the project agent already has the change and its reason, and foundry's cross-review and merge gate judge it like any other core change.

## Consequences
- Supersedes [ADR 0002](0002-upgrade-from-release-tags.md) and the upgrade and version-stamp parts of [ADR 0001](0001-core-and-project-layers.md).
- Projects created at different times carry different cores; a project never assumes it matches foundry's current core.
- The upward path stays by hand: the agent opens the foundry PR with gh. A tool and merge gate for it (P1-04) were dropped as more machinery than a template should carry.
