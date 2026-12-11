import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const ROOT = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const MARKER = "\n<!-- project:";

const readManifest = (root) => JSON.parse(readFileSync(join(root, "foundry.json"), "utf8"));
const ancestors = (p) => p.split("/").slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join("/") + "/");

function fixture(files) {
  const dir = mkdtempSync(join(tmpdir(), "core-"));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["add", "-A"], { cwd: dir });
  return dir;
}

// "<core file>: <path>" for each tracked path outside the core and the project files it may read.
function projectPathsNamed(root) {
  const { core, project } = readManifest(root);
  const allowed = new Set([...core, ...project].flatMap((p) => [p, ...ancestors(p)]));
  const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const named = [...new Set(tracked.flatMap((p) => [p, ...ancestors(p)]))].filter((p) => !allowed.has(p));
  const found = [];
  for (const file of core) {
    let text = readFileSync(join(root, file), "utf8");
    if (file === "AGENTS.md") {
      assert.ok(text.includes(MARKER), "AGENTS.md has no project marker");
      text = text.slice(0, text.indexOf(MARKER));
    }
    for (const p of named) {
      const esc = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`(?<![\\w./-])(\\./)?${esc}${p.endsWith("/") ? "" : "(?![\\w/-])"}`).test(text)) found.push(`${file}: ${p}`);
    }
  }
  return found.sort();
}

test("every core and project path in foundry.json exists", () => {
  const { core, project } = readManifest(ROOT);
  assert.deepEqual([...core, ...project].filter((p) => !existsSync(join(ROOT, p))), []);
});

test("core files name no project path", () => {
  assert.deepEqual(projectPathsNamed(ROOT), []);
});

test("a core file edited to name a project path fails; unnamed project files pass", () => {
  const dir = fixture({
    "foundry.json": JSON.stringify({ version: 1, core: ["foundry.json", "AGENTS.md", "scripts/a.sh"], project: ["project/check.sh"] }),
    "AGENTS.md": `core rules, see project/check.sh${MARKER} below -->\nbuild with fx/app.py\n`,
    "scripts/a.sh": "bash project/check.sh\npython fx/app.py\nbash ./fx-tool/build.sh\n",
    "project/check.sh": "",
    "fx/app.py": "",
    "fx-tool/build.sh": "",
    "fx-unnamed/index.ts": "",
  });
  try {
    assert.deepEqual(projectPathsNamed(dir), ["scripts/a.sh: fx-tool/", "scripts/a.sh: fx-tool/build.sh", "scripts/a.sh: fx/", "scripts/a.sh: fx/app.py"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("check.sh fails when the project's check fails", () => {
  const dir = fixture({
    "scripts/a.mjs": "",
    "tests/workflow/a.test.mjs": "",
    "tests/workflow/a.test.sh": "",
    ".githooks/pre-push": "",
    "project/check.sh": "exit 3\n",
  });
  try {
    copyFileSync(join(ROOT, "scripts/check.sh"), join(dir, "scripts/check.sh"));
    const r = spawnSync("bash", ["scripts/check.sh"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 3);
    assert.doesNotMatch(r.stdout, /check passed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
