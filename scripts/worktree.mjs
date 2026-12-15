#!/usr/bin/env node
// Feature worktrees in .trees/<feature>; root stays on main. `new` pulls main and prunes stale
// worktrees and their hanging processes first. Never deletes uncommitted or ignored files.
//   node scripts/worktree.mjs new <feature name> [--ticket <id>] [--base <ref>] [--offline]
//   node scripts/worktree.mjs list | prune | rm <feature>
//   node scripts/worktree.mjs harness              codex or antigravity: the nearest one above this process
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ID = /^P\d+[a-z]?-\d+$/i;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

function git(cwd, args, optional = false) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (r.error) throw r.error;
  if (r.status !== 0 && !optional) throw new Error(r.stderr.trim() || `git ${args[0]} failed`);
  return r;
}
const ok = (cwd, args) => git(cwd, args, true).status === 0;
const out = (cwd, args) => git(cwd, args).stdout.trim();

export function repoRoot(cwd = process.cwd()) {
  const common = out(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (path.basename(common) !== ".git") throw new Error("Needs a non-bare primary checkout.");
  return realpathSync.native(path.dirname(common));
}

export function slugify(name) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "");
  if (!/^[a-z0-9][a-z0-9-]+$/.test(slug) || RESERVED.test(slug))
    throw new Error(`"${name}" does not make a usable folder name. Use 2+ letters or digits.`);
  return slug;
}

// brain.mjs decides who the agent is, so branch prefixes and the board always agree.
function agent(cwd) {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL("brain.mjs", import.meta.url)), "whoami"], { cwd, encoding: "utf8" });
  const who = (r.stdout || "").trim();
  if (!who) throw new Error(`brain.mjs whoami failed: ${(r.stderr || "").trim()}`);
  return who;
}
// Fold case only on case-insensitive filesystems.
const fold = process.platform === "win32" || process.platform === "darwin" ? (p) => p.toLowerCase() : (p) => p;
const same = (a, b) => fold(path.resolve(a)) === fold(path.resolve(b));
const isLink = (p) => existsSync(p) && lstatSync(p).isSymbolicLink(); // junctions count on Windows

// A redirected .trees would let cleanup delete outside the repo.
function treesDir(root) {
  const dir = path.join(root, ".trees");
  if (isLink(dir)) throw new Error(`${dir} must be a real directory, not a symlink or junction.`);
  return dir;
}

export function listWorktrees(root) {
  return git(root, ["worktree", "list", "--porcelain", "-z"]).stdout.split("\0\0").filter(Boolean).map((rec) => {
    const f = rec.split("\0");
    const get = (k) => f.find((x) => x.startsWith(`${k} `))?.slice(k.length + 1);
    return { path: path.resolve(get("worktree")), head: get("HEAD"), branch: get("branch"), locked: f.some((x) => x.startsWith("locked")) };
  });
}
const managed = (root) => listWorktrees(root).filter((w) => same(path.dirname(w.path), treesDir(root)) && !isLink(w.path));

// --- Hanging processes --------------------------------------------------------------------------
// Owned: exe or cwd inside the tree. Windows can't delete an in-use folder, so there only the
// command line remains; such a match is stopped only if it listens on a port (owner's call, PR #16).
// null: the list could not be read, so no worktree's processes can be ruled out.
// name: the image name (exe may be unreadable), for harness().
function processes() {
  if (process.platform === "win32") {
    // Default output is the OEM code page, which maps chars like → and • to bytes 0x00-0x1F.
    const ps = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      // Stop: a denied query otherwise exits 0 with blank output, which reads as "no processes".
      "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; " +
      "@(Get-CimInstance Win32_Process | ForEach-Object { @{ pid = $_.ProcessId; ppid = $_.ParentProcessId; name = \"$($_.Name)\"; exe = \"$($_.ExecutablePath)\"; cmd = \"$($_.CommandLine)\" } }) | ConvertTo-Json -Compress"],
      { encoding: "utf8", maxBuffer: 64 << 20 });
    if (ps.status !== 0 || !ps.stdout.trim()) return null;
    try { return JSON.parse(ps.stdout).map((p) => ({ ...p, cwd: "" })); } catch { return null; }
  }
  const link = (p) => { try { return readlinkSync(p).replace(/ \(deleted\)$/, ""); } catch { return ""; } };
  if (process.platform === "linux") {
    return readdirSync("/proc").filter((d) => /^\d+$/.test(d)).map((pid) => {
      let cmd = "", stat = "";
      try { cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " "); } catch {}
      try { stat = readFileSync(`/proc/${pid}/stat`, "utf8"); } catch {}
      // stat is "pid (name) state ppid ...", and the name may hold spaces or parentheses.
      const name = stat.slice(stat.indexOf("(") + 1, stat.lastIndexOf(")"));
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]) || 0;
      return { pid: Number(pid), ppid, name, exe: link(`/proc/${pid}/exe`), cwd: link(`/proc/${pid}/cwd`), cmd };
    });
  }
  const cwds = new Map();
  let pid = 0;
  for (const line of (spawnSync("lsof", ["-a", "-d", "cwd", "-Fpn"], { encoding: "utf8", maxBuffer: 64 << 20 }).stdout || "").split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith("n")) cwds.set(pid, line.slice(1));
  }
  return (spawnSync("ps", ["-axo", "pid=,ppid=,comm=,args="], { encoding: "utf8", maxBuffer: 64 << 20 }).stdout || "")
    .split("\n").map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)).filter(Boolean)
    .map(([, p, ppid, exe, cmd]) => ({ pid: Number(p), ppid: Number(ppid), name: path.basename(exe), exe, cwd: cwds.get(Number(p)) || "", cmd }));
}

