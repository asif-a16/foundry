#!/usr/bin/env node
// A project PR that changes a core file is upstream (a matching foundry PR) or local (ADR 0003, 0005).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export function run(cmd, args, cwd, { optional = false, inherit = false } = {}) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", stdio: inherit ? "inherit" : "pipe" });
  if (r.error) throw r.error;
  if (r.status !== 0 && !optional) throw new Error(`${cmd} ${args.join(" ")} failed${inherit ? "" : `:\n${r.stderr.trim()}`}`);
  return r;
}
const git = (cwd, ...args) => run("git", args, cwd).stdout.trim();
const show = (cwd, rev, p) => {
  const r = run("git", ["show", `${rev}:${p}`], cwd, { optional: true });
  return r.status ? null : r.stdout;
};
const mode = (cwd, rev, p) => git(cwd, "ls-tree", rev, "--", p).split(" ")[0];
const manifest = (cwd, rev) => JSON.parse(show(cwd, rev, "foundry.json") ?? "{}");

// Keys only generated repos have, so never core.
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
  return git(cwd, "diff", "--no-renames", "--name-only", from, to).split("\n").filter((p) => core.has(p)
    && (corePart(p, show(cwd, from, p)) !== corePart(p, show(cwd, to, p)) || mode(cwd, from, p) !== mode(cwd, to, p)));
}

// Names the change without revealing it: the foundry PR is public, the project is not.
export function fingerprint(cwd, from, to) {
  const state = coreChanges(cwd, from, to).map((p) => [p, mode(cwd, to, p), corePart(p, show(cwd, to, p))]);
  return createHash("sha256").update(JSON.stringify(state)).digest("hex").slice(0, 16);
}

// A clone of foundry at `dir` with one commit carrying the core change from..to, three-way merged
// onto foundry's main so foundry's own later changes stay.
export function prepare(cwd, from, to, foundry, dir, branch, title, reason) {
  if (/^[\w.-]+\/[\w.-]+$/.test(foundry)) run("gh", ["repo", "clone", foundry, dir, "--", "-q", "--depth", "1"], cwd);
  else git(cwd, "clone", "-q", foundry, dir);
  git(dir, "checkout", "-q", "-b", branch);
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
        const r = run("git", ["merge-file", "-p", ...files], dir, { optional: true });
        if (r.status) throw new Error(`${p}: conflicts with foundry's main`);
        merged = r.stdout;
      }
      mkdirSync(dirname(join(dir, p)), { recursive: true });
      writeFileSync(join(dir, p), merged + (p === "AGENTS.md" && ours !== null ? ours.slice(oursCore.length) : ""));
      git(dir, "add", "--", p);
      const m = mode(cwd, to, p);
      if (m !== mode(cwd, from, p)) git(dir, "update-index", `--chmod=${m === "100755" ? "+" : "-"}x`, "--", p);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (!git(dir, "status", "--porcelain")) throw new Error("Foundry already has this change: mark it 'Core: local: already in foundry'.");
  git(dir, "commit", "-q", "-m", title, "-m", reason);
}

function open(pr, title, reason) {
  if (!pr || !title || !reason) throw new Error('usage: upstream.mjs open <pr> "<title>" "<reason>"');
  const { headRefName, headRefOid, body } = JSON.parse(run("gh", ["pr", "view", pr, "--json", "headRefName,headRefOid,body"]).stdout);
  git(".", "fetch", "-q", "origin", "main", headRefName);
  const from = git(".", "merge-base", "origin/main", headRefOid);
  const { foundry } = manifest(".", from);
  if (!coreChanges(".", from, headRefOid).length) return console.log("no core change: nothing to send upstream");
  const dir = mkdtempSync(join(tmpdir(), "foundry-"));
  try {
    const branch = `${headRefName.split("/")[0]}/upstream-${headRefOid.slice(0, 7)}`;
    prepare(".", from, headRefOid, foundry, dir, branch, title, reason);
    run("bash", ["scripts/check.sh"], dir, { inherit: true });
    git(dir, "push", "-q", "-u", "origin", branch);
    const link = run("gh", ["pr", "create", "--repo", foundry, "--base", "main", "--head", branch, "--title", title,
      "--body", `Core change from a project: ${fingerprint(".", from, headRefOid)}\n\n- ${reason}`], dir).stdout.trim();
    run("gh", ["pr", "edit", pr, "--body", `${body.replace(/^Core:.*\n?/gm, "").trimEnd()}\n\nCore: upstream ${link}\n`]);
    console.log(`opened ${link}; PR #${pr} marked upstream`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const viewPr = (url) => JSON.parse(run("gh", ["pr", "view", url, "--json", "state,body"]).stdout);

// `view` reads the linked foundry PR; tests pass a stub.
export function gate(cwd, base, head, body, view = viewPr) {
  const from = git(cwd, "merge-base", base, head);
  const files = coreChanges(cwd, from, head);
  if (!files.length) return;
  const how = `It changes core files (${files.join(", ")}). Give the PR body one line 'Core: local: <why only this repo>', or run node scripts/upstream.mjs open <pr> "<title>" "<reason>".`;
  const marks = body.match(/^Core:.*$/gm) ?? [];
  const mark = marks.length === 1 && marks[0].match(/^Core: (?:local: *(\S.*)|upstream (\S+))\s*$/);
  if (!mark) throw new Error(`Not marked upstream or local by exactly one line. ${how}`);
  if (mark[1]) return;
  const { foundry } = manifest(cwd, from);
  if (!mark[2].startsWith(`https://github.com/${foundry}/pull/`)) throw new Error(`${mark[2]} is not a PR on ${foundry}. ${how}`);
  const pr = view(mark[2]);
  if (pr.state === "CLOSED" || !pr.body.includes(fingerprint(cwd, from, head)))
    throw new Error(`${mark[2]} is closed or carries another version of this change: re-run open and close it. ${how}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, ...args] = process.argv.slice(2);
  try {
    if (cmd === "open") open(...args);
    else if (cmd === "gate") gate(".", ...args, process.env.PR_BODY ?? "");
    else if (cmd === "changed") console.log(coreChanges(".", ...args).join("\n"));
    else throw new Error("usage: upstream.mjs open <pr> <title> <reason> | gate <base> <head> (body in PR_BODY) | changed <base> <head>");
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
