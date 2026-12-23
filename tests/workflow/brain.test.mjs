// Behavior tests for scripts/brain.mjs, each against its own local bare "origin" (no network, no real gh).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const BRAIN = resolve("scripts/brain.mjs");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const envFor = (agent, extra) => {
  const e = { ...process.env, BRAIN_AGENT: agent, CLAUDE_CODE_SESSION_ID: "claude-session", CODEX_THREAD_ID: agent === "codex" ? "codex-session" : "", ...extra };
  delete e.CLAUDECODE;
  // new.test.mjs sets a git identity through the environment; each clone's own user.name is the teammate.
  delete e.GIT_CONFIG_COUNT;
  return e;
};
const run = (cwd, env, args, input = "") => new Promise((done) => {
  const p = execFile(process.execPath, [BRAIN, ...args], { cwd, env }, (e, stdout, stderr) => done({ status: e ? e.code : 0, stdout, stderr }));
  p.stdin.end(input);
});
const brain = (cwd, agent, ...args) => run(cwd, envFor(agent), args);
const pass = async (...args) => { const r = await brain(...args); assert.equal(r.status, 0, r.stderr); return r.stdout; };
const refuse = async (why, ...args) => { const r = await brain(...args); assert.notEqual(r.status, 0); assert.match(r.stderr, why); };
const brainFile = (cwd, f) => { git(cwd, "fetch", "--quiet", "origin", "+refs/heads/brain:refs/remotes/origin/brain"); return git(cwd, "show", `origin/brain:${f}`); };
const rowOf = (cwd, id) => brainFile(cwd, "TASKS.md").split("\n").find((l) => l.startsWith(`| ${id} `)) || "";
const on = (cwd, b) => git(cwd, "checkout", "--quiet", "-B", b);
const commit = (cwd, ref, files) => {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(cwd, f, ".."), { recursive: true });
    if (text === null) rmSync(join(cwd, f)); else writeFileSync(join(cwd, f), text);
  }
  git(cwd, "add", "-A");
  git(cwd, "commit", "--quiet", "-m", "x");
  git(cwd, "push", "--quiet", "origin", `HEAD:${ref}`);
};
const spec = (id, needs = "none", title = `Title ${id}`) => ({ [`docs/tickets/${id}-x.md`]: `# ${id}: ${title}\n\n**Depends on:** ${needs} · **Phase goal:** x\n` });

// A synced brain with these specs, and clones a and b of teammates "a" and "b".
async function world(t, specs = { ...spec("P0-01"), ...spec("P0-02", "P0-01") }) {
  const tmp = mkdtempSync(join(tmpdir(), "brain-test-")), origin = join(tmp, "origin.git");
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  git(tmp, "init", "--quiet", "--bare", "-b", "main", origin);
  const clone = (name) => {
    const dir = join(tmp, name);
    git(tmp, "clone", "--quiet", origin, dir);
    git(dir, "config", "user.name", name);
    git(dir, "config", "user.email", `${name}@test`);
    return dir;
  };
  const a = clone("a");
  commit(a, "main", specs);
  await pass(a, "claude", "init");
  await pass(a, "claude", "sync");
  return { tmp, origin, clone, a, b: clone("b") };
}
// Lines from teammate a, oldest first, in one commit: one `log` each would take most of the suite's time.
function logAll(a, ...lines) {
  git(a, "fetch", "--quiet", "origin", "brain");
  git(a, "checkout", "--quiet", "--detach", "FETCH_HEAD");
  const add = lines.map((l) => `- 2026-12-01 00:00Z · claude (a)@main · ${l}\n`).reverse().join("");
  commit(a, "brain", { "LOG.md": readFileSync(join(a, "LOG.md"), "utf8").trimEnd().replace(/\n+(?=- )|$/, () => `\n\n${add}`) });
}

