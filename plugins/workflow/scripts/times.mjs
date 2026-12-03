// `plans times` measures how long the queue's builds take (decisions.md#machine-slot):
// each plan's build from the tool call that writes its Building line to the
// session's first `git push` that was not refused, from the transcripts of this
// checkout and its executors' worktrees, so the time before a change and after it
// is one command. Read-only.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const MONTHS =
  "January February March April May June July August September October November December".split(
    " ",
  );
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** A `yyyy-mm-dd` day's start, by the machine's clock. */
function dayStart(day) {
  return new Date(`${day}T00:00:00`).getTime();
}

/** "1 December", as the lines say a day. */
function dayWords(at) {
  const d = new Date(at);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** The `yyyy-mm-dd` of a time, by the machine's clock. */
function dayOf(at) {
  const d = new Date(at);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** A push's output that says it was refused. */
export const REFUSED = /\[rejected\]|\brejected\b|error: failed to push|^fatal:/m;
/** A shell line that runs `git push`, not one that only names it (`grep 'git push'`). */
export const PUSH =
  /(?:^|[;&|(\n])\s*(?:\w+=\S*\s+)*git(?:\s+-C\s+\S+)?\s+push\b(?![^;&|\n]*(?:--dry-run|\s-n\b))/;

/** What a call writes, not what it replaces: an Edit's new text, a Write's content, a command. */
function written(name, input) {
  if (name === "Edit") return String(input.new_string || "");
  if (name === "MultiEdit")
    return (input.edits || []).map((one) => String(one?.new_string || "")).join("\n");
  if (name === "Write") return String(input.content || "");
  return String(input.command || "");
}

/**
 * Each build in one transcript: `{ plan, start, push, shell, reads }`, `push`
 * 0 when the session that started it never pushed, `shell` the milliseconds
 * while a shell command in the foreground ran before the push (calls at once
 * counted once), `reads` each Read's seconds. A session's later Building line for another plan ends the one before.
 */
function buildsIn(path) {
  const builds = [];
  const open = new Map();
  let build = null;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.includes('"timestamp"')) continue;
    let one;
    try {
      one = JSON.parse(line);
    } catch {
      continue;
    }
    const at = new Date(one.timestamp).getTime();
    // A subagent's turns are its own, not the session's.
    if (!at || one.isSidechain) continue;
    const content = one.message?.content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (part.type === "tool_use") {
        const input = part.input || {};
        // Edit, Write or a shell command: whichever tool wrote the line, in what it wrote.
        const text = written(part.name, input);
        const plan = /plans\/([a-z0-9-]+\.md)/.exec(
          `${input.file_path || ""} ${part.name === "Bash" ? text : ""}`,
        )?.[1];
        const building =
          plan && /## Building, \d/.test(text) && !text.includes("## Built,") ? plan : "";
        open.set(part.id, {
          at,
          name: part.name,
          command: part.name === "Bash" ? text : "",
          background: Boolean(input.run_in_background),
          building,
        });
      } else if (part.type === "tool_result" && open.has(part.tool_use_id)) {
        const call = open.get(part.tool_use_id);
        open.delete(part.tool_use_id);
        // A build starts at the call that wrote its Building line, once the write went through.
        if (call.building && !part.is_error && build?.plan !== call.building) {
          if (build) builds.push(build);
          build = { plan: call.building, start: call.at, push: 0, shell: [], reads: [] };
        }
        if (!build || build.push) continue;
        if (call.name === "Bash" && !call.background) build.shell.push([call.at, at]);
        if (call.name === "Read") build.reads.push((at - call.at) / 1000);
        const out =
          typeof part.content === "string" ? part.content : JSON.stringify(part.content || "");
        if (PUSH.test(call.command) && !part.is_error && !REFUSED.test(out)) build.push = at;
      }
    }
  }
  if (build) builds.push(build);
  return builds.map((one) => ({ ...one, shell: covered(one.shell) }));
}

