#!/usr/bin/env node
// Feature worktrees in .trees/<feature>; root stays on main. `new` pulls main and prunes merged worktrees
// first. Never deletes unpushed, uncommitted or ignored files.
//   node scripts/worktree.mjs new <feature name> [--ticket <id>] [--offline]
//   node scripts/worktree.mjs list | prune | rm <feature>
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function git(cwd, args, optional = false) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (r.error) throw r.error;
  if (r.status !== 0 && !optional) throw new Error(r.stderr.trim() || `git ${args[0]} failed`);
  return r;
}
const ok = (cwd, args) => git(cwd, args, true).status === 0;
const out = (cwd, args) => git(cwd, args).stdout.trim();

function repoRoot(cwd) {
  const common = out(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (path.basename(common) !== ".git") throw new Error("Needs a non-bare primary checkout.");
  return realpathSync.native(path.dirname(common));
}

export function slugify(name) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "");
  if (slug.length < 2 || /^(con|prn|aux|nul|com\d|lpt\d)$/.test(slug))
    throw new Error(`"${name}" does not make a usable folder name. Use 2+ letters or digits.`);
  return slug;
}

// brain.mjs decides who the agent is, so branch prefixes and the board always agree.
const agent = (cwd) => {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL("brain.mjs", import.meta.url)), "whoami"], { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`brain.mjs whoami failed: ${r.stderr.trim()}`);
  return r.stdout.trim();
};
// Fold case only on case-insensitive filesystems.
const fold = process.platform === "win32" || process.platform === "darwin" ? (p) => p.toLowerCase() : (p) => p;
const same = (a, b) => fold(path.resolve(a)) === fold(path.resolve(b));

// A redirected .trees would let cleanup delete outside the repo.
function treesDir(root) {
  const dir = path.join(root, ".trees");
  if (existsSync(dir) && lstatSync(dir).isSymbolicLink()) throw new Error(`${dir} must be a real directory, not a symlink or junction.`);
  return dir;
}

export function listWorktrees(root) {
  return git(root, ["worktree", "list", "--porcelain", "-z"]).stdout.split("\0\0").filter(Boolean).map((rec) => {
    const get = (k) => rec.split("\0").find((x) => x.startsWith(`${k} `))?.slice(k.length + 1);
    return { path: path.resolve(get("worktree")), branch: get("branch") };
  });
}
const managed = (root) => listWorktrees(root).filter((w) => same(path.dirname(w.path), treesDir(root)));

// Merged: upstream gone (merge.sh deletes it) and main has the tip. "Gone" excludes fresh,
// never-pushed branches, which also sit on main.
function mergedTip(root, w) {
  if (!w.branch) return "";
  const [tip, track] = out(root, ["for-each-ref", "--format=%(objectname) %(upstream:track)", w.branch]).split(" ");
  return track === "[gone]" && ok(root, ["merge-base", "--is-ancestor", tip, "refs/remotes/origin/main"]) ? tip : "";
}

// Ignored files (.env, data/) must survive; build output needn't.
const DISPOSABLE = ["!! target/", "!! node_modules/"];

const dirty = (dir) => out(dir, ["status", "--porcelain", "--ignored"]).split("\n").some((l) => l && !DISPOSABLE.includes(l));

// Why the worktree has to stay, or "" once it is gone.
function removeWorktree(root, w) {
  // No branch keeps a detached HEAD's commits alive.
  if (!w.branch) return "it has a detached HEAD; put it on a branch first";
  const files = "it has uncommitted or ignored files (e.g. .env, data/)";
  if (!existsSync(w.path)) return git(root, ["worktree", "remove", w.path], true).stderr.trim();
  if (dirty(w.path)) return files;
  // Windows can't delete a folder in use, and git would delete half of it before failing; a move fails whole.
  // Staged one level down, where another agent's prune does not look.
  const doomed = path.join(treesDir(root), ".removing", path.basename(w.path));
  mkdirSync(path.dirname(doomed), { recursive: true });
  const moved = git(root, ["worktree", "move", w.path, doomed], true);
  if (moved.status !== 0) return moved.stderr.trim();
  // Checked again now that nobody can reach the old path.
  const refused = dirty(doomed) ? files : git(root, ["worktree", "remove", doomed], true).stderr.trim();
  if (refused) git(root, ["worktree", "move", doomed, w.path]);
  return refused;
}

