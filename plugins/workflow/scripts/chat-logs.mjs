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

/**
 * A week of fewer built plans than this has its cost to build a plan compared
 * with no other week's and its long results not measured, and fewer small plans
 * built alone than this are not set beside those built together
 * (decisions.md#grouped-beside-small-alone).
 */
export const FEW_BUILDS = 4;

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

/** A plan's file named by its path, and every one a text names. */
const PLAN = /plans\/([a-z0-9-]+\.md)/;
const plansNamed = (text) => [...text.matchAll(new RegExp(PLAN, "g"))].map((m) => m[1]);

/**
 * The plans a prompt, a message or the Stop hook's words tell a chat to build
 * as a group, each its file's name, or none: the words are the queue's own
 * (`startPrompt` and the Stop hook's reason, `plan-queue.mjs`).
 */
export function groupTold(text) {
  const list = String(text).match(
    /\bBuild ((?:plans\/[a-z0-9-]+\.md|,| |\band\b)+) together, as a group\b|\bResume ((?:plans\/[a-z0-9-]+\.md|,| |\band\b)+), one group, from\b|\bcan take them as a group: ([^\n]+?)\. Build them together next\b/,
  );
  const plans = list ? [...new Set(plansNamed(list[1] || list[2] || list[3]))] : [];
  return plans.length > 1 ? plans : [];
}

/** The text a log's user entry or queued message gives a chat, no tool result's. */
export function toldText(entry) {
  if (entry.type === "attachment")
    return entry.attachment?.type === "queued_command" ? String(entry.attachment.prompt ?? "") : "";
  const content = entry.type === "user" ? entry.message?.content : "";
  if (!Array.isArray(content)) return String(content ?? "");
  return content.map((part) => (part?.type === "text" ? part.text : "")).join("\n");
}

/**
 * What a call writes of the plans' state: `{ line, building, plans, out }`,
 * `line` the first heading of `Building`, `Planning` and `Resumed`, `building`
 * whether a Building one is among them, and `plans` the files they go in;
 * `out`, those a `## Taken out of a group` section goes in. `told` are the
 * groups the chat was told of so far: one shell command may write in several
 * plans of the last, by a loop that holds their names alone. A group's plans
 * get their Building line together, so each one named is taken to have it; a
 * section goes in the first plan named, but for a loop or several sections.
 */
export function planLines(name, input, told = []) {
  const text = written(name, input);
  const shell = name === "Bash" ? text : "";
  // A plan taken out names, in its section, the plans that went on without it.
  const targets = shell.replace(/Built with [^#]*?which went on without/g, "");
  const plan = PLAN.exec(`${input.file_path || ""} ${targets}`)?.[1];
  const line = /## (Building|Planning|Resumed), \d/.exec(text)?.[1] || "";
  const group = (told.at(-1) || []).filter((one) =>
    new RegExp(`(?<![a-z0-9-])${one.slice(0, -3)}(?![a-z0-9-])`).test(targets),
  );
  const first = plan ? [plan] : [];
  const all = group.length && (!plan || group.includes(plan)) ? group : first;
  const sections = text.match(/## Taken out of a group, \d/g)?.length ?? 0;
  const several = sections > 1 || /\bfor\s+\w+\s+in\b/.test(shell);
  const out = sections ? (several ? all : first) : [];
  if (!line || text.includes("## Built,")) return { line: "", building: false, plans: [], out };
  return { line, building: /## Building, \d/.test(text), plans: all, out };
}

/**
 * **The builds of a chat, a group's together** (decisions.md#group-shared-equally):
 * from its `events` in the log's order, the stretches `{ plans, start, push,
 * opened, group, out }`. An event is `{ told }`, the plans of a group the chat
 * was told to build; `{ plan, at }`, a line that begins a plan's build; `{ out }`,
 * a plan taken out of its group; or `{ push: at }`, one that went through, of the
 * stretch its place falls in. A line opens a stretch, or joins the open one when
 * nothing was pushed in it yet and the chat was told to build those plans as a
 * group: a second plan taken up after one put down is a build of its own.
 * `plans` are those still in at the push, `out` those taken out, each of them
 * built alone from then on, `push` null with none, `opened` the event that
 * opened it, `group` whether a second line joined it.
 */
export function stretchesOf(events) {
  let told = [];
  const stretches = [];
  let open = null;
  for (const event of events) {
    if (event.told) told.push(event.told);
    else if (event.push !== undefined) {
      // A result may come after the next plan's line, its call made before it.
      const during = stretches.findLast((one) => one.start <= event.push);
      if (during?.push === null) during.push = event.push;
    } else if (event.out) {
      if (!open?.group || open.push !== null || !open.plans.includes(event.out)) continue;
      open.plans = open.plans.filter((plan) => plan !== event.out);
      open.out.push(event.out);
      told = told.map((group) => group.filter((plan) => plan !== event.out));
      // With no plan left the group is over: the next line opens a stretch.
      if (!open.plans.length) open = null;
    } else if (!open?.plans.includes(event.plan)) {
      const going = open?.push === null;
      // The command that takes a plan's Building line out holds that line too.
      if (going && open.out.includes(event.plan)) continue;
      if (
        going &&
        told.some((group) => [open.plans[0], event.plan].every((plan) => group.includes(plan)))
      ) {
        open.plans.push(event.plan);
        open.group = true;
      } else {
        open = {
          plans: [event.plan],
          start: event.at,
          push: null,
          opened: event,
          group: false,
          out: [],
        };
        stretches.push(open);
      }
    }
  }
  return stretches;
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
