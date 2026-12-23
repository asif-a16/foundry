#!/usr/bin/env node
// Shared brain for every agent in every worktree: ticket status, log and heartbeats on the `brain` branch,
// written with git plumbing (no checkout) and retried when another agent pushed first.
// Commands: AGENTS.md, Brain. Also, for CI and other scripts: init, close-merged, whoami.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" };
const sh = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: "utf8", env, stdio: ["pipe", "pipe", "pipe"], maxBuffer: 1e7, ...opts }).trim();
const root = sh("git", ["rev-parse", "--show-toplevel"]);
const git = (args, opts = {}) => sh("git", args, { cwd: root, ...opts });
const tryGit = (args, opts) => { try { return git(args, opts); } catch { return ""; } };

const BRAIN = "brain";
const FILES = ["TASKS.md", "LOG.md", "beats.json"];
const STATUSES = ["todo", "doing", "blocked", "review", "done"];
const COLUMNS = ["ticket", "title", "needs", "owner", "status", "branch", "pr", "question"];
const HEAD = "| Ticket | Title | Needs | Owner | Status | Branch | PR | Question |";
const ID = /^P\d+[a-z]?-\d+$/i;
const SHARED = /^(AGENTS\.md|docs\/(VISION|ARCHITECTURE|ROADMAP)\.md|docs\/(decisions|tickets)\/|project\/)/;
const STALE_MIN = 15, SHOW_NEXT = 3, SHOW_LOG = 8, LOG_KEEP = 100, BEAT_MS = 5 * 60000, WATCH_MS = 60000, WAIT_MS = 15000;

const fail = (msg) => { console.error(msg); process.exit(1); };
const [cmd, ...rest] = process.argv.slice(2);
const flags = {}, pos = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith("--")) {
    const next = rest[i + 1];
    flags[rest[i].slice(2)] = next === undefined || next.startsWith("--") ? true : rest[++i];
  } else pos.push(rest[i]);
}

const fetchRef = (b, timeout = 20000) => {
  try { git(["fetch", "--quiet", "origin", `+refs/heads/${b}:refs/remotes/origin/${b}`], { timeout }); return true; }
  catch { return false; }
};
const revOf = (b) => tryGit(["rev-parse", "--verify", "--quiet", `origin/${b}`]);
const read = (ref, path) => tryGit(["show", `${ref}:${path}`]);
const branch = () => tryGit(["branch", "--show-current"]);
// Antigravity sets no environment marker, so it is what remains.
const agent = () => flags.as || process.env.BRAIN_AGENT
  || (process.env.CLAUDECODE ? "claude" : process.env.CODEX_THREAD_ID ? "codex" : "antigravity");
// Teammates may run the same harness, so an agent is harness and git user.name: `claude (Asif)`.
const me = () => { const mate = tryGit(["config", "user.name"]); return mate ? `${agent()} (${mate})` : agent(); };
const ticketOfBranch = () => (branch().match(/(P\d+[a-z]?-\d+)/i) || [])[1]?.toUpperCase() || "";

// --- Board table ------------------------------------------------------------------------------
function parse(md) {
  const lines = md.split("\n");
  const start = lines.findIndex((l) => l.startsWith("| Ticket |")) + 2;
  let end = start;
  while (lines[end]?.startsWith("|")) end++;
  const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  const rows = lines.slice(start, end).map((l) => Object.fromEntries(COLUMNS.map((c, i) => [c, cells(l)[i] ?? ""])));
  return { before: lines.slice(0, start), rows, after: lines.slice(end) };
}
const render = (t) => [...t.before,
  ...t.rows.map((r) => `| ${COLUMNS.map((c) => String(r[c] ?? "").replace(/[|\n]/g, " ")).join(" | ")} |`), ...t.after].join("\n");
const row = (t, id) => t.rows.find((r) => r.ticket === id) || fail(`${id} not on the board. Run: node scripts/brain.mjs sync`);
const needsMet = (t, r) => r.needs.split(/[,\s]+/).filter(Boolean).every((n) => t.rows.find((x) => x.ticket === n)?.status === "done");
const claimable = (t, r) => r.status === "todo" && !r.owner && needsMet(t, r);
const board = () => parse(read(`origin/${BRAIN}`, "TASKS.md"));
const parseBeats = (text) => { try { return JSON.parse(text); } catch { return {}; } };

