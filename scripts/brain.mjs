#!/usr/bin/env node
// Shared brain for every agent (Claude Code, Codex, Antigravity) in every worktree. Ticket status, log and
// heartbeats live on the `brain` branch, written with git plumbing: no checkout, no worktree,
// retried when another agent pushed first. Ticket specs stay on main (docs/tickets/, via PR).
//
//   node scripts/brain.mjs show [--all]               active board, questions, recent log; --all: every row
//   node scripts/brain.mjs next                       first claimable ticket
//   node scripts/brain.mjs claim <id> [--as a]        take it (fails if taken); branch = current
//   node scripts/brain.mjs set <id> <status> [--q "question"] [--pr n]
//   node scripts/brain.mjs log "<text>"               decision, learning, note to other agents
//   node scripts/brain.mjs beat [<id>] "<doing now>"  heartbeat
//   node scripts/brain.mjs followup add <id|phase> "<text>"   note for whoever claims that ticket or phase
//   node scripts/brain.mjs followup list [<id|phase>]         open follow-ups
//   node scripts/brain.mjs followup close <n> "<reason>"      fixed, ticket created or dropped
//   node scripts/brain.mjs sync                       board rows from docs/tickets/*.md on origin/main; drops unstarted rows whose spec is gone
//   node scripts/brain.mjs fix <id> "<title>"         reserve a fix ticket in <id>'s phase; <id> waits on it
//   node scripts/brain.mjs watch [--force]            new log lines, shared-doc changes, PR conflicts
//   node scripts/brain.mjs wait [--minutes 10] [--from "<name>"] [--session <id>]   block until a line tagged @you or @<your ticket>, or written by <name>, arrives
//   node scripts/brain.mjs close-merged               review tickets whose PR merged -> done
//   node scripts/brain.mjs init                       create the brain branch (once)
//   node scripts/brain.mjs whoami                     agent name: claude, codex or antigravity
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" };
const sh = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1e7, ...opts }).trim();
const root = sh("git", ["rev-parse", "--show-toplevel"]);
const git = (args, opts = {}) => sh("git", args, { cwd: root, ...opts });
const tryGit = (args, opts) => { try { return git(args, opts); } catch { return ""; } };

const BRAIN = "brain";
const STATUSES = ["todo", "doing", "blocked", "review", "done"];
const ID = /^P\d+[a-z]?-\d+$/i;
const PHASE = /^P\d+[a-z]?$/i;
const SHARED = /^(AGENTS\.md|docs\/(VISION|ARCHITECTURE|ROADMAP)\.md|docs\/(decisions|tickets)\/|project\/)/;
const STALE_MIN = 15, SHOW_NEXT = 3, SHOW_LOG = 8, LOG_KEEP = 100, AUTO_BEAT_MS = 5 * 60000, RETRY_MS = 60000, WAIT_MS = 15000;
const HEAD = "| Ticket | Title | Needs | Owner | Status | Branch | PR | Question |";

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
const read = (ref, path) => tryGit(["show", `${ref}:${path}`]);
const branch = () => tryGit(["branch", "--show-current"]);
// Claude Code sets CLAUDECODE; Codex and Antigravity are found among the ancestor processes. That is
// slow on Windows, so hooks pass --as (their copy of this file has no worktree.mjs beside it).
let me;
const agent = () => (me ??= flags.as || process.env.BRAIN_AGENT || (process.env.CLAUDECODE ? "claude"
  : sh(process.execPath, [fileURLToPath(new URL("worktree.mjs", import.meta.url)), "harness"])));
// Several teammates may run the same harness. The board's owner column keeps the bare harness name
// so older copies still resume their claims; the teammate lives in beats.json `people`.
let mate;
const teammate = () => (mate ??= tryGit(["config", "user.name"]));
const who = (name, person) => (person ? `${name} (${person})` : name);
const ticketOfBranch = (b = branch()) => (b.match(/(P\d+[a-z]?-\d+)/i) || [])[1]?.toUpperCase() || "";

