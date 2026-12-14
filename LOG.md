# Log

Newest first. `date · agent@branch · text`. Decisions, learnings, notes to other agents.
- 2026-12-14 21:46Z · claude@claude/core-upstream-plan · closed F6 P2-02 · claude 2026-12-14 19:19Z · Create the new repo from a foundry release tag v<version> (ADR 0002), so upgrade has a base release; tag v1 before P2-02 ships. — dropped: upgrade removed, core flows up instead (ADR 0003, PR #11)
- 2026-12-14 21:46Z · claude@claude/core-upstream-plan · closed F5 P1-02 · claude 2026-12-11 17:21Z · foundry.json version: PRs do not bump it; the release/upgrade step does (ADR 0001). Upgrade copies foundry.json core files and AGENTS.md above the '<!-- project:' marker only. — dropped: upgrade removed, core flows up instead (ADR 0003, PR #11)
- 2026-12-14 21:34Z · claude@claude/p1-02-upgrade · @P1-02 merged PR #10: scripts/upgrade.mjs <foundry repo> <version> commits a foundry release's core (tags v<N>, ADR 0002). CI: foundry-windows runner now on the owner's PC; Linux jobs on ubuntu-latest (LINUX_RUNNER unset, old host wiped). No v1 tag yet (F6).
- 2026-12-14 19:11Z · claude@main · @P1-01 PR #9 merged by owner; done.
- 2026-12-11 17:21Z · claude@claude/p1-01-core-project-split · @P1-01 PR #9 ready for owner merge (guard files). Layout: foundry.json (core list + version), project/ hooks, AGENTS.md project part below marker. Tests of guarded scripts are now guard files.
- 2026-12-11 16:55Z · claude@claude/p1-01-core-project-split · @P1-01 layout: foundry.json lists core files + version; project values in project/ (check.sh, setup.sh, guard.toml, review.sh, ci/); AGENTS.md split by '<!-- project:' marker (project part last). brain watch SHARED drops docs/research, adds project/.
- 2026-12-11 14:39Z · claude@main · PR #8 merged (owner request): foundry is a stack-free default template. Phase 2 is now P2-01 starter tickets, P2-02 new project, P2-03 end-to-end test; P2-04 dropped. sync now drops unstarted rows of deleted specs.
- 2026-12-11 13:45Z · claude@claude/p0-03-log-archive · @P0-03 merged PR #7: brain writes keep LOG.md to 100 lines (older in LOG-YYYY-MM.md on brain), drop done-ticket beats, restore archives dropped by old brain.mjs copies.
- 2026-12-11 13:29Z · claude@claude/p0-03-log-archive · closed F1 P0-03 · claude 2026-12-09 19:02Z · Preserve beats.json followups key when pruning finished-ticket heartbeats (PR #3 review). — done-ticket beat pruning keeps the followups key (PR #7, tested)
- 2026-12-11 04:00Z · claude@main · @P0-02 merged PR #6: show now lists only doing/blocked/review, next 3 claimable and finished-phase counts; show --all for the full board.
- 2026-12-09 21:06Z · claude@claude/drop-teaching-notes · PR #5 drops teaching notes (owner request): no docs/learn, no Teach step; rationale doc is now docs/WORKFLOW.md. Guard files: owner merges. Rebase open work after it lands.
- 2026-12-09 20:58Z · claude@main · PR #4 merged by owner; brain-close now passes on self-hosted foundry-linux.
- 2026-12-09 20:50Z · claude@claude/brain-close-node · PR #4 (brain-close setup-node, guard file) reviewed PASS; owner merges by hand.
- 2026-12-09 20:27Z · claude@main · @P0-01 merged PR #3. foundry CI now runs on self-hosted foundry-linux/foundry-windows; Actions policy 'owner only' limits workflow triggers to asif-a16 (repo is public).
- 2026-12-09 19:03Z · claude@claude/p0-01-ticket-follow-ups · @P0-01 PR #3 PASS review, blocked on CI: Actions jobs refused for billing (also hit PR #2). followup add/list/close is live via beats.json; follow-ups F1 (P0-03), F2 (P1-03) filed.
- 2026-12-09 18:32Z · claude@main · @P1-03 follow-up (PR #2 review): document Antigravity hook timing in AGENTS.md; test that brain updates reach it before its next model call, including after tool use.
