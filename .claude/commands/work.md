---
description: One iteration of the worker loop from AGENTS.md
argument-hint: "[ticket id]"
---
Run one iteration of the **Worker loop** in `AGENTS.md`. Ticket: `$ARGUMENTS` (the id given after `/work`; next claimable if none).

- Follow the loop exactly, including Pull requests and cross-review.
- `node scripts/brain.mjs beat "<doing now>"` when your focus changes.
- Blocked on a fix ticket you filed (AGENTS.md §Workarounds)? Run it as step 3 there says, then resume your ticket. Stop only if the fix needs the owner.
- Otherwise stop after one ticket is merged or blocked, or when nothing is claimable. End with one line: ticket, PR, status.