// Codex and Antigravity set no environment marker, so the nearest of them above this process decides.
export function harness(list = processes() || [], start = process.ppid) {
  const procs = new Map(list.map((p) => [p.pid, p]));
  // Bounded: a reused pid can close a cycle.
  for (let pid = start, n = 0; procs.has(pid) && n < 64; pid = procs.get(pid).ppid, n++) {
    const name = procs.get(pid).name.toLowerCase();
    if (name.startsWith("codex")) return "codex";
    if (/^(agy|antigravity)/.test(name)) return "antigravity";
  }
  return "codex";
}

function listeningPorts() {
  const ports = new Map();
  const add = (pid, port) => ports.set(pid, [...(ports.get(pid) || []), port]);
  if (process.platform === "win32") {
    const r = spawnSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf8" });
    for (const m of (r.stdout || "").matchAll(/^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)/gm)) add(Number(m[2]), m[1]);
  } else {
    const r = spawnSync("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"], { encoding: "utf8" });
    let pid = 0;
    for (const line of (r.stdout || "").split("\n")) {
      if (line.startsWith("p")) pid = Number(line.slice(1));
      else if (line.startsWith("n")) add(pid, line.split(":").pop());
    }
  }
  return ports;
}

// slug -> [{pid, ports, owned}], or null if unreadable. Also matches Git Bash paths (/c/...).
export function treeProcesses(root) {
  const list = processes();
  if (!list) return null;
  const norm = (s) => s.replaceAll("\\", "/").toLowerCase();
  const base = norm(`${treesDir(root)}/`);
  const prefixes = [base, base.replace(/^([a-z]):\//, "/$1/")].map((p) => p.replace(/[.*+?^${}()|[\]]/g, "\\$&"));
  const re = new RegExp(`(?:${prefixes.join("|")})([a-z0-9-]+)`, "g");
  const slugs = (s) => new Set([...norm(s || "").matchAll(re)].map((m) => m[1]));
  const ports = listeningPorts();
  const mine = new Set([process.pid, process.ppid]);
  const found = new Map();
  for (const p of list) {
    if (mine.has(p.pid)) continue;
    const owned = new Set([...slugs(p.exe), ...slugs(p.cwd)]);
    // Relative .trees/x is only trustworthy with a known cwd.
    if (p.cwd && same(p.cwd, root)) for (const m of norm(p.cmd || "").matchAll(/(?:^|[\s"'=])\.trees\/([a-z0-9-]+)/g)) owned.add(m[1]);
    for (const slug of new Set([...owned, ...slugs(p.cmd)])) {
      if (!found.has(slug)) found.set(slug, []);
      found.get(slug).push({ pid: p.pid, ports: ports.get(p.pid) || [], owned: owned.has(slug) });
    }
  }
  return found;
}

// Zombies answer kill(0) but have exited.
const zombie = (pid) => { try { return /^\d+ \(.*\) Z /s.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return false; } };
const alive = (pid) => { try { process.kill(pid, 0); return !zombie(pid); } catch (e) { return e.code === "EPERM"; } };
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Stops matched PIDs only, not their trees. done=false: keep the checkout (may still be writing).
function stop(procs = []) {
  const targets = procs.filter((p) => p.owned || p.ports.length);
  for (const { pid } of targets) {
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(pid), "/F"], { stdio: "ignore" });
    else try { process.kill(pid, "SIGTERM"); } catch {}
  }
  for (let i = 0; i < 50 && targets.some((p) => alive(p.pid)); i++) sleep(100);
  const stopped = targets.filter((p) => !alive(p.pid)), failed = targets.filter((p) => alive(p.pid));
  const left = procs.filter((p) => !targets.includes(p));
  const still = listeningPorts();
  const ports = stopped.flatMap((p) => p.ports.filter((port) => ![...still.values()].flat().includes(port)));
  const msg = [
    stopped.length && `stopped pid ${stopped.map((p) => p.pid).join(", ")}${ports.length ? ` (freed port ${ports.join(", ")})` : ""}`,
    failed.length && `could not stop pid ${failed.map((p) => p.pid).join(", ")}`,
    left.length && `left pid ${left.map((p) => p.pid).join(", ")} running (only mentions the path)`,
  ].filter(Boolean).join("; ");
  return { msg, done: failed.length === 0 };
}

// --- Pruning ------------------------------------------------------------------------------------
// Ignored files (.env, data/) must survive; build output needn't.
const DISPOSABLE = new Set(["!! target/", "!! node_modules/"]);
const clean = (dir) => out(dir, ["status", "--porcelain", "--ignored"]).split("\n").filter((l) => l && !DISPOSABLE.has(l)).length === 0;

// Merged: upstream gone (merge.sh deletes it) and main has the tip. "Gone" excludes fresh,
// never-pushed branches, which also sit on main.
function mergedTip(root, w) {
  if (!w.branch) return "";
  const [tip, track] = git(root, ["for-each-ref", "--format=%(objectname) %(upstream:track)", w.branch], true).stdout.trim().split(" ");
  return track === "[gone]" && ok(root, ["merge-base", "--is-ancestor", tip, "refs/remotes/origin/main"]) ? tip : "";
}

// `git worktree prune` for one path: drops the admin entry, never touches the folder.
function unregister(root, worktreePath) {
  if (existsSync(worktreePath)) return false;
  const admin = path.join(out(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]), "worktrees");
  for (const id of existsSync(admin) ? readdirSync(admin) : []) {
    let gitdir = "";
    try { gitdir = readFileSync(path.join(admin, id, "gitdir"), "utf8").trim(); } catch { continue; }
    // Exact: folding case could hit a live sibling. gitdir may be relative (useRelativePaths).
    if (path.dirname(path.resolve(admin, id, gitdir)) === path.resolve(worktreePath)) { rmSync(path.join(admin, id), { recursive: true, force: true }); return true; }
  }
  return false;
}

// No branch keeps a detached HEAD's commits alive.
function archiveDetached(root, w) {
  if (w.branch || !w.head) return "";
  const ref = `refs/worktree-archives/${path.basename(w.path)}-${w.head.slice(0, 8)}`;
  git(root, ["update-ref", ref, w.head]);
  return `; detached HEAD saved as ${ref}`;
}

const fetch = (root) => ok(root, ["fetch", "--quiet", "--prune", "origin"]);

const UNLISTED = "the process list could not be read";

export function prune(root, { fetched = false, list = treeProcesses } = {}) {
  const reports = [];
  if (!fetched) fetch(root); // offline: decide on last-fetched state
  const known = list(root);
  if (!known) reports.push(`warning: ${UNLISTED}; no processes stopped, merged worktrees kept`);
  const procs = known || new Map();
  const say = (slug, msg) => { const s = procs.has(slug) ? stop(procs.get(slug)).msg : ""; procs.delete(slug); reports.push(`${msg}${s ? `; ${s}` : ""}`); };
  for (const w of managed(root)) {
    const slug = path.basename(w.path);
    if (w.locked) continue;
    if (!existsSync(w.path)) {
      const saved = archiveDetached(root, w);
      if (!unregister(root, w.path)) { reports.push(`kept ${slug}: folder missing, but its registration could not be matched`); continue; }
      say(slug, `pruned ${slug}: folder was deleted${saved}`);
      continue;
    }
    const tip = mergedTip(root, w);
    if (!tip) continue;
    if (!clean(w.path)) { reports.push(`kept ${slug}: merged, but has uncommitted or ignored files (e.g. .env, data/)`); continue; }
    if (!known) { reports.push(`kept ${slug}: merged, but ${UNLISTED}`); continue; }
    const { msg: s, done } = procs.has(slug) ? stop(procs.get(slug)) : { msg: "", done: true };
    procs.delete(slug);
    if (!done) { reports.push(`kept ${slug}: its processes did not stop; ${s}`); continue; }
    // Shutdown may have written files.
    if (!clean(w.path)) { reports.push(`kept ${slug}: files appeared while stopping its processes${s ? `; ${s}` : ""}`); continue; }
    const rm = git(root, ["worktree", "remove", w.path], true);
    if (rm.status !== 0) { reports.push(`kept ${slug}: ${rm.stderr.trim()}${s ? `; ${s}` : ""}`); continue; }
    // Compare-and-delete: keeps the branch if it moved since the check.
    const del = ok(root, ["update-ref", "-d", w.branch, tip]) ? "" : "; branch kept (it moved)";
    reports.push(`pruned ${slug}: merged into main${del}${s ? `; ${s}` : ""}`);
  }
  const live = new Set(managed(root).filter((w) => existsSync(w.path)).map((w) => path.basename(w.path).toLowerCase()));
  for (const [slug, list] of procs) if (!live.has(slug)) reports.push(`hanging ${slug}: ${stop(list).msg}`);
  return reports;
}

// --- Commands -----------------------------------------------------------------------------------
// Fast-forward only: never merge into or overwrite the root.
function updateMain(root) {
  if (out(root, ["branch", "--show-current"]) !== "main")
    return `warning: ${root} is not on main. The root checkout should stay on main.`;
  if (!ok(root, ["diff", "--quiet", "HEAD", "--"])) return "warning: root checkout has local changes; main not updated.";
  return ok(root, ["merge", "--ff-only", "--quiet", "refs/remotes/origin/main"]) ? "" : "warning: root main has commits origin/main lacks; not updated.";
}

export function create(name, { ticket, base = "origin/main", offline = false, cwd = process.cwd() } = {}) {
  const root = repoRoot(cwd);
  if (ticket && !ID.test(ticket)) throw new Error(`Bad ticket id "${ticket}" (expected e.g. P0-07).`);
  const slug = slugify(name);
  const dir = treesDir(root);
  if (!fetch(root) && !offline) throw new Error("Could not fetch origin. Fix the network, or pass --offline to use the last fetch.");
  for (const r of prune(root, { fetched: true })) console.error(r);
  const main = updateMain(root);
  if (main) console.error(main);
  mkdirSync(dir, { recursive: true });
  const target = path.join(dir, slug);
  if (isLink(target)) throw new Error(`${target} must not be a symlink or junction.`);
  const branch = `${agent(cwd)}/${ticket ? `${ticket.toLowerCase()}-` : ""}${slug}`;
  const existing = listWorktrees(root).find((w) => same(w.path, target));
  if (existing) {
    if (existing.branch !== `refs/heads/${branch}`) throw new Error(`${target} already holds ${existing.branch || "a detached HEAD"}.`);
    return target;
  }
  if (existsSync(target)) throw new Error(`${target} exists but is not a worktree. Move it away first.`);
  const commit = out(root, ["rev-parse", "--verify", "--end-of-options", `${base}^{commit}`]);
  // --no-track: an origin/main upstream would hide whether the branch was pushed.
  git(root, ok(root, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`])
    ? ["worktree", "add", target, branch]
    : ["worktree", "add", "--no-track", "-b", branch, target, commit]);
  return target;
}

export function remove(name, cwd = process.cwd()) {
  const root = repoRoot(cwd);
  const target = path.join(treesDir(root), slugify(name));
  const w = managed(root).find((x) => same(x.path, target));
  if (!w) throw new Error(`${target} is not a worktree.`);
  const rel = path.relative(target, process.cwd());
  if (!rel.startsWith("..") && !path.isAbsolute(rel)) throw new Error("Leave the worktree before removing it.");
  if (!clean(target)) throw new Error(`${path.basename(target)} has uncommitted or ignored files (e.g. .env, data/). Commit or move them first.`);
  const all = treeProcesses(root);
  if (!all) throw new Error(`${path.basename(target)}: ${UNLISTED}; nothing was removed.`);
  const procs = all.get(path.basename(target));
  if (procs) {
    const { msg, done } = stop(procs);
    console.error(msg);
    if (!done) throw new Error(`${path.basename(target)} still has running processes; nothing was removed.`);
  }
  if (!clean(target)) throw new Error(`${path.basename(target)} gained files while its processes stopped. Check them first.`);
  const saved = archiveDetached(root, w);
  git(root, ["worktree", "remove", target]);
  return `removed ${target}${saved || " (branch kept)"}`;
}

export function cli(argv = process.argv.slice(2)) {
  const flags = {}, pos = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--offline") flags.offline = true;
    else if (argv[i].startsWith("--")) flags[argv[i].slice(2)] = argv[++i];
    else pos.push(argv[i]);
  }
  const [cmd = "list", ...words] = pos;
  const name = words.join(" ");
  if (cmd === "new" && name) console.log(create(name, flags));
  else if (cmd === "rm" && name) console.log(remove(name));
  else if (cmd === "prune" && !name) console.log(prune(repoRoot()).join("\n") || "nothing stale");
  else if (cmd === "harness" && !name) console.log(harness());
  else if (cmd === "list" && !name) {
    const root = repoRoot();
    for (const w of managed(root))
      console.log(`${path.basename(w.path)}\t${w.branch?.replace("refs/heads/", "") ?? "detached"}${existsSync(w.path) ? "" : "\t(folder missing)"}`);
  } else throw new Error("Usage: worktree.mjs new <feature name> [--ticket <id>] [--base <ref>] [--offline] | list | prune | rm <feature>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { cli(); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
