// Codex runs hooks from the session cwd and Antigravity from .agents/, so each command must work from a
// subdirectory. End to end: the real hook.mjs and brain.mjs against a local bare "origin" (no network, no gh).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Codex and Claude Code group handlers under "hooks"; Antigravity names each hook set and lists
// handlers directly, except for tool events.
const handlers = (groups) => groups.flatMap((g) => g.hooks ?? [g]).map((h) => h.command);
const claude = Object.fromEntries(Object.entries(JSON.parse(readFileSync(".claude/settings.json", "utf8")).hooks)
  .map(([event, groups]) => [event, handlers(groups)]));
const codex = Object.fromEntries(Object.entries(JSON.parse(readFileSync(".codex/hooks.json", "utf8")).hooks)
  .map(([event, groups]) => [event, handlers(groups)]));
const antigravity = Object.fromEntries(Object.entries(JSON.parse(readFileSync(".agents/hooks.json", "utf8")).brain)
  .map(([event, groups]) => [event, handlers(groups)]));
// Args follow the script path (claude) or the launcher's closing quote (codex, antigravity).
const args = (cmd) => cmd.split(/hook\.mjs|"/).pop().trim();
const byEvent = (h, drop = /$^/) => Object.fromEntries(Object.entries(h).map(([e, cmds]) => [e, cmds.map((c) => args(c).replace(drop, ""))]));
const brainCommands = (h) => new Set(Object.values(byEvent(h)).flat().map((a) => a.split(" ")[0]));

test("codex hooks mirror the claude hooks per event", () => {
  assert.deepEqual(byEvent(codex, / --as codex$/), byEvent(claude));
});

test("antigravity hooks run the same brain commands, injected as system messages", () => {
  assert.deepEqual(brainCommands(antigravity), brainCommands(claude));
  assert.deepEqual(byEvent(antigravity), {
    SessionStart: ["show --as antigravity --inject"],
    PreInvocation: ["watch --hook --as antigravity --inject"],
    PostToolUse: ["beat --hook --as antigravity --inject"],
  });
});

for (const [name, hooks, dir, watch] of [
  ["codex", codex, "docs/tickets", "UserPromptSubmit"],
  ["antigravity", antigravity, ".agents", "PreInvocation"],
]) test(`${name} hooks show, notify and beat from a subdirectory`, (t) => {
  const tmp = mkdtempSync(join(tmpdir(), `${name}-hooks-`));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  // No BRAIN_AGENT: the hooks name their harness.
  const env = { ...process.env, GH_TOKEN: "", GIT_TERMINAL_PROMPT: "0" };
  delete env.CLAUDECODE;
  delete env.BRAIN_AGENT;
  const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const brain = (cwd, ...a) => execFileSync(process.execPath, ["scripts/brain.mjs", ...a, "--as", name], { cwd, env, encoding: "utf8" });
  const origin = join(tmp, "origin.git");
  const clone = (n) => {
    const d = join(tmp, n);
    git(tmp, "clone", "--quiet", origin, d);
    git(d, "config", "user.name", n);
    git(d, "config", "user.email", `${n}@test`);
    return d;
  };
  git(tmp, "init", "--quiet", "--bare", "-b", "main", origin);
  const seed = clone("seed");
  mkdirSync(join(seed, "scripts"));
  mkdirSync(join(seed, "docs/tickets"), { recursive: true });
  mkdirSync(join(seed, ".agents"));
  for (const f of ["scripts/hook.mjs", "scripts/brain.mjs", ".agents/hooks.json"]) copyFileSync(f, join(seed, f));
  writeFileSync(join(seed, "docs/tickets/P0-01-first.md"), "# P0-01: First thing\n\n**Depends on:** none · **Phase goal:** x\n");
  git(seed, "add", "-A");
  git(seed, "commit", "--quiet", "-m", "seed");
  git(seed, "push", "--quiet", "origin", "HEAD:main");
  brain(seed, "init");
  brain(seed, "sync");

  const a = clone("a"), other = clone("other");
  git(a, "checkout", "--quiet", "-b", `${name}/P0-01-first`);
  brain(a, "claim", "P0-01");
  const beat = () => {
    git(a, "fetch", "--quiet", "origin", "+refs/heads/brain:refs/remotes/origin/brain");
    return JSON.parse(git(a, "show", "origin/brain:beats.json"))["P0-01"];
  };
  const claimed = beat(); // claim writes a beat too, so the hook must move it
  const run = (event) => hooks[event].map((cmd) =>
    execSync(cmd, { cwd: join(a, dir), env, encoding: "utf8", input: JSON.stringify({ [name === "codex" ? "session_id" : "conversationId"]: "s" }) }));
  const text = (outs) => outs.map((o) => name === "codex" ? o : JSON.parse(o).injectSteps?.[0].systemMessage.systemMessage ?? "").join("");

  assert.match(text(run("SessionStart")), /P0-01\s+doing/);
  assert.equal(text(run(watch)), name === "codex" ? "" : "[brain] your session: run wait with --session s"); // first watch only records a baseline
  brain(other, "log", "note for @P0-01");
  const state = join(a, ".git/brain-state.json");
  const s = JSON.parse(readFileSync(state, "utf8"));
  s.s.last = 0; // skip watch's 60 s throttle
  writeFileSync(state, JSON.stringify(s));
  if (name === "codex") {
    const prompt = JSON.parse(run(watch)[0]).hookSpecificOutput;
    assert.equal(prompt.hookEventName, "UserPromptSubmit");
    assert.match(prompt.additionalContext, /note for @P0-01/);
    brain(other, "log", "second note for @P0-01");
    const latest = JSON.parse(readFileSync(state, "utf8"));
    latest.s.last = 0;
    writeFileSync(state, JSON.stringify(latest));
    const post = JSON.parse(run("PostToolUse")[0]).hookSpecificOutput;
    assert.equal(post.hookEventName, "PostToolUse");
    assert.match(post.additionalContext, /second note for @P0-01/);
  } else {
    assert.match(text(run(watch)), /note for @P0-01/);
    assert.deepEqual(run("PostToolUse").map((o) => JSON.parse(o)), [{}]);
  }
  assert.notEqual(beat().at, claimed.at);
  assert.equal(beat().agent, name);
});
