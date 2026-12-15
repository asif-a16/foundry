// scripts/new.mjs in local-only mode against a bare "origin": no network, no gh.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const env = { ...process.env, GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "t", GIT_CONFIG_KEY_1: "user.email", GIT_CONFIG_VALUE_1: "t@test" };
const create = (dir, origin) => spawnSync(process.execPath, [join(ROOT, "scripts/new.mjs"), dir, "A demo app.", "--origin", origin], { cwd: ROOT, env, encoding: "utf8" });
const git = (cwd, ...args) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();

test("creates a green repo on the default template, pushed with a synced brain; never overwrites", { timeout: 600000 }, () => {
  const tmp = mkdtempSync(join(tmpdir(), "new-"));
  try {
    const origin = join(tmp, "origin.git"), dir = join(tmp, "demo");
    git(tmp, "init", "-q", "--bare", origin);
    const r = create(dir, origin);
    assert.equal(r.status, 0, r.stdout + r.stderr);

    assert.equal(JSON.parse(readFileSync(join(dir, "foundry.json"), "utf8")).base, git(ROOT, "rev-parse", "HEAD"));
    const agents = readFileSync(join(dir, "AGENTS.md"), "utf8");
    assert.match(agents, /## Project\ndemo: A demo app\.\n- Owner and sole git author: t\./);
    assert.equal(agents.split("<!-- project:").length, 2);
    assert.deepEqual(readdirSync(join(dir, "docs/tickets")).sort(), ["P0-01-plan.md", "P0-02-stack.md", "_TEMPLATE.md"]);
    assert.deepEqual(readdirSync(join(dir, "docs/decisions")), ["_TEMPLATE.md"]);
    assert.equal(git(dir, "status", "--porcelain"), "");
    assert.equal(git(origin, "rev-parse", "main"), git(dir, "rev-parse", "HEAD"));
    const tasks = git(origin, "show", "brain:TASKS.md");
    assert.match(tasks, /\| P0-01 \| Plan the project with the owner \|/);
    assert.match(tasks, /\| P0-02 \| Set up the stack \| P0-01 \|/);

    const again = create(dir, origin);
    assert.notEqual(again.status, 0);
    assert.match(again.stderr, /refusing to overwrite/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
