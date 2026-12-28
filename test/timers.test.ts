// The queue's timers: older installed copies of the plugin run beside newer
// ones, so each knows and stops a timer the other set. No log variable is set
// here, as test/hooks/helpers.ts does, so timers are really started; each is
// killed by its own test.
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  dailyDue,
  startTimer,
  stopTimer,
  timerRuns,
} from "../plugins/workflow/scripts/plan-queue.mjs";

/** The checkout's copy of the plugin, and its queue script. */
const plugin = fileURLToPath(new URL("../plugins/workflow", import.meta.url));
const script = join(plugin, "scripts", "plan-queue.mjs");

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
  { word: "fetch", rest: [], older: /plan-queue\.mjs fetch --timer / },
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

/**
 * An installed copy: a folder whose `scripts/plan-queue.mjs` is `code` (one that
 * only waits by default), and an install record naming it.
 */
const installed = (code = `setTimeout(() => {}, ${TEN_MINUTES});\n`) => {
  const copy = mkdtempSync(join(tmpdir(), "installed-copy-"));
  mkdirSync(join(copy, "scripts"));
  writeFileSync(join(copy, "scripts", "plan-queue.mjs"), code);
  return { copy, record: record(copy) };
};
/** An install record naming `copy` for the plugin, as Claude Code writes one. */
const record = (copy: string) => {
  const path = join(mkdtempSync(join(tmpdir(), "record-")), "installed_plugins.json");
  writeFileSync(
    path,
    JSON.stringify({ version: 2, plugins: { "workflow@workflow": [{ installPath: copy }] } }),
  );
  return path;
};
/** A project of the workflow's, `front` its project file's frontmatter. */
const project = (front = "") => {
  const dir = mkdtempSync(join(tmpdir(), "timers-project-"));
  mkdirSync(join(dir, ".claude"));
  writeFileSync(
    join(dir, ".claude", "workflow.md"),
    `---\nname: Runs\nbranch: test\n${front}---\n`,
  );
  return dir;
};
const state = (dir: string, name: string) => join(dir, ".claude", name);
const readState = (dir: string, name: string) => JSON.parse(readFileSync(state(dir, name), "utf8"));
/** The queue's script of `from` run in `dir` until it exits, `record` its install record. */
const run = (from: string, dir: string, args: string[], installRecord: string) =>
  new Promise<number>((resolve, reject) => {
    const child = spawn("node", [from, ...args], {
      stdio: "ignore",
      env: {
        ...process.env,
        WORKFLOW_ROOT: dir,
        CLAUDE_PROJECT_DIR: dir,
        WORKFLOW_INSTALL_RECORD: installRecord,
      },
    });
    pids.push(child.pid!);
    const timer = setTimeout(() => reject(new Error(`${args.join(" ")} did not end`)), 60_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve(child.pid!);
    });
  });
