# 0002: Upgrade from release tags

**Status:** superseded by 0003 · 2026-12-14

## Decision
- A foundry release is a tag `v<version>` on a foundry commit whose `foundry.json` carries that version. A PR bumps `version`; the tag goes on its merge commit.
- `scripts/upgrade.mjs <foundry repo> <version>` fetches the repo's current release and the target, and compares each core file (AGENTS.md: its core part) three ways: unchanged from the current release → replaced, deleted or added; already the target → left; otherwise → edited locally, as is a local file, tracked or not, where a new core file goes. A file leaving core that the release still holds has moved to the project layer and is left alone.
- Any locally edited core file stops the upgrade before it changes anything. Otherwise it makes one commit on the current branch, which goes through the normal PR gates; merge.sh hands guard-file changes to the owner as usual.
- The foundry repo is an argument, not a stored setting.

## Why
- Without the current release as a base, a local edit and an older foundry version look the same; tags give that base without stamping file hashes, which every core PR would have to update and would conflict on.
- Stopping on any local edit, rather than applying the rest, keeps the version stamp true: a repo never says v<N> while carrying part of v<N-1>. A local core edit breaks the one-core invariant anyway; it belongs in the project layer or in foundry.
- A stored foundry URL would be identical, core and personal (it names the owner's account) in every generated repo; the owner who starts an upgrade knows where foundry lives.

## Consequences
- A generated repo can upgrade only from a version that was tagged: P2-02 creates repos from a release tag.
- Upgrade never creates project files, and the core test requires every `project` path to exist, so a release must not add paths to `project` until a release can supply them another way.
