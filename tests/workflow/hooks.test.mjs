// Codex runs hooks from the session cwd and Antigravity from .agents/, so each command must work from a
// subdirectory. End to end: the real hook commands and brain.mjs against a local bare "origin" (no network, no gh).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// event -> commands. Codex and Claude Code group handlers under "hooks"; Antigravity also lists them directly.
const load = (file, key) => Object.fromEntries(Object.entries(JSON.parse(readFileSync(file, "utf8"))[key])
  .map(([event, groups]) => [event, groups.flatMap((g) => g.hooks ?? [g]).map((h) => h.command)]));
const claude = load(".claude/settings.json", "hooks"), codex = load(".codex/hooks.json", "hooks"), antigravity = load(".agents/hooks.json", "brain");
// Args follow the script path (claude, antigravity) or the launcher's closing quote (codex).
const args = (hooks) => Object.fromEntries(Object.entries(hooks).map(([e, cmds]) => [e, cmds.map((c) => c.split(/brain\.mjs|"/).pop().trim())]));

test("every harness runs the same brain commands", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(args(codex)).replaceAll(" --as codex", "")), args(claude));
  assert.deepEqual(args(antigravity), {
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
  const env = { ...process.env, CLAUDECODE: "", BRAIN_AGENT: "" };
  const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const brain = (cwd, ...a) => execFileSync(process.execPath, ["scripts/brain.mjs", ...a, "--as", name], { cwd, env, encoding: "utf8" });
  const clone = (n) => {
    git(tmp, "clone", "--quiet", "origin.git", n);
    git(join(tmp, n), "config", "user.name", n);
    git(join(tmp, n), "config", "user.email", `${n}@test`);
    return join(tmp, n);
  };
  git(tmp, "init", "--quiet", "--bare", "-b", "main", "origin.git");
  const other = clone("other");
  for (const f of ["scripts/brain.mjs", ".agents/hooks.json"]) cpSync(f, join(other, f));
  mkdirSync(join(other, "docs/tickets"), { recursive: true });
  writeFileSync(join(other, "docs/tickets/P0-01-first.md"), "# P0-01: First thing\n");
  git(other, "add", "-A");
  git(other, "commit", "--quiet", "-m", "seed");
  git(other, "push", "--quiet", "origin", "HEAD:main");
  brain(other, "init");
  brain(other, "sync");
  const a = clone("a"), stateFile = join(a, ".git/brain-state.json");
  git(a, "checkout", "--quiet", "-b", `${name}/P0-01-first`);
  brain(a, "claim", "P0-01");
  const beat = () => {
    git(a, "fetch", "--quiet", "origin", "+refs/heads/brain:refs/remotes/origin/brain");
    return JSON.parse(git(a, "show", "origin/brain:beats.json"))["P0-01"].at;
  };
  const claimed = beat();
  const run = (event, i = 0) => execSync(hooks[event][i], { cwd: join(a, dir), env, encoding: "utf8", input: JSON.stringify({ [name === "codex" ? "session_id" : "conversationId"]: "s" }) });
  const text = (out) => !out ? "" : name === "codex" ? JSON.parse(out).hookSpecificOutput : JSON.parse(out).injectSteps?.[0].systemMessage.systemMessage ?? "";
  const notified = (event, line) => {
    brain(other, "log", line);
    const s = JSON.parse(readFileSync(stateFile, "utf8"));
    s.s.last = 0; // skip watch's 60 s throttle
    writeFileSync(stateFile, JSON.stringify(s));
    return text(run(event));
  };

  assert.match(name === "codex" ? run("SessionStart") : text(run("SessionStart")), /P0-01\s+doing/);
  assert.equal(text(run(watch)), name === "codex" ? "" : "[brain] your session: run wait with --session s"); // the first only records a baseline
  for (const event of name === "codex" ? [watch, "PostToolUse"] : [watch]) {
    const out = notified(event, `note for ${event}`);
    if (name === "codex") assert.equal(out.hookEventName, event);
    assert.match(out.additionalContext ?? out, new RegExp(`note for ${event}`));
  }
  assert.equal(text(run("PostToolUse", hooks.PostToolUse.length - 1)), "");
  assert.notEqual(beat(), claimed);
});
