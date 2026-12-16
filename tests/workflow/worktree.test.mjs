// Behavior tests for scripts/worktree.mjs against a local bare "origin" (no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
const fs_mkdir = (d) => mkdirSync(d, { recursive: true });
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { create, harness, listWorktrees, prune, remove, slugify, treeProcesses } from "../../scripts/worktree.mjs";

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
process.env.BRAIN_AGENT = "claude";

function repo(t) {
  const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), "worktree-test-")));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const origin = join(tmp, "origin.git");
  git(tmp, "init", "--quiet", "--bare", "-b", "main", origin);
  const root = join(tmp, "root");
  git(tmp, "clone", "--quiet", origin, root);
  git(root, "config", "user.name", "t");
  git(root, "config", "user.email", "t@test");
  writeFileSync(join(root, ".gitignore"), ".trees/\n");
  git(root, "add", "-A");
  git(root, "commit", "--quiet", "-m", "seed");
  git(root, "push", "--quiet", "origin", "HEAD:main");
  return root;
}

// Simulates merge.sh: merge the pushed branch into origin/main, then delete it on origin.
function mergeOnOrigin(root, branch) {
  git(root, "fetch", "--quiet", "origin");
  const tmp = join(root, "..", "merger");
  if (!existsSync(tmp)) git(join(root, ".."), "clone", "--quiet", join(root, "..", "origin.git"), tmp);
  git(tmp, "config", "user.name", "t");
  git(tmp, "config", "user.email", "t@test");
  git(tmp, "fetch", "--quiet", "origin");
  git(tmp, "reset", "--quiet", "--hard", "origin/main");
  git(tmp, "merge", "--quiet", "--no-ff", "-m", "merge", `origin/${branch}`);
  git(tmp, "push", "--quiet", "origin", "HEAD:main", `:${branch}`);
}

function commitIn(dir, file) {
  writeFileSync(join(dir, file), "x\n");
  git(dir, "add", "-A");
  git(dir, "commit", "--quiet", "-m", file);
}

test("new names the branch after the harness that runs it", (t) => {
  const root = repo(t);
  // A copy of node named agy stands in for Antigravity, which sets no environment marker.
  const agy = join(root, "..", `agy${process.platform === "win32" ? ".exe" : ""}`);
  copyFileSync(process.execPath, agy);
  const env = { ...process.env };
  delete env.BRAIN_AGENT;
  delete env.CLAUDECODE;
  execFileSync(agy, [fileURLToPath(new URL("../../scripts/worktree.mjs", import.meta.url)), "new", "Side thing"], { cwd: root, env, stdio: "ignore" });
  assert.equal(git(join(root, ".trees", "side-thing"), "branch", "--show-current"), "antigravity/side-thing");
});

test("harness: the nearest codex or antigravity ancestor, else codex", () => {
  const chain = (...names) => names.map((name, i) => ({ pid: i + 1, ppid: i + 2, name }));
  assert.equal(harness(chain("node.exe", "bash.exe", "explorer.exe"), 1), "codex");
  assert.equal(harness(chain("node", "agy", "codex"), 1), "antigravity");
  assert.equal(harness(chain("node", "Antigravity.exe"), 1), "antigravity");
  assert.equal(harness([{ pid: 1, ppid: 1, name: "node" }], 1), "codex"); // a pid cycle ends the walk
});

test("slugify makes human-readable folder names", () => {
  assert.equal(slugify("Raw crypto feed recorder!"), "raw-crypto-feed-recorder");
  assert.throws(() => slugify("!!"));
  assert.throws(() => slugify("con"));
});

test("new puts the worktree in .trees, names the branch, leaves root on main", (t) => {
  const root = repo(t);
  const dir = create("Feed recorder", { ticket: "P0-07", cwd: root });
  assert.equal(dir, join(root, ".trees", "feed-recorder"));
  assert.equal(git(dir, "branch", "--show-current"), "claude/p0-07-feed-recorder");
  assert.equal(git(root, "branch", "--show-current"), "main");
  assert.equal(create("feed recorder", { ticket: "P0-07", cwd: root }), dir, "re-running reuses it");
  assert.throws(() => create("feed recorder", { cwd: root }), /already holds/);
});

