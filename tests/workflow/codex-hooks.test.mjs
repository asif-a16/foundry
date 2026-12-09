// Codex runs hooks from the session cwd, so each command must work from any subdirectory.
// End to end: the real hook.mjs and brain.mjs against a local bare "origin" (no network, no gh).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const hooks = (file) => Object.fromEntries(Object.entries(JSON.parse(readFileSync(file, "utf8")).hooks)
  .map(([event, groups]) => [event, groups.flatMap((g) => g.hooks.map((h) => h.command))]));
// Args follow the script path (claude) or the launcher's closing quote (codex).
const args = (cmd) => cmd.split(/hook\.mjs|"/).pop().trim();
const codex = hooks(".codex/hooks.json");

test("codex hooks mirror the claude hooks per event", () => {
  const byEvent = (h) => Object.fromEntries(Object.entries(h).map(([e, cmds]) => [e, cmds.map(args)]));
  assert.deepEqual(byEvent(codex), byEvent(hooks(".claude/settings.json")));
});

test("codex hooks show, notify and beat from a subdirectory", (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "codex-hooks-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const env = { ...process.env, BRAIN_AGENT: "codex", GH_TOKEN: "", GIT_TERMINAL_PROMPT: "0" };
  delete env.CLAUDECODE;
  const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const brain = (cwd, ...a) => execFileSync(process.execPath, ["scripts/brain.mjs", ...a], { cwd, env, encoding: "utf8" });
  const origin = join(tmp, "origin.git");
  const clone = (name) => {
    const dir = join(tmp, name);
    git(tmp, "clone", "--quiet", origin, dir);
    git(dir, "config", "user.name", name);
    git(dir, "config", "user.email", `${name}@test`);
    return dir;
  };
  git(tmp, "init", "--quiet", "--bare", "-b", "main", origin);
  const seed = clone("seed");
  mkdirSync(join(seed, "scripts"));
  mkdirSync(join(seed, "docs/tickets"), { recursive: true });
  for (const f of ["scripts/hook.mjs", "scripts/brain.mjs"]) copyFileSync(f, join(seed, f));
  writeFileSync(join(seed, "docs/tickets/P0-01-first.md"), "# P0-01: First thing\n\n**Depends on:** none · **Phase goal:** x\n");
  git(seed, "add", "-A");
  git(seed, "commit", "--quiet", "-m", "seed");
  git(seed, "push", "--quiet", "origin", "HEAD:main");
  brain(seed, "init");
  brain(seed, "sync");

  const a = clone("a"), other = clone("other");
  git(a, "checkout", "--quiet", "-b", "codex/P0-01-first");
  brain(a, "claim", "P0-01");
  const beat = () => {
    git(a, "fetch", "--quiet", "origin", "+refs/heads/brain:refs/remotes/origin/brain");
    return JSON.parse(git(a, "show", "origin/brain:beats.json"))["P0-01"];
  };
  const claimed = beat(); // claim writes a beat too, so the hook must move it
  const run = (event, sid) => codex[event].map((cmd) =>
    execSync(cmd, { cwd: join(a, "docs/tickets"), env, encoding: "utf8", input: JSON.stringify({ session_id: sid }) }));

  assert.match(run("SessionStart", "s").join(""), /P0-01\s+doing/);
  assert.equal(run("UserPromptSubmit", "s").join(""), ""); // first watch only records a baseline
  brain(other, "log", "note for @P0-01");
  const state = join(a, ".git/brain-state.json");
  const s = JSON.parse(readFileSync(state, "utf8"));
  s.s.last = 0; // skip watch's 60 s throttle
  writeFileSync(state, JSON.stringify(s));
  const [notice] = run("PostToolUse", "s");
  assert.match(JSON.parse(notice).hookSpecificOutput.additionalContext, /note for @P0-01/);
  assert.notEqual(beat().at, claimed.at);
  assert.equal(beat().agent, "codex");
});