/** The milliseconds a list of `[from, to]` spans covers, each moment once. */
function covered(spans) {
  let total = 0;
  let reached = -Infinity;
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    if (to <= reached) continue;
    total += to - Math.max(from, reached);
    reached = to;
  }
  return total;
}

/** A `yyyy-mm-dd` that names a day of the calendar. */
export function isDay(day) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(dayStart(day)) &&
    dayOf(dayStart(day)) === day
  );
}

/** The day `n` calendar days before a time's, by the machine's clock. */
function daysBefore(at, n) {
  const d = new Date(at);
  return dayOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n).getTime());
}

/**
 * The builds started from `since` to `until`, both `yyyy-mm-dd` and both days
 * included, in the transcripts (`*.jsonl`) of `dirs`: `{ since, until,
 * builds }`, oldest first. `since` is seven days before `now` by default,
 * `until` the day of `now`.
 */
export function timesOf(dirs, { since = "", until = "", now = Date.now() } = {}) {
  // Seven days with today: six before it.
  since ||= daysBefore(now, 6);
  until ||= dayOf(now);
  const from = dayStart(since);
  // The day after `until`, by the calendar, so a clock change is no matter.
  const end = dayStart(daysBefore(dayStart(until), -1));
  const builds = [];
  for (const dir of dirs) {
    let names = [];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith(".jsonl")) continue;
      const path = join(dir, name);
      try {
        if (statSync(path).mtimeMs < from) continue;
      } catch {
        continue;
      }
      let found = [];
      try {
        found = buildsIn(path);
      } catch {
        // Removed or unreadable since the listing: the rest are still counted.
      }
      for (const one of found) if (one.start >= from && one.start < end) builds.push(one);
    }
  }
  builds.sort((a, b) => a.start - b.start);
  return { since, until, builds };
}

/** The lower middle of a list, rounded. */
function median(list) {
  const sorted = [...list].sort((a, b) => a - b);
  return Math.round(sorted[Math.floor((sorted.length - 1) / 2)]);
}

/** `plans times`' lines for what `timesOf` gave. */
export function timesWords({ since, until, builds }) {
  const span = `from ${dayWords(dayStart(since))} to ${dayWords(dayStart(until))}, both days included`;
  if (!builds.length) return [`No plan's build started ${span}, in this project's sessions.`];
  const pushed = builds.filter((one) => one.push);
  const others = builds.length - pushed.length;
  const was = (n) => (n === 1 ? "was" : "were");
  const lines = [
    `Plans whose build started ${span}: ${builds.length}. ${pushed.length} ${was(pushed.length)} pushed by the session that started them; ${others} ${was(others)} not (passed to another session, or not pushed yet).`,
  ];
  if (!pushed.length) return lines;
  const n = pushed.length;
  const minutes = pushed.map((one) => (one.push - one.start) / MINUTE);
  lines.push(
    `For those ${n}, from the start of the build to its first push: median ${median(minutes)} minutes, shortest ${Math.round(Math.min(...minutes))}, longest ${Math.round(Math.max(...minutes))}.`,
  );
  const total = pushed.reduce((sum, one) => sum + (one.push - one.start), 0);
  const shell = total
    ? Math.round((100 * pushed.reduce((sum, one) => sum + one.shell, 0)) / total)
    : 0;
  lines.push(
    `Of the time of those ${n} builds added together, from start to push: ${shell}% while the session waited on a shell command, ${100 - shell}% otherwise (the model's own turns, and waits for a command left running in the background or for an agent the session started).`,
  );
  const reads = pushed.flatMap((one) => one.reads).sort((a, b) => a - b);
  const seconds = (s) => `${s} second${s === 1 ? "" : "s"}`;
  if (reads.length)
    lines.push(
      `In those ${n} builds, one file read took ${seconds(median(reads))} at the median, the time of the plugin's hooks (the scripts it runs at each tool call) included; nine reads in ten took under ${seconds(Math.floor(reads[Math.ceil(reads.length * 0.9) - 1]) + 1)}.`,
    );
  return lines;
}
