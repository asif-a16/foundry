#!/usr/bin/env node
// Brings this repo's core (foundry.json `core` files, AGENTS.md above the project marker) to the
// foundry release tagged v<version>, as one commit on the current branch. Run it in a worktree.
//   node scripts/upgrade.mjs <foundry repo URL or path> <version>
import { spawnSync } from "node:child_process";

const MARKER = "\n<!-- project:";
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

const [source, target] = process.argv.slice(2);
if (!source || !/^\d+$/.test(target ?? "")) fail("usage: node scripts/upgrade.mjs <foundry repo URL or path> <version>");

const run = (args, input) => spawnSync("git", args, { cwd: top, encoding: "utf8", input });
function git(args, input) {
  const r = run(args, input);
  if (r.status !== 0) fail(r.stderr.trim() || `git ${args[0]} failed`);
  return r.stdout;
}
const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).stdout.trim();
if (!top) fail("Run it inside the repo.");

if (git(["status", "--porcelain", "--untracked-files=no"])) fail("Commit or stash your changes first.");
if (git(["branch", "--show-current"]).trim() === "main") fail('Run it on a branch: node scripts/worktree.mjs new "upgrade foundry"');

const manifest = (rev) => JSON.parse(git(["show", `${rev}:foundry.json`]));
const current = manifest("HEAD").version;
const [base, next] = [current, target].map((v) => `refs/foundry/v${v}`);
git(["fetch", "-q", "--no-tags", source, ...new Set([current, target].map((v) => `+refs/tags/v${v}:refs/foundry/v${v}`))]);

const blob = (rev, p) => {
  const r = run(["rev-parse", "-q", "--verify", `${rev}:${p}`]);
  return r.status === 0 ? r.stdout.trim() : null;
};
const agents = (rev) => git(["show", `${rev}:AGENTS.md`]);
const corePart = (rev) => agents(rev).split(MARKER)[0];
const version = (rev, p) => (p === "AGENTS.md" ? corePart(rev) : blob(rev, p));

const changed = [];
const edited = [];
for (const p of new Set([...manifest(base).core, ...manifest(next).core])) {
  const local = version("HEAD", p);
  if (local === version(next, p)) continue;
  (local === version(base, p) ? changed : edited).push(p);
}
if (edited.length)
  fail(`Core files edited locally (they differ from foundry v${current}):\n${edited.map((p) => `  ${p}`).join("\n")}\n` +
    `Restore each, or move the change to the project layer, then rerun. Nothing was changed.`);
if (!changed.length) {
  console.log(`Core already matches foundry v${target}.`);
  process.exit(0);
}

for (const p of changed) {
  if (p === "AGENTS.md") {
    const local = agents("HEAD");
    const sha = git(["hash-object", "-w", "--stdin"], corePart(next) + local.slice(local.indexOf(MARKER))).trim();
    git(["update-index", "--cacheinfo", `100644,${sha},AGENTS.md`]);
    git(["checkout", "--", "AGENTS.md"]);
  } else if (blob(next, p)) git(["checkout", next, "--", p]);
  else git(["rm", "-q", "--", p]);
}
git(["commit", "-q", "-m", `chore(core): upgrade foundry core to v${target}`]);
console.log(`Foundry core v${current} -> v${target}. Changed:\n${changed.map((p) => `  ${p}`).join("\n")}`);
