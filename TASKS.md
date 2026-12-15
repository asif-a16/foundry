# Tasks

Edit only with `node scripts/brain.mjs`. Specs: docs/tickets/<id>-*.md on main.
Status: todo · doing · blocked · review · done.

| Ticket | Title | Needs | Owner | Status | Branch | PR | Question |
|-|-|-|-|-|-|-|-|
| P0-01 | Follow-ups attached to tickets |  | claude | done | claude/p0-01-ticket-follow-ups | 3 |  |
| P0-02 | Compact board |  | claude | done | claude/p0-02-compact-board | 6 |  |
| P0-03 | Log archive and heartbeat cleanup | P0-01 | claude | done | claude/p0-03-log-archive | 7 |  |
| P1-01 | Split core and project layers |  | claude | done | claude/p1-01-core-project-split | 9 |  |
| P1-02 | Upgrade command | P1-01 | claude | done | claude/p1-02-upgrade | 10 |  |
| P2-01 | Starter phase 0 tickets | P1-01 | claude | blocked | claude/p2-01-starter-tickets | 12 | PR #12 passed review, ubuntu CI and check-base. The one self-hosted runner 'foundry-windows' passed on 12-14 but now fails 'bash: command not found'. On whichever machine it now runs, put Git Bash on the runner service's PATH and restart it; then merge.sh 12. |
| P2-02 | New project from the template | P2-01 |  | todo |  |  |  |
| P2-03 | End-to-end new-project test | P2-02 |  | todo |  |  |  |
| P1-03 | Antigravity as a third harness |  |  | todo |  |  |  |
| P1-04 | Core changes flow back to foundry | P1-01 |  | todo |  |  |  |
