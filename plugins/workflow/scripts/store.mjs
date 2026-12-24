// **Where the plugin keeps its files, and how a script reads, writes and
// locks one** (decisions.md#one-lock-one-update): the data directory, a JSON
// file read or written whole, and the guard, a file a script creates beside a
// state file to lock it. Older copies of the plugin run beside this one and
// read the same files, so no name, content or stale rule of a file changes
// here without a plan saying how both versions live with it.
//
// `node:` modules only and no sibling, so a hook that needs one of these loads
// nothing else.
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** A guard older than this is a crashed process's: what is done under one takes milliseconds. */
const GUARD_STALE = 10_000;

/**
 * **The plugin's data directory**, kept across updates: from the script's own
 * path when run from the cache (`<plugins>/cache/<marketplace>/<plugin>/
 * <version>/scripts` gives `<plugins>/data/<plugin>-<marketplace>`); else the
 * default for this plugin. `WORKFLOW_DATA` for the tests. Never
 * `CLAUDE_PLUGIN_DATA`: in a Bash call, and in a session started from one, it
 * names whichever plugin exported it last.
 */
export function data(env = process.env, scriptDir = here) {
  if (env.WORKFLOW_DATA) return env.WORKFLOW_DATA;
  const cached = /^(.*)[\\/]cache[\\/]([^\\/]+)[\\/]([^\\/]+)[\\/][^\\/]+[\\/]scripts$/.exec(
    scriptDir,
  );
  if (cached) return join(cached[1], "data", `${cached[3]}-${cached[2]}`);
  return join(homedir(), ".claude", "plugins", "data", "workflow-workflow");
}

/** A file's JSON, or null. */
export function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/** Writes a file's JSON whole, by a rename, so no reader sees half of it; `mode`, the file's permissions. */
export function writeJson(path, value, { mode } = {}) {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value), mode === undefined ? {} : { mode });
  renameSync(temp, path);
}

/** Whether a process runs; no pid is read as one that does. */
export function pidAlive(pid) {
  if (!pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

/** Blocks for `ms`: the hooks and the command are synchronous, and print their answer on return. */
export function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Whether a guard was left behind, by the rule `stale` (`lock`). */
function abandoned(guard, stale) {
  // The pid first, then the time: a guard made in between is young.
  const pid = stale === "dead" ? Number(readFileSync(guard, "utf8")) : 0;
  return pid ? !pidAlive(pid) : Date.now() - statSync(guard).mtimeMs > GUARD_STALE;
}

/**
 * Removes a guard left behind, one process at a time: false while another does.
 * Two that find the same one would else both remove it, the second the guard
 * the first has made since, and both hold the lock; so it is judged again
 * inside `<guard>.taking`, a file created exclusively and there for a moment,
 * one a crash left being removed at ten seconds. Older copies of the plugin
 * know no such file and may still remove a guard made since.
 */
function removeAbandoned(guard, stale) {
  const taking = `${guard}.taking`;
  try {
    writeFileSync(taking, String(process.pid), { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (abandoned(taking, "age")) rmSync(taking, { force: true });
    return false;
  }
  try {
    if (abandoned(guard, stale)) unlinkSync(guard);
    return true;
  } finally {
    rmSync(taking, { force: true });
  }
}

/**
 * **Takes a guard**, created exclusively with this process's pid in it, and
 * returns a function that releases it, or null when another process still
 * holds it after `wait` milliseconds (`0`: one try, and one more after a stale
 * guard's removal). A guard left behind is removed and taken by one of two
 * rules: `stale: "age"`, when its file is over ten seconds old; `stale:
 * "dead"`, only when the process in it is gone, for work that may take longer
 * or be paused, or, with no pid in it yet, by its age. The release removes the
 * guard only while it is this process's, and may be called twice. A folder it
 * cannot write throws.
 */
export function lock(guard, { wait = 3000, stale = "age" } = {}) {
  const own = String(process.pid);
  mkdirSync(dirname(guard), { recursive: true });
  const deadline = Date.now() + wait;
  for (;;) {
    try {
      writeFileSync(guard, own, { flag: "wx" });
      let held = true;
      return () => {
        // Once: this process may have taken the guard again since.
        if (!held) return;
        held = false;
        try {
          if (readFileSync(guard, "utf8") === own) unlinkSync(guard);
        } catch {
          // Gone already.
        }
      };
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    try {
      if (abandoned(guard, stale) && removeAbandoned(guard, stale)) continue;
    } catch (error) {
      // Released between the create and the look: try again. A guard that
      // cannot be removed waits out the deadline like a live one.
      if (error.code === "ENOENT") continue;
    }
    if (Date.now() >= deadline) return null;
    sleep(25);
  }
}

/**
 * **Changes a JSON file under its guard**: `change` gets what the file holds,
 * or null, and returns what to write: `undefined` writes nothing, `null`
 * removes the file. True when it ran. A guard not taken in time writes nothing
 * and gives false, unless `force` is set, for an entry whose loss costs more
 * than a rare lost update of another. `guard`, where the guard is, when not
 * beside the file; `wait` and `stale` as `lock` takes them.
 */
export function update(
  file,
  change,
  { wait = 3000, stale = "age", force = false, guard = `${file}.guard` } = {},
) {
  const release = lock(guard, { wait, stale });
  if (!release && !force) return false;
  try {
    const next = change(readJson(file));
    if (next === null) rmSync(file, { force: true });
    else if (next !== undefined) writeJson(file, next);
    return true;
  } finally {
    release?.();
  }
}