// --- Commit to the brain branch, retrying on races --------------------------------------------
// quiet: one short attempt that reports failure instead of exiting, for hooks.
function commitBrain(message, mutate, { quiet = false, create = false } = {}) {
  const tries = quiet ? 1 : 4, timeout = quiet ? 8000 : 20000;
  for (let attempt = 1; attempt <= tries; attempt++) {
    fetchRef(BRAIN, timeout);
    const parent = revOf(BRAIN);
    if (!parent && !create) fail("No brain branch on origin. Run: node scripts/brain.mjs init");
    const files = Object.fromEntries(FILES.map((f) => [f, parent ? read(parent, f) : ""]));
    if (mutate(files) === false) return false;
    const entries = parent ? git(["ls-tree", parent]).split("\n").filter((l) => !FILES.includes(l.split("\t")[1])) : [];
    for (const [name, text] of Object.entries(files))
      entries.push(`100644 blob ${git(["hash-object", "-w", "--stdin"], { input: text.replace(/\n*$/, "\n") })}\t${name}`);
    const tree = git(["mktree"], { input: entries.join("\n") + "\n" });
    if (parent && tree === git(["rev-parse", `${parent}^{tree}`])) return true;
    const commit = git(["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", message]);
    try { git(["push", "--quiet", "origin", `${commit}:refs/heads/${BRAIN}`], { timeout }); fetchRef(BRAIN, timeout); return true; }
    catch (e) {
      const error = String(e.stderr || e.message);
      if (!quiet && !/non-fast-forward|fetch first|rejected|cannot lock ref/.test(error)) fail(error.trim());
    }
  }
  if (!quiet) fail(`Could not push to ${BRAIN} after ${tries} attempts.`);
  return false;
}
const editBoard = (message, fn) => commitBrain(message, (f) => {
  const t = parse(f["TASKS.md"]);
  fn(t);
  f["TASKS.md"] = render(t);
  // Every write rewrites the file, so it must not grow with the project.
  const beats = parseBeats(f["beats.json"]);
  for (const r of t.rows) if (r.status === "done") delete beats[r.ticket];
  f["beats.json"] = JSON.stringify(beats, null, 1);
});
const pushBeat = (id, text, opts) => commitBrain(`beat ${id}`, (f) => {
  // Only the claim's own worktree refreshes its heartbeat, so a stale claim stays visible.
  const r = parse(f["TASKS.md"]).rows.find((x) => x.ticket === id);
  if (r?.owner !== me() || r.branch !== branch() || r.status === "done") return false;
  const beats = parseBeats(f["beats.json"]);
  beats[id] = { text: text || beats[id]?.text || "", at: new Date().toISOString() };
  f["beats.json"] = JSON.stringify(beats, null, 1);
}, opts);

// --- Local state for hooks (git common dir: shared by worktrees, never committed) -------------
const stateFile = join(resolve(root, git(["rev-parse", "--git-common-dir"])), "brain-state.json");
const readState = () => { try { return JSON.parse(readFileSync(stateFile, "utf8")); } catch { return {}; } };
const saveState = (key, value) => { try { writeFileSync(stateFile, JSON.stringify({ ...readState(), [key]: value })); } catch {} };
const session = () => flags.session || { claude: process.env.CLAUDE_CODE_SESSION_ID, codex: process.env.CODEX_THREAD_ID }[agent()];

// --- Log: `- <time> · <agent>@<branch> · <text>`, newest first --------------------------------
const signature = () => `${me()}@${branch() || "?"}`;
const logLines = (md) => md.split("\n").filter((l) => l.startsWith("- "));
const textOf = (l) => l.split(" · ").slice(2).join(" · ");
const freshLines = (from, to) => {
  const seen = new Set(logLines(read(from, "LOG.md"))), mine = ` · ${signature()} · `;
  return logLines(read(to, "LOG.md")).filter((l) => !seen.has(l) && !l.includes(mine));
};
function digest(fresh, awaited = () => false) {
  const kept = fresh.filter((l, i) => i < SHOW_LOG || textOf(l).includes("@") || awaited(l)), cut = fresh.length - kept.length;
  return `[brain] new log:\n${kept.join("\n")}${cut ? `\n(${cut} older not shown: git show origin/${BRAIN}:LOG.md)` : ""}`;
}
const mergedPr = (b) => {
  try {
    const prs = JSON.parse(sh("gh", ["pr", "list", "--head", b, "--state", "all", "--json", "number,state"], { cwd: root, timeout: 15000 }));
    return prs.some((p) => p.state === "OPEN") ? "" : String(prs.find((p) => p.state === "MERGED")?.number || "");
  } catch { return ""; }
};

