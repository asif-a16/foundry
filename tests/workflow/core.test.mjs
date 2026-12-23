import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const MARKER = "\n<!-- project:";

const readManifest = (root) => JSON.parse(readFileSync(join(root, "foundry.json"), "utf8"));
const ancestors = (p) => p.split("/").slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join("/") + "/");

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
