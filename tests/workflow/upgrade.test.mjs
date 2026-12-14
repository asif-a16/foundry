// Behavior tests for scripts/upgrade.mjs between two tagged releases of a throwaway foundry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const SCRIPT = join(import.meta.dirname, "../../scripts/upgrade.mjs");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const read = (dir, p) => readFileSync(join(dir, p), "utf8").replace(/\r\n/g, "\n");
const write = (dir, files) => {
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
};
const agents = (core, project) => `${core}\n<!-- project: below -->\n${project}`;
const manifest = (version, core) => JSON.stringify({ version, core: ["foundry.json", "AGENTS.md", ...core], project: ["project/check.sh"] });

function init(dir) {
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", "t");
  git(dir, "config", "user.email", "t@test");
  git(dir, "config", "core.autocrlf", "false");
}
const commit = (dir, msg) => {
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", msg);
};

// A foundry with releases v1 and v2, and a project generated from v1 on a branch.
function setup(t) {
  const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), "upgrade-test-")));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const foundry = join(tmp, "foundry");
  init(foundry);
  const v1 = {
    "foundry.json": manifest(1, ["scripts/a.sh", "scripts/old.sh", "scripts/moved.sh"]),
    "AGENTS.md": agents("core rules v1", "foundry's own rules\n"),
    "scripts/a.sh": "a v1\n",
    "scripts/old.sh": "old\n",
    "scripts/moved.sh": "moved v1\n",
    "project/check.sh": "foundry checks\n",
  };
  write(foundry, v1);
  commit(foundry, "v1");
  git(foundry, "tag", "v1");
  rmSync(join(foundry, "scripts/old.sh"));
  write(foundry, {
    "foundry.json": manifest(2, ["scripts/a.sh", "scripts/new.sh"]),
    "AGENTS.md": agents("core rules v2", "foundry's own rules\n"),
    "scripts/a.sh": "a v2\n",
    "scripts/new.sh": "new\n",
    "scripts/moved.sh": "foundry's own moved\n",
  });
  commit(foundry, "v2");
  git(foundry, "tag", "v2");

  const repo = join(tmp, "repo");
  init(repo);
  write(repo, { ...v1, "AGENTS.md": agents("core rules v1", "project rules\n"), "project/check.sh": "project checks\n" });
  commit(repo, "seed");
  git(repo, "checkout", "-q", "-b", "upgrade");
  return { foundry, repo };
}
const upgrade = (repo, foundry, version) => spawnSync("node", [SCRIPT, foundry, version], { cwd: repo, encoding: "utf8" });

test("upgrade replaces only core files and AGENTS.md's core part, in one commit", (t) => {
  const { foundry, repo } = setup(t);
  const r = upgrade(repo, foundry, "2");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /v1 -> v2/);
  assert.equal(JSON.parse(read(repo, "foundry.json")).version, 2);
  assert.equal(read(repo, "AGENTS.md"), agents("core rules v2", "project rules\n"));
  assert.equal(read(repo, "scripts/a.sh"), "a v2\n");
  assert.equal(read(repo, "scripts/new.sh"), "new\n");
  assert.ok(!existsSync(join(repo, "scripts/old.sh")));
  assert.equal(read(repo, "project/check.sh"), "project checks\n");
  assert.equal(read(repo, "scripts/moved.sh"), "moved v1\n");
  assert.equal(git(repo, "status", "--porcelain", "--untracked-files=all"), "");
  assert.equal(git(repo, "log", "-1", "--format=%s"), "chore(core): upgrade foundry core to v2");
  assert.match(upgrade(repo, foundry, "2").stdout, /already matches/);
});

test("a core file edited locally is reported and nothing changes", (t) => {
  const { foundry, repo } = setup(t);
  write(repo, { "scripts/a.sh": "a v1, edited\n", "AGENTS.md": agents("core rules v1, edited", "project rules\n") });
  commit(repo, "local edit");
  const head = git(repo, "rev-parse", "HEAD");
  const r = upgrade(repo, foundry, "2");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^ {2}AGENTS\.md$/m);
  assert.match(r.stderr, /^ {2}scripts\/a\.sh$/m);
  assert.equal(git(repo, "rev-parse", "HEAD"), head);
  assert.equal(git(repo, "status", "--porcelain"), "");
  assert.equal(read(repo, "scripts/a.sh"), "a v1, edited\n");
});

test("a local file where a new core file goes is reported, tracked or not", (t) => {
  const { foundry, repo } = setup(t);
  write(repo, { "scripts/new.sh": "mine\n" });
  assert.match(upgrade(repo, foundry, "2").stderr, /^ {2}scripts\/new\.sh$/m);
  commit(repo, "own new.sh");
  assert.match(upgrade(repo, foundry, "2").stderr, /^ {2}scripts\/new\.sh$/m);
  assert.equal(read(repo, "scripts/new.sh"), "mine\n");
});

test("a failed commit leaves the repo as it was", (t) => {
  const { foundry, repo } = setup(t);
  write(repo, { ".git/hooks/pre-commit": "#!/bin/sh\nexit 1\n" });
  assert.equal(upgrade(repo, foundry, "2").status, 1);
  assert.equal(git(repo, "status", "--porcelain", "--untracked-files=all"), "");
  assert.equal(read(repo, "scripts/a.sh"), "a v1\n");
});

test("a relative foundry path is read from the caller's directory", (t) => {
  const { foundry, repo } = setup(t);
  const r = spawnSync("node", [SCRIPT, join("..", "..", "foundry"), "2"], { cwd: join(repo, "scripts"), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("upgrade refuses main and a dirty tree", (t) => {
  const { foundry, repo } = setup(t);
  write(repo, { "project/check.sh": "dirty\n" });
  assert.match(upgrade(repo, foundry, "2").stderr, /Commit or stash/);
  git(repo, "checkout", "-q", "--", ".");
  git(repo, "checkout", "-q", "main");
  assert.match(upgrade(repo, foundry, "2").stderr, /on a branch/);
});
