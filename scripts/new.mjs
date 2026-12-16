#!/usr/bin/env node
// Creates a project repo from foundry's committed HEAD: core, the default project layer and template/.
//   node scripts/new.mjs <path> "<description>" [--origin <git url>]
// The folder name is the project and GitHub repo name. --origin pushes there instead of creating a
// private GitHub repo (local-only, for tests).
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function run(cmd, args, cwd, { optional = false, inherit = false } = {}) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", stdio: inherit ? "inherit" : "pipe" });
  if (r.error) throw r.error;
  if (r.status !== 0 && !optional) throw new Error(`${cmd} ${args.join(" ")} failed${inherit ? "" : `:\n${r.stderr.trim()}`}`);
  return r;
}
const out = (cmd, args, cwd) => run(cmd, args, cwd).stdout.trim();
// Projects live in one organization so its single self-hosted runner serves all their private repos.
const ORG = "asif0xb-projects", WINDOWS_RUNNER = "projects-windows";

function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf("--origin");
  const origin = i >= 0 ? args.splice(i, 2)[1] : null;
  const [target, description] = args;
  if (!target || !description?.trim() || (i >= 0 && !origin)) throw new Error('Usage: node scripts/new.mjs <path> "<description>" [--origin <git url>]');
  const dir = path.resolve(target);
  const name = path.basename(dir);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) throw new Error(`"${name}" is not a usable repo name: letters, digits, . _ - only, starting with a letter or digit.`);
  if (existsSync(dir)) throw new Error(`${dir} exists; refusing to overwrite it.`);

  const foundry = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const owner = run("git", ["config", "user.name"], foundry, { optional: true }).stdout.trim();
  if (!owner) throw new Error('Owner action: git config --global user.name "<your name>"');
  if (!origin) {
    if (run("gh", ["auth", "status"], foundry, { optional: true }).status !== 0) throw new Error("Owner action: gh auth login");
    if (run("gh", ["repo", "view", `${ORG}/${name}`], foundry, { optional: true }).status === 0) throw new Error(`GitHub repo ${ORG}/${name} exists; refusing to overwrite it.`);
    // base must be a commit that later foundry PRs from this repo can diff against.
    run("git", ["fetch", "-q", "origin", "main"], foundry);
    if (run("git", ["merge-base", "--is-ancestor", "HEAD", "origin/main"], foundry, { optional: true }).status !== 0)
      throw new Error("Foundry's HEAD is not on origin/main; run this from foundry's main checkout.");
  }

  const show = (p) => run("git", ["show", `HEAD:${p}`], foundry).stdout;
  const base = out("git", ["rev-parse", "HEAD"], foundry);
  const manifest = JSON.parse(show("foundry.json"));
  const fill = (s) => s.replace(/\{\{(name|description|owner)\}\}/g, (_, k) => ({ name, description, owner })[k]);
  const files = Object.fromEntries([...manifest.core, ...manifest.project].map((p) => [p, show(p)]));
  for (const t of out("git", ["ls-tree", "-r", "--name-only", "HEAD", "template/"], foundry).split("\n")) {
    const p = t.slice("template/".length);
    // AGENTS.md keeps its core part; template/AGENTS.md is only the project part.
    files[p] = (p === "AGENTS.md" ? files[p].split("<!-- project:")[0] : "") + fill(show(t));
  }
  files["foundry.json"] = JSON.stringify({ ...manifest, base }, null, 2) + "\n";

  // Until the remote exists a failure leaves nothing behind, so a rerun is not refused.
  try {
    for (const [p, body] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
      writeFileSync(path.join(dir, p), body);
    }
    run("git", ["init", "-q", "-b", "main"], dir);
    run("git", ["add", "-A"], dir);
    // writeFileSync drops modes; git hooks run only when executable. The index needs it too where
    // git ignores file modes (Windows).
    for (const [mode, p] of out("git", ["ls-tree", "-r", "--format=%(objectmode) %(path)", "HEAD"], foundry).split("\n").map((l) => l.split(" ")))
      if (mode === "100755" && p in files) {
        chmodSync(path.join(dir, p), 0o755);
        run("git", ["update-index", "--chmod=+x", "--", p], dir);
      }
    run("git", ["commit", "-q", "-m", `chore: create ${name} from foundry ${base.slice(0, 7)}`], dir);
    run("bash", ["scripts/check.sh"], dir, { inherit: true });
    if (origin) run("git", ["remote", "add", "origin", origin], dir);
    else run("gh", ["repo", "create", `${ORG}/${name}`, "--private", "--source", dir, "--remote", "origin", "--description", description], dir);
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  // merge.sh deletes the branches it merges; delete-branch-on-merge covers PRs the owner merges by hand.
  const finish = [
    ...(origin ? [] : [["gh", "repo", "edit", "--delete-branch-on-merge"], ["gh", "variable", "set", "WINDOWS_RUNNER", "--body", WINDOWS_RUNNER]]),
    ["git", "push", "-q", "-u", "origin", "main"],
    ...["init", "sync"].map((cmd) => ["node", "scripts/brain.mjs", cmd]),
  ];
  try {
    for (const [cmd, ...args] of finish) run(cmd === "node" ? process.execPath : cmd, args, dir);
  } catch (e) {
    throw new Error(`${e.message}\nThe repo exists. Finish in ${dir}: ${finish.map((c) => c.join(" ")).join(" && ")}`);
  }

  const url = origin || out("gh", ["repo", "view", "--json", "url", "-q", ".url"], dir);
  console.log(`Created ${name}: ${url}
Owner actions:
- On each machine: clone it, then run bash scripts/setup.sh and fix its FIX lines.
- Codex: trust the repo's hooks once via /hooks.${origin ? "" : `\n- Windows CI runs on ${ORG}'s self-hosted runner (label ${WINDOWS_RUNNER}): keep that machine on, or CI waits. Linux CI uses GitHub's runners.`}
Then start an agent in ${dir} with /work: P0-01 plans the project with you.`);
}

try { main(); } catch (e) { console.error(e.message); process.exitCode = 1; }
