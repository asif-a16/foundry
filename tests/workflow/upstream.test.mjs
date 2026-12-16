// scripts/upstream.mjs in throwaway repos: a core change is found and merged onto foundry's newer main,
// without the project's own parts; a project-only change is not; the gate wants one mark, and an
// upstream one only with a foundry PR carrying this very change.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { coreChanges, fingerprint, gate, prepare } from "../../scripts/upstream.mjs";

Object.assign(process.env, { GIT_CONFIG_COUNT: "3", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "t",
  GIT_CONFIG_KEY_1: "user.email", GIT_CONFIG_VALUE_1: "t@test", GIT_CONFIG_KEY_2: "core.autocrlf", GIT_CONFIG_VALUE_2: "false" });
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const manifest = { core: ["AGENTS.md", "foundry.json", "scripts/a.sh"], project: ["docs/VISION.md"] };
const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i}`).join("\n") + "\n";

function commit(dir, files, msg) {
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", msg);
  return git(dir, "rev-parse", "HEAD");
}

test("a core change is prepared on foundry's main; a project-only change is not; the gate wants a mark", () => {
  const tmp = mkdtempSync(join(tmpdir(), "upstream-"));
  try {
    const foundry = join(tmp, "foundry"), project = join(tmp, "project");
    git(tmp, "init", "-q", "-b", "main", foundry);
    const agents = (core, own) => `${core}<!-- project: below -->\n${own}\n`;
    const base = commit(foundry, { "AGENTS.md": agents("rules\n", "foundry's own"), "foundry.json": JSON.stringify(manifest, null, 2) + "\n",
      "scripts/a.sh": lines(10), "docs/VISION.md": "foundry vision\n" }, "init");
    git(tmp, "init", "-q", "-b", "main", project);
    const created = commit(project, { "AGENTS.md": agents("rules\n", "demo's own"), "foundry.json": JSON.stringify({ ...manifest, base, foundry: "o/foundry" }, null, 2) + "\n",
      "scripts/a.sh": lines(10), "docs/VISION.md": "demo vision\n" }, "create");
    commit(foundry, { "scripts/a.sh": lines(10).replace("line 8", "line 8 foundry") }, "foundry moves on");

    assert.deepEqual(coreChanges(foundry, base, "HEAD"), [], "foundry itself has no base");
    gate(foundry, base, "HEAD", "");

    const own = commit(project, { "AGENTS.md": agents("rules\n", "demo's own, more"), "docs/VISION.md": "demo vision 2\n" }, "project only");
    assert.deepEqual(coreChanges(project, created, own), []);
    gate(project, created, own, "");

    commit(project, { "AGENTS.md": agents("rules\nmore rules\n", "demo's own, more"),
      "scripts/a.sh": lines(10).replace("line 1", "line 1 demo"), "docs/VISION.md": "demo vision 3\n" }, "core");
    git(project, "update-index", "--chmod=+x", "scripts/a.sh");
    git(project, "commit", "-q", "--amend", "--no-edit");
    const head = git(project, "rev-parse", "HEAD");
    assert.deepEqual(coreChanges(project, own, head), ["AGENTS.md", "scripts/a.sh"]);

    const clone = join(tmp, "clone");
    prepare(project, own, head, foundry, clone, "claude/upstream-x", "feat: more rules", "every project needs them");
    assert.equal(git(clone, "log", "-1", "--format=%s%n%b"), "feat: more rules\nevery project needs them");
    assert.equal(git(clone, "branch", "--show-current"), "claude/upstream-x");
    assert.deepEqual(git(clone, "diff", "--name-only", "HEAD~1", "HEAD").split("\n"), ["AGENTS.md", "scripts/a.sh"]);
    assert.equal(readFileSync(join(clone, "AGENTS.md"), "utf8"), agents("rules\nmore rules\n", "foundry's own"));
    assert.equal(readFileSync(join(clone, "scripts/a.sh"), "utf8"), lines(10).replace("line 1", "line 1 demo").replace("line 8", "line 8 foundry"));
    assert.match(git(clone, "ls-tree", "HEAD", "scripts/a.sh"), /^100755 /);

    const modeOnly = head;
    git(project, "update-index", "--chmod=-x", "scripts/a.sh");
    git(project, "commit", "-q", "-m", "mode");
    assert.deepEqual(coreChanges(project, modeOnly, "HEAD"), ["scripts/a.sh"], "a mode change is a core change");

    commit(project, { "scripts/a.sh": lines(10).replace("line 1", "line 1 demo").replace("line 8", "line 8 foundry") }, "copy foundry's fix");
    git(project, "update-index", "--chmod=+x", "scripts/a.sh");
    git(project, "commit", "-q", "--amend", "--no-edit");
    assert.throws(() => prepare(project, head, "HEAD", foundry, join(tmp, "clone2"), "b", "fix: x", "y"), /Foundry already has this change/);

    const fails = (body, view, re) => assert.throws(() => gate(project, own, head, body, view), re);
    const none = () => assert.fail("no foundry PR lookup expected");
    fails("Ticket: P1-01", none, /Not marked upstream or local.*AGENTS\.md, scripts\/a\.sh/);
    fails("Core: oops\nCore: local: fine", none, /exactly one line/);
    gate(project, own, head, "Ticket: P1-01\r\n\r\nCore: local: only this repo deploys\r\n", none);
    fails("Core: upstream https://github.com/someone/else/pull/1", none, /is not a PR on o\/foundry/);

    const link = "Core: upstream https://github.com/o/foundry/pull/7";
    const carried = `Core change from a project: ${fingerprint(project, own, head)}`;
    gate(project, own, head, link, () => ({ state: "OPEN", body: carried }));
    gate(project, own, head, link, () => ({ state: "MERGED", body: carried }));
    fails(link, () => ({ state: "CLOSED", body: carried }), /closed or carries another version/);
    fails(link, () => ({ state: "OPEN", body: "Core change from a project: 0123456789abcdef" }), /another version/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
