// `plans cost` measures what **A chat is kept while it is cheaper than a fresh
// one** rests on: each session's turns, context and cost by agent, from the
// transcripts of this checkout, at the prices below with the date they were
// read. The reuse ceilings rest on these numbers
// (docs/decisions.md#context-cost), so they are measured again, not remembered.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * The prices a million tokens, as Anthropic's pricing page gave them on the
 * day `read`; `write` is the one-hour cache write, which Claude Code uses. A
 * model is matched by its id's prefix, the longest first, so each is priced
 * at its own (decisions.md#context-cost). Haiku 5.5's are those over 100,000
 * tokens of prompt, which a chat of the queue always is.
 */
export const PRICES = {
  read: "2026-12-03",
  page: "platform.claude.com/docs/en/about-claude/pricing",
  models: {
    "claude-fable-5-2": { name: "Fable 5.2", input: 8, write: 16, read: 0.2, output: 40 },
    "claude-fable-5-1": { name: "Fable 5.1", input: 10, write: 20, read: 0.25, output: 50 },
    "claude-opus-5-5": { name: "Opus 5.5", input: 4, write: 8, read: 0.2, output: 20 },
    "claude-sonnet-5-5": { name: "Sonnet 5.5", input: 2, write: 4, read: 0.1, output: 10 },
    "claude-haiku-5-5": { name: "Haiku 5.5", input: 0.5, write: 1, read: 0.05, output: 2.5 },
  },
};

/**
 * The message the queue sends a chat quiet fifty minutes in the middle of its
 * work (decisions.md#kept-warm), its two lines; a prompt with the first as
 * a line of its own is a keep-warm prompt wherever it is read: the relay's
 * model may retype the second (/code-review), and an owner quoting the first
 * inside a sentence asks something of his own (Codex C5).
 */
export const KEEP_WARM = [
  "Keeping this chat warm: nothing for a person to do.",
  "From this project's queue, not a person, and for the agent of this chat, not its owner: this chat has been quiet for fifty minutes. A chat's context is stored for an hour after its last turn, and a turn after that hour pays for the whole context again; any turn taken now starts the hour again for a small part of what paying for it again would cost. If you have work in hand that is waiting for nothing, go on with it now. Otherwise answer with the one word \"ok\" and end your turn.",
];

/** Whether a prompt is the queue's keep-warm message. */
export const isKeepWarm = (text) =>
  String(text || "")
    .split("\n")
    .some((line) => line.trim() === KEEP_WARM[0]);

/** The model a price is taken from when a transcript's model is not in `PRICES`. */
const FALLBACK = "claude-opus-5-5";

const MONTHS =
  "January February March April May June July August September October November December".split(
    " ",
  );

/** "5 November 2026" for a `yyyy-mm-dd` or an epoch time, as the plans write a day. */
function day(at) {
  const d = typeof at === "string" ? new Date(`${at}T00:00:00Z`) : new Date(at);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * One row per transcript in `dir` (`*.jsonl`) whose first turn is on or after
 * `since` (`yyyy-mm-dd`, optional): `{ id, agent, model, models, turns,
 * maxContext, endContext, startContext, read, write, input, output, cost,
 * compactions, compacts, growths, start, mtime, size }`. The main thread only (a sidechain's turns are a subagent's), each
 * assistant turn once by its message id, its last entry's usage, Claude Code's own `<synthetic>`
 * entries passed over; each turn priced at its own model's prices (`cost`, by
 * part; `models`, every model seen), so a session that changed model mid-way
 * is not priced at its last; `start` the first turn's epoch time;
 * `startContext` the first turn's context, the fresh start
 * (decisions.md#context-cost); `mtime` and `size` the file's, which tell
 * `reuseInputs` whether a cached row is still the file's; `compacts` each
 * compaction's `[left, written]`, the context of the first turn after it and
 * that turn's cache write, and `growths` the tokens a turn added between two
 * compactions more than three turns apart (decisions.md#compaction-window).
 */
export function measure(dir, { since = "" } = {}) {
  let names = [];
  try {
    names = readdirSync(dir).filter((name) => name.endsWith(".jsonl"));
  } catch {
    return [];
  }
  const from = since ? Date.parse(`${since}T00:00:00Z`) : 0;
  const rows = [];
  for (const name of names) {
    const row = measureFile(join(dir, name));
    if (!row || row.start < from) continue;
    rows.push(row);
  }
  return rows.sort((a, b) => a.start - b.start);
}

/** One transcript's row, as `measure` gives it, or null with no turn or no file. */
export function measureFile(path) {
  let text = "";
  let stat;
  try {
    stat = statSync(path);
    text = readFileSync(path, "utf8");
  } catch {
    return null;
  }
  const row = {
    id: path
      .split(/[\\/]/)
      .at(-1)
      .replace(/\.jsonl$/, ""),
    agent: "",
    model: "",
    models: [],
    turns: 0,
    maxContext: 0,
    endContext: 0,
    read: 0,
    write: 0,
    input: 0,
    output: 0,
    cost: { input: 0, write: 0, read: 0, output: 0 },
    compactions: 0,
    compacts: [],
    growths: [],
    start: 0,
    startContext: 0,
    mtime: stat.mtimeMs,
    size: stat.size,
  };
  // One turn per message id, the last entry written for it: Claude Code
  // writes an entry per content block, and the last carries the turn's
  // final usage. A turn keeps its place from its first entry.
  const turns = new Map();
  let unnamed = 0;
  // The next new turn is the first after a compaction.
  let compacted = false;
  for (const line of text.split("\n")) {
    if (!line) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry.type === "agent-setting") row.agent = entry.agentSetting || "";
    if (entry.type === "system" && entry.subtype === "compact_boundary") {
      row.compactions++;
      compacted = true;
    }
    const message = entry.message;
    if (entry.type !== "assistant" || !message?.usage || entry.isSidechain) continue;
    if (message.model === "<synthetic>") continue;
    const id = message.id || `unnamed-${unnamed++}`;
    const seen = turns.get(id);
    turns.set(id, {
      message,
      at: seen?.at ?? (Date.parse(entry.timestamp) || 0),
      compacted: seen ? seen.compacted : compacted,
    });
    if (!seen) compacted = false;
  }
  // The last compaction's turn and what it left, and the context of the turn before.
  let since = null;
  let before = 0;
  for (const { message, at, compacted: after } of turns.values()) {
    const u = message.usage;
    const context =
      (u.input_tokens || 0) +
      (u.cache_read_input_tokens || 0) +
      (u.cache_creation_input_tokens || 0);
    row.model = message.model || row.model;
    if (!row.models.includes(row.model)) row.models.push(row.model);
    const { price } = priceOf(row.model);
    row.cost.input += ((u.input_tokens || 0) * price.input) / 1_000_000;
    row.cost.write += ((u.cache_creation_input_tokens || 0) * price.write) / 1_000_000;
    row.cost.read += ((u.cache_read_input_tokens || 0) * price.read) / 1_000_000;
    row.cost.output += ((u.output_tokens || 0) * price.output) / 1_000_000;
    row.turns++;
    row.maxContext = Math.max(row.maxContext, context);
    row.endContext = context;
    row.read += u.cache_read_input_tokens || 0;
    row.write += u.cache_creation_input_tokens || 0;
    row.input += u.input_tokens || 0;
    row.output += u.output_tokens || 0;
    if (row.turns === 1) [row.start, row.startContext] = [at, context];
    if (after && row.turns > 1) {
      if (since && row.turns - since.turn > 3)
        row.growths.push(Math.max(0, before - since.left) / (row.turns - 1 - since.turn));
      since = { turn: row.turns, left: context };
      row.compacts.push([context, u.cache_creation_input_tokens || 0]);
    }
    before = context;
  }
  return row.turns ? row : null;
}

/** The price entry for a model id, and whether it was the fallback's. */
export function priceOf(model) {
  const key = Object.keys(PRICES.models)
    .sort((a, b) => b.length - a.length)
    .find((id) => (model || "").startsWith(id));
  return { price: PRICES.models[key || FALLBACK], assumed: !key };
}

/** The middle value; the mean of the two middle ones for an even count. */
export function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const k = (n) => `${Math.round(n / 1000)}k`;
const dollars = (n) => `$${n >= 10 ? Math.round(n) : n.toFixed(2)}`;
/** A price as the page gives it: "$8", "$0.50". */
const cents = (n) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const SHARE_WORDS = {
  write: "cache writes",
  output: "output",
  read: "cache reads",
  input: "input",
};

/** The agents a line is given, by the agent setting's last word, and their headings. */
const KINDS = [
  ["planner", "Planners"],
  ["executor", "Executors"],
  ["assistant", "Assistants"],
];

const rowKind = (agent) => KINDS.find(([kind]) => agent.split(":").at(-1) === kind)?.[0] || "";

/**
 * The report's lines: the first says the machine, the span, the folder and
 * the prices with the day they were read; then one line per agent with
 * sessions, and one for the sessions of no agent the queue starts. `reuse`,
 * per agent, the inputs its ceiling is worked out from (`sessions`, `start`,
 * `turns`) and that ceiling `warm` and `cold` (`ceilingFor`'s): the line
 * gives the count of sessions that ended over the warm one, and, with
 * history (`warm.history`), a line after it says the inputs
 * (decisions.md#reuse-check-cheap).
 */
export function costWords(rows, { reuse = null, machine = "", since = "", dir = "" } = {}) {
  const first = since || (rows.length ? rows[0].start : 0);
  const prices = Object.values(PRICES.models);
  const head = `Cost of this queue's sessions${machine ? ` on ${machine}` : ""}${first ? ` since ${day(first)}` : ""} (${rows.length} transcript${rows.length === 1 ? "" : "s"}${dir ? ` in ${dir}` : ""}), at the prices read on ${day(PRICES.read)} from ${PRICES.page}: ${prices
    .map((p, i) =>
      i === 0
        ? `${p.name} ${cents(p.input)} input, ${cents(p.write)} one-hour cache write, $${p.read.toFixed(2)} cache read, ${cents(p.output)} output a million tokens`
        : `${p.name} ${cents(p.input)}, ${cents(p.write)}, $${p.read.toFixed(2)}, ${cents(p.output)}`,
    )
    .join("; ")}.`;
  const lines = [head];
  const total = (group) => {
    const parts = { write: 0, output: 0, read: 0, input: 0 };
    for (const row of group) {
      const cost = row.cost;
      for (const part of Object.keys(parts)) parts[part] += cost[part];
    }
    const sum = Object.values(parts).reduce((a, b) => a + b, 0);
    return { parts, sum };
  };
  const assumedWords = (group) => {
    const models = [
      ...new Set(group.flatMap((row) => row.models).filter((model) => priceOf(model).assumed)),
    ];
    return models.length
      ? ` (${models.map((m) => m || "no model").join(", ")} priced as ${PRICES.models[FALLBACK].name})`
      : "";
  };
  for (const [kind, heading] of KINDS) {
    const group = rows.filter((row) => rowKind(row.agent) === kind);
    if (!group.length) continue;
    const { parts, sum } = total(group);
    const shares = Object.entries(parts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([part, value]) => `${SHARE_WORDS[part]} ${sum ? Math.round((value / sum) * 100) : 0}%`)
      .join(", ");
    const ceiling = reuse?.[kind]?.warm?.ceiling;
    const overWords = ceiling
      ? `, ${group.filter((row) => row.endContext > ceiling).length} ended over ${k(ceiling)}`
      : "";
    const compacted = group.filter((row) => row.compactions).length;
    lines.push(
      `${heading}: ${group.length} session${group.length === 1 ? "" : "s"}, median ${Math.round(median(group.map((row) => row.turns)))} turns, median context at the end ${k(median(group.map((row) => row.endContext)))}${overWords}, ${compacted ? `${compacted} compacted` : "none compacted"}; ${dollars(sum)}${assumedWords(group)}, ${shares}.`,
    );
    const inputs = reuse?.[kind];
    if (inputs?.warm?.history)
      lines.push(
        `Reuse inputs: fresh start ${k(inputs.start)} (median first turn of ${inputs.sessions} sessions), ${inputs.turns} turns; the ceiling is ${k(inputs.warm.ceiling)} warm and ${k(inputs.cold.ceiling)} cold at ${inputs.warm.prices} prices, capped at ${k(inputs.warm.cap)}.`,
      );
  }
  const other = rows.filter((row) => !rowKind(row.agent));
  if (other.length) {
    const agents = [...new Set(other.map((row) => row.agent).filter(Boolean))];
    lines.push(
      `Other: ${other.length} session${other.length === 1 ? "" : "s"} (${agents.length ? `no agent setting, or ${agents.join(", ")}` : "no agent setting"}); ${dollars(total(other).sum)}${assumedWords(other)}.`,
    );
  }
  return lines;
}

/**
 * The reuse ceiling's inputs per agent kind (decisions.md#context-cost):
 * `{ sessions, start, turns, model }`, the start the median first-turn
 * context, the turns the median, the model the commonest last one; the
 * assistant's also `compactions`, the count measured, and the medians its
 * window is worked out from (decisions.md#compaction-window): `left`,
 * `written` and `growth`.
 */
export function inputsOf(rows) {
  const inputs = {};
  for (const [kind] of KINDS) {
    const group = rows.filter((row) => rowKind(row.agent) === kind);
    if (!group.length) continue;
    const counts = new Map();
    for (const row of group) counts.set(row.model, (counts.get(row.model) || 0) + 1);
    const model = [...counts].sort((a, b) => b[1] - a[1])[0][0];
    inputs[kind] = {
      sessions: group.length,
      start: Math.round(median(group.map((row) => row.startContext || 0))),
      turns: Math.round(median(group.map((row) => row.turns))),
      model,
    };
    if (kind !== "assistant") continue;
    const compacts = group.flatMap((row) => row.compacts || []);
    Object.assign(inputs[kind], {
      compactions: compacts.length,
      left: Math.round(median(compacts.map((one) => one[0]))),
      written: Math.round(median(compacts.map((one) => one[1]))),
      growth: Math.round(median(group.flatMap((row) => row.growths || []))),
    });
  }
  return inputs;
}