// --- Board table ------------------------------------------------------------------------------
function parse(md) {
  const lines = md.split("\n");
  const start = lines.findIndex((l) => l.startsWith("| Ticket |"));
  if (start < 0) return { lines: [HEAD, "|-|-|-|-|-|-|-|-|"], start: 0, end: 2, rows: [] };
  const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  const head = cells(lines[start]).map((h) => h.toLowerCase());
  let end = start + 2;
  while (end < lines.length && lines[end].startsWith("|")) end++;
  const rows = lines.slice(start + 2, end).map((l) => Object.fromEntries(head.map((h, i) => [h, cells(l)[i] ?? ""])));
  return { lines, start, end, head, rows };
}
function render(t) {
  const head = ["ticket", "title", "needs", "owner", "status", "branch", "pr", "question"];
  const fmt = (r) => "| " + head.map((h) => String(r[h] ?? "").replace(/[|\n]/g, " ")).join(" | ") + " |";
  return [...t.lines.slice(0, t.start + 2), ...t.rows.map(fmt), ...t.lines.slice(t.end)].join("\n");
}
const row = (t, id) => t.rows.find((r) => r.ticket.toUpperCase() === String(id).toUpperCase()) || fail(`${id} not on the board. Run: node scripts/brain.mjs sync`);
const needsMet = (t, r) => r.needs.split(/[,\s]+/).filter(Boolean).every((n) => t.rows.find((x) => x.ticket === n.toUpperCase())?.status === "done");
const claimable = (t, r) => (r.status || "todo") === "todo" && !r.owner && needsMet(t, r);

// --- Commit to the brain branch with plumbing, retrying on races ------------------------------
const FILES = ["TASKS.md", "LOG.md", "beats.json"];
const treeOf = (commit) => Object.fromEntries(tryGit(["ls-tree", commit]).split("\n").filter(Boolean)
  .map((l) => { const [meta, name] = l.split("\t"); return [name, meta.split(" ")[2]]; }));
