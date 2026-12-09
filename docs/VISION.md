# Vision

## End state
You describe a project in a few paragraphs. Foundry asks questions until the decisions that shape it are pinned down, then creates a private GitHub repo where AI agents can build it ticket by ticket, safely and in parallel, with no further setup.

Foundry sets up the infrastructure and stops. The generated repo's agents build the project.

## What a generated repo has on day one
- Rules for agents (`AGENTS.md`): workflow, invariants for this project, code and git standards.
- A plan: VISION, ARCHITECTURE outline, ROADMAP, and phase 0 ticket specs.
- The brain: a shared board, notes and heartbeats so agents in many worktrees don't collide.
- Worktree management, cross-review by a second model, and a merge gate that only an owner can loosen.
- Checks and CI for its stack, passing on an empty project that builds.

## Principles
- **One core, many projects.** Tooling is shared and upgradable. A fix made once reaches every project.
- **Questions before files.** A wrong invariant or stack choice costs more than a slow interview.
- **Least infrastructure.** Each generated file earns its place; every rule is either a check or one line of AGENTS.md.
- **Proven on itself.** Foundry is built with the process it generates.

## Not in scope
- Implementing any part of a generated project.
- Non-software projects, for now.
- Hosting, deployment or paid services beyond GitHub.