const fetch = (root) => ok(root, ["fetch", "--quiet", "--prune", "origin"]);

export function prune(root) {
  const reports = [];
  for (const w of managed(root)) {
    const slug = path.basename(w.path), tip = mergedTip(root, w), missing = !existsSync(w.path);
    if (!tip && !missing) continue;
    let kept;
    // Another agent's prune can take the folder away at any step.
    try { kept = removeWorktree(root, w); } catch (e) { kept = e.message; }
    if (kept) { reports.push(`kept ${slug}: ${kept}`); continue; }
    // Compare-and-delete: keeps the branch if it moved since the check.
    if (tip) ok(root, ["update-ref", "-d", w.branch, tip]);
    reports.push(`pruned ${slug}: ${tip ? "merged into main" : "folder was deleted (branch kept)"}`);
  }
  return reports;
}

// Fast-forward only: never merge into or overwrite the root.
function updateMain(root) {
  if (out(root, ["branch", "--show-current"]) !== "main") return `warning: ${root} is not on main. The root checkout should stay on main.`;
  if (!ok(root, ["diff", "--quiet", "HEAD", "--"])) return "warning: root checkout has local changes; main not updated.";
  return ok(root, ["merge", "--ff-only", "--quiet", "refs/remotes/origin/main"]) ? "" : "warning: root main has commits origin/main lacks; not updated.";
}

export function create(name, { ticket, offline = false, cwd = process.cwd() } = {}) {
  const root = repoRoot(cwd);
  if (ticket && !/^P\d+[a-z]?-\d+$/i.test(ticket)) throw new Error(`Bad ticket id "${ticket}" (expected e.g. P0-07).`);
  const slug = slugify(name), target = path.join(treesDir(root), slug);
  if (!fetch(root) && !offline) throw new Error("Could not fetch origin. Fix the network, or pass --offline to use the last fetch.");
  for (const line of [...prune(root), updateMain(root)]) if (line) console.error(line);
  const branch = `${agent(cwd)}/${ticket ? `${ticket.toLowerCase()}-` : ""}${slug}`;
  const existing = listWorktrees(root).find((w) => same(w.path, target));
  if (existing) {
    if (existing.branch !== `refs/heads/${branch}`) throw new Error(`${target} already holds ${existing.branch || "a detached HEAD"}.`);
    return target;
  }
  // --no-track: an origin/main upstream would hide whether the branch was pushed.
  git(root, ok(root, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`])
    ? ["worktree", "add", target, branch]
    : ["worktree", "add", "--no-track", "-b", branch, target, "origin/main"]);
  return target;
}

export function remove(name, cwd = process.cwd()) {
  const root = repoRoot(cwd), slug = slugify(name);
  const w = managed(root).find((x) => path.basename(x.path) === slug);
  if (!w) throw new Error(`${slug} is not a worktree.`);
  const kept = removeWorktree(root, w);
  if (kept) throw new Error(`kept ${slug}: ${kept}`);
  return `removed ${slug} (branch kept)`;
}

function cli([cmd = "list", ...rest]) {
  const flags = {}, words = [];
  while (rest.length) {
    const a = rest.shift();
    if (a === "--offline") flags.offline = true;
    else if (a === "--ticket") flags.ticket = rest.shift();
    else words.push(a);
  }
  const name = words.join(" ");
  if (cmd === "new" && name) return create(name, flags);
  if (cmd === "rm" && name) return remove(name);
  const root = repoRoot(process.cwd());
  if (cmd === "prune") { fetch(root); return prune(root).join("\n") || "nothing stale"; }
  if (cmd === "list") return managed(root).map((w) => `${path.basename(w.path)}\t${w.branch?.replace("refs/heads/", "") ?? "detached"}`).join("\n");
  throw new Error("Usage: worktree.mjs new <feature name> [--ticket <id>] [--offline] | list | prune | rm <feature>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { console.log(cli(process.argv.slice(2))); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
