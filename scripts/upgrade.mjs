#!/usr/bin/env node
// Brings this repo's core (foundry.json `core` files, AGENTS.md above the project marker) to the
// foundry release tagged v<version>, as one commit on the current branch. Run it in a worktree.
//   node scripts/upgrade.mjs <foundry repo URL or path> <version>
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";

const MARKER = "\n<!-- project:";
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

const [arg, target] = process.argv.slice(2);
if (!arg || !/^\d+$/.test(target ?? "")) fail("usage: node scripts/upgrade.mjs <foundry repo URL or path> <version>");
const source = existsSync(arg) ? path.resolve(arg) : arg;

const run = (args, input) => spawnSync("git", args, { cwd: top, encoding: "utf8", input });
function git(args, input) {
  const r = run(args, input);
  if (r.status !== 0) throw new Error(r.stderr.trim() || `git ${args[0]} failed`);
  return r.stdout;
}
const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).stdout.trim();
if (!top) fail("Run it inside the repo.");

try {
  upgrade();
} catch (e) {
  fail(e.message);
}

function upgrade() {
  if (git(["status", "--porcelain", "--untracked-files=no"])) fail("Commit or stash your changes first.");
  if (git(["branch", "--show-current"]).trim() === "main") fail('Run it on a branch: node scripts/worktree.mjs new "upgrade foundry"');

  const manifest = (rev) => JSON.parse(git(["show", `${rev}:foundry.json`]));
  const current = manifest("HEAD").version;
  const [base, next] = [current, target].map((v) => `refs/foundry/v${v}`);
  git(["fetch", "-q", "--no-tags", source, ...new Set([current, target].map((v) => `+refs/tags/v${v}:refs/foundry/v${v}`))]);

  const entry = (rev, p) => run(["ls-tree", rev, "--", p]).stdout.split(/\s/); // [mode, type, sha, path]
  const agents = (rev) => git(["show", `${rev}:AGENTS.md`]);
  const corePart = (rev) => agents(rev).split(MARKER)[0];
  const content = (rev, p) => (p === "AGENTS.md" ? corePart(rev) : entry(rev, p)[2] || null);

  const [baseCore, nextCore] = [new Set(manifest(base).core), new Set(manifest(next).core)];
  const changed = [];
  const edited = [];
  for (const p of new Set([...baseCore, ...nextCore])) {
    // A file leaving core but kept in the release has moved to the project layer: it is the repo's now.
    if (!nextCore.has(p) && content(next, p)) continue;
    const local = content("HEAD", p);
    const want = nextCore.has(p) ? content(next, p) : null;
    if (local === want) continue;
    const untracked = !local && existsSync(path.join(top, p));
    (!untracked && local === (baseCore.has(p) ? content(base, p) : null) ? changed : edited).push(p);
  }
  if (edited.length)
    fail(`Core files edited locally, or local files in the way of new core files:\n${edited.map((p) => `  ${p}`).join("\n")}\n` +
      `Restore each to foundry v${current}, or move it to the project layer, then rerun. Nothing was changed.`);
  if (!changed.length) return console.log(`Core already matches foundry v${target}.`);

  // Stage the whole upgrade in the index, so a failure leaves the working tree untouched.
  try {
    for (const p of changed) {
      if (p === "AGENTS.md") {
        const local = agents("HEAD");
        const sha = git(["hash-object", "-w", "--stdin"], corePart(next) + local.slice(local.indexOf(MARKER))).trim();
        git(["update-index", "--cacheinfo", `100644,${sha},AGENTS.md`]);
      } else if (nextCore.has(p)) {
        const [mode, , sha] = entry(next, p);
        git(["update-index", "--add", "--cacheinfo", `${mode},${sha},${p}`]);
      } else git(["update-index", "--force-remove", "--", p]);
    }
    git(["commit", "-q", "-m", `chore(core): upgrade foundry core to v${target}`]);
  } catch (e) {
    run(["reset", "-q"]);
    throw e;
  }
  git(["reset", "-q", "--hard"]);
  for (const p of changed) if (!nextCore.has(p)) rmSync(path.join(top, p), { force: true }); // reset keeps untracked files
  console.log(`Foundry core v${current} -> v${target}. Changed:\n${changed.map((p) => `  ${p}`).join("\n")}`);
}
