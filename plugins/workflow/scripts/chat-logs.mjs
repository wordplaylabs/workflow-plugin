// What the reports that read Claude Code's chat logs share (`plans cost`,
// `plans times`, `plans tokens`, `plans worth` and `plans numbers`;
// decisions.md#reports-one-reader): the listing of a folder's logs, the reader
// of one log (a `.jsonl` file a chat), the price of a turn, the median and the
// words of a number; and the months and days every script says a day by. A day
// starts at the machine's midnight. What a report counts stays in its script.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const MONTHS =
  "January February March April May June July August September October November December".split(
    " ",
  );

/** A `yyyy-mm-dd` day's start, by the machine's clock. */
export function dayStart(day) {
  return new Date(`${day}T00:00:00`).getTime();
}

/** The `yyyy-mm-dd` of a time, by the machine's clock. */
export function dayOf(at) {
  const d = new Date(at);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** The day `n` calendar days before a time's (after, for a negative `n`), by the machine's clock. */
export function daysBefore(at, n) {
  const d = new Date(at);
  return dayOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n).getTime());
}

/** A `yyyy-mm-dd` that names a day of the calendar. */
export function isDay(day) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(dayStart(day)) &&
    dayOf(dayStart(day)) === day
  );
}

/** "26 November", as the lines say a day, for a `yyyy-mm-dd` or a time. */
export function dayWords(at) {
  const d = typeof at === "string" ? new Date(dayStart(at)) : new Date(at);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** "15 April 2027", for a `yyyy-mm-dd`. */
export function dayYear(day) {
  const [year, month, date] = day.split("-").map(Number);
  return `${date} ${MONTHS[month - 1]} ${year}`;
}

/** The median of the numbers in a list, nulls left out, the mean of the two middle ones for an even count; `none` for no number. */
export function median(list, none = null) {
  const sorted = list.filter((n) => typeof n === "number").sort((a, b) => a - b);
  if (!sorted.length) return none;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** "1,235". */
export const thousands = (n) => Math.round(n).toLocaleString("en-US");
/** "$1,235", and under ten dollars "$9.50". */
export const dollars = (n) => (n >= 10 ? `$${thousands(n)}` : `$${n.toFixed(2)}`);
/** "200k", a token count as the queue's lines say it. */
export const kTokens = (n) => `${Math.round(n / 1000)}k`;

/**
 * What a call writes, not what it replaces: an Edit's new text, a Write's content, a command. A
 * model may give `edits` as no list, and the log keeps the call: it wrote nothing.
 */
export function written(name, input) {
  if (name === "Edit") return String(input.new_string || "");
  if (name === "MultiEdit")
    return (Array.isArray(input.edits) ? input.edits : [])
      .map((one) => String(one?.new_string || ""))
      .join("\n");
  if (name === "Write") return String(input.content || "");
  return String(input.command || "");
}

/** A turn's context, from its usage: what it read, from the cache or not, and what it wrote to it. */
export function contextOf(usage) {
  return (
    (usage.input_tokens || 0) +
    (usage.cache_read_input_tokens || 0) +
    (usage.cache_creation_input_tokens || 0)
  );
}

/**
 * What a turn cost in dollars, its usage at `price`, an entry of `PRICES.models`
 * (`cost.mjs`): `{ input, write, read, output, all }`, the four parts and the whole.
 */
export function turnPrice(usage, price) {
  const input = usage.input_tokens || 0;
  const read = usage.cache_read_input_tokens || 0;
  const output = usage.output_tokens || 0;
  const write = ((usage.cache_creation_input_tokens || 0) * price.write) / 1e6;
  return {
    input: (input * price.input) / 1e6,
    write,
    read: (read * price.read) / 1e6,
    output: (output * price.output) / 1e6,
    // Not the four parts added: the two differ in the last bit, and the
    // numbers kept in `.claude/tokens.json` were added this way.
    all: write + (input * price.input + read * price.read + output * price.output) / 1e6,
  };
}

/**
 * The paths of a folder's chat logs (`*.jsonl`), in the folder's own order, one
 * last written before `since`, a time, left out; none for a folder that cannot
 * be read.
 */
export function logsIn(dir, since = 0) {
  let names = [];
  try {
    names = readdirSync(dir).filter((name) => name.endsWith(".jsonl"));
  } catch {
    return [];
  }
  const paths = names.map((name) => join(dir, name));
  if (!since) return paths;
  return paths.filter((path) => {
    try {
      return statSync(path).mtimeMs >= since;
    } catch {
      return false;
    }
  });
}

/**
 * The logs of the subagents a chat started, from the chat's log's path: `[{
 * path, meta }]`, one a file `<id>/subagents/agent-*.jsonl`, `meta` what its
 * `.meta.json` holds, `{}` with none.
 */
export function subagentsOf(path) {
  const folder = join(path.replace(/\.jsonl$/, ""), "subagents");
  let names = [];
  try {
    names = readdirSync(folder).filter((name) => /^agent-[^.]+\.jsonl$/.test(name));
  } catch {
    // No subagents.
  }
  return names.map((name) => {
    const one = { path: join(folder, name), meta: {} };
    try {
      one.meta = JSON.parse(readFileSync(one.path.replace(/\.jsonl$/, ".meta.json"), "utf8"));
    } catch {
      // A subagent with no meta is counted with its parent all the same.
    }
    return one;
  });
}

/**
 * A log's entries one by one, or null when the file cannot be read. Passed
 * over: a line that is no JSON, one that does not hold `has`, when given, and
 * the request blobs, a fifth of a file, which no report counts.
 */
export function logEntries(path, has = "") {
  let text = "";
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return null;
  }
  return entriesOf(text, has);
}

function* entriesOf(text, has) {
  for (const line of text.split("\n")) {
    if (!line || line.startsWith('{"type":"api-request-blob"') || !line.includes(has)) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    yield entry;
  }
}
