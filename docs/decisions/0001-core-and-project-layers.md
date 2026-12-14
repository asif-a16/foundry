# 0001: Core and project layers

**Status:** accepted · 2026-12-11; its upgrade and version-stamp parts superseded by 0003

## Decision
- Core files stay at their working paths. `foundry.json` lists them (`core`), lists the project-layer files core reads (`project`), and holds `version`, the core version the repo carries.
- `foundry.json` is itself core, so the version travels with the files it describes: an upgrade replaces both together. PRs do not bump it; the release and upgrade step does (P1-02).
- Project values core files read live in `project/`: `check.sh`, `setup.sh`, `guard.toml`, `review.sh` (sourced from the root checkout's copy, like `xreview.sh` itself) and `ci/` (a composite action, so a project can use setup actions). The gate parts are guard files.
- AGENTS.md stays one file, so every harness reads it unchanged: core above the `<!-- project:` marker, the project's own part below. An upgrade replaces only the part above.
- `tests/workflow/core.test.mjs` fails if a core file names a tracked path that is neither core nor in `project`.

## Why
- Moving core into a `core/` directory would change every path in hooks, docs and agents' habits, and still need a list for files that must sit at fixed places (`.github/`, `AGENTS.md`).
- A per-PR version bump makes parallel PRs conflict; a foundry commit SHA cannot stamp foundry itself.
- AGENTS.md built from two source files needs a build step and a freshness check; Codex reads only `AGENTS.md` and Claude's `@` import does not reach Codex.
- One project config file would need a parser in bash, node and YAML; one file per consumer needs none.

## Consequences
- Upgrade (P1-02) copies `foundry.json`'s `core` files and AGENTS.md's core part, and nothing else.
- Generation (P2) writes the default project layer: `project` files, AGENTS.md's project part, the plan docs.
- Core files may grow new project hooks only through foundry, each listed in `project`.
- A test of a guarded script is itself a guard file, so check-base runs both from the same revision.