test("new pulls fresh main: root fast-forwards and the branch starts at origin/main", (t) => {
  const root = repo(t);
  const other = join(root, "..", "other");
  git(join(root, ".."), "clone", "--quiet", join(root, "..", "origin.git"), other);
  git(other, "config", "user.name", "t");
  git(other, "config", "user.email", "t@test");
  commitIn(other, "landed.txt");
  git(other, "push", "--quiet", "origin", "HEAD:main");
  const fresh = git(other, "rev-parse", "HEAD");
  const dir = create("after landing", { cwd: root });
  assert.equal(git(root, "rev-parse", "main"), fresh, "root main fast-forwarded");
  assert.equal(git(dir, "rev-parse", "HEAD"), fresh, "branch cut from fresh origin/main");
  git(root, "remote", "set-url", "origin", join(root, "..", "nowhere.git"));
  assert.throws(() => create("no network", { cwd: root }), /Could not fetch origin/);
  assert.ok(existsSync(create("no network", { offline: true, cwd: root })));
});

test("prune removes merged worktrees, keeps unpushed and dirty ones", (t) => {
  const root = repo(t);
  const fresh = create("fresh idea", { cwd: root });
  const done = create("done feature", { cwd: root });
  const dirty = create("dirty feature", { cwd: root });
  for (const [dir, b] of [[done, "claude/done-feature"], [dirty, "claude/dirty-feature"]]) {
    commitIn(dir, `${b.split("/")[1]}.txt`);
    git(dir, "push", "--quiet", "-u", "origin", "HEAD");
    mergeOnOrigin(root, b);
  }
  writeFileSync(join(dirty, "wip.txt"), "wip\n");
  const reports = prune(root);
  assert.ok(reports.some((r) => r.startsWith("pruned done-feature: merged")), reports.join("\n"));
  assert.ok(reports.some((r) => r.startsWith("kept dirty-feature")), reports.join("\n"));
  assert.ok(!existsSync(done));
  assert.ok(existsSync(fresh) && existsSync(dirty));
  assert.equal(git(root, "branch", "--list", "claude/done-feature"), "");
});

// A server left running for a folder: listens on a port and names the path; on Linux and
// macOS its cwd is inside too (Windows can't delete a folder that is a cwd).
async function ghost(t, dir, { port = true } = {}) {
  fs_mkdir(dir);
  const code = port ? "require('net').createServer().listen(0, () => console.log('up'))" : "setInterval(() => {}, 1000); console.log('up')";
  const p = spawn(process.execPath, ["-e", code, join(dir, "server.js")], { cwd: process.platform === "win32" ? undefined : dir, stdio: ["ignore", "pipe", "ignore"] });
  t.after(() => p.kill());
  await new Promise((r) => p.stdout.once("data", r));
  rmSync(dir, { recursive: true, force: true });
  p.exited = new Promise((r) => p.on("exit", r));
  return p;
}

test("process list survives command lines with chars the OEM code page maps to control bytes", async (t) => {
  const root = repo(t);
  const dir = join(root, ".trees", "odd-chars");
  fs_mkdir(dir);
  const p = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000); console.log('up')", join(dir, "a"), "→ • §"], { stdio: ["ignore", "pipe", "ignore"] });
  t.after(() => p.kill());
  await new Promise((r) => p.stdout.once("data", r));
  if (process.platform !== "win32") return assert.ok(treeProcesses(root)?.get("odd-chars")?.some((x) => x.pid === p.pid));
  // Lists from a console on code page 850, as the crash did; a UTF-8 console would hide it.
  const probe = join(root, "..", "probe.mjs");
  writeFileSync(probe, `import { treeProcesses } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, "../../scripts/worktree.mjs")).href)};
console.log(JSON.stringify(treeProcesses(process.argv[2])?.get("odd-chars")?.map((x) => x.pid) ?? null));`);
  const cp = execFileSync("chcp.com", { encoding: "utf8" }).match(/\d+/)[0];
  const out = execFileSync("cmd.exe", ["/d", "/c", `chcp 850 >nul & "${process.execPath}" "${probe}" "${root}" & chcp ${cp} >nul`], { encoding: "utf8", windowsVerbatimArguments: true });
  assert.ok(JSON.parse(out).includes(p.pid), out);
});

