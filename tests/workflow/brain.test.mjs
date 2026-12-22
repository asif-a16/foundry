// Behavior tests for scripts/brain.mjs against a local bare "origin" (no network, no gh).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const BRAIN = resolve("scripts/brain.mjs");
const tmp = mkdtempSync(join(tmpdir(), "brain-test-"));
const origin = join(tmp, "origin.git");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const envFor = (agent) => {
  const e = { ...process.env, BRAIN_AGENT: agent, GH_TOKEN: "", GIT_TERMINAL_PROMPT: "0" };
  delete e.CLAUDECODE;
  e.CLAUDE_CODE_SESSION_ID = "claude-session";
  e.CODEX_THREAD_ID = agent === "codex" ? "wait-test" : "";
  // new.test.mjs sets a git identity through the environment; each clone's own user.name is the teammate.
  delete e.GIT_CONFIG_COUNT;
  return e;
};
const brain = (cwd, agent, ...args) => spawnSync(process.execPath, [BRAIN, ...args], { cwd, env: envFor(agent), encoding: "utf8" });
const brainAsync = (cwd, agent, ...args) => new Promise((done) => {
  const p = spawn(process.execPath, [BRAIN, ...args], { cwd, env: envFor(agent) });
  p.on("close", done);
});
const brainFile = (cwd, f) => { git(cwd, "fetch", "--quiet", "origin", "+refs/heads/brain:refs/remotes/origin/brain"); return git(cwd, "show", `origin/brain:${f}`); };
const board = (cwd) => brainFile(cwd, "TASKS.md");
const logLines = (md) => md.split("\n").filter((l) => l.startsWith("- "));
const writeSpec = (cwd, id) => writeFileSync(join(cwd, `docs/tickets/${id}-x.md`), `# ${id}: Title ${id}\n\n**Depends on:** none · **Phase goal:** x\n`);
const rowOf = (cwd, id) => board(cwd).split("\n").find((l) => l.startsWith(`| ${id} `)) || "";
// An older brain.mjs from foundry's history. A generated repo (foundry.json has a base) lacks that
// history and never ran that copy, so it gets null.
const generated = Boolean(JSON.parse(readFileSync("foundry.json", "utf8")).base);
const oldBrain = (rev) => {
  if (generated) return null;
  const f = join(tmp, `brain-${rev}.mjs`);
  writeFileSync(f, git(".", "show", `${rev}:scripts/brain.mjs`));
  return f;
};

function clone(name) {
  const dir = join(tmp, name);
  git(tmp, "clone", "--quiet", origin, dir);
  git(dir, "config", "user.name", name);
  git(dir, "config", "user.email", `${name}@test`);
  return dir;
}

let a, b;
before(() => {
  git(tmp, "init", "--quiet", "--bare", "-b", "main", origin);
  const seed = clone("seed");
  mkdirSync(join(seed, "docs/tickets"), { recursive: true });
  writeFileSync(join(seed, "docs/tickets/P0-01-first.md"), "# P0-01: First thing\n\n**Depends on:** none · **Phase goal:** x\n");
  writeFileSync(join(seed, "docs/tickets/P0-02-second.md"), "# P0-02: Second thing\n\n**Depends on:** P0-01 · **Phase goal:** x\n");
  git(seed, "add", "-A");
  git(seed, "commit", "--quiet", "-m", "seed");
  git(seed, "push", "--quiet", "origin", "HEAD:main");
  a = clone("a");
  b = clone("b");
  assert.equal(brain(a, "claude", "init").status, 0);
  assert.equal(brain(a, "claude", "sync").status, 0);
});

test("sync creates rows with dependencies", () => {
  assert.match(rowOf(a, "P0-01"), /First thing \|\s+\|\s+\|\s+todo/);
  assert.match(rowOf(a, "P0-02"), /Second thing \| P0-01 \|/);
});

test("claim must happen on a ticket branch", () => {
  const r = brain(a, "claude", "claim", "P0-01");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /ticket branch/);
});