const isArchive = (name) => /^LOG-\d{4}-\d{2}\.md$/.test(name);
const prepend = (md, add) => {
  const lines = md.split("\n");
  const at = lines.findIndex((l) => l.startsWith("- "));
  lines.splice(at < 0 ? lines.length : at, 0, ...add);
  return lines.join("\n");
};
// Every write rewrites these files and git output is read into a fixed buffer, so they must not grow.
function tidy(files, beats, tree, parent) {
  for (const r of parse(files["TASKS.md"]).rows) if (r.status === "done") delete beats[r.ticket];
  const entries = logLines(files["LOG.md"]);
  // Older brain.mjs copies write only their own files, dropping the archives: take them from before that commit.
  // Only a full log can have archives, which spares the history walk before the first one.
  if (entries.length >= LOG_KEEP && !Object.keys(tree).some(isArchive)) {
    const dropped = tryGit(["rev-list", "-1", parent, "--", "LOG-*.md"]);
    if (dropped) for (const [name, sha] of Object.entries(treeOf(`${dropped}^`))) if (isArchive(name)) tree[name] = sha;
  }
  const old = entries.slice(LOG_KEEP);
  if (!old.length) return;
  const lines = files["LOG.md"].split("\n");
  files["LOG.md"] = lines.slice(0, lines.findIndex((l) => l.startsWith("- ")) + LOG_KEEP).join("\n");
  for (const [month, add] of Map.groupBy(old, (l) => l.slice(2, 9))) {
    const name = `LOG-${month}.md`;
    files[name] = prepend(tree[name] ? git(["cat-file", "blob", tree[name]]) : `# Log ${month}\n\nArchived from LOG.md, newest first.\n`, add);
  }
}
function commitBrain(message, mutate, { tries = 4, timeout = 20000, create = false } = {}) {
  const pipe = { stdio: ["pipe", "pipe", "pipe"] };
  for (let attempt = 1; attempt <= tries; attempt++) {
    fetchRef(BRAIN, timeout);
    const parent = tryGit(["rev-parse", "--verify", "--quiet", `origin/${BRAIN}`]);
    if (!parent && !create) fail("No brain branch on origin. Run: node scripts/brain.mjs init");
    const files = Object.fromEntries(FILES.map((f) => [f, parent ? read(`origin/${BRAIN}`, f) : ""]));
    let beats;
    try { beats = JSON.parse(files["beats.json"] || "{}"); } catch { beats = {}; }
    if (mutate(files, beats) === false) return false;
    const blobs = parent ? treeOf(parent) : {};
    tidy(files, beats, blobs, parent);
    files["beats.json"] = JSON.stringify(beats, null, 1);
    for (const [name, text] of Object.entries(files))
      blobs[name] = sh("git", ["hash-object", "-w", "--stdin"], { cwd: root, ...pipe, input: text.replace(/\n*$/, "\n") });
    const tree = sh("git", ["mktree"], { cwd: root, ...pipe, input: Object.entries(blobs).map(([name, sha]) => `100644 blob ${sha}\t${name}\n`).join("") });
    if (parent && tree === git(["rev-parse", `${parent}^{tree}`])) return true;
    const commit = git(["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", message]);
    try { git(["push", "--quiet", "origin", `${commit}:refs/heads/${BRAIN}`], { timeout }); fetchRef(BRAIN, timeout); return true; }
    catch (e) {
      if (!/non-fast-forward|fetch first|rejected|cannot lock ref/.test(String(e.stderr || e.message))) {
        if (tries > 1) fail(String(e.stderr || e.message).trim());
        return false;
      }
      if (tries > 1) console.error(`brain moved, retrying (${attempt}/${tries})`);
    }
  }
  if (tries > 1) fail(`Could not push to ${BRAIN} after ${tries} attempts.`);
  return false;
}
// Kept in beats.json, not a file of their own: older brain.mjs copies in other worktrees rewrite
// only the files they know, but keep every key of beats.json.
const followups = (beats) => beats.followups || { next: 1, open: [] };
const editFollowups = (message, fn) => commitBrain(message, (f, beats) => {
  beats.followups = followups(beats);
  fn(beats.followups, f);
});
const fmtFollowup = (f) => `F${f.n} ${f.target} · ${f.by} ${f.at} · ${f.text}`;
const followupsFor = (id) => followups(JSON.parse(read(`origin/${BRAIN}`, "beats.json") || "{}")).open
  .filter((f) => !id || f.target === id || f.target === id.split("-")[0]);
const editBoard = (message, fn) => commitBrain(message, (f, beats) => {
  const t = parse(f["TASKS.md"]);
  beats.people ??= {};
  fn(t, beats.people);
  f["TASKS.md"] = render(t);
});

// --- Local state for hooks (git common dir: shared by worktrees, never committed) -------------
const stateFile = join(resolve(root, git(["rev-parse", "--git-common-dir"])), "brain-state.json");
const readState = () => { try { return JSON.parse(readFileSync(stateFile, "utf8")); } catch { return {}; } };
const writeState = (s) => { try { writeFileSync(stateFile, JSON.stringify(s)); } catch {} };

