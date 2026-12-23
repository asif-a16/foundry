// Behavior tests for scripts/worktree.mjs against a local bare "origin" (no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { create, listWorktrees, prune, remove, slugify } from "../../scripts/worktree.mjs";

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
process.env.BRAIN_AGENT = "claude";

function clone(root, name) {
  const dir = join(root, "..", name);
  git(join(root, ".."), "clone", "--quiet", join(root, "..", "origin.git"), dir);
  git(dir, "config", "user.name", "t");
  git(dir, "config", "user.email", "t@test");
  return dir;
}
function commitIn(dir, file, text = "x\n") {
  writeFileSync(join(dir, file), text);
  git(dir, "add", "-A");
  git(dir, "commit", "--quiet", "-m", file);
}
function repo(t) {
  const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), "worktree-test-")));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  git(tmp, "init", "--quiet", "--bare", "-b", "main", join(tmp, "origin.git"));
  const root = clone(join(tmp, "root"), "root");
  commitIn(root, ".gitignore", ".trees/\n.env\n");
  git(root, "push", "--quiet", "origin", "HEAD:main");
  return root;
}
// A worktree whose branch was pushed, then merged and deleted on origin, as merge.sh does.
function merged(root, name) {
  const dir = create(name, { cwd: root }), branch = git(dir, "branch", "--show-current");
  commitIn(dir, `${slugify(name)}.txt`);
  git(dir, "push", "--quiet", "-u", "origin", "HEAD");
  const merger = clone(root, `merger-${slugify(name)}`);
  git(merger, "merge", "--quiet", "--no-ff", "-m", "merge", `origin/${branch}`);
  git(merger, "push", "--quiet", "origin", "HEAD:main", `:${branch}`);
  git(root, "fetch", "--quiet", "--prune", "origin");
  return dir;
}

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
  const root = repo(t), other = clone(root, "other");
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

test("prune removes merged worktrees; keeps unpushed, uncommitted and ignored files, and what is outside .trees", (t) => {
  const root = repo(t);
  const fresh = create("fresh idea", { cwd: root }), gone = create("gone one", { cwd: root });
  commitIn(gone, "unpushed.txt");
  // Dirtied at once and the clean one last: each create prunes what is merged by then.
  const dirty = merged(root, "dirty feature");
  writeFileSync(join(dirty, "wip.txt"), "wip\n");
  const secret = merged(root, "has secrets");
  writeFileSync(join(secret, ".env"), "SECRET=1\n");
  const done = merged(root, "done feature");
  const outside = join(root, "..", "outside-wt");
  git(root, "worktree", "add", "--quiet", "--detach", outside);
  for (const d of [outside, gone]) rmSync(d, { recursive: true, force: true });
  assert.deepEqual(prune(root).sort(), [
    "kept dirty-feature: it has uncommitted or ignored files (e.g. .env, data/)",
    "kept has-secrets: it has uncommitted or ignored files (e.g. .env, data/)",
    "pruned done-feature: merged into main",
    "pruned gone-one: folder was deleted (branch kept)",
  ]);
  assert.deepEqual([done, fresh, dirty, secret].map((d) => existsSync(d)), [false, true, true, true]);
  assert.equal(git(root, "branch", "--list", "claude/done-feature"), "");
  assert.match(git(root, "log", "--format=%s", "claude/gone-one"), /^unpushed\.txt/);
  assert.ok(listWorktrees(root).some((w) => w.path.endsWith("outside-wt")));
});

test("a folder in use is kept whole, and pruned once free", { skip: process.platform !== "win32" && "only Windows refuses to delete it" }, async (t) => {
  const root = repo(t), dir = merged(root, "busy feature");
  const p = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000); console.log('up')"], { cwd: dir, stdio: ["ignore", "pipe", "ignore"] });
  t.after(() => p.kill());
  await new Promise((up) => p.stdout.once("data", up));
  assert.match(prune(root).join("\n"), /^kept busy-feature: .*failed to move/);
  assert.equal(git(dir, "status", "--porcelain"), "");
  const exited = new Promise((done) => p.on("exit", done));
  p.kill();
  await exited;
  assert.deepEqual(prune(root), ["pruned busy-feature: merged into main"]);
});

test("agents pruning at once remove each merged worktree cleanly and none fails", async (t) => {
  const root = repo(t);
  // Merged together at the end: each create prunes what is merged by then.
  const names = ["one thing", "two thing", "three thing"], dirs = names.map((n) => create(n, { cwd: root }));
  for (const [i, dir] of dirs.entries()) {
    commitIn(dir, `${i}.txt`);
    git(dir, "push", "--quiet", "-u", "origin", "HEAD");
  }
  const merger = clone(root, "merger"), branches = names.map((n) => `claude/${slugify(n)}`);
  for (const b of branches) git(merger, "merge", "--quiet", "--no-ff", "-m", "merge", `origin/${b}`);
  git(merger, "push", "--quiet", "origin", "HEAD:main", ...branches.map((b) => `:${b}`));
  git(root, "fetch", "--quiet", "--prune", "origin");
  const script = pathToFileURL(resolve("scripts/worktree.mjs")).href;
  const codes = await Promise.all(Array.from({ length: 4 }, () => new Promise((done) =>
    spawn(process.execPath, ["--input-type=module", "-e", `import { prune } from "${script}"; prune(process.argv[1]);`, root], { stdio: "ignore" }).on("exit", done))));
  assert.deepEqual(codes, [0, 0, 0, 0]);
  assert.deepEqual(dirs.map((d) => existsSync(d)), [false, false, false]);
  assert.equal(listWorktrees(root).length, 1);
  assert.equal(git(root, "branch", "--list", "claude/*"), "");
});

test("redirected .trees is refused before anything changes", (t) => {
  const root = repo(t), elsewhere = join(root, "..", "elsewhere");
  mkdirSync(elsewhere);
  symlinkSync(elsewhere, join(root, ".trees"), "junction");
  assert.throws(() => create("x feature", { cwd: root }), /symlink or junction/);
  assert.throws(() => prune(root), /symlink or junction/);
});

test("rm refuses uncommitted changes, a detached HEAD and a locked worktree, and keeps the branch", (t) => {
  const root = repo(t), dir = create("try thing", { cwd: root });
  writeFileSync(join(dir, "wip.txt"), "wip\n");
  assert.throws(() => remove("try thing", root), /uncommitted/);
  rmSync(join(dir, "wip.txt"));
  git(dir, "checkout", "--quiet", "--detach");
  assert.throws(() => remove("try thing", root), /detached HEAD/);
  git(dir, "checkout", "--quiet", "claude/try-thing");
  git(root, "worktree", "lock", dir);
  assert.throws(() => remove("try thing", root), /locked/);
  assert.equal(git(dir, "status", "--porcelain"), "", "a refused removal leaves the folder in place");
  git(root, "worktree", "unlock", dir);
  assert.match(remove("try thing", root), /branch kept/);
  assert.ok(!existsSync(dir));
  assert.equal(git(root, "branch", "--list", "claude/try-thing"), "claude/try-thing");
});
