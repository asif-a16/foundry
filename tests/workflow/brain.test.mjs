// Behavior tests for scripts/brain.mjs against a local bare "origin" (no network, no gh).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const BRAIN = resolve("scripts/brain.mjs");
const tmp = mkdtempSync(join(tmpdir(), "brain-test-"));
const origin = join(tmp, "origin.git");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const envFor = (agent) => {
  const e = { ...process.env, BRAIN_AGENT: agent, GH_TOKEN: "", GIT_TERMINAL_PROMPT: "0" };
  delete e.CLAUDECODE;
  return e;
};
const brain = (cwd, agent, ...args) => spawnSync(process.execPath, [BRAIN, ...args], { cwd, env: envFor(agent), encoding: "utf8" });
const brainAsync = (cwd, agent, ...args) => new Promise((done) => {
  const p = spawn(process.execPath, [BRAIN, ...args], { cwd, env: envFor(agent) });
  p.on("close", done);
});
const brainFile = (cwd, f) => { git(cwd, "fetch", "--quiet", "origin", "+refs/heads/brain:refs/remotes/origin/brain"); return git(cwd, "show", `origin/brain:${f}`); };
const board = (cwd) => brainFile(cwd, "TASKS.md");
const rowOf = (cwd, id) => board(cwd).split("\n").find((l) => l.startsWith(`| ${id} `)) || "";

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
  assert.match(r.stderr, /taken by claude on claude\/P0-01-first/);
  assert.match(rowOf(a, "P0-01"), /claude \| doing \| claude\/P0-01-first/);
});

test("the recorded branch can resume its claim", () => {
  assert.equal(brain(a, "claude", "claim", "P0-01").status, 0);
});

test("concurrent writers retry and both land", async () => {
  await Promise.all([brainAsync(a, "claude", "log", "note from a"), brainAsync(b, "codex", "log", "note from b")]);
  const log = brainFile(a, "LOG.md");
  assert.match(log, /claude@claude\/P0-01-first · note from a/);
  assert.match(log, /codex@claude\/P0-01-other · note from b/);
});

test("watch shows other agents' log lines, not your own", () => {
  brain(b, "codex", "watch", "--force");
  brain(a, "claude", "log", "@P0-01 heads up from a");
  brain(b, "codex", "log", "my own line");
  const out = brain(b, "codex", "watch", "--force").stdout;
  assert.match(out, /heads up from a/);
  assert.doesNotMatch(out, /my own line/);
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
  assert.equal(brain(a, "codex", "next").stdout.trim(), "No claimable ticket.");
  git(b, "checkout", "--quiet", "-b", `codex/${one}-steal`);
  assert.match(brain(b, "codex", "claim", one).stderr, /taken by claude/);
  git(a, "checkout", "--quiet", "-b", `claude/${one}-fix`);
  assert.equal(brain(a, "claude", "claim", one).status, 0);
});