const minsAgo = (iso) => Math.round((Date.now() - new Date(iso).getTime()) / 60000);
const stamp = () => new Date().toISOString().slice(0, 16).replace("T", " ") + "Z";
const signature = () => `${who(agent(), teammate())}@${branch() || "?"}`;
const addLog = (f, text) => { f["LOG.md"] = prepend(f["LOG.md"] || "# Log\n", [`- ${stamp()} · ${signature()} · ${text}`]); };
const logLines = (md) => md.split("\n").filter((l) => l.startsWith("- "));
const freshLines = (from, to) => {
  const seen = new Set(logLines(read(from, "LOG.md")));
  return logLines(read(to, "LOG.md")).filter((l) => !seen.has(l) && !l.includes(` · ${signature()} · `));
};
function tagged(lines) {
  const me = `@${who(agent(), teammate())}`, ticket = ticketOfBranch();
  const any = new RegExp(`@(${agent()}(?! \\()${ticket && `|${ticket}`})(?![\\w/-])`, "i");
  return lines.filter((l) => { const text = l.split(" · ").slice(2).join(" · "); return text.includes(me) || any.test(text); });
}
function digest(fresh, awaited = () => false) {
  const mine = fresh.length > SHOW_LOG ? tagged(fresh) : [];
  // Codex hooks run from the root checkout and cannot tell which ticket is theirs.
  const kept = fresh.filter((l, i) => i < SHOW_LOG || mine.includes(l) || awaited(l) || /@P\d+[a-z]?-\d/i.test(l)), cut = fresh.length - kept.length;
  return `[brain] new log:\n${kept.join("\n")}${cut ? `\n(${cut} older not shown: git show origin/${BRAIN}:LOG.md)` : ""}`;
}
const session = () => flags.session || ({ claude: process.env.CLAUDE_CODE_SESSION_ID, codex: process.env.CODEX_THREAD_ID })[agent()];
const mergedPr = (b) => {
  try {
    const prs = JSON.parse(sh("gh", ["pr", "list", "--head", b, "--state", "all", "--json", "number,state"], { cwd: root, timeout: 15000 }));
    if (prs.some((p) => p.state === "OPEN")) return "";
    return String(prs.find((p) => p.state === "MERGED")?.number || "");
  } catch { return ""; }
};
function pushBeat(id, text, opts) {
  return commitBrain(`beat ${id}`, (f, beats) => {
    // Only the claim's own worktree refreshes its heartbeat, so a stale claim stays visible.
    const r = parse(f["TASKS.md"]).rows.find((x) => x.ticket === id);
    if ((r?.owner && r.owner !== agent()) || (r?.branch && r.branch !== branch()) || (beats.people?.[id] && beats.people[id] !== teammate())) return false;
    beats[id] = { agent: agent(), teammate: teammate(), branch: branch(), text: text || beats[id]?.text || "", at: new Date().toISOString() };
  }, opts);
}
function conflictNotices(mainHash) {
  let prs;
  try { prs = JSON.parse(sh("gh", ["pr", "list", "--author", "@me", "--state", "open", "--json", "number,headRefName"], { cwd: root, timeout: 6000 })); }
  catch { return []; }
  const s = readState(), told = s.conflicts || {}, out = [];
  for (const { number, headRefName: b } of prs) {
    if (told[number] === mainHash) continue;
    const ref = [`refs/heads/${b}`, `refs/remotes/origin/${b}`].find((r) => tryGit(["rev-parse", "--verify", "--quiet", r]));
    if (!ref) continue;
    try { git(["merge-tree", "--write-tree", "origin/main", ref], { timeout: 5000 }); continue; }
    catch (e) { if (e.status !== 1) continue; }
    told[number] = mainHash;
    out.push(`[brain] PR #${number} (${b}) conflicts with main. In its worktree: git fetch origin && git merge origin/main, resolve, ` +
      `bash scripts/check.sh, push (no force), then cross-review from main (AGENTS.md Pull requests step 5) and bash scripts/merge.sh ${number}.`);
  }
  if (out.length) writeState({ ...readState(), conflicts: told });
  return out;
}