describe("brain", { concurrency: 12 }, () => {
  test("sync follows the specs on main: adds, updates and drops unstarted rows, keeps started ones", async (t) => {
    const { a } = await world(t, { ...spec("P0-01"), ...spec("P0-02", "P0-01"), ...spec("P0-03"), ...spec("P0-04") });
    assert.match(rowOf(a, "P0-02"), /Title P0-02 \| P0-01 \|\s+\| todo/);
    on(a, "claude/p0-01-x");
    await pass(a, "claude", "claim", "P0-01");
    commit(a, "main", { "docs/tickets/P0-01-x.md": null, ...spec("P0-03", "P0-02", "Renamed"), "docs/tickets/P0-04-x.md": null });
    assert.match(await pass(a, "claude", "sync"), /P0-03 \(updated\), P0-04 \(removed\)/);
    assert.match(rowOf(a, "P0-01"), /doing/);
    assert.match(rowOf(a, "P0-03"), /Renamed \| P0-02/);
    assert.equal(rowOf(a, "P0-04"), "");
    commit(a, "main", { "docs/tickets/P0-03-y.md": "# P0-03: Same id\n" });
    await refuse(/share P0-03/, a, "claude", "sync");
  });

  test("claim needs a ticket branch and finished dependencies; only its branch and teammate resume or beat it", async (t) => {
    const { a, b } = await world(t);
    await refuse(/ticket branch/, a, "claude", "claim", "P0-01");
    on(a, "claude/p0-02-x");
    await refuse(/needs P0-01/, a, "claude", "claim", "P0-02");
    on(a, "claude/p0-01-x");
    assert.match(await pass(a, "claude", "next"), /^P0-01 /);
    await pass(a, "claude", "claim", "P0-01");
    await pass(a, "claude", "claim", "P0-01");
    assert.equal(await pass(a, "claude", "next"), "No claimable ticket.\n");
    on(b, "claude/p0-01-x");
    await refuse(/taken by claude \(a\) on claude\/p0-01-x/, b, "claude", "claim", "P0-01");
    await refuse(/not claimed by/, b, "claude", "beat", "other teammate");
    await refuse(/not claimed by/, a, "codex", "beat", "other harness");
    await pass(a, "claude", "beat", "coding");
    on(a, "claude/p0-01-other");
    await refuse(/taken by/, a, "claude", "claim", "P0-01");
    await refuse(/not claimed by/, a, "claude", "beat", "other worktree");
    assert.equal(JSON.parse(brainFile(a, "beats.json"))["P0-01"].text, "coding");
    on(a, "claude/p0-01-x");
    await pass(a, "claude", "set", "P0-01", "done");
    await refuse(/not claimed by/, a, "claude", "beat", "late");
    assert.equal(brainFile(a, "beats.json"), "{}");
  });

  test("concurrent writers both land; the log is bounded and other files on the branch survive", async (t) => {
    const { a, b } = await world(t);
    git(a, "fetch", "--quiet", "origin", "brain");
    git(a, "checkout", "--quiet", "-b", "long", "FETCH_HEAD");
    const old = Array.from({ length: 105 }, (_, i) => `- 2026-11-01 00:00Z · x@y · line ${i}`);
    commit(a, "brain", { "LOG.md": `# Log\n\n${old.join("\n")}\n`, "LOG-2026-10.md": "archive\n" });
    await Promise.all([pass(a, "claude", "log", "note from a"), pass(b, "codex", "log", "note from b")]);
    const log = brainFile(a, "LOG.md"), lines = log.split("\n").filter((l) => l.startsWith("- "));
    assert.match(log, /^# Log\n/);
    assert.match(log, /claude \(a\)@long · note from a/);
    assert.match(log, /codex \(b\)@main · note from b/);
    assert.deepEqual(lines.slice(2), old.slice(0, 98));
    assert.equal(brainFile(a, "LOG-2026-10.md"), "archive");
  });

  test("watch shows others' new lines, says what it cut, never cuts a tagged one", async (t) => {
    const { a, b } = await world(t);
    await pass(b, "codex", "watch", "--force");
    await pass(b, "codex", "log", "my own line");
    logAll(a, "for you @codex", ...Array.from({ length: 9 }, (_, i) => `note ${i + 1}`));
    const out = await pass(b, "codex", "watch", "--force");
    assert.match(out, /note 9\n[^]*for you @codex\n\(1 older not shown/);
    assert.doesNotMatch(out, /note 1\n|my own line/);
  });

  test("watch reports shared-doc and project-layer changes on main, not other files", async (t) => {
    const { a, b } = await world(t);
    await pass(b, "codex", "watch", "--force");
    commit(a, "main", { "project/check.sh": "true\n", "fx/app.txt": "x\n" });
    assert.match(await pass(b, "codex", "watch", "--force"), /main changed: project\/check\.sh\n/);
  });

  test("wait returns for a line tagged to this agent or ticket, or from the awaited author, and marks lines read", async (t) => {
    const { a, b } = await world(t);
    const wait = (...args) => pass(b, "codex", "wait", "--minutes", "0.001", ...args);
    await pass(b, "codex", "watch", "--force");
    logAll(a, "@codex (Someone Else) and @claude");
    assert.match(await wait(), /^Nothing for you.*\n\[brain\] new log:/);
    assert.match(await wait(), /^Nothing for you.*\n$/);
    logAll(a, "@codex ideas pushed");
    assert.match(await wait(), /^\[brain\] new log:\n.*ideas pushed/);
    assert.equal(await pass(b, "codex", "watch", "--force"), "");
    on(b, "codex/p0-01-tags");
    logAll(a, "@P0-01 (merged) go on");
    assert.match(await wait(), /^\[brain\] new log:\n.*go on/);
    logAll(a, "awaited reply", ...Array.from({ length: 8 }, (_, i) => `burst ${i}`));
    assert.match(await wait("--from", "claude"), /^\[brain\] new log:[^]*awaited reply/);
  });

  test("wait returns when the line arrives while it runs", async (t) => {
    const { a, b } = await world(t);
    const waiting = pass(b, "codex", "wait", "--minutes", "1");
    const early = await Promise.race([waiting, new Promise((done) => setTimeout(done, 3000, "still waiting"))]);
    assert.equal(early, "still waiting");
    logAll(a, "@codex late reply");
    assert.match(await waiting, /^\[brain\] new log:\n.*late reply/);
  });

  test("each session keeps its own read position; antigravity carries its id from the hook to wait", async (t) => {
    const { a, b } = await world(t);
    const hook = async (id) => (await run(b, envFor("antigravity"), ["watch", "--hook", "--force"], JSON.stringify({ conversationId: id }))).stdout;
    const wait = (id) => pass(b, "antigravity", "wait", "--minutes", "0.001", "--session", id);
    await pass(b, "codex", "watch", "--force");
    await pass(b, "claude", "watch", "--force");
    assert.match(await hook("one"), /--session one$/m);
    assert.match(await hook("two"), /--session two$/m);
    logAll(a, "@antigravity for all");
    assert.match(await pass(b, "codex", "watch", "--force"), /for all/);
    assert.match(await pass(b, "claude", "watch", "--force"), /for all/);
    assert.match(await hook("two"), /for all/);
    assert.match(await wait("two"), /^Nothing for you.*\n$/);
    assert.match(await wait("one"), /^\[brain\] new log:\n.*for all/);
    assert.equal(await hook("one"), "");
  });

  test("show lists active and next tickets, questions, stale claims; --all lists every row", async (t) => {
    const ids = ["P1-01", "P2-01", "P2-02", "P3-01", "P3-02", "P3-03", "P3-04"];
    const { a } = await world(t, Object.assign({}, ...ids.map((id) => spec(id))));
    await pass(a, "claude", "set", "P1-01", "done");
    await pass(a, "claude", "set", "P2-02", "blocked", "--q", "which scale?", "--pr", "7");
    on(a, "claude/p2-01-x");
    await pass(a, "claude", "claim", "P2-01");
    git(a, "fetch", "--quiet", "origin", "brain");
    git(a, "checkout", "--quiet", "-b", "aged", "FETCH_HEAD");
    commit(a, "brain", { "beats.json": JSON.stringify({ "P2-01": { text: "coding", at: new Date(Date.now() - 3600000) } }) });
    const out = await pass(a, "claude", "show");
    assert.match(out, /^P1 +done +all 1 tickets$/m);
    assert.match(out, /^P2-01 +doing .*\(claude \(a\) · claude\/p2-01-x\)\n +STALE beat 60m ago: coding/m);
    assert.match(out, /^P2-02 +blocked .*PR #7\)\n +Q: which scale\?/m);
    assert.match(out, /P3-01.*\n.*P3-02.*\n.*P3-03/);
    assert.doesNotMatch(out, /P1-01|P3-04/);
    assert.match(out, /\(2 hidden: show --all\)/);
    assert.match(await pass(a, "claude", "show", "--all"), /P1-01[^]*P3-04/);
    await pass(a, "claude", "set", "P2-02", "todo");
    assert.doesNotMatch(rowOf(a, "P2-02"), /which scale/);
  });

  test("a sync that retries after another sync landed keeps the newer row", async (t) => {
    // Between this sync's first fetch and its push, another sync adds P4-03 to main and the board; the push is refused.
    const { origin, a, b } = await world(t);
    commit(b, "main", spec("P4-04"));
    commit(b, "refs/race/main", spec("P4-03"));
    git(b, "fetch", "--quiet", "origin", "brain");
    git(b, "checkout", "--quiet", "-b", "race", "FETCH_HEAD");
    commit(b, "refs/race/brain", { "TASKS.md": `${brainFile(b, "TASKS.md")}\n| P4-03 | Title P4-03 |  |  | todo |  |  |  |\n` });
    const hook = join(origin, "hooks", "pre-receive");
    writeFileSync(hook, `#!/bin/sh
git rev-parse --verify --quiet refs/race/main >/dev/null || exit 0
for b in main brain; do env -u GIT_QUARANTINE_PATH git update-ref refs/heads/$b refs/race/$b && env -u GIT_QUARANTINE_PATH git update-ref -d refs/race/$b; done
echo "rejected: raced" >&2
exit 1
`);
    chmodSync(hook, 0o755);
    await pass(a, "claude", "sync");
    assert.equal(git(origin, "for-each-ref", "refs/race"), "");
    assert.match(rowOf(a, "P4-03"), /Title P4-03/);
    assert.match(rowOf(a, "P4-04"), /Title P4-04/);
  });

  test("close-merged finishes review and blocked tickets whose PR merged, not other blocked ones", async (t) => {
    const { tmp, a } = await world(t, { ...spec("P0-01"), ...spec("P0-02"), ...spec("P0-03"), ...spec("P0-04") });
    for (const [id, status, pr] of [["P0-01", "review", "9"], ["P0-02", "blocked", "9"], ["P0-03", "blocked", "10"], ["P0-04", "blocked", "9"]]) {
      on(a, `claude/${id}`);
      await pass(a, "claude", "claim", id);
      await pass(a, "claude", "set", id, status, "--q", "owner merges", "--pr", pr);
    }
    await pass(a, "claude", "set", "P0-04", "doing");
    await pass(a, "claude", "set", "P0-04", "blocked", "--q", "which scale?");
    // A copy of node named gh runs the file `pr` in the repo root as `gh pr list --head <branch> ...`.
    copyFileSync(process.execPath, join(tmp, process.platform === "win32" ? "gh.exe" : "gh"));
    writeFileSync(join(a, "pr"), 'console.log(JSON.stringify(process.argv.includes("claude/P0-03") ? [] : [{ number: 9, state: "MERGED" }]));');
    const PATH = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH");
    const r = await run(a, envFor("ci", { [PATH]: tmp + delimiter + process.env[PATH] }), ["close-merged"]);
    assert.equal(r.stdout, "P0-01 done (PR #9 merged)\nP0-02 done (PR #9 merged)\n", r.stderr);
    assert.match(rowOf(a, "P0-02"), /done \| claude\/P0-02 \| 9 \|\s+\|$/);
    assert.match(rowOf(a, "P0-03"), /blocked .*owner merges/);
    assert.match(rowOf(a, "P0-04"), /blocked .*which scale/);
  });

  test("whoami: --as, BRAIN_AGENT, CLAUDECODE, CODEX_THREAD_ID, else antigravity", async () => {
    const whoami = async (extra, ...args) => (await run(".", { ...envFor(""), ...extra }, ["whoami", ...args])).stdout.trim();
    assert.equal(await whoami({}), "antigravity");
    assert.equal(await whoami({ CODEX_THREAD_ID: "x" }), "codex");
    assert.equal(await whoami({ CODEX_THREAD_ID: "x", CLAUDECODE: "1" }), "claude");
    assert.equal(await whoami({ CLAUDECODE: "1", BRAIN_AGENT: "codex" }), "codex");
    assert.equal(await whoami({ BRAIN_AGENT: "claude" }, "--as", "antigravity"), "antigravity");
  });
});
