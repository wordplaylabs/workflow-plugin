// Once around the whole run: a temporary folder of its own, so two runs at once
// (two executors' worktrees, or the checkout and one) share no file. The workers
// find it by WORKFLOW_TESTS_TMPDIR and make it their TMPDIR (test/setup.ts); absolute,
// so a child started in a fixture's folder finds it too. At its end the scripts the run
// left asleep, such as a start's timer, are ended before the folder goes.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/**
 * Ends each process of this run, by its WORKFLOW_TESTS_TMPDIR, that runs one of the
 * plugin's scripts (so never vitest's own workers); nothing where there is no /proc.
 * How many it found alive.
 */
export function endLeftovers(dir: string) {
  let found = 0;
  if (!existsSync("/proc")) return found;
  for (const pid of readdirSync("/proc")) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const read = (name: string) => readFileSync(join("/proc", pid, name), "utf8").split("\0");
      if (!read("environ").includes(`WORKFLOW_TESTS_TMPDIR=${dir}`)) continue;
      if (!read("cmdline").join(" ").includes("plugins/workflow/scripts/")) continue;
      process.kill(Number(pid), "SIGTERM");
      found += 1;
    } catch {
      // Gone since, or another user's.
    }
  }
  return found;
}

export default function setup() {
  const dir = mkdtempSync(join(resolve(tmpdir()), "workflow-tests-"));
  process.env.WORKFLOW_TESTS_TMPDIR = dir;
  return async () => {
    // Again until none is alive, five seconds at most: one still ending, or a script it
    // had just started, would find the real `claude` once the stand-in's folder is gone.
    for (let look = 0; look < 50 && endLeftovers(dir); look += 1) await sleep(100);
    rmSync(dir, { recursive: true, force: true });
  };
}
