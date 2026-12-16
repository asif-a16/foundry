# Vision

## End state
Foundry is the default template for starting a software project. You give a name and a short description; foundry creates a private GitHub repo where AI agents can build it ticket by ticket, safely and in parallel, with no further setup. The project then specialises that infrastructure for its own needs, through its own tickets.

Foundry sets up the infrastructure and stops. The new repo's agents plan and build the project.

## What a new repo has on day one
- Rules for agents (`AGENTS.md`): workflow, code and git standards, and a place for the project's own invariants.
- The brain: a shared board, notes and heartbeats so agents in many worktrees don't collide.
- Worktree management, cross-review by a second model, and a merge gate that only an owner can loosen.
- A `check.sh` and CI that pass on the first commit.
- Starter tickets: plan the project with the owner, then set up its stack, checks and CI.

## Principles
- **One core, many projects.** Every project starts on foundry's core and then owns its copy. A core improvement made in any project comes back to foundry, so every later project starts with it.
- **No stack knowledge in foundry.** Every project-specific choice is made in the project, by its agents and owner, through its normal gates.
- **Questions before files.** The planning ticket pins down the decisions that shape the project before agents build on them.
- **Any machine.** The owner works from several machines. A repo assumes nothing is installed: one setup command checks any machine and names what is missing. CI runs on GitHub's runners unless the repo opts into its own.
- **Least infrastructure.** Each file earns its place; every rule is either a check or one line of AGENTS.md.
- **Proven on itself.** Foundry is built with the process it sets up.

## Not in scope
- Implementing any part of a project, or templates for particular stacks.
- Non-software projects, for now.
- Hosting, deployment or paid services beyond GitHub.