// --- Commands --------------------------------------------------------------------------------
const commands = {
  init() {
    fetchRef(BRAIN);
    if (tryGit(["rev-parse", "--verify", "--quiet", `origin/${BRAIN}`])) return console.log("brain already exists.");
    commitBrain("chore: init brain", (f) => {
      f["TASKS.md"] = `# Tasks\n\nEdit only with \`node scripts/brain.mjs\`. Specs: docs/tickets/<id>-*.md on main.\nStatus: ${STATUSES.join(" · ")}.\n\n${HEAD}\n|-|-|-|-|-|-|-|-|`;
      f["LOG.md"] = "# Log\n\nNewest first. `date · agent (teammate)@branch · text`. Decisions, learnings, notes to other agents.\n";
    }, { create: true });
    console.log("brain created. Next: node scripts/brain.mjs sync");
  },

  sync() {
    let added;
    editBoard("chore: sync tickets", (t) => {
      // Per attempt and after the brain fetch: main is then at least as new as the one any row on the board came from,
      // so a row is never dropped for a spec this view of main has not seen yet.
      if (!fetchRef("main")) fail("Cannot fetch main; sync needs it to tell deleted specs from unseen ones.");
      const specs = git(["ls-tree", "--name-only", "origin/main", "docs/tickets/"]).split("\n")
        .map((p) => ({ p, id: (p.match(/\/(P\d+[a-z]?-\d+)-/i) || [])[1]?.toUpperCase() })).filter((x) => x.id);
      added = [];
      for (const { p, id } of specs) {
        const md = read("origin/main", p);
        const title = (md.match(/^#\s*[^:]+:\s*(.+)$/m) || [])[1] || id;
        const needs = (((md.match(/\*\*Depends on:\*\*\s*([^·\n]+)/) || [])[1] || "").match(/P\d+[a-z]?-\d+/gi)?.join(",") || "").toUpperCase();
        const r = t.rows.find((x) => x.ticket === id);
        // Specs can change by PR before work starts; claimed rows stay as claimed.
        if (r) { if (r.status === "todo" && (r.title !== title || r.needs !== needs)) { Object.assign(r, { title, needs }); added.push(`${id} (updated)`); } }
        else { t.rows.push({ ticket: id, title, needs, status: "todo" }); added.push(id); }
      }
      // A spec deleted before anyone started it was dropped from the plan. Fix rows have an owner and no spec yet.
      const ids = new Set(specs.map((x) => x.id));
      t.rows = t.rows.filter((x) => {
        const keep = ids.has(x.ticket) || x.owner || x.status !== "todo";
        if (!keep) added.push(`${x.ticket} (removed)`);
        return keep;
      });
    });
    console.log(added.length ? `Synced ${added.join(", ")}` : "Board matches the specs on main.");
  },

  // One board edit reserves the id, so two agents filing at once never share one.
  fix() {
    const [rawId, ...words] = pos, id = (rawId || "").toUpperCase(), title = words.join(" ").trim();
    if (!ID.test(id) || !title) fail('Usage: fix <your id> "<title>"');
    const phase = id.split("-")[0];
    fetchRef("main");
    // Count specs on main too: one may have merged before anyone ran `sync`.
    const specs = tryGit(["ls-tree", "--name-only", "origin/main", "docs/tickets/"]).split("\n");
    const num = new RegExp(`^(?:.*/)?${phase}-(\\d+)`, "i");
    let fixId;
    editBoard(`chore: fix ticket for ${id}`, (t, people) => {
      const r = row(t, id);
      const nums = [...specs, ...t.rows.map((x) => x.ticket)].map((x) => (x.match(num) || [])[1]).filter(Boolean).map(Number);
      fixId = `${phase}-${String(Math.max(0, ...nums) + 1).padStart(2, "0")}`;
      // Owned but unbranched: `next` skips it, and only the filer's agent may claim it.
      t.rows.push({ ticket: fixId, title, owner: agent(), status: "todo" });
      people[fixId] = teammate();
      Object.assign(r, { status: "blocked", question: `waiting on ${fixId}` });
    });
    console.log(fixId);
  },

  show() {
    const online = fetchRef(BRAIN) && fetchRef("main");
    if (online) try { sh(process.execPath, [fileURLToPath(import.meta.url), "close-merged"], { cwd: root, timeout: 40000 }); fetchRef(BRAIN); } catch {}
    writeState({ ...readState(), seenBrain: tryGit(["rev-parse", `origin/${BRAIN}`]), seenMain: tryGit(["rev-parse", "origin/main"]) });
    const tasks = read(`origin/${BRAIN}`, "TASKS.md");
    if (!tasks) return console.log("No brain branch yet. Run: node scripts/brain.mjs init && node scripts/brain.mjs sync");
    let beats = {};
    try { beats = JSON.parse(read(`origin/${BRAIN}`, "beats.json") || "{}"); } catch {}
    const people = beats.people || {};
    console.log(`brain${online ? "" : " (offline, last fetched)"} · you: ${agent()}@${branch() || "?"}`);
    const t = parse(tasks);
    // Finished and far-off tickets cost context at every session start and tell the agent nothing.
    const next = t.rows.filter((r) => claimable(t, r)).slice(0, SHOW_NEXT);
    const rows = flags.all ? t.rows : t.rows.filter((r) => ["doing", "blocked", "review"].includes(r.status) || next.includes(r));
    for (const r of rows) {
      const by = [r.owner && who(r.owner, people[r.ticket]), r.branch, r.pr && `PR #${r.pr}`].filter(Boolean).join(" · ");
      console.log(`${r.ticket.padEnd(7)} ${(r.status || "todo").padEnd(7)} ${r.title}${by ? ` (${by})` : ""}`);
      if (r.question) console.log(`        Q: ${r.question}`);
      if (r.status === "doing") {
        // A heartbeat from anyone but the claiming teammate (e.g. an older copy) does not keep a claim alive.
        const b = people[r.ticket] && beats[r.ticket]?.teammate !== people[r.ticket] ? null : beats[r.ticket];
        console.log(b ? `        ${minsAgo(b.at) > STALE_MIN ? "STALE " : ""}beat ${minsAgo(b.at)}m ago${b.text ? `: ${b.text}` : ""}` : "        no heartbeat yet");
      }
    }
    if (!flags.all) {
      for (const [phase, rs] of Map.groupBy(t.rows, (r) => r.ticket.split("-")[0])) if (rs.every((r) => r.status === "done")) console.log(`${phase.padEnd(7)} done    all ${rs.length} tickets`);
      if (rows.length < t.rows.length) console.log(`(${t.rows.length - rows.length} hidden: show --all)`);
    }
    const log = logLines(read(`origin/${BRAIN}`, "LOG.md")).slice(0, 10);
    if (log.length) console.log("\nLog:\n" + log.join("\n"));
  },

  next() {
    fetchRef(BRAIN);
    const t = parse(read(`origin/${BRAIN}`, "TASKS.md"));
    const r = t.rows.find((x) => claimable(t, x));
    console.log(r ? `${r.ticket} ${r.title}` : "No claimable ticket.");
  },

  claim() {
    const id = (pos[0] || "").toUpperCase();
    if (!ID.test(id)) fail("Usage: claim <id> [--as claude|codex|antigravity]");
    const b = branch();
    editBoard(`chore: claim ${id}`, (t, people) => {
      const r = row(t, id);
      // Several sessions share one agent name, so only the recorded branch and teammate may resume a claim.
      // A reserved fix (owner, no branch yet) goes to its filer. Rows from older copies name no teammate.
      if (r.owner && !(r.owner === agent() && (!r.branch || r.branch === b) && (!people[id] || people[id] === teammate())))
        fail(`${id} is taken by ${who(r.owner, people[id])} on ${r.branch || "?"} (${r.status}). Pick another: node scripts/brain.mjs next`);
      if (!b || b === "main") fail("Claim from the ticket branch: node scripts/worktree.mjs new \"<feature>\" --ticket <id>");
      if (!needsMet(t, r) && !flags.force) fail(`${id} needs ${r.needs}, not done yet.`);
      Object.assign(r, { owner: agent(), status: "doing", branch: b });
      people[id] = teammate();
    });
    pushBeat(id, "claimed", { tries: 2 });
    console.log(`Claimed ${id} as ${agent()}`);
    const open = followupsFor(id);
    if (open.length) console.log(`Open follow-ups for ${id}; close each with: followup close <n> "<reason>"\n${open.map(fmtFollowup).join("\n")}`);
  },

  set() {
    const [rawId, status] = pos, id = (rawId || "").toUpperCase();
    if (!ID.test(id) || !STATUSES.includes(status)) fail(`Usage: set <id> <${STATUSES.join("|")}> [--q "question"] [--pr n]`);
    editBoard(`chore: set ${id} ${status}`, (t) => {
      const r = row(t, id);
      r.status = status;
      if (typeof flags.pr === "string") r.pr = flags.pr;
      if (typeof flags.q === "string") r.question = flags.q;
      else if (status !== "blocked") r.question = "";
    });
    console.log(`${id} → ${status}`);
  },

  log() {
    const text = pos.join(" ").replace(/\s+/g, " ").trim();
    if (!text) fail('Usage: log "<text>"');
    commitBrain(`log: ${text.slice(0, 50)}`, (f) => addLog(f, text));
    console.log("Logged.");
  },

  followup() {
    const [sub, arg, ...words] = pos, text = words.join(" ").replace(/\s+/g, " ").trim();
    const target = (arg || "").toUpperCase();
    if (sub === "add" && (ID.test(target) || PHASE.test(target)) && text) {
      let n;
      editFollowups(`followup: ${target}`, (fu) => {
        n = fu.next++;
        fu.open.push({ n, target, by: who(agent(), teammate()), at: stamp(), text });
      });
      return console.log(`F${n} added for ${target}`);
    }
    if (sub === "list" && (!arg || ID.test(target) || PHASE.test(target))) {
      if (!fetchRef(BRAIN)) console.log("(offline, last fetched)");
      const open = followupsFor(target);
      return console.log(open.length ? open.map(fmtFollowup).join("\n") : "No open follow-ups.");
    }
    if (sub === "close" && /^F?\d+$/i.test(arg || "") && text) {
      const n = Number(arg.replace(/^F/i, ""));
      editFollowups(`followup: close F${n}`, (fu, f) => {
        const hit = fu.open.find((x) => x.n === n);
        if (!hit) fail(`F${n} is not open.`);
        fu.open = fu.open.filter((x) => x !== hit);
        addLog(f, `closed ${fmtFollowup(hit)} — ${text}`);
      });
      return console.log(`F${n} closed.`);
    }
    fail('Usage: followup add <id|phase> "<text>" | list [<id|phase>] | close <n> "<reason>"');
  },

  beat() {
    const id = ID.test(pos[0] || "") ? pos.shift().toUpperCase() : ticketOfBranch();
    if (flags.hook) {
      // Runs after every tool call: throttled, silent, never fails. Inline, not detached:
      // Claude Code on Windows kills a hook's child processes when the hook exits.
      try {
        if (!id) return;
        const s = readState();
        if (Date.now() - (s.beats?.[id] || 0) < AUTO_BEAT_MS) return;
        writeState({ ...s, beats: { ...s.beats, [id]: Date.now() } });
        if (!pushBeat(id, "", { tries: 1, timeout: 8000 })) {
          const s2 = readState();
          writeState({ ...s2, beats: { ...s2.beats, [id]: Date.now() - AUTO_BEAT_MS + RETRY_MS } });
        }
      } catch {}
      return;
    }
    if (!id) fail('Usage: beat [<id>] "<doing now>" (or run on a ticket branch)');
    if (!pushBeat(id, pos.join(" ").slice(0, 140))) fail(`${id} is claimed by another harness, teammate or branch; not beating it.`);
    console.log(`Beat ${id}`);
  },

  watch() {
    // Runs from hooks on every prompt and after every tool call.
    // Must be quiet, fast and never fail.
    try {
      let sid = session() || "default";
      if (flags.hook) try { const h = JSON.parse(readFileSync(0, "utf8")); sid = h.session_id || h.conversationId || sid; } catch {}
      const s = readState()[sid] || {};
      const save = (v) => writeState({ ...readState(), [sid]: v });
      const event = flags.post ? "PostToolUse" : flags.hook && agent() === "codex" ? "UserPromptSubmit" : null;
      const say = (text) => console.log(event ? JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } }) : text);
      if (!flags.force && Date.now() - (s.last || 0) < 60000) return;
      save({ ...s, last: Date.now() });
      const gotBrain = fetchRef(BRAIN, 8000), gotMain = fetchRef("main", 8000);
      if (!gotBrain || !gotMain) return;
      const brainNow = tryGit(["rev-parse", `origin/${BRAIN}`]), mainNow = tryGit(["rev-parse", "origin/main"]);
      const out = [];
      if (s.brain && s.brain !== brainNow) {
        const fresh = freshLines(s.brain, brainNow);
        if (fresh.length) out.push(digest(fresh));
      }
      if (s.main && s.main !== mainNow) {
        const files = tryGit(["diff", "--name-only", s.main, mainNow]).split("\n").filter((f) => SHARED.test(f));
        if (files.length) out.push(`[brain] main changed: ${files.join(", ")}\nRead them from origin/main. Rules, vision or architecture changed → update your branch (rebase if no PR yet, else merge origin/main).`);
      }
      out.push(...conflictNotices(mainNow));
      // Antigravity gives its session id to hooks only, so the agent has to carry it to `wait`.
      if (agent() === "antigravity" && sid !== "default" && (out.length || !s.brain)) out.push(`[brain] your session: run wait with --session ${sid}`);
      save({ ...s, last: Date.now(), brain: brainNow, main: mainNow });
      if (out.length) say(out.join("\n"));
    } catch {}
  },

  wait() {
    const minutes = Number(flags.minutes ?? 10);
    if (!(minutes > 0) || flags.from === true || flags.session === true) fail('Usage: wait [--minutes n] [--from "<teammate or agent>"] [--session <id>]');
    const from = flags.from?.toLowerCase();
    const awaited = (l) => from && l.split(" · ")[1].split("@")[0].toLowerCase().includes(from);
    const sid = session();
    const start = tryGit(["rev-parse", `origin/${BRAIN}`]), end = Date.now() + minutes * 60000;
    for (let online = fetchRef(BRAIN) || fail("Cannot fetch the brain from here."); ; online = fetchRef(BRAIN)) {
      const s = (sid && readState()[sid]) || {}, now = tryGit(["rev-parse", `origin/${BRAIN}`]);
      const fresh = freshLines(s.brain || start, now), left = end - Date.now();
      const hit = tagged(fresh).length || fresh.some(awaited);
      if (hit || left <= 0) {
        if (sid) writeState({ ...readState(), [sid]: { ...s, last: Date.now(), brain: now } });
        if (!hit) console.log(`Nothing for you in ${minutes} min${online ? "" : " (offline)"}.`);
        if (fresh.length) console.log(digest(fresh, awaited));
        return;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(left, WAIT_MS));
    }
  },

  whoami() { console.log(agent()); },

  "close-merged"() {
    fetchRef(BRAIN);
    const hits = parse(read(`origin/${BRAIN}`, "TASKS.md")).rows
      .filter((r) => r.status === "review" && r.branch)
      .map((r) => ({ id: r.ticket, branch: r.branch, pr: mergedPr(r.branch) })).filter((h) => h.pr);
    if (!hits.length) return console.log("No merged review tickets.");
    editBoard(`chore: ${hits.map((h) => h.id).join(", ")} done (merged)`, (t) => {
      for (const h of hits) { const r = row(t, h.id); if (r.status === "review") Object.assign(r, { status: "done", pr: h.pr, question: "" }); }
    });
    console.log(hits.map((h) => `${h.id} done (PR #${h.pr} merged)`).join("\n"));
  },
};

if (!commands[cmd]) fail(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(1, 21).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
commands[cmd]();