/** `plans` in `dir`, by the checkout's copy. */
const plans = (dir: string, installRecord: string) =>
  spawnSync("node", [script], {
    encoding: "utf8",
    timeout: 60_000,
    env: {
      ...process.env,
      WORKFLOW_ROOT: dir,
      CLAUDE_PROJECT_DIR: dir,
      WORKFLOW_INSTALL_RECORD: installRecord,
    },
  });
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("a timer runs the installed copy", () => {
  it("(a) When the install record names another copy than the one running, then each of the eight timers is started from the copy the record names", async () => {
    const { copy, record: path } = installed();
    const before = process.env.WORKFLOW_INSTALL_RECORD;
    process.env.WORKFLOW_INSTALL_RECORD = path;
    try {
      const at = Date.now() + TEN_MINUTES;
      for (const { word, rest } of TIMERS) {
        const pid = startTimer(word, at, rest);
        pids.push(pid!);
        await shown(pid!);
        expect(commandLine(pid!), word).toContain(
          `${join(copy, "scripts", "plan-queue.mjs")} ${[word, "--timer", at, ...rest].join(" ")}`,
        );
      }
    } finally {
      process.env.WORKFLOW_INSTALL_RECORD = before;
    }
  });

  it("(b) When a daily timer wakes in a copy the install record does not name, then the daily record's next timer runs the installed copy's script", async () => {
    const older = join(mkdtempSync(join(tmpdir(), "older-plugin-")), "workflow");
    cpSync(plugin, older, { recursive: true });
    const dir = project("daily: /file-reports\n");
    const now = Date.now();
    await run(
      join(older, "scripts", "plan-queue.mjs"),
      dir,
      ["daily", "--timer", String(now)],
      record(plugin),
    );
    // The stand-in claude fails, so the give ends in a retry, armed by the installed copy.
    const { timer } = readState(dir, "assistant.daily.json");
    expect(timer.pid).toBeGreaterThan(0);
    pids.push(timer.pid);
    await shown(timer.pid);
    expect(commandLine(timer.pid)).toContain(`${script} daily --timer ${timer.at}`);
  });

  it("(c) When a timer wakes in a copy the install record does not name, then the installed copy does its work in the same process, and the copy that woke does none", async () => {
    const out = join(mkdtempSync(join(tmpdir(), "worked-")), "worked.json");
    const { record: path } = installed(
      `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(out)}, JSON.stringify({ pid: process.pid, args: process.argv.slice(2) }));\n`,
    );
    const dir = project();
    const at = Date.now();
    writeFileSync(state(dir, "assistant.check.json"), JSON.stringify({ at }));
    const pid = await run(script, dir, ["check", "--timer", String(at)], path);
    expect(JSON.parse(readFileSync(out, "utf8"))).toEqual({
      pid,
      args: ["check", "--timer", String(at)],
    });
    // The checkout's queue check removes this record first: still there, it did nothing.
    expect(readState(dir, "assistant.check.json")).toEqual({ at });
  });

  it("(d) When the installed copy cannot be loaded, then the timer that woke does its own work", async () => {
    const { record: path } = installed(`throw new Error("a broken copy");\n`);
    const dir = project();
    const at = Date.now();
    writeFileSync(state(dir, "assistant.check.json"), JSON.stringify({ at }));
    await run(script, dir, ["check", "--timer", String(at)], path);
    expect(existsSync(state(dir, "assistant.check.json"))).toBe(false);
    // One that loads but refuses the word, as an older copy refuses one it lacks.
    const refusing = installed(`process.exitCode = 2;\n`);
    const later = Date.now();
    writeFileSync(state(dir, "assistant.check.json"), JSON.stringify({ at: later }));
    await run(script, dir, ["check", "--timer", String(later)], refusing.record);
    expect(existsSync(state(dir, "assistant.check.json"))).toBe(false);
  });

  it("(e) When a daily timer sleeps in a copy the install record does not name, then the next plans stops it and starts one from the installed copy, for the same time, and the daily record names the new one", async () => {
    const { copy, record: path } = installed();
    // Given now, at a time of day three hours on, so the time armDaily wants
    // next is hours away whatever the clock says.
    const hour = (new Date().getHours() + 3) % 24;
    const dir = project(`daily:\n  prompt: /file-reports\n  at: "${hour}:00"\n`);
    const given = Date.now();
    const at = dailyDue({ now: Date.now(), given, minutes: hour * 60 }).next;
    const older = await olderTimer("daily", at, []);
    const ended = gone(older);
    writeFileSync(
      state(dir, "assistant.daily.json"),
      JSON.stringify({
        given: { at: given, to: "Runs Assistant", how: "sent" },
        timer: { pid: older.pid, at },
      }),
    );
    plans(dir, path);
    expect(await ended).toBe("SIGTERM");
    const { timer } = readState(dir, "assistant.daily.json");
    pids.push(timer.pid);
    expect(timer.at).toBe(at);
    expect(timer.pid).not.toBe(older.pid);
    await shown(timer.pid);
    expect(commandLine(timer.pid)).toContain(
      `${join(copy, "scripts", "plan-queue.mjs")} daily --timer ${at}`,
    );
  });

  it("(f) A timer due within a minute, a timer of the installed copy, and any timer while no install record names the plugin are left running", async () => {
    const { copy, record: path } = installed();
    const dir = project();
    const soon = Date.now() + 30_000;
    const later = Date.now() + TEN_MINUTES;
    const due = await olderTimer("check", soon, []);
    const own = spawn(
      "node",
      [join(copy, "scripts", "plan-queue.mjs"), "prompts", "--timer", String(later)],
      {
        stdio: "ignore",
      },
    );
    pids.push(own.pid!);
    await shown(own.pid!);
    const left = await olderTimer("send", later, []);
    const records = {
      "assistant.check.json": { pid: due.pid, at: soon },
      "prompts.look.json": { pid: own.pid, at: later },
      "outbox-timer.json": { pid: left.pid, at: later },
    };
    for (const [name, value] of Object.entries(records))
      writeFileSync(state(dir, name), JSON.stringify(value));
    // The send timer is one of another copy, due in ten minutes: only the missing record leaves it.
    plans(dir, join(tmpdir(), "no-record", "installed_plugins.json"));
    expect(readState(dir, "outbox-timer.json")).toEqual(records["outbox-timer.json"]);
    const { "outbox-timer.json": _send, ...named } = records;
    rmSync(state(dir, "outbox-timer.json"));
    plans(dir, path);
    for (const [name, value] of Object.entries(named))
      expect(readState(dir, name), name).toEqual(value);
    for (const pid of [due.pid!, own.pid!, left.pid!]) expect(alive(pid), String(pid)).toBe(true);
  });
});
