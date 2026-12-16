# 0005: Marking a core change upstream or local

**Status:** accepted · 2026-12-16

## Decision
- A project PR that changes a core file carries one body line: `Core: upstream <foundry PR URL>` or `Core: local: <reason>`.
- check-base enforces it, running the base revision's `scripts/upstream.mjs gate`. An upstream link must be a PR on the recorded foundry repo, open or merged after this PR branched, touching every changed core file.
- `foundry.json` records `foundry` as a GitHub owner/name at creation.
- The foundry change is the project PR's core diff three-way merged onto foundry's current main, counting only AGENTS.md above the project marker and `foundry.json` without `base` and `foundry`.

## Why
- A body line over a label or a file: the agent already writes the body, a reader sees it, and changing it needs no commit. A file in the tree would carry project reasons into foundry.
- check-base over merge.sh: guard-file PRs are merged by the owner on GitHub, past merge.sh; a red check stops both. It runs the base revision's copy, so a PR cannot loosen the gate it is judged by. Foundry is public, so CI's own token can read the linked PR.
- Owner/name over the remote URL: a URL can hold credentials and differs per clone. It names only the account the project's own remote already shows.
- A three-way merge from the PR's merge base, not a patch from `base`: it carries only this PR's change, and keeps foundry's newer work.

## Consequences
- A body edit re-runs check-base (`edited` trigger).
- If foundry turns private, check-base cannot read the linked PR and fails upstream marks until CI gets a token for it.
