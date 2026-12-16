// scripts/upstream.mjs in throwaway repos: a core change is found and merged onto foundry's newer main,
// without the project's own parts; a project-only change is not; the gate wants the PR marked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { coreChanges, prepare } from "../../scripts/upstream.mjs";

const SCRIPT = join(import.meta.dirname, "../../scripts/upstream.mjs");
Object.assign(process.env, { GIT_CONFIG_COUNT: "3", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "t",
  GIT_CONFIG_KEY_1: "user.email", GIT_CONFIG_VALUE_1: "t@test", GIT_CONFIG_KEY_2: "core.autocrlf", GIT_CONFIG_VALUE_2: "false" });
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const manifest = { core: ["AGENTS.md", "foundry.json", "scripts/a.sh"], project: ["docs/VISION.md"] };
const lines = (n, tag = "") => Array.from({ length: n }, (_, i) => `line ${i}${i === 1 || i === 8 ? tag : ""}`).join("\n") + "\n";

function commit(dir, files, msg) {
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", msg);
  return git(dir, "rev-parse", "HEAD");
}
const gate = (cwd, base, head, body) =>
  spawnSync(process.execPath, [SCRIPT, "gate", base, head], { cwd, encoding: "utf8", env: { ...process.env, PR_BODY: body } });

test("a core change is prepared on foundry's main; a project-only change is not; the gate wants a mark", () => {
  const tmp = mkdtempSync(join(tmpdir(), "upstream-"));
  try {
    const foundry = join(tmp, "foundry"), project = join(tmp, "project");
    git(tmp, "init", "-q", "-b", "main", foundry);
    const agents = (core, own) => `${core}<!-- project: below -->\n${own}\n`;
    const base = commit(foundry, { "AGENTS.md": agents("rules\n", "foundry's own"), "foundry.json": JSON.stringify(manifest, null, 2) + "\n",
      "scripts/a.sh": lines(10), "docs/VISION.md": "foundry vision\n" }, "init");
    const projectManifest = JSON.stringify({ ...manifest, base, foundry }, null, 2) + "\n";
    git(tmp, "init", "-q", "-b", "main", project);
    const created = commit(project, { "AGENTS.md": agents("rules\n", "demo's own"), "foundry.json": projectManifest,
      "scripts/a.sh": lines(10), "docs/VISION.md": "demo vision\n" }, "create");
    commit(foundry, { "scripts/a.sh": lines(10).replace("line 8", "line 8 foundry") }, "foundry moves on");

    assert.deepEqual(coreChanges(foundry, base, "HEAD"), [], "foundry itself has no base");
    assert.equal(gate(foundry, base, "HEAD", "").status, 0);

    const own = commit(project, { "AGENTS.md": agents("rules\n", "demo's own, more"), "docs/VISION.md": "demo vision 2\n" }, "project only");
    assert.deepEqual(coreChanges(project, created, own), []);
    assert.equal(gate(project, created, own, "").status, 0);

    const core = commit(project, { "AGENTS.md": agents("rules\nmore rules\n", "demo's own, more"),
      "scripts/a.sh": lines(10).replace("line 1", "line 1 demo"), "docs/VISION.md": "demo vision 3\n" }, "core");
    assert.deepEqual(coreChanges(project, own, core), ["AGENTS.md", "scripts/a.sh"]);

    const clone = join(tmp, "clone");
    prepare(project, own, core, foundry, clone, "feat: more rules", "every project needs them");
    assert.equal(git(clone, "log", "-1", "--format=%s%n%b"), "feat: more rules\nevery project needs them");
    assert.deepEqual(git(clone, "diff", "--name-only", "HEAD~1", "HEAD").split("\n"), ["AGENTS.md", "scripts/a.sh"]);
    assert.equal(readFileSync(join(clone, "AGENTS.md"), "utf8"), agents("rules\nmore rules\n", "foundry's own"));
    assert.equal(readFileSync(join(clone, "scripts/a.sh"), "utf8"), lines(10).replace("line 1", "line 1 demo").replace("line 8", "line 8 foundry"));

    const copied = commit(project, { "scripts/a.sh": lines(10).replace("line 1", "line 1 demo").replace("line 8", "line 8 foundry") }, "copy foundry's fix");
    assert.throws(() => prepare(project, core, copied, foundry, join(tmp, "clone2"), "fix: x", "y"), /Foundry already has this change/);

    const unmarked = gate(project, own, core, "Ticket: P1-01");
    assert.notEqual(unmarked.status, 0);
    assert.match(unmarked.stderr, /Not marked upstream or local.*AGENTS\.md, scripts\/a\.sh/);
    assert.equal(gate(project, own, core, "Ticket: P1-01\n\nCore: local: only this repo deploys\n").status, 0);
    const elsewhere = gate(project, own, core, "Core: upstream https://github.com/someone/else/pull/1");
    assert.notEqual(elsewhere.status, 0);
    assert.match(elsewhere.stderr, /is not a PR on/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