test("an unreadable process list keeps merged worktrees", (t) => {
  const root = repo(t);
  const dir = create("done feature", { cwd: root });
  commitIn(dir, "done.txt");
  git(dir, "push", "--quiet", "-u", "origin", "HEAD");
  mergeOnOrigin(root, "claude/done-feature");
  const reports = prune(root, { list: () => null });
  assert.ok(reports.some((r) => r.startsWith("warning: the process list could not be read")), reports.join("\n"));
  assert.ok(reports.some((r) => r.startsWith("kept done-feature")), reports.join("\n"));
  assert.ok(existsSync(dir));
});

test("prune drops worktrees whose folder was deleted and stops their servers", async (t) => {
  const root = repo(t);
  const dir = create("deleted folder", { cwd: root });
  const p = await ghost(t, dir);
  assert.ok(treeProcesses(root).get("deleted-folder")?.some((x) => x.pid === p.pid));
  const reports = prune(root);
  assert.ok(reports.some((r) => r.startsWith("pruned deleted-folder: folder was deleted; stopped pid " + p.pid)), reports.join("\n"));
  await p.exited;
  assert.ok(!listWorktrees(root).some((w) => w.path.endsWith("deleted-folder")));
});

test("prune stops hanging servers of an unregistered folder, leaves mere mentions alone", async (t) => {
  const root = repo(t);
  const server = await ghost(t, join(root, ".trees", "long-gone"));
  const reports = prune(root);
  assert.ok(reports.some((r) => r.startsWith("hanging long-gone: stopped pid " + server.pid)), reports.join("\n"));
  await server.exited;
  if (process.platform !== "win32") return; // elsewhere the cwd makes even a portless ghost owned
  const bystander = await ghost(t, join(root, ".trees", "just-named"), { port: false });
  assert.ok(prune(root).some((r) => r.includes(`left pid ${bystander.pid} running`)));
  assert.equal(bystander.exitCode, null);
});

test("prune keeps merged worktrees holding ignored files, and touches nothing outside .trees", (t) => {
  const root = repo(t);
  const dir = create("has secrets", { cwd: root });
  writeFileSync(join(dir, ".gitignore"), ".trees/\n.env\n");
  commitIn(dir, "a.txt");
  git(dir, "push", "--quiet", "-u", "origin", "HEAD");
  mergeOnOrigin(root, "claude/has-secrets");
  writeFileSync(join(dir, ".env"), "SECRET=1\n");
  assert.equal(git(dir, "status", "--porcelain"), "", ".env is ignored, so plain status calls it clean");
  const outside = join(root, "..", "outside-wt");
  git(root, "worktree", "add", "--quiet", "--detach", outside);
  rmSync(outside, { recursive: true, force: true });
  rmSync(create("gone one", { cwd: root }), { recursive: true, force: true });
  const reports = prune(root);
  assert.ok(reports.some((r) => r.startsWith("pruned gone-one: folder was deleted")), reports.join("\n"));
  assert.ok(reports.some((r) => r.startsWith("kept has-secrets")), reports.join("\n"));
  assert.ok(existsSync(join(dir, ".env")));
  assert.ok(listWorktrees(root).some((w) => w.path.endsWith("outside-wt")), "unmanaged registration kept");
});

test("redirected .trees is refused before anything changes", (t) => {
  const root = repo(t);
  const elsewhere = join(root, "..", "elsewhere");
  fs_mkdir(elsewhere);
  symlinkSync(elsewhere, join(root, ".trees"), "junction");
  assert.throws(() => create("x feature", { cwd: root }), /symlink or junction/);
  assert.throws(() => prune(root), /symlink or junction/);
});

test("rm saves a detached HEAD before removing", (t) => {
  const root = repo(t);
  const dir = create("detached work", { cwd: root });
  git(dir, "checkout", "--quiet", "--detach");
  commitIn(dir, "d.txt");
  const head = git(dir, "rev-parse", "HEAD");
  assert.match(remove("detached work", root), /saved as refs\/worktree-archives\/detached-work-/);
  assert.ok(git(root, "for-each-ref", "--format=%(objectname)", "refs/worktree-archives/").includes(head));
});

test("rm refuses uncommitted changes and keeps the branch", (t) => {
  const root = repo(t);
  const dir = create("try thing", { cwd: root });
  writeFileSync(join(dir, "wip.txt"), "wip\n");
  assert.throws(() => remove("try thing", root), /uncommitted/);
  rmSync(join(dir, "wip.txt"));
  assert.match(remove("try thing", root), /branch kept/);
  assert.ok(!existsSync(dir));
  assert.equal(git(root, "branch", "--list", "claude/try-thing"), "claude/try-thing");
});
