import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installedCopy, lock, update } from "../plugins/workflow/scripts/store.mjs";

/**
 * **One lock and one guarded update** (`store.mjs`,
 * decisions.md#one-lock-one-update): the guard's two stale rules, which older
 * copies of the plugin running beside this one keep too, and the daily
 * prompt's record changed under them.
 */
const queue = new URL("../plugins/workflow/scripts/plan-queue.mjs", import.meta.url).href;
const store = new URL("../plugins/workflow/scripts/store.mjs", import.meta.url).href;

let dir: string;
let guard: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "store-"));
  guard = join(dir, "state.json.guard");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const text = (path: string) => readFileSync(path, "utf8");
/** Sets a file's time `seconds` back. */
const aged = (path: string, seconds: number) => {
  const at = Date.now() / 1000 - seconds;
  utimesSync(path, at, at);
};
/** The pid of a process that has ended. */
const deadPid = () => spawnSync(process.execPath, ["-e", ""]).pid;

/** `code`, a module's text, run in a process of its own, in the project `dir`. */
function child(code: string) {
  const { WORKFLOW_STOP_LOG: _, CLAUDE_PROJECT_DIR: __, ...env } = process.env;
  const run = spawn(process.execPath, ["--input-type=module", "-e", code], {
    cwd: dir,
    env: { ...env, WORKFLOW_ROOT: dir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  run.stdout.on("data", (chunk) => (out += chunk));
  run.stderr.on("data", (chunk) => (out += chunk));
  return new Promise<{ code: number | null; out: string }>((done) =>
    run.on("close", (code) => done({ code, out })),
  );
}

/** `code` with `patchDaily` at hand. */
const patching = (code: string) =>
  child(`const { patchDaily } = await import(${JSON.stringify(queue)});\n${code}`);

describe("lock", () => {
  it("takes a free guard, writes its pid in it, and removes it at the release", () => {
    guard = join(dir, "new", "state.json.guard");
    const release = lock(guard);
    expect(text(guard)).toBe(String(process.pid));
    release?.();
    expect(existsSync(guard)).toBe(false);
    // A second call leaves the guard this process has taken again since.
    const again = lock(guard);
    release?.();
    expect(existsSync(guard)).toBe(true);
    again?.();
    expect(existsSync(guard)).toBe(false);
  });

  it("When a copy of the older version holds a guard, then the helper waits and gives up at its wait", () => {
    // The parent runs for as long as this test does.
    writeFileSync(guard, String(process.ppid), { flag: "wx" });
    const before = statSync(guard).mtimeMs;
    for (const stale of ["age", "dead"] as const) {
      const from = Date.now();
      expect(lock(guard, { wait: 100, stale })).toBeNull();
      expect(Date.now() - from).toBeGreaterThanOrEqual(100);
      expect(text(guard)).toBe(String(process.ppid));
      expect(statSync(guard).mtimeMs).toBe(before);
    }
  });

  it("takes over a guard by the older rule", () => {
    writeFileSync(guard, String(process.ppid));
    aged(guard, 11);
    expect(lock(guard, { wait: 0, stale: "dead" })).toBeNull();
    const byAge = lock(guard, { wait: 0 });
    expect(text(guard)).toBe(String(process.pid));
    byAge?.();

    writeFileSync(guard, String(deadPid()));
    const byDeath = lock(guard, { wait: 0, stale: "dead" });
    expect(text(guard)).toBe(String(process.pid));
    byDeath?.();

    // Created and not yet written: its maker's while it is young.
    writeFileSync(guard, "");
    expect(lock(guard, { wait: 0, stale: "dead" })).toBeNull();
    aged(guard, 11);
    expect(lock(guard, { wait: 0, stale: "dead" })).not.toBeNull();
  });

  it("When several processes find the same guard left by a dead one, then one at a time takes it", async () => {
    // Each round ends as a crash does, a dead process's pid left in the guard,
    // so every take is of an abandoned one.
    const code = `
      const { lock } = await import(${JSON.stringify(store)});
      const { rmSync, writeFileSync } = await import("node:fs");
      const guard = ${JSON.stringify(guard)};
      const inside = guard + ".inside";
      for (let n = 0; n < 40; n++) {
        if (!lock(guard, { wait: 20_000, stale: "dead" })) throw new Error("not taken");
        writeFileSync(inside, "", { flag: "wx" });
        await new Promise((next) => setTimeout(next, 1));
        rmSync(inside);
        writeFileSync(guard, "2147483646");
      }`;
    writeFileSync(guard, "2147483646");
    const ran = await Promise.all(Array.from({ length: 6 }, () => child(code)));
    expect(ran).toEqual(ran.map(() => ({ code: 0, out: "" })));
    expect(readdirSync(dir)).toEqual(["state.json.guard"]);
  });

  it("a release leaves a guard another process took since", () => {
    const release = lock(guard);
    writeFileSync(guard, String(process.ppid));
    release?.();
    expect(text(guard)).toBe(String(process.ppid));
  });
});

describe("update", () => {
  it("removes the file on null, writes nothing on undefined, and writes without the lock only when forced", () => {
    const file = join(dir, "state.json");
    expect(update(file, (one) => (one === null ? { n: 1 } : one))).toBe(true);
    expect(text(file)).toBe('{"n":1}');
    expect(update(file, () => undefined)).toBe(true);
    expect(text(file)).toBe('{"n":1}');

    writeFileSync(guard, String(process.ppid));
    let ran = false;
    const change = () => {
      ran = true;
      return { n: 2 };
    };
    expect(update(file, change, { wait: 0 })).toBe(false);
    expect(ran).toBe(false);
    expect(text(file)).toBe('{"n":1}');
    expect(update(file, change, { wait: 0, force: true })).toBe(true);
    expect(text(file)).toBe('{"n":2}');
    // The guard it passed by is still the other process's.
    expect(text(guard)).toBe(String(process.ppid));
    rmSync(guard);

    expect(update(file, () => null)).toBe(true);
    expect(existsSync(file)).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe("the daily prompt's state file", () => {
  let file: string;
  beforeEach(() => {
    mkdirSync(join(dir, ".claude"));
    file = join(dir, ".claude", "assistant.daily.json");
  });

  it("When two processes change the daily prompt's state file at once, then neither change is lost", async () => {
    // Each waits for the other's file, so their writes overlap.
    const run = (mine: string, other: string) =>
      patching(`
        const { existsSync, writeFileSync } = await import("node:fs");
        writeFileSync("${mine}.ready", "");
        while (!existsSync("${other}.ready")) await new Promise((next) => setTimeout(next, 1));
        for (let n = 0; n < 40; n++)
          if (!patchDaily((one) => ({ ...one, ["${mine}" + n]: n }))) process.exit(1);`);
    expect(await Promise.all([run("a", "b"), run("b", "a")])).toEqual([
      { code: 0, out: "" },
      { code: 0, out: "" },
    ]);
    expect(Object.keys(JSON.parse(text(file)))).toHaveLength(80);
  });

  it("When the daily prompt's state file is locked by another process, then a change to it writes nothing", async () => {
    writeFileSync(file, '{"given":1}');
    writeFileSync(`${file}.guard`, String(process.pid));
    const ran = await patching(
      `console.log(patchDaily((one) => ({ ...one, lost: true }), { wait: 100 }));`,
    );
    expect(ran).toEqual({ code: 0, out: "false\n" });
    expect(text(file)).toBe('{"given":1}');
    expect(text(`${file}.guard`)).toBe(String(process.pid));
  });
});

describe("the installed copy", () => {
  /** An install record at `path`, written as Claude Code writes one. */
  const record = (path: string, plugins: unknown) => {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, JSON.stringify({ version: 2, plugins }));
    return path;
  };
  const elsewhere = "/opt/checkout/plugins/workflow/scripts";

  it("When a copy runs from the cache, then the record beside the cache names it by plugin and marketplace", () => {
    const plugins = join(dir, "plugins");
    record(join(plugins, "installed_plugins.json"), {
      "workflow@workflow": [{ installPath: "/not/this/one" }],
      "workflow@market": [{ installPath: "/the/installed/copy" }],
    });
    const scripts = join(plugins, "cache", "market", "workflow", "1.2.3", "scripts");
    expect(installedCopy({}, scripts)).toBe("/the/installed/copy");
  });

  it("When the variable names a record, then a copy outside the cache reads it by workflow@workflow", () => {
    const path = join(dir, "record.json");
    writeFileSync(path, JSON.stringify({ "workflow@workflow": { installPath: "/copy" } }));
    expect(installedCopy({ WORKFLOW_INSTALL_RECORD: path }, elsewhere)).toBe("/copy");
  });

  it("When the entry is a list, then its first is the installed copy", () => {
    const path = record(join(dir, "record.json"), {
      "workflow@workflow": [{ installPath: "/first" }, { installPath: "/second" }],
    });
    expect(installedCopy({ WORKFLOW_INSTALL_RECORD: path }, elsewhere)).toBe("/first");
  });

  it("When the record is missing or not JSON, then there is no installed copy", () => {
    const path = join(dir, "record.json");
    expect(installedCopy({ WORKFLOW_INSTALL_RECORD: path }, elsewhere)).toBeNull();
    writeFileSync(path, "{ not json");
    expect(installedCopy({ WORKFLOW_INSTALL_RECORD: path }, elsewhere)).toBeNull();
  });

  it("When no entry names the plugin, or its entry has no path, then there is no installed copy", () => {
    const path = record(join(dir, "record.json"), { "other@workflow": [{ installPath: "/x" }] });
    expect(installedCopy({ WORKFLOW_INSTALL_RECORD: path }, elsewhere)).toBeNull();
    record(path, { "workflow@workflow": [{ scope: "user" }] });
    expect(installedCopy({ WORKFLOW_INSTALL_RECORD: path }, elsewhere)).toBeNull();
  });
});
