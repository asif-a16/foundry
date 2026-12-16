# 0005: Marking a core change upstream or local

**Status:** accepted · 2026-12-16

## Decision
- A project PR that changes a core file (content or mode) carries exactly one body line: `Core: upstream <foundry PR URL>` or `Core: local: <reason>`.
- check-base enforces it, running the base revision's `scripts/upstream.mjs gate`. An upstream link must be a PR on the recorded foundry repo, not closed, whose body carries the change's fingerprint: a hash of the changed core files' new core parts and modes.
- The link runs one way, project to foundry. The foundry PR carries the change, its reason and the fingerprint, never the project's URL or name.
- Cross-review records the mark it judged; merge.sh refuses a PR whose mark changed since, and a changed mark gets a full review.
- `foundry.json` records `foundry` as a GitHub owner/name at creation; local-only repos (tests) record none.
- The foundry change is the project PR's core diff three-way merged onto foundry's current main, counting only AGENTS.md above the project marker and `foundry.json` without `base` and `foundry`. `open` runs foundry's check before pushing.

## Why
- A body line over a label or a file: the agent already writes the body, a reader sees it, and changing it needs no commit. A file in the tree would carry project reasons into foundry.
- check-base over merge.sh alone: guard-file PRs are merged by the owner on GitHub, past merge.sh; a red check-base shows the owner before merging. It runs the base revision's copy, and `upstream.mjs` is a guard file, so no agent PR loosens the gate. Foundry is public, so CI's own token reads the linked PR.
- A fingerprint over comparing file lists or dates: same files can carry a different change, and an old merged PR touched the same files. A hash names this change without revealing a private project's code.
- The gate checks the link, not the foundry PR's final content: foundry's own review may revise or narrow the change, and foundry's owner decides what becomes core (ADR 0003).
- No link back: foundry is public and generated repos are private; a URL names the project. P1-04 asked for a link back; the project PR's link to foundry is the pair's record.
- Owner/name over the remote URL: a URL can hold credentials and differs per clone. It names only the account the project's own remote already shows.
- A three-way merge from the PR's merge base, not a patch from `base`: it carries only this PR's change, and keeps foundry's newer work.

## Consequences
- A body edit re-runs check-base (`edited` trigger).
- A later change to the PR's core files changes the fingerprint: re-run `open` and close the old foundry PR.
- If foundry turns private, check-base cannot read the linked PR and fails upstream marks until CI gets a token for it.
- check-base is not a required status in generated repos: GitHub's free plan cannot require status checks on private repos. The owner's hand merges rely on seeing it red.
