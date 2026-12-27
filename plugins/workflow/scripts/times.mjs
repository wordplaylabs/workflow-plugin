// `plans times` measures how long the queue's builds take (decisions.md#machine-slot):
// each plan's build from the tool call that writes its Building line to the
// session's first `git push` that was not refused, from the transcripts of this
// checkout and its executors' worktrees, so the time before a change and after it
// is one command. Read-only.

import {
  FEW_BUILDS,
  dayOf,
  dayStart,
  daysBefore,
  dayWords,
  groupTold,
  logEntries,
  logsIn,
  planLines,
  stretchesOf,
  toldText,
  written,
} from "./chat-logs.mjs";

const MINUTE = 60_000;

/** A push's output that says it was refused. */
export const REFUSED = /\[rejected\]|\brejected\b|error: failed to push|^fatal:/m;
/** A shell line that runs `git push`, not one that only names it (`grep 'git push'`). */
export const PUSH =
  /(?:^|[;&|(\n])\s*(?:\w+=\S*\s+)*git(?:\s+-C\s+\S+)?\s+push\b(?![^;&|\n]*(?:--dry-run|\s-n\b))/;

/**
 * Each build in one transcript: `{ plan, start, push, group, minutes, shell,
 * reads }`, `push` 0 when the session that started it never pushed, `minutes`
 * from its start to its push, `shell` the milliseconds while a shell command in
 * the foreground ran before the push (calls at once counted once), `reads` each
 * Read's seconds. A session's later Building line for another plan ends the one
 * before, but in a group (`stretchesOf`), whose `group` plans have one build
 * each with a like share of its minutes and its shell time, its reads dealt out
 * among them one by one (decisions.md#group-shared-equally); `grouped`, whether
 * it was built in one, though it be the one plan left of it.
 */
function buildsIn(path) {
  const events = [];
  const told = [];
  const open = new Map();
  // The calls that ended, in order; an event's `at` is a place in it.
  const calls = [];
  for (const one of logEntries(path, '"timestamp"') || []) {
    const at = new Date(one.timestamp).getTime();
    // A subagent's turns are its own, not the session's.
    if (!at || one.isSidechain) continue;
    const group = groupTold(toldText(one));
    if (group.length) {
      told.push(group);
      events.push({ told: group });
    }
    const content = one.message?.content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (!part) continue;
      if (part.type === "tool_use") {
        const input = part.input || {};
        // Edit, Write or a shell command: whichever tool wrote the line, in what it wrote.
        const lines = planLines(part.name, input, told);
        open.set(part.id, {
          from: at,
          name: part.name,
          command: part.name === "Bash" ? written(part.name, input) : "",
          background: Boolean(input.run_in_background),
          building: lines.building ? lines.plans : [],
          out: lines.out,
        });
      } else if (part.type === "tool_result" && open.has(part.tool_use_id)) {
        const call = open.get(part.tool_use_id);
        open.delete(part.tool_use_id);
        const place = calls.push({ ...call, to: at }) - 1;
        if (part.is_error) continue;
        // A build starts at the call that wrote its Building line, once the write went through.
        for (const plan of call.building) events.push({ plan, at: place });
        for (const plan of call.out) events.push({ out: plan });
        const out =
          typeof part.content === "string" ? part.content : JSON.stringify(part.content || "");
        if (PUSH.test(call.command) && !REFUSED.test(out)) events.push({ push: place });
      }
    }
  }
  const stretches = stretchesOf(events);
  return stretches.flatMap(({ plans, start, push, group: grouped }, i) => {
    const end = push === null ? (stretches[i + 1]?.start ?? calls.length) : push + 1;
    const during = calls.slice(start, end);
    const shell = covered(
      during
        .filter((call) => call.name === "Bash" && !call.background)
        .map((call) => [call.from, call.to]),
    );
    const reads = during
      .filter((call) => call.name === "Read")
      .map((call) => (call.to - call.from) / 1000);
    const group = plans.length;
    const began = calls[start].from;
    const pushed = push === null ? 0 : calls[push].to;
    return plans.map((plan, k) => ({
      plan,
      start: began,
      push: pushed,
      group,
      grouped,
      minutes: pushed ? (pushed - began) / MINUTE / group : null,
      shell: shell / group,
      reads: reads.filter((_, r) => r % group === k),
    }));
  });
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

/**
 * The builds started from `since` to `until`, both `yyyy-mm-dd` and both days
 * included, in the transcripts (`*.jsonl`) of `dirs`: `{ since, until,
 * builds }`, oldest first, each build with `small`, what the option of that name
 * says of its plan: true, false, or null for a size not known. `since` is seven
 * days before `now` by default, `until` the day of `now`.
 */
export function timesOf(
  dirs,
  { since = "", until = "", now = Date.now(), small = () => null } = {},
) {
  // Seven days with today: six before it.
  since ||= daysBefore(now, 6);
  until ||= dayOf(now);
  const from = dayStart(since);
  // The day after `until`, by the calendar, so a clock change is no matter.
  const end = dayStart(daysBefore(dayStart(until), -1));
  const builds = [];
  for (const path of dirs.flatMap((dir) => logsIn(dir, from)))
    for (const one of buildsIn(path))
      if (one.start >= from && one.start < end) builds.push({ ...one, small: small(one.plan) });
  builds.sort((a, b) => a.start - b.start);
  return { since, until, builds };
}

/**
 * The lower middle of a list, rounded: its own, since chat-logs.mjs's median
 * gives the mean of the two middle ones, which would change the minutes and
 * seconds this report prints.
 */
function lowerMiddle(list) {
  const sorted = [...list].sort((a, b) => a - b);
  return Math.round(sorted[Math.floor((sorted.length - 1) / 2)]);
}

/**
 * `plans times`' lines for what `timesOf` gave: in a week with a group, its
 * plans beside the small ones built alone
 * (decisions.md#grouped-beside-small-alone).
 */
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
  const minutes = pushed.map((one) => one.minutes);
  const grouped = pushed.filter((one) => one.grouped);
  const aloneSmall = pushed.filter((one) => !one.grouped && one.small);
  const shared = grouped.length
    ? " (a plan built together with others counts its equal share of their time)"
    : "";
  lines.push(
    `For those ${n}, from the start of the build to its first push${shared}: median ${lowerMiddle(minutes)} minutes, shortest ${Math.round(Math.min(...minutes))}, longest ${Math.round(Math.max(...minutes))}.`,
  );
  const middle = (list) => `${lowerMiddle(list.map((one) => one.minutes))} minutes.`;
  if (grouped.length)
    lines.push(
      `Built together: ${grouped.length} plan${grouped.length === 1 ? "" : "s"}, median share ${middle(grouped)}`,
      `Built alone, among short plans and fixes (the only kinds grouped): ${aloneSmall.length}${aloneSmall.length < FEW_BUILDS ? ", too few to compare." : ` plans, median ${middle(aloneSmall)}`}`,
    );
  const total = pushed.reduce((sum, one) => sum + one.minutes * MINUTE, 0);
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
      `In those ${n} builds, one file read took ${seconds(lowerMiddle(reads))} at the median, the time of the plugin's hooks (the scripts it runs at each tool call) included; nine reads in ten took under ${seconds(Math.floor(reads[Math.ceil(reads.length * 0.9) - 1]) + 1)}.`,
    );
  return lines;
}