const commands = {
  init() {
    fetchRef(BRAIN);
    if (revOf(BRAIN)) return console.log("brain already exists.");
    commitBrain("chore: init brain", (f) => {
      f["TASKS.md"] = `# Tasks\n\nEdit only with \`node scripts/brain.mjs\`. Specs: docs/tickets/<id>-*.md on main.\n\n${HEAD}\n|-|-|-|-|-|-|-|-|`;
      f["LOG.md"] = "# Log\n\nNewest first; older lines are in this file's git history.\n";
      f["beats.json"] = "{}";
    }, { create: true });
    console.log("brain created. Next: node scripts/brain.mjs sync");
  },

  sync() {
    let changed;
    editBoard("chore: sync tickets", (t) => {
      // Per attempt and after the brain fetch: main is then at least as new as the one any row on the board came from,
      // so a row is never dropped for a spec this view of main has not seen yet.
      if (!fetchRef("main")) fail("Cannot fetch main; sync needs it to tell deleted specs from unseen ones.");
      changed = [];
      const ids = new Set();
      for (const p of git(["ls-tree", "--name-only", "origin/main", "docs/tickets/"]).split("\n")) {
        const id = (p.match(/\/(P\d+[a-z]?-\d+)-/i) || [])[1]?.toUpperCase();
        if (!id) continue;
        if (ids.has(id)) fail(`Two specs on main share ${id}: renumber one by PR.`);
        ids.add(id);
        const md = read("origin/main", p);
        const title = (md.match(/^#\s*[^:]+:\s*(.+)$/m) || [])[1] || id;
        const needs = ((md.match(/\*\*Depends on:\*\*\s*([^·\n]+)/) || [])[1]?.match(/P\d+[a-z]?-\d+/gi) || []).join(",").toUpperCase();
        const r = t.rows.find((x) => x.ticket === id);
        if (!r) { t.rows.push({ ticket: id, title, needs, status: "todo" }); changed.push(id); }
        else if (r.status === "todo" && (r.title !== title || r.needs !== needs)) { Object.assign(r, { title, needs }); changed.push(`${id} (updated)`); }
      }
      // A spec deleted before anyone started it was dropped from the plan.
      const dropped = t.rows.filter((r) => !ids.has(r.ticket) && !r.owner && r.status === "todo");
      t.rows = t.rows.filter((r) => !dropped.includes(r));
      changed.push(...dropped.map((r) => `${r.ticket} (removed)`));
    });
    console.log(changed.length ? `Synced ${changed.join(", ")}` : "Board matches the specs on main.");
  },

  show() {
    const online = fetchRef(BRAIN);
    if (!revOf(BRAIN)) return console.log("No brain branch yet. Run: node scripts/brain.mjs init && node scripts/brain.mjs sync");
    console.log(`brain${online ? "" : " (offline, last fetched)"} · you: ${agent()}@${branch() || "?"}`);
    const t = board(), beats = parseBeats(read(`origin/${BRAIN}`, "beats.json"));
    // Finished and far-off tickets cost context at every session start and tell the agent nothing.
    const next = t.rows.filter((r) => claimable(t, r)).slice(0, SHOW_NEXT);
    const rows = flags.all ? t.rows : t.rows.filter((r) => ["doing", "blocked", "review"].includes(r.status) || next.includes(r));
    for (const r of rows) {
      const by = [r.owner, r.branch, r.pr && `PR #${r.pr}`].filter(Boolean).join(" · ");
      console.log(`${r.ticket.padEnd(7)} ${r.status.padEnd(7)} ${r.title}${by ? ` (${by})` : ""}`);
      if (r.question) console.log(`        Q: ${r.question}`);
      const b = r.status === "doing" && beats[r.ticket];
      if (b) {
        const mins = Math.round((Date.now() - new Date(b.at).getTime()) / 60000);
        console.log(`        ${mins > STALE_MIN ? "STALE " : ""}beat ${mins}m ago${b.text ? `: ${b.text}` : ""}`);
      }
    }
    if (!flags.all) {
      for (const [phase, rs] of Map.groupBy(t.rows, (r) => r.ticket.split("-")[0]))
        if (rs.every((r) => r.status === "done")) console.log(`${phase.padEnd(7)} done    all ${rs.length} tickets`);
      if (rows.length < t.rows.length) console.log(`(${t.rows.length - rows.length} hidden: show --all)`);
    }
    const log = logLines(read(`origin/${BRAIN}`, "LOG.md")).slice(0, SHOW_LOG);
    if (log.length) console.log("\nLog:\n" + log.join("\n"));
  },

  next() {
    fetchRef(BRAIN);
    const t = board(), r = t.rows.find((x) => claimable(t, x));
    console.log(r ? `${r.ticket} ${r.title}` : "No claimable ticket.");
  },

  claim() {
    const id = (pos[0] || "").toUpperCase(), b = branch();
    if (!ID.test(id)) fail("Usage: claim <id>");
    if (!b || b === "main") fail("Claim from the ticket branch: node scripts/worktree.mjs new \"<feature>\" --ticket <id>");
    editBoard(`chore: claim ${id}`, (t) => {
      const r = row(t, id);
      // Several sessions share one agent name, so only the recorded branch may resume a claim.
      if (r.owner && (r.owner !== me() || r.branch !== b)) fail(`${id} is taken by ${r.owner} on ${r.branch} (${r.status}). Pick another: node scripts/brain.mjs next`);
      if (!needsMet(t, r)) fail(`${id} needs ${r.needs}, not done yet.`);
      Object.assign(r, { owner: me(), status: "doing", branch: b });
    });
    pushBeat(id, "claimed");
    console.log(`Claimed ${id} as ${me()}`);
  },

  set() {
    const [rawId, status] = pos, id = (rawId || "").toUpperCase();
    if (!ID.test(id) || !STATUSES.includes(status)) fail(`Usage: set <id> <${STATUSES.join("|")}> [--q "question"] [--pr n]`);
    editBoard(`chore: set ${id} ${status}`, (t) => {
      const r = row(t, id);
      r.status = status;
      if (typeof flags.pr === "string") r.pr = flags.pr;
      else if (status === "doing") r.pr = "";
      if (typeof flags.q === "string") r.question = flags.q;
      else if (status !== "blocked") r.question = "";
    });
    console.log(`${id} → ${status}`);
  },

  log() {
    const text = pos.join(" ").replace(/\s+/g, " ").trim();
    if (!text) fail('Usage: log "<text>"');
    commitBrain(`log: ${text.slice(0, 50)}`, (f) => {
      const head = f["LOG.md"].split("\n").filter((l) => !l.startsWith("- ")).join("\n").trimEnd();
      const time = new Date().toISOString().slice(0, 16).replace("T", " ") + "Z";
      // Bounded: every write rewrites the file.
      f["LOG.md"] = [head, "", `- ${time} · ${signature()} · ${text}`, ...logLines(f["LOG.md"]).slice(0, LOG_KEEP - 1)].join("\n");
    });
    console.log("Logged.");
  },

  beat() {
    const id = ticketOfBranch();
    if (!flags.hook) {
      if (!id) fail("Run beat on a ticket branch.");
      if (!pushBeat(id, pos.join(" ").slice(0, 140))) fail(`${id} is not claimed by ${me()} on this branch.`);
      return console.log(`Beat ${id}`);
    }
    // After every tool call: throttled, silent, never fails. Inline, not detached: Claude Code on
    // Windows kills a hook's child processes when the hook exits.
    if (!id || Date.now() - (readState()[`beat ${id}`] || 0) < BEAT_MS) return;
    saveState(`beat ${id}`, Date.now());
    try { pushBeat(id, "", { quiet: true }); } catch {}
  },

  watch() {
    // From hooks on every prompt and after every tool call: quiet, fast, never fails.
    try {
      let sid = session() || "default";
      if (flags.hook) try { const h = JSON.parse(readFileSync(0, "utf8")); sid = h.session_id || h.conversationId || sid; } catch {}
      const s = readState()[sid] || {};
      if (!flags.force && Date.now() - (s.last || 0) < WATCH_MS) return;
      saveState(sid, { ...s, last: Date.now() });
      if (!fetchRef(BRAIN, 8000) || !fetchRef("main", 8000)) return;
      const brain = revOf(BRAIN), main = revOf("main"), out = [];
      const fresh = s.brain && s.brain !== brain ? freshLines(s.brain, brain) : [];
      if (fresh.length) out.push(digest(fresh));
      const files = s.main && s.main !== main ? tryGit(["diff", "--name-only", s.main, main]).split("\n").filter((f) => SHARED.test(f)) : [];
      if (files.length) out.push(`[brain] main changed: ${files.join(", ")}\nRead them from origin/main. Rules, vision or architecture changed → update your branch (rebase if no PR yet, else merge origin/main).`);
      // Antigravity gives its session id to hooks only, so the agent has to carry it to `wait`.
      if (agent() === "antigravity" && sid !== "default" && (out.length || !s.brain)) out.push(`[brain] your session: run wait with --session ${sid}`);
      saveState(sid, { last: Date.now(), brain, main });
      if (!out.length) return;
      const event = flags.post ? "PostToolUse" : flags.hook && agent() === "codex" ? "UserPromptSubmit" : null;
      console.log(event ? JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: out.join("\n") } }) : out.join("\n"));
    } catch {}
  },

  wait() {
    const minutes = Number(flags.minutes ?? 10);
    if (!(minutes > 0) || flags.from === true || flags.session === true) fail('Usage: wait [--minutes n] [--from "<teammate or agent>"] [--session <id>]');
    const from = flags.from?.toLowerCase(), ticket = ticketOfBranch(), self = `@${me()}`;
    const awaited = (l) => from && l.split(" · ")[1].split("@")[0].toLowerCase().includes(from);
    // `@claude (Someone)` is for that teammate only.
    const tag = new RegExp(`@(${agent()}(?! \\()${ticket && `|${ticket}`})(?![\\w/-])`, "i");
    const forMe = (l) => textOf(l).includes(self) || tag.test(textOf(l)) || awaited(l);
    const sid = session(), start = revOf(BRAIN), end = Date.now() + minutes * 60000;
    if (!fetchRef(BRAIN)) fail("Cannot fetch the brain from here.");
    for (;;) {
      const s = (sid && readState()[sid]) || {}, now = revOf(BRAIN);
      const fresh = freshLines(s.brain || start, now), hit = fresh.some(forMe), left = end - Date.now();
      if (hit || left <= 0) {
        if (sid) saveState(sid, { ...s, last: Date.now(), brain: now });
        if (!hit) console.log(`Nothing for you in ${minutes} min.`);
        if (fresh.length) console.log(digest(fresh, awaited));
        return;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(left, WAIT_MS));
      fetchRef(BRAIN);
    }
  },

  whoami() { console.log(agent()); },

  // Blocked too: a PR the owner merges by hand leaves its ticket blocked. Only on the recorded PR, as a
  // ticket may be blocked for another reason after an earlier PR merged.
  "close-merged"() {
    fetchRef(BRAIN);
    const open = (r) => ["review", "blocked"].includes(r.status) && r.branch;
    const finished = (r, pr) => r.status === "review" || r.pr === pr;
    const t = board(), merged = new Map(t.rows.filter(open).map((r) => [r.ticket, mergedPr(r.branch)]).filter(([id, pr]) => pr && finished(row(t, id), pr)));
    if (!merged.size) return console.log("No merged tickets to close.");
    editBoard(`chore: ${[...merged.keys()].join(", ")} done (merged)`, (t) => {
      for (const r of t.rows) if (merged.has(r.ticket) && open(r) && finished(r, merged.get(r.ticket))) Object.assign(r, { status: "done", pr: merged.get(r.ticket), question: "" });
    });
    console.log([...merged].map(([id, pr]) => `${id} done (PR #${pr} merged)`).join("\n"));
  },
};

if (!commands[cmd]) fail(`Commands: ${Object.keys(commands).join(", ")} (AGENTS.md, Brain)`);
if (flags.inject) {
  // Antigravity reads hook output as JSON: text becomes a system message, silence {}.
  const print = console.log, lines = [];
  console.log = (text) => lines.push(text);
  commands[cmd]();
  print(JSON.stringify(lines.length ? { injectSteps: [{ systemMessage: { systemMessage: lines.join("\n") } }] } : {}));
} else commands[cmd]();
