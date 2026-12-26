// The queue's timers: older installed copies of the plugin run beside newer
// ones, so each knows and stops a timer the other set. No log variable is set
// here, as test/hooks/helpers.ts does, so timers are really started; each is
// killed by its own test.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startTimer, stopTimer, timerRuns } from "../plugins/workflow/scripts/plan-queue.mjs";

const ID = "9a000000-0000-0000-0000-000000000000";
const TEN_MINUTES = 600_000;

/**
 * Every timer: the words after its time, its session, and the pattern the copies before
 * this change knew it by, written out as it stood there.
 */
const TIMERS: { word: string; rest: string[]; id?: string; older: RegExp }[] = [
  { word: "end", rest: [ID], id: ID, older: new RegExp(`plan-queue\\.mjs end --timer .*${ID}`) },
  { word: "warm", rest: [ID], id: ID, older: new RegExp(`plan-queue\\.mjs warm --timer .*${ID}`) },
  { word: "check", rest: [], older: /plan-queue\.mjs check --timer / },
  { word: "prompts", rest: [], older: /plan-queue\.mjs prompts --timer / },
  { word: "daily", rest: [], older: /plan-queue\.mjs daily --timer / },
  { word: "reports", rest: [], older: /plan-queue\.mjs reports --timer / },
  { word: "send", rest: [], older: /plan-queue\.mjs send --timer / },
  {
    word: "start",
    rest: ["--agent", "planner", "--deferral", "handed", "plans/a.md"],
    older: /plan-queue\.mjs start --timer /,
  },
];

const pids: number[] = [];
afterEach(() => {
  for (const pid of pids.splice(0))
    try {
      process.kill(pid);
    } catch {
      // Stopped by its test.
    }
});

/** The command line of a process, or "" when it has none or is gone. */
const commandLine = (pid: number) => {
  try {
    return execFileSync("ps", ["-ww", "-o", "args=", "-p", String(pid)], {
      encoding: "utf8",
      timeout: 5_000,
    }).trim();
  } catch {
    return "";
  }
};

/**
 * Waits until a started process shows its command line: on a busy machine a
 * look taken at once can find it empty.
 */
const shown = async (pid: number) => {
  const until = Date.now() + 5_000;
  for (;;) {
    const line = commandLine(pid);
    if (line.includes("plan-queue.mjs")) return;
    if (Date.now() > until) throw new Error(`process ${pid} shows no timer, but "${line}"`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

/** An older copy's timer: a file of the queue script's name that only waits. */
const olderTimer = async (word: string, at: number, rest: string[]): Promise<ChildProcess> => {
  const script = join(mkdtempSync(join(tmpdir(), "older-copy-")), "plan-queue.mjs");
  writeFileSync(script, `setTimeout(() => {}, ${TEN_MINUTES});\n`);
  const child = spawn("node", [script, word, "--timer", String(at), ...rest], { stdio: "ignore" });
  pids.push(child.pid!);
  await shown(child.pid!);
  return child;
};
const gone = (child: ChildProcess) =>
  new Promise<string | null>((resolve) => child.once("exit", (_code, signal) => resolve(signal)));

describe("the queue's timers", () => {
  it("When an older copy of the plugin set a timer, then the new copy knows it and stops it", async () => {
    const at = Date.now() + TEN_MINUTES;
    for (const { word, rest, id } of TIMERS) {
      const child = await olderTimer(word, at, rest);
      const pid = child.pid!;
      const ended = gone(child);
      expect(timerRuns(word, { pid, at }, id), word).toBe(true);
      stopTimer(word, pid, id);
      expect(await ended, word).toBe("SIGTERM");
      expect(timerRuns(word, { pid, at }, id), word).toBe(false);
    }
    // Another command's timer, or another session's, is left running: only the last stop ends it.
    for (const { word, rest, wrong, right } of [
      { word: "daily", rest: [], wrong: ["send", ""], right: "" },
      { word: "end", rest: [ID], wrong: ["end", ID.replace("9a", "9b")], right: ID },
    ]) {
      const child = await olderTimer(word, at, rest);
      let ended = false;
      void gone(child).then(() => (ended = true));
      stopTimer(wrong[0], child.pid, wrong[1]);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(ended, word).toBe(false);
      expect(timerRuns(word, { pid: child.pid!, at }, right), word).toBe(true);
    }
  });

  it("When the new copy sets a timer, then an older copy knows it by its command line", async () => {
    const at = Date.now() + TEN_MINUTES;
    for (const { word, rest, older } of TIMERS) {
      const pid = startTimer(word, at, rest);
      expect(pid, word).toBeGreaterThan(0);
      pids.push(pid!);
      await shown(pid!);
      const line = commandLine(pid!);
      expect(
        line.endsWith(`plan-queue.mjs ${[word, "--timer", at, ...rest].join(" ")}`),
        line,
      ).toBe(true);
      expect(line).toMatch(older);
    }
  });

  it("logs and starts nothing where the tests ask", () => {
    const at = 1_800_000_000_000;
    const logged = (variable: string, words: string[]) => {
      const log = join(mkdtempSync(join(tmpdir(), "timers-log-")), "log");
      process.env[variable] = log;
      try {
        for (const { word, rest } of TIMERS.filter((one) => words.includes(one.word)))
          expect(startTimer(word, at, rest), word).toBeNull();
      } finally {
        delete process.env[variable];
      }
      return existsSync(log) ? readFileSync(log, "utf8") : "";
    };
    expect(logged("WORKFLOW_STOP_LOG", ["end", "daily", "reports", "send"])).toBe(
      `end ${ID} at ${at}\ndaily at ${at}\nreports at ${at}\nsend at ${at}\n`,
    );
    // These three start nothing with it either, and log nothing.
    expect(logged("WORKFLOW_STOP_LOG", ["warm", "check", "prompts"])).toBe("");
    expect(logged("WORKFLOW_WARM_LOG", ["warm"])).toBe(`warm ${ID} at ${at}\n`);
    expect(logged("WORKFLOW_CHECK_LOG", ["check"])).toBe(`check at ${at}\n`);
    expect(logged("WORKFLOW_PROMPTS_LOG", ["prompts"])).toBe(`prompts at ${at}\n`);
  });
});