test("claim respects dependencies", () => {
  git(a, "checkout", "--quiet", "-b", "claude/P0-02-second");
  const r = brain(a, "claude", "claim", "P0-02");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /needs P0-01/);
});

test("a second session with the same agent name cannot steal a claim", () => {
  git(a, "checkout", "--quiet", "-b", "claude/P0-01-first");
  assert.equal(brain(a, "claude", "claim", "P0-01").status, 0);
  git(b, "checkout", "--quiet", "-b", "claude/P0-01-other");
  const r = brain(b, "claude", "claim", "P0-01");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /taken by claude \(a\) on claude\/P0-01-first/);
  assert.match(rowOf(a, "P0-01"), /claude \| doing \| claude\/P0-01-first/);
});

test("the recorded branch can resume its claim", () => {
  assert.equal(brain(a, "claude", "claim", "P0-01").status, 0);
});

test("concurrent writers retry and both land", async () => {
  await Promise.all([brainAsync(a, "claude", "log", "note from a"), brainAsync(b, "codex", "log", "note from b")]);
  const log = brainFile(a, "LOG.md");
  assert.match(log, /claude \(a\)@claude\/P0-01-first · note from a/);
  assert.match(log, /codex \(b\)@claude\/P0-01-other · note from b/);
});

test("watch shows other agents' log lines, not your own", () => {
  brain(b, "codex", "watch", "--force");
  brain(a, "claude", "log", "@P0-01 heads up from a");
  brain(b, "codex", "log", "my own line");
  const out = brain(b, "codex", "watch", "--force").stdout;
  assert.match(out, /heads up from a/);
  assert.doesNotMatch(out, /my own line/);
});

