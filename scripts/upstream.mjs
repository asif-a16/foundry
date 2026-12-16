#!/usr/bin/env node
// A project PR that changes a core file is upstream (a matching foundry PR) or local (ADR 0003, 0005).
//   node scripts/upstream.mjs open <pr> "<title>" "<reason>"   open the foundry PR, mark this PR upstream
//   node scripts/upstream.mjs gate <base> <head>               fail unless PR_BODY marks the core change
//   node scripts/upstream.mjs changed <base> <head>            core files the change touches
// In foundry itself (no `base` in foundry.json) each does nothing.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

function run(cwd, cmd, args, ok = [0]) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  if (r.error) throw r.error;
  if (!ok.includes(r.status)) throw new Error(`${cmd} ${args.join(" ")} failed:\n${r.stderr.trim()}`);
  return r;
}
const git = (cwd, ...args) => run(cwd, "git", args).stdout.trim();
const show = (cwd, rev, p) => {
  const r = run(cwd, "git", ["show", `${rev}:${p}`], [0, 128]);
  return r.status ? null : r.stdout;
};
const manifest = (cwd, rev) => JSON.parse(show(cwd, rev, "foundry.json") ?? "{}");

// The part of a core file that is core: AGENTS.md above its project marker; foundry.json without
// `base` and `foundry`, which only generated repos have.
export function corePart(p, text) {
  if (text === null) return null;
  if (p === "AGENTS.md") return text.split("<!-- project:")[0];
  if (p === "foundry.json") {
    const { base, foundry, ...m } = JSON.parse(text);
    return JSON.stringify(m, null, 2) + "\n";
  }
  return text;
}

export function coreChanges(cwd, from, to) {
  const a = manifest(cwd, from);
  if (!a.base) return [];
  const core = new Set([...a.core, ...(manifest(cwd, to).core ?? [])]);
  return git(cwd, "diff", "--no-renames", "--name-only", from, to).split("\n")
    .filter((p) => core.has(p) && corePart(p, show(cwd, from, p)) !== corePart(p, show(cwd, to, p)));
}

// A clone of foundry at `dir` with one commit carrying the core change from..to, three-way merged
// onto foundry's main so foundry's own later changes stay.
export function prepare(cwd, from, to, foundry, dir, title, reason) {
  if (/^[\w.-]+\/[\w.-]+$/.test(foundry)) run(cwd, "gh", ["repo", "clone", foundry, dir, "--", "-q", "--depth", "1"]);
  else git(cwd, "clone", "-q", foundry, dir);
  const tmp = mkdtempSync(join(tmpdir(), "upstream-"));
  try {
    for (const p of coreChanges(cwd, from, to)) {
      const ours = show(dir, "HEAD", p), oursCore = corePart(p, ours);
      const base = corePart(p, show(cwd, from, p)), theirs = corePart(p, show(cwd, to, p));
      if (theirs === null) {
        if (oursCore !== null && oursCore !== base) throw new Error(`${p}: deleted here, changed in foundry`);
        if (ours !== null) git(dir, "rm", "-q", "--", p);
        continue;
      }
      let merged;
      if (oursCore === null) {
        if (base !== null) throw new Error(`${p}: changed here, deleted in foundry`);
        merged = theirs;
      } else if (base === null) {
        if (oursCore !== theirs) throw new Error(`${p}: added here and in foundry`);
        merged = theirs;
      } else {
        const files = [oursCore, base, theirs].map((t, i) => (writeFileSync(join(tmp, `${i}`), t), join(tmp, `${i}`)));
        const r = run(dir, "git", ["merge-file", "-p", ...files], [0, 1]);
        if (r.status) throw new Error(`${p}: conflicts with foundry's main`);
        merged = r.stdout;
      }
      // Foundry's own part of the file (AGENTS.md below its marker) stays.
      mkdirSync(dirname(join(dir, p)), { recursive: true });
      writeFileSync(join(dir, p), merged + (ours ?? "").slice(oursCore?.length ?? 0));
      git(dir, "add", "--", p);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (!git(dir, "status", "--porcelain")) throw new Error("Foundry already has this change: mark it 'Core: local: already in foundry'.");
  git(dir, "commit", "-q", "-m", title, "-m", reason);
}

function open(pr, title, reason) {
  if (!pr || !title || !reason) throw new Error('usage: upstream.mjs open <pr> "<title>" "<reason>"');
  const { url, headRefName, headRefOid, body } = JSON.parse(run(".", "gh", ["pr", "view", pr, "--json", "url,headRefName,headRefOid,body"]).stdout);
  git(".", "fetch", "-q", "origin", "main", headRefName);
  const from = git(".", "merge-base", "origin/main", headRefOid);
  const { foundry } = manifest(".", from);
  if (!coreChanges(".", from, headRefOid).length) return console.log("no core change: nothing to send upstream");
  const dir = mkdtempSync(join(tmpdir(), "foundry-"));
  try {
    prepare(".", from, headRefOid, foundry, dir, title, reason);
    const branch = `${headRefName.split("/")[0]}/upstream-${headRefOid.slice(0, 7)}`;
    git(dir, "checkout", "-q", "-b", branch);
    git(dir, "push", "-q", "-u", "origin", branch);
    const link = run(dir, "gh", ["pr", "create", "--repo", foundry, "--base", "main", "--head", branch, "--title", title,
      "--body", `Upstream core change from ${url}\n\n- ${reason}`]).stdout.trim();
    const marked = `${body.replace(/^Core:.*\n?/gm, "").trimEnd()}\n\nCore: upstream ${link}\n`;
    run(".", "gh", ["pr", "edit", pr, "--body", marked]);
    console.log(`opened ${link}; PR #${pr} marked upstream`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function gate(base, head) {
  const from = git(".", "merge-base", base, head);
  const files = coreChanges(".", from, head);
  if (!files.length) return;
  const how = `It changes core files (${files.join(", ")}). Add a PR body line 'Core: local: <why only this repo>', or run node scripts/upstream.mjs open <pr> "<title>" "<reason>".`;
  const mark = (process.env.PR_BODY ?? "").match(/^Core: (?:local: *(\S.*)|upstream (\S+))\s*$/m);
  if (!mark) throw new Error(`Not marked upstream or local. ${how}`);
  if (mark[1]) return;
  const { foundry } = manifest(".", from);
  if (!mark[2].startsWith(`https://github.com/${foundry}/pull/`)) throw new Error(`${mark[2]} is not a PR on ${foundry}. ${how}`);
  const pr = JSON.parse(run(".", "gh", ["pr", "view", mark[2], "--json", "state,mergedAt,files"]).stdout);
  // A PR merged before this one branched cannot carry its change.
  const current = pr.state === "OPEN" || (pr.state === "MERGED" && new Date(pr.mergedAt) > new Date(git(".", "show", "-s", "--format=%cI", from)));
  const missing = files.filter((p) => !pr.files.some((f) => f.path === p));
  if (!current) throw new Error(`${mark[2]} is closed or older than this PR: it cannot carry this change. ${how}`);
  if (missing.length) throw new Error(`${mark[2]} is missing ${missing.join(", ")}: it must carry this change. ${how}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, ...args] = process.argv.slice(2);
  try {
    if (cmd === "open") open(...args);
    else if (cmd === "gate") gate(...args);
    else if (cmd === "changed") console.log(coreChanges(".", ...args).join("\n"));
    else throw new Error("usage: upstream.mjs open <pr> <title> <reason> | gate <base> <head> | changed <base> <head>");
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
