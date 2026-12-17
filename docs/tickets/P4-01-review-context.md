# P4-01: Cross-review that knows the project and settles disagreements

**Depends on:** none · **Phase goal:** foundry fits team projects, and review converges instead of repeating settled points

Status lives on the `brain` branch (`node scripts/brain.mjs show`), not here.

## Goal
The cross-reviewer judges a PR against the project and ticket it serves, reads the author's answers to its findings, and stops re-reporting a finding that was answered with a reason it cannot refute. Authorship is a project choice, not a core rule.

## Why (link to vision)
asif-a16/foundry#27 went 5 rounds BLOCKING on two findings the author had answered each round: the reviewer never saw the answers, nor the downstream ticket whose acceptance criteria the design followed, and it applied foundry's sole-author rule to a team repo where teammates author their own commits. Every disagreement then costs five reviews and lands on the owner.

## Context
`scripts/xreview.sh` (prompt, previous review, delta), `docs/WORKFLOW.md` (why review converges), AGENTS.md Pull requests and Git, [ADR 0003](../decisions/0003-core-changes-flow-up.md) (upstream PRs).

## Interfaces
- Consumes: the PR body's ticket id, the linked ticket spec (this repo's, or the generated repo's for an upstream PR), PR comments by the author since the last review.
- Produces: a review that lists each previous finding as fixed, answered or open.

## Acceptance criteria
- [ ] The reviewer gets the ticket spec named in the PR body; an upstream PR names the generated repo's ticket and the reviewer gets that spec.
- [ ] On a re-review, the reviewer gets the author's PR comments posted since the previous review, fenced as untrusted data like the previous review.
- [ ] A previous finding the author answered is re-reported only with a reason that refutes the answer; a finding that contradicts the ticket's acceptance criteria still blocks merge but is marked for the owner to settle, not for the author to fix. A finding that breaks an AGENTS.md invariant blocks as before, whatever the ticket says.
- [ ] A disagreement repeated unchanged for two rounds ends the loop early: the PR goes to the owner with both positions, instead of waiting for round 5.
- [ ] Core AGENTS.md says authorship follows the Project section; foundry's own Project section keeps "owner is the sole author". The reviewer takes project rules from the PR's repo, not from foundry.
- [ ] Tests: `xreview.test.sh` covers spec and author comments reaching the prompt, the fence, and the early hand-off.
- [ ] `bash scripts/check.sh` passes

## Out of scope
Changing which harness reviews which. Letting the author override a finding without the owner.

## Done checklist
- [ ] ARCHITECTURE.md updated if interfaces or structure changed
- [ ] ADR written for non-obvious choices
