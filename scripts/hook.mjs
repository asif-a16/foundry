// Hook entry for every harness: runs origin/main's brain.mjs so fixes reach every worktree without a rebase.
// Falls back to this branch's copy when origin/main has none.
//   node scripts/hook.mjs <brain.mjs args...> [--inject]
// --inject: Antigravity reads stdout as JSON, so text becomes a system message and silence becomes {}.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const git = (args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1e7 });
let script = join(dirname(fileURLToPath(import.meta.url)), "brain.mjs");
try {
  const src = git(["show", "origin/main:scripts/brain.mjs"]);
  const dir = join(resolve(git(["rev-parse", "--git-common-dir"]).trim()), "brain-hooks");
  const target = join(dir, "brain.mjs");
  if (!existsSync(target) || readFileSync(target, "utf8") !== src) {
    mkdirSync(dir, { recursive: true });
    // Parallel hooks may write at once; rename keeps readers from seeing a half-written file.
    const tmp = `${target}.${process.pid}.tmp`;
    writeFileSync(tmp, src);
    renameSync(tmp, target);
  }
  script = target;
} catch {}
const inject = process.argv.includes("--inject");
const args = process.argv.slice(2).filter((a) => a !== "--inject");
const r = spawnSync(process.execPath, [script, ...args], { stdio: ["inherit", inject ? "pipe" : "inherit", "inherit"], encoding: "utf8" });
if (inject) {
  const text = (r.stdout || "").trim();
  console.log(JSON.stringify(text ? { injectSteps: [{ systemMessage: { systemMessage: text } }] } : {}));
}
process.exit(r.status ?? 1);
