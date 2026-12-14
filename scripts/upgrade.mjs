#!/usr/bin/env node
// Brings this repo's core (foundry.json `core` files, AGENTS.md above the project marker) to the
// foundry release tagged v<version>, as one commit on the current branch. Run it in a worktree.
//   node scripts/upgrade.mjs <foundry repo URL or path> <version>
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const MARKER = "\n<!-- project:";
export const corePart = (agents) => agents.split(MARKER)[0];

function upgrade(source, target) {
  const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).stdout?.trim();
  if (!top) throw new Error("Run it inside the repo.");
  const run = (args) => spawnSync("git", args, { cwd: top, encoding: "utf8" });
  const git = (args) => {
    const r = run(args);
    if (r.status !== 0) throw new Error(r.stderr?.trim() || `git ${args[0]} failed`);
    return r.stdout;
  };

  if (git(["status", "--porcelain", "--untracked-files=no"])) throw new Error("Commit or stash your changes first.");
  if (git(["branch", "--show-current"]).trim() === "main") throw new Error('Run it on a branch: node scripts/worktree.mjs new "upgrade foundry"');

  const ref = (v) => `refs/foundry/v${v}`;
  const manifest = (rev) => JSON.parse(git(["show", `${rev}:foundry.json`]));
  const current = manifest("HEAD").version;
  git(["fetch", "-q", "--no-tags", source, ...new Set([current, target].map((v) => `+refs/tags/v${v}:${ref(v)}`))]);
  const base = ref(current);
  const next = ref(target);

  const baseCore = new Set(manifest(base).core);
  const nextCore = new Set(manifest(next).core);
  const paths = [...new Set([...baseCore, ...nextCore])];

  // "<mode> <sha>" per core path, so a mode-only change (a hook's executable bit) counts too.
  const trees = {};
  const entries = (rev) =>
    (trees[rev] ??= new Map(git(["ls-tree", "-z", rev, "--", ...paths]).split("\0").filter(Boolean).map((e) => {
      const [meta, p] = e.split("\t");
      const [mode, , sha] = meta.split(" ");
      return [p, `${mode} ${sha}`];
    })));
  const agents = (rev) => git(["show", `${rev}:AGENTS.md`]);
  const content = (rev, p) => (p === "AGENTS.md" ? corePart(agents(rev)) : entries(rev).get(p) ?? null);

  const changed = [];
  const edited = [];
  for (const p of paths) {
    // A file leaving core but kept in the release has moved to the project layer: it is the repo's now.
    if (!nextCore.has(p) && content(next, p)) continue;
    const local = content("HEAD", p);
    const want = nextCore.has(p) ? content(next, p) : null;
    if (local === want) continue;
    const was = baseCore.has(p) ? content(base, p) : null;
    const untracked = !local && existsSync(path.join(top, p));
    if (local === was && !untracked) changed.push(p);
    else edited.push(p);
  }

  const list = (paths) => paths.map((p) => `  ${p}`).join("\n");
  if (edited.length)
    throw new Error(`Core files edited locally, or local files in the way of new core files:\n${list(edited)}\n` +
      `Restore each to foundry v${current}, or move it to the project layer, then rerun. Nothing was changed.`);
  if (!changed.length) {
    console.log(`Core already matches foundry v${target}.`);
    return;
  }

  const files = changed.filter((p) => p !== "AGENTS.md");
  try {
    if (files.length) git(["restore", `--source=${next}`, "--staged", "--worktree", "--", ...files]);
    if (files.length < changed.length) {
      const local = agents("HEAD");
      writeFileSync(path.join(top, "AGENTS.md"), content(next, "AGENTS.md") + local.slice(local.indexOf(MARKER)));
      git(["add", "AGENTS.md"]);
    }
    git(["commit", "-q", "-m", `chore(core): upgrade foundry core to v${target}`]);
  } catch (e) {
    run(["restore", "--source=HEAD", "--staged", "--worktree", "--", ...changed]);
    throw e;
  }
  console.log(`Foundry core v${current} -> v${target}. Changed:\n${list(changed)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [arg, target] = process.argv.slice(2);
  try {
    if (!arg || !/^\d+$/.test(target ?? "")) throw new Error("usage: node scripts/upgrade.mjs <foundry repo URL or path> <version>");
    upgrade(existsSync(arg) ? path.resolve(arg) : arg, target);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
