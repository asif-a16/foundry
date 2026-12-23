# Agent workflow

Why the rules in `AGENTS.md` are as they are.

- **Brain on its own branch:** agents write status and notes many times an hour; commits built from git objects, retried on races, keep that off main and out of every checkout.
- **Hooks** run the brain because agents forget to. They act only when an agent does, so a blocked agent runs `wait`, which costs no tokens. Each names its harness with `--as`. Codex starts hooks in the session's folder, so a launcher finds the repo root; Antigravity starts them in `.agents/` and reads JSON (`--inject`).
- **No workarounds:** a workaround hides the bug and is never removed.
- **One self-review:** each cross-review round costs a full check and a fresh reviewer, so the author removes the obvious first.
- **Least code:** agents write code cheaply, but every line is maintained. So review blocks on dead code, duplication and needless complexity with no failure needed.
- **Another harness reviews,** because different models catch different mistakes. Codex reviews Claude, Claude reviews Antigravity, Antigravity reviews Codex; if that one is unavailable, the third, then a fresh session of the author's.
- **Only P0/P1 problems the PR introduced are reported,** and no what-ifs: a reviewer can always find another edge case, and minor issues bury real ones.
- **Two rounds, then the owner:** the first review is exhaustive; the second checks the fixes and answers and blocks only on what changed since. More rounds between the same two positions change nothing. After a merge of main the review is full again, as it can expose unseen code.
- **The reviewer gets the ticket and the author's answers,** else it repeats settled points.
- **Pinned model and effort** (Codex, Antigravity): high for code, medium for docs, so the gate does not drift with a user's defaults.
- **A PR can't change its reviewer or its gate:** agents run main's `xreview.sh`, `merge.sh` runs from `origin/main`, and the `check-base` job uses the base's guard files. Antigravity reviews a copy of main without hooks, under deny rules.
- **UI changes go to the owner,** since no reviewer can see them.