test("watch reports the lines it cuts and never cuts a tagged one", () => {
  brain(b, "codex", "watch", "--force");
  brain(a, "claude", "log", "for you @codex");
  for (let i = 1; i <= 9; i++) brain(a, "claude", "log", `note ${i}`);
  const out = brain(b, "codex", "watch", "--force").stdout;
  assert.match(out, /for you/);
  assert.doesNotMatch(out, /note 1\n/);
  assert.match(out, /\(1 older not shown/);
});

test("wait returns for a tagged line or the awaited author, and marks lines read", () => {
  const wait = (...args) => brain(b, "codex", "wait", "--minutes", "0.001", ...args).stdout;
  brain(b, "codex", "watch", "--force");
  brain(a, "claude", "log", "@codex (Someone Else) and @claude");
  assert.match(wait(), /^Nothing for you.*\n\[brain\] new log:/);
  assert.match(wait(), /^Nothing for you.*\n$/);
  brain(a, "claude", "log", "@codex ideas pushed");
  assert.match(wait(), /^\[brain\] new log:\n.*ideas pushed/);
  assert.equal(brain(b, "codex", "watch", "--force").stdout, "");
  brain(a, "claude", "log", "untagged handoff");
  assert.match(wait("--from", "claude"), /^\[brain\] new log:\n.*untagged handoff/);
  brain(a, "claude", "log", "awaited reply");
  for (let i = 1; i <= 8; i++) brain(a, "antigravity", "log", `burst ${i}`);
  assert.match(wait("--from", "claude"), /awaited reply/);
});

test("wait returns when the line arrives while it runs", async () => {
  brain(b, "codex", "watch", "--force");
  const waiter = spawn(process.execPath, [BRAIN, "wait", "--minutes", "1"], { cwd: b, env: envFor("codex") });
  let out = "";
  waiter.stdout.on("data", (d) => { out += d; });
  const closed = new Promise((done) => waiter.on("close", done));
  await new Promise((done) => setTimeout(done, 3000));
  assert.equal(out, "");
  brain(a, "claude", "log", "@codex late reply");
  const began = Date.now();
  await closed;
  assert.match(out, /^\[brain\] new log:\n.*late reply/);
  assert.ok(Date.now() - began < 30000);
});

test("ticket tags wake the ticket's agent and survive a cut in a root-checkout hook", () => {
  const home = git(b, "branch", "--show-current");
  brain(b, "codex", "watch", "--force");
  git(b, "checkout", "--quiet", "-b", "codex/P0-01-tags");
  brain(a, "claude", "log", "@P0-01 (merged) go on");
  assert.match(brain(b, "codex", "wait", "--minutes", "0.001").stdout, /^\[brain\] new log:\n.*go on/);
  git(b, "checkout", "--quiet", "main");
  brain(a, "claude", "log", "@P0-01 old note");
  for (let i = 1; i <= 8; i++) brain(a, "claude", "log", `later ${i}`);
  assert.match(brain(b, "codex", "watch", "--force").stdout, /old note/);
  git(b, "checkout", "--quiet", home);
});

test("a codex session started from claude keeps its own read position", () => {
  brain(b, "codex", "watch", "--force");
  brain(b, "claude", "watch", "--force");
  brain(a, "antigravity", "log", "both should see this");
  assert.match(brain(b, "codex", "watch", "--force").stdout, /both should see/);
  assert.match(brain(b, "claude", "watch", "--force").stdout, /both should see/);
});

test("antigravity sessions carry their id from the hook to wait and keep separate read positions", () => {
  const hook = (id) => spawnSync(process.execPath, [BRAIN, "watch", "--hook", "--force", "--as", "antigravity"], { cwd: b, env: envFor("antigravity"), encoding: "utf8", input: JSON.stringify({ conversationId: id }) }).stdout;
  const wait = (id) => brain(b, "antigravity", "wait", "--minutes", "0.001", "--session", id).stdout;
  assert.match(hook("one"), /--session one$/m);
  assert.match(hook("two"), /--session two$/m);
  assert.equal(hook("one"), "");
  brain(a, "claude", "log", "@antigravity between watch and wait");
  assert.match(hook("two"), /between watch and wait/);
  assert.match(wait("two"), /^Nothing for you.*\n$/);
  assert.match(wait("one"), /^\[brain\] new log:\n.*between watch and wait/);
  assert.equal(hook("one"), "");
});

test("set records status, PR and question", () => {
  assert.equal(brain(a, "claude", "set", "P0-01", "blocked", "--q", "which scale?").status, 0);
  assert.match(rowOf(a, "P0-01"), /blocked .*which scale\?/);
  assert.equal(brain(a, "claude", "set", "P0-01", "review", "--pr", "7").status, 0);
  assert.match(rowOf(a, "P0-01"), /review \| claude\/P0-01-first \| 7 \|\s+\|$/);
});

test("fix reserves distinct ids in the phase, blocks the filer and keeps the fix for it", async () => {
  await Promise.all([
    brainAsync(a, "claude", "fix", "P0-01", "Fix one"),
    brainAsync(b, "codex", "fix", "P0-02", "Fix two"),
  ]);
  const idOf = (title) => board(a).split("\n").find((l) => l.includes(title))?.split("|")[1].trim();
  const [one, two] = [idOf("Fix one"), idOf("Fix two")];
  assert.deepEqual([one, two].sort(), ["P0-03", "P0-04"]);
  assert.match(rowOf(a, "P0-01"), new RegExp(`blocked .*waiting on ${one}`));
  assert.match(rowOf(a, "P0-02"), new RegExp(`blocked .*waiting on ${two}`));
  assert.match(rowOf(a, one), /\| claude \| todo \|/);
  const mate = clone("mate");
  git(mate, "checkout", "--quiet", "-b", `claude/${one}-mate`);
  assert.match(brain(mate, "claude", "claim", one).stderr, /taken by claude \(a\)/);
  assert.equal(brain(a, "codex", "next").stdout.trim(), "No claimable ticket.");
  git(b, "checkout", "--quiet", "-b", `codex/${one}-steal`);
  assert.match(brain(b, "codex", "claim", one).stderr, /taken by claude/);
  git(a, "checkout", "--quiet", "-b", `claude/${one}-fix`);
  assert.equal(brain(a, "claude", "claim", one).status, 0);
});

test("follow-ups added at once both land, show on claim for the ticket and its phase, and close", async () => {
  await Promise.all([
    brainAsync(a, "claude", "followup", "add", "P5-02", "ticket note"),
    brainAsync(b, "codex", "followup", "add", "p5", "phase note"),
  ]);
  assert.equal(brain(a, "claude", "followup", "add", "P6-01", "other note").status, 0);
  // Worktrees not yet rebased still run the brain.mjs from before follow-ups.
  const old = oldBrain("fe93f31");
  if (old) assert.equal(spawnSync(process.execPath, [old, "beat", "P0-01", "old writer"], { cwd: b, env: envFor("codex") }).status, 0);
  const all = brain(a, "claude", "followup", "list").stdout;
  assert.deepEqual([...all.matchAll(/^F(\d+) /gm)].map((m) => m[1]).sort(), ["1", "2", "3"]);
  assert.match(brain(a, "claude", "followup", "add", "P6", "fourth").stdout, /^F4 /);

  const c = clone("c");
  mkdirSync(join(c, "docs/tickets"), { recursive: true });
  writeFileSync(join(c, "docs/tickets/P5-02-x.md"), "# P5-02: Fifth\n\n**Depends on:** none · **Phase goal:** x\n");
  git(c, "add", "-A");
  git(c, "commit", "--quiet", "-m", "spec");
  git(c, "push", "--quiet", "origin", "HEAD:main");
  assert.equal(brain(a, "claude", "sync").status, 0);
  git(a, "checkout", "--quiet", "-b", "claude/P5-02-x");
  const claimed = brain(a, "claude", "claim", "P5-02").stdout;
  assert.match(claimed, /P5-02 · claude \(a\) .*ticket note/);
  assert.match(claimed, /P5 · .*phase note/);
  assert.doesNotMatch(claimed, /other note/);

  const n = claimed.match(/^F(\d+) P5-02/m)[1];
  assert.equal(brain(a, "claude", "followup", "close", `F${n}`, "fixed in #9").status, 0);
  const left = brain(a, "claude", "followup", "list", "P5-02").stdout;
  assert.doesNotMatch(left, /ticket note/);
  assert.match(left, /phase note/);
  assert.match(brainFile(a, "LOG.md"), /closed F\d+ P5-02 .*ticket note — fixed in #9/);
  assert.notEqual(brain(a, "claude", "followup", "close", n, "again").status, 0);
});

test("show hides finished and far-off tickets; show --all keeps the full board", () => {
  const d = clone("d");
  mkdirSync(join(d, "docs/tickets"), { recursive: true });
  for (const id of ["P7-01", "P7-02", "P8-01", "P8-02", "P8-03", "P8-04", "P9-01", "P9-02"])
    writeSpec(d, id);
  git(d, "add", "-A");
  git(d, "commit", "--quiet", "-m", "specs");
  git(d, "push", "--quiet", "origin", "HEAD:main");
  assert.equal(brain(a, "claude", "sync").status, 0);
  brain(a, "claude", "set", "P7-01", "done");
  brain(a, "claude", "set", "P7-02", "done");
  brain(a, "claude", "set", "P9-01", "done");
  brain(a, "claude", "set", "P9-02", "review");
  git(d, "fetch", "--quiet", "origin", "brain");
  git(d, "checkout", "--quiet", "-b", "aged", "FETCH_HEAD");
  const beats = JSON.parse(readFileSync(join(d, "beats.json"), "utf8"));
  beats["P5-02"].at = new Date(Date.now() - 3600000).toISOString();
  writeFileSync(join(d, "beats.json"), JSON.stringify(beats));
  git(d, "commit", "--quiet", "-am", "age beat");
  git(d, "push", "--quiet", "origin", "HEAD:brain");

  const out = brain(a, "claude", "show").stdout;
  assert.match(out, /^P7 +done +all 2 tickets$/m);
  assert.doesNotMatch(out, /P7-0/);
  assert.match(out, /^P0-02 +blocked .*\n +Q: waiting on P0-0\d/m);
  assert.match(out, /^P5-02 +doing .*\n +STALE beat \d+m ago/m);
  assert.match(out, /^P9-02 +review/m);
  assert.doesNotMatch(out, /P9-01|^P9 /m);
  assert.match(out, /P8-01.*\n.*P8-02.*\n.*P8-03/);
  assert.doesNotMatch(out, /P8-04/);
  assert.match(out, /hidden: show --all/);

  const old = oldBrain("ae19d99");
  if (old) {
    const minutes = (s) => s.replace(/\d+m ago/g, "Nm ago");
    const before = spawnSync(process.execPath, [old, "show"], { cwd: a, env: envFor("claude"), encoding: "utf8" }).stdout;
    const now = brain(a, "claude", "show", "--all").stdout.replace(/(\((?:claude|codex)) \([ab]\)/g, "$1");
    assert.equal(minutes(now), minutes(before));
  }
});

test("a done ticket loses its heartbeat and follow-ups stay", () => {
  assert.ok(JSON.parse(brainFile(a, "beats.json"))["P5-02"]);
  assert.equal(brain(a, "claude", "set", "P5-02", "done").status, 0);
  brain(a, "claude", "beat", "P5-02", "late beat");
  const beats = JSON.parse(brainFile(a, "beats.json"));
  assert.equal(beats["P5-02"], undefined);
  assert.ok(beats.followups.open.length);
});

test("old log lines move to monthly archives, none lost, never reported as new, restored if dropped", () => {
  const e = clone("e");
  git(e, "fetch", "--quiet", "origin", "brain");
  git(e, "checkout", "--quiet", "-b", "long-log", "FETCH_HEAD");
  const kept = logLines(brainFile(e, "LOG.md"));
  const filler = Array.from({ length: 110 }, (_, i) => `- 2026-${i < 5 ? "10" : "11"}-01 00:${String(i).padStart(2, "0")}Z · x@y · filler ${i}`).reverse();
  writeFileSync(join(e, "LOG.md"), `# Log\n\n${[...kept, ...filler].join("\n")}\n`);
  git(e, "commit", "--quiet", "-am", "long log");
  git(e, "push", "--quiet", "origin", "HEAD:brain");
  brain(b, "codex", "watch", "--force");

  assert.equal(brain(a, "claude", "log", "trigger").status, 0);
  const log = logLines(brainFile(a, "LOG.md"));
  assert.equal(log.length, 100);
  assert.match(log[0], /trigger/);
  const oct = logLines(brainFile(a, "LOG-2026-10.md")), nov = logLines(brainFile(a, "LOG-2026-11.md"));
  assert.deepEqual(oct, filler.slice(-5));
  assert.deepEqual([...log, ...nov, ...oct], [log[0], ...kept, ...filler]);
  const out = brain(b, "codex", "watch", "--force").stdout;
  assert.match(out, /trigger/);
  assert.doesNotMatch(out, /filler/);

  const old = oldBrain("fe93f31");
  if (old) {
    assert.equal(spawnSync(process.execPath, [old, "beat", "P0-01", "old writer"], { cwd: b, env: envFor("codex") }).status, 0);
    assert.throws(() => brainFile(a, "LOG-2026-10.md"));
    assert.equal(logLines(brainFile(a, "LOG.md")).length, 100);
    assert.equal(brain(a, "claude", "beat", "P0-02", "new writer").status, 0);
    assert.deepEqual(logLines(brainFile(a, "LOG-2026-10.md")), filler.slice(-5));
  }
  assert.equal(brain(a, "claude", "log", "new line").status, 0);
  assert.equal(logLines(brainFile(a, "LOG-2026-11.md")).length, nov.length + 1);
});

test("sync drops unstarted rows whose spec was deleted, and keeps the rest", () => {
  const f = clone("f");
  for (const id of ["P4-01", "P4-02"]) writeSpec(f, id);
  git(f, "add", "-A");
  git(f, "commit", "--quiet", "-m", "specs");
  git(f, "push", "--quiet", "origin", "HEAD:main");
  assert.equal(brain(a, "claude", "sync").status, 0);
  git(f, "rm", "--quiet", "docs/tickets/P4-01-x.md");
  git(f, "commit", "--quiet", "-m", "drop P4-01");
  git(f, "push", "--quiet", "origin", "HEAD:main");
  assert.match(brain(a, "claude", "sync").stdout, /P4-01 \(removed\)/);
  const rows = board(a);
  assert.doesNotMatch(rows, /\| P4-01 /);
  assert.match(rows, /\| P4-02 /);
  assert.match(rows, /\| Fix two \|.*\| todo \|/);
  assert.match(rows, /\| P0-02 \| Second thing/);
});

test("a sync that retries after another sync landed keeps the newer row", () => {
  // Between this sync's first fetch and its push, another sync adds P4-03 to main and the board; the push is refused.
  const g = clone("g");
  writeSpec(g, "P4-04");
  git(g, "add", "-A");
  git(g, "commit", "--quiet", "-m", "spec this sync sees");
  git(g, "push", "--quiet", "origin", "HEAD:main");
  writeSpec(g, "P4-03");
  git(g, "add", "-A");
  git(g, "commit", "--quiet", "-m", "spec the other sync sees");
  git(g, "push", "--quiet", "origin", "HEAD:refs/race/main");
  git(g, "fetch", "--quiet", "origin", "brain");
  git(g, "checkout", "--quiet", "-b", "race", "FETCH_HEAD");
  writeFileSync(join(g, "TASKS.md"), brainFile(g, "TASKS.md").replace(/\n*$/, "\n| P4-03 | Title P4-03 |  |  | todo |  |  |  |\n"));
  git(g, "commit", "--quiet", "-am", "other sync");
  git(g, "push", "--quiet", "origin", "HEAD:refs/race/brain");
  const hook = join(origin, "hooks", "pre-receive");
  writeFileSync(hook, `#!/bin/sh
git rev-parse --verify --quiet refs/race/main >/dev/null || exit 0
for b in main brain; do env -u GIT_QUARANTINE_PATH git update-ref refs/heads/$b refs/race/$b && env -u GIT_QUARANTINE_PATH git update-ref -d refs/race/$b; done
echo "rejected: raced" >&2
exit 1
`);
  chmodSync(hook, 0o755);
  try {
    assert.equal(brain(a, "claude", "sync").status, 0);
    assert.ok(!existsSync(join(origin, "refs", "race", "main")));
    assert.match(board(a), /\| P4-03 \| Title P4-03/);
    assert.match(board(a), /\| P4-04 \| Title P4-04/);
  } finally { writeFileSync(hook, "#!/bin/sh\nexit 0\n"); }
});

test("watch reports shared-doc and project-layer changes on main, not other files", () => {
  const f = clone("shared-change");
  brain(b, "codex", "watch", "--force");
  mkdirSync(join(f, "project"), { recursive: true });
  mkdirSync(join(f, "fx"), { recursive: true });
  writeFileSync(join(f, "project/check.sh"), "true\n");
  writeFileSync(join(f, "fx/app.txt"), "x\n");
  git(f, "add", "-A");
  git(f, "commit", "--quiet", "-m", "project check");
  git(f, "push", "--quiet", "origin", "HEAD:main");
  const out = brain(b, "codex", "watch", "--force").stdout;
  assert.match(out, /main changed: project\/check\.sh\n/);
  assert.doesNotMatch(out, /fx\/app\.txt/);
});

test("two teammates on one harness keep their own claims, beside older brain.mjs copies", () => {
  const h = clone("h");
  for (const id of ["P6-05", "P6-06"]) writeSpec(h, id);
  git(h, "add", "-A");
  git(h, "commit", "--quiet", "-m", "specs");
  git(h, "push", "--quiet", "origin", "HEAD:main");
  assert.equal(brain(a, "claude", "sync").status, 0);
  const p1 = clone("p1"), p2 = clone("p2");
  git(p1, "checkout", "--quiet", "-b", "claude/P6-05-x");
  git(p2, "checkout", "--quiet", "-b", "claude/P6-05-x");
  assert.equal(brain(p1, "claude", "claim", "P6-05").status, 0);
  assert.match(brain(p2, "claude", "claim", "P6-05").stderr, /taken by claude \(p1\)/);
  assert.equal(brain(p1, "claude", "claim", "P6-05").status, 0);
  assert.equal(brain(p2, "claude", "log", "from p2").status, 0);
  assert.match(brainFile(a, "LOG.md"), /claude \(p2\)@claude\/P6-05-x · from p2/);
  assert.notEqual(brain(p2, "claude", "beat", "P6-05", "not mine").status, 0);
  assert.notEqual(brain(p1, "codex", "beat", "P6-05", "other harness").status, 0);
  git(p1, "checkout", "--quiet", "-b", "claude/P6-05-other");
  assert.notEqual(brain(p1, "claude", "beat", "P6-05", "other worktree").status, 0);
  assert.deepEqual(["teammate", "text"].map((k) => JSON.parse(brainFile(a, "beats.json"))["P6-05"][k]), ["p1", "claimed"]);

  // The commit before teammates: worktrees cut earlier run it until they rebase.
  const old = oldBrain("844abc3");
  if (!old) return;
  const run = (cwd, ...args) => spawnSync(process.execPath, [old, ...args], { cwd, env: envFor("claude"), encoding: "utf8" });
  assert.equal(run(p2, "beat", "P6-05", "old beat").status, 0);
  assert.equal(run(p2, "log", "old line").status, 0);
  assert.equal(JSON.parse(brainFile(a, "beats.json")).people["P6-05"], "p1");
  assert.match(brain(a, "claude", "show", "--all").stdout, /P6-05 .*\(claude \(p1\) · claude\/P6-05-x\)\n +no heartbeat yet/);

  git(p2, "checkout", "--quiet", "-b", "claude/P6-06-y");
  assert.equal(run(p2, "claim", "P6-06").status, 0);
  assert.match(brain(a, "claude", "show", "--all").stdout, /P6-06 .*\(claude · claude\/P6-06-y\)/);
  assert.equal(brain(p1, "claude", "set", "P6-06", "blocked", "--q", "why?").status, 0);
  assert.equal(run(p2, "claim", "P6-06").status, 0);
  assert.equal(brain(p2, "claude", "claim", "P6-06").status, 0);
  assert.equal(JSON.parse(brainFile(a, "beats.json")).people["P6-06"], "p2");
  assert.equal(run(p2, "claim", "P6-06").status, 0);
});

test("whoami: --as, BRAIN_AGENT, CLAUDECODE, then the nearest codex or antigravity process above it", () => {
  // Copies of node named like each harness stand in for it; spawn.js runs the rest of the chain.
  const exe = (name) => { const p = join(tmp, name + (process.platform === "win32" ? ".exe" : "")); copyFileSync(process.execPath, p); return p; };
  const agy = exe("agy"), codex = exe("codex");
  const spawner = join(tmp, "spawn.js");
  writeFileSync(spawner, 'process.stdout.write(require("child_process").execFileSync(process.argv[2], process.argv.slice(3)));');
  const whoami = (parents, extra = {}, ...args) => {
    const env = { ...envFor(""), ...extra };
    if (!extra.BRAIN_AGENT) delete env.BRAIN_AGENT;
    const chain = [...parents.flatMap((p) => [p, spawner]), process.execPath, BRAIN, "whoami", ...args];
    return execFileSync(chain[0], chain.slice(1), { cwd: a, env, encoding: "utf8" }).trim();
  };
  assert.equal(whoami([agy]), "antigravity");
  assert.equal(whoami([codex]), "codex");
  assert.equal(whoami([agy, codex]), "codex");
  assert.equal(whoami([agy], { CLAUDECODE: "1" }), "claude");
  assert.equal(whoami([agy], { BRAIN_AGENT: "claude" }), "claude");
  assert.equal(whoami([codex], {}, "--as", "antigravity"), "antigravity");
});
