// **A part is worth what builds lose without it** (docs/workflow.md;
// decisions.md#worth-by-trial): the record of every build, what each of its
// parts cost and caught and whether the build came back, kept in
// `.claude/builds.json` once its transcript is gone, and `plans worth`'s
// lines from it. No model call.

import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { dayOf, dayWords, priced, readTranscript, subKind } from "./tokens.mjs";
import { SMALL, TRIAL_MOST, dayYear, partName } from "./reviews.mjs";

const DAY = 24 * 60 * 60 * 1000;
/** A build came back when a cause is dated within this many days of its push. */
const BACK_DAYS = 7;
/** The causes of a `Follows:` line that count a build as come back; `review` does not. */
export const BACK = ["run", "later", "owner"];
/** The causes a `Follows:` line may give (docs/handing-on.md). */
export const CAUSES = ["review", ...BACK];
/** Fewer counted builds than this in either half of a trial is too few to compare. */
const FEWEST = 5;
/** The difference, in points, set before the trial as too small to matter. */
const MARGIN = 15;
/** z for nine chances in ten, two-sided. */
const Z = 1.645;

/** The parts a subagent's kind is priced under. */
const PARTS = {
  codeReview: "codeReview",
  planReview: "planReview",
  resultReview: "resultReview",
  coldReader: "coldReaders",
};
const noCost = () => ({ all: 0, codeReview: 0, planReview: 0, resultReview: 0, coldReaders: 0 });

const MONTHS =
  "January February March April May June July August September October November December".split(
    " ",
  );

/** "10 December 2026" as `yyyy-mm-dd`, or null. */
function isoOf(text) {
  const m = /(\d{1,2}) ([A-Z][a-z]+) (\d{4})/.exec(text || "");
  const month = m ? MONTHS.indexOf(m[2]) : -1;
  if (month < 0) return null;
  return `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

/** Whole days from one `yyyy-mm-dd` to another. */
function daysFrom(from, to) {
  const at = (day) => Date.UTC(...day.split("-").map((n, i) => Number(n) - (i === 1 ? 1 : 0)));
  return Math.round((at(to) - at(from)) / DAY);
}

/**
 * What one executor's transcript gives each build it holds: `{ <plan>: {
 * all, codeReview, planReview, resultReview, coldReaders, turns } }`, the
 * dollars of the build's turns, from its Building line to the next build's
 * (the first build's from the chat's start), plus those of the subagents
 * whose first turn falls in that span, each also priced under its part.
 */
function chatBuilds(path) {
  const main = readTranscript(path);
  if (!main?.turns.length || main.role !== "executor" || !main.segments.length) return {};
  const row = priced(main, 0, Infinity);
  const subs = [];
  const folder = join(dirname(path), basename(path).replace(/\.jsonl$/, ""), "subagents");
  let names = [];
  try {
    names = readdirSync(folder).filter((n) => /^agent-[^.]+\.jsonl$/.test(n));
  } catch {
    // No subagents.
  }
  for (const name of names) {
    const subPath = join(folder, name);
    let meta = {};
    try {
      meta = JSON.parse(readFileSync(subPath.replace(/\.jsonl$/, ".meta.json"), "utf8"));
    } catch {
      // Counted with the build all the same, under no part.
    }
    const sub = readTranscript(subPath, meta);
    if (!sub?.turns.length) continue;
    subs.push({
      at: sub.turns[0].at,
      cost: priced(sub, 0, Infinity).cost,
      part: PARTS[subKind(meta)],
    });
  }
  const out = {};
  main.segments.forEach((segment, i) => {
    const first = i === 0 ? 0 : segment.start;
    const last = main.segments[i + 1]?.start ?? main.turns.length;
    const from = i === 0 ? -Infinity : (main.turns[first]?.at ?? Infinity);
    const to = main.segments[i + 1] ? (main.turns[last]?.at ?? Infinity) : Infinity;
    const one = (out[segment.plan] ||= { ...noCost(), turns: 0 });
    for (let k = first; k < last; k++) one.all += row.turnCost[k] || 0;
    one.turns += Math.max(0, last - first);
    for (const sub of subs.filter((s) => s.at >= from && s.at < to)) {
      one.all += sub.cost;
      if (sub.part) one[sub.part] += sub.cost;
    }
  });
  return out;
}

/** A review's line in "Built": null with none, `{ ran: false }` for "not run", else `{ found, fixed }`. */
function findingsOf(section, label) {
  const line = new RegExp(`^(?:[-*] )?${label}:[ \\t]*(.*)$`, "m").exec(section)?.[1];
  if (line === undefined) return null;
  if (/^not run\b/i.test(line)) return { ran: false };
  if (/^as asked\b/i.test(line)) return { found: 0, fixed: 0 };
  const count = /(\d+) findings?\b/.exec(line);
  const found = count ? Number(count[1]) : /^(?:no findings?|none)\b/i.test(line) ? 0 : null;
  const after = /\bfixed[ \t]+(.*?)(?:;|\.(?:\s|$)|$)/.exec(line)?.[1]?.trim() ?? "";
  // "2 fixed", "both fixed", "all fixed", "fixed all" read too (/code-review).
  const before = /\b(\d+|both|all) fixed\b/.exec(line)?.[1];
  const fixed =
    /^(?:all|both)\b/.test(after) || before === "all" || before === "both"
      ? (found ?? 0)
      : before
        ? Number(before)
        : /^\d+/.test(after)
          ? Number(/^\d+/.exec(after)[0])
          : (after.match(/\b[A-Z]{1,2}\d+\b/g) || []).length;
  return { found: found ?? fixed, fixed };
}

/**
 * What a plan's "Built" section says (docs/push.md, "After"): `built`, its
 * heading's day; from the `Reviews:` line the reviews run, the lines changed
 * and a trial's half; each review's findings and the fixed; the cold readers'
 * rounds and readers; whether a `Run failed:` line is there. Null with no
 * "Built" section.
 */
export function builtOf(text) {
  const plain = String(text).replace(/\r\n?/g, "\n");
  const head = /^## Built, (.+)$/m.exec(plain);
  if (!head) return null;
  const rest = plain.slice(head.index + head[0].length);
  const section = rest.slice(0, rest.search(/^## |(?![\s\S])/m));
  const reviewsLine = /^(?:[-*] )?Reviews:[ \t]*(.*)$/m.exec(section)?.[1] ?? null;
  const names = reviewsLine === null ? null : (/^([^.]*)\./.exec(reviewsLine)?.[1] ?? "");
  const lines = reviewsLine && /(\d+) lines? added or deleted/.exec(reviewsLine);
  const half =
    reviewsLine &&
    /(The code review|Codex's review)(?: \(by a model that is not Claude\))? (runs on this build|is left out of this build)/.exec(
      reviewsLine,
    );
  // The trial's last day tells one trial of a part from a later one (/code-review).
  const until = reviewsLine && isoOf(/\bUntil (\d{1,2} [A-Z][a-z]+ \d{4})/.exec(reviewsLine)?.[1]);
  const cold = /^(?:[-*] )?Read cold:[ \t]*(\d+) rounds?, (\d+) readers?/m.exec(section);
  return {
    built: isoOf(head[1]),
    reviews:
      names === null
        ? null
        : names
            .split(",")
            .map((one) => one.trim())
            .filter((one) => one && one !== "none"),
    lines: lines ? Number(lines[1]) : null,
    trial: half
      ? {
          part: half[1] === "The code review" ? "code-review" : "codex",
          arm: half[2] === "runs on this build" ? "with" : "without",
          until: until || null,
        }
      : null,
    findings: {
      plan: findingsOf(section, "Plan review"),
      codeReview: findingsOf(section, "Code review"),
      codex: findingsOf(section, "Codex review"),
      result: findingsOf(section, "Result review"),
    },
    readCold: cold ? { rounds: Number(cold[1]), readers: Number(cold[2]) } : null,
    runFailed: /^(?:[-*] )?Run failed:/m.test(section),
  };
}

/** The lines of `.claude/follows.jsonl` that read, each `{ follows, by, plan, day }`. */
export function followsOf(file) {
  let text = "";
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  return text.split("\n").flatMap((line) => {
    try {
      const one = JSON.parse(line);
      return one?.follows && one.plan ? [one] : [];
    } catch {
      return [];
    }
  });
}

/**
 * **The record of every build** (decisions.md#worth-by-trial): `{ at,
 * builds }` in `file`, one entry per plan, keyed by its path, `built` null
 * until its "Built" section is read. Each executor transcript of `dirs`
 * changed since the last record (`chatBuilds`) gives the build's cost by
 * part and its turns, `chats` keeping each chat's own, so a plan built in two
 * chats is summed and a transcript gone keeps what it gave; each plan in the
 * `plans` folder with a "Built" section (`builtOf`); each `follows` line naming
 * the plan, `back`. An entry keeps what an earlier run recorded when the
 * transcript or the plan is gone. Written only when `write`; returned.
 */
export function recordBuilds({ dirs = [], plans, file, follows, now = Date.now(), write = true }) {
  let old = null;
  try {
    old = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // None yet.
  }
  const since = Number(old?.at) || 0;
  const builds = structuredClone(old?.builds && typeof old.builds === "object" ? old.builds : {});
  const entry = (plan) => {
    const one = (builds[plan] ||= { plan, built: null });
    one.chats ||= {};
    one.back ||= [];
    return one;
  };
  for (const dir of dirs) {
    let names = [];
    try {
      names = readdirSync(dir).filter((name) => name.endsWith(".jsonl"));
    } catch {
      continue;
    }
    for (const name of names) {
      const path = join(dir, name);
      try {
        // A transcript unchanged since the last record gave what it holds.
        if (statSync(path).mtimeMs < since) continue;
      } catch {
        continue;
      }
      const chat = name.replace(/\.jsonl$/, "");
      for (const [plan, one] of Object.entries(chatBuilds(path))) entry(plan).chats[chat] = one;
    }
  }
  let planNames = [];
  try {
    planNames = readdirSync(plans).filter((name) => name.endsWith(".md"));
  } catch {
    // No plans folder.
  }
  for (const name of planNames) {
    let read = null;
    try {
      read = builtOf(readFileSync(join(plans, name), "utf8"));
    } catch {
      continue;
    }
    if (read) Object.assign(entry(`plans/${name}`), read);
  }
  const lines = follows ? followsOf(follows) : [];
  for (const one of Object.values(builds)) {
    const chats = Object.values(one.chats || {});
    const cost = noCost();
    for (const chat of chats) for (const key of Object.keys(cost)) cost[key] += chat[key] || 0;
    one.cost = chats.length ? cost : null;
    one.turns = chats.reduce((sum, chat) => sum + (chat.turns || 0), 0);
    // The last line of each plan that follows this one: a corrected cause wins.
    const latest = new Map();
    for (const { follows: of, by, plan, day } of lines)
      if (of === one.plan) latest.set(plan, { by, plan, day });
    const back = [...latest.values()];
    // A line read before stays, though the file lost it.
    for (const kept of one.back || []) if (!latest.has(kept.plan)) back.push(kept);
    one.back = back;
  }
  const record = { at: now, builds };
  if (write) {
    mkdirSync(dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(record));
    renameSync(temp, file);
  }
  return record;
}

/** Whether a build was pushed over seven days before `today`, so its score is counted. */
const counted = (build, today) => build.built && daysFrom(build.built, today) > BACK_DAYS;

/** The causes a build came back by, within seven days of its push: `run`, `later`, `owner`. */
export function backBy(build) {
  const causes = new Set(build.runFailed ? ["run"] : []);
  for (const one of build.back || []) {
    if (!BACK.includes(one.by) || !one.day || !build.built) continue;
    const days = daysFrom(build.built, one.day);
    if (days >= 0 && days <= BACK_DAYS) causes.add(one.by);
  }
  return causes;
}

/** The Wilson interval of `k` of `n` at `Z`, `[low, high]`. */
function wilson(k, n) {
  const p = k / n;
  const z2 = Z * Z;
  const mid = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (Z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return [mid - half, mid + half];
}

/**
 * **How sure** a trial's difference is (decisions.md#worth-by-trial): `a` of
 * `n` builds came back with the review, `b` of `m` without it; Newcombe's
 * interval for `b/m - a/n` from the two Wilson intervals at nine chances in
 * ten, in whole points: `{ lo, hi, words }`, `words` the sentence for
 * `part`. Under five builds in either half, too few.
 */
export function sureOf(a, n, b, m, part = "code-review") {
  const name = partName(part, { lower: true, first: false });
  if (n < FEWEST || m < FEWEST)
    return {
      lo: null,
      hi: null,
      words:
        "Too few builds to compare yet: each of the two halves needs five builds pushed more than seven days ago.",
    };
  const [l1, u1] = wilson(a, n);
  const [l2, u2] = wilson(b, m);
  const d = b / m - a / n;
  const low = d - Math.sqrt((b / m - l2) ** 2 + (u1 - a / n) ** 2);
  const high = d + Math.sqrt((u2 - b / m) ** 2 + (a / n - l1) ** 2);
  const lo = Math.round(100 * low);
  const hi = Math.round(100 * high);
  const range = "(nine chances in ten that the true difference is in that range)";
  if (low > 0)
    return {
      lo,
      hi,
      words: `Without ${name} more builds came back: between ${lo} and ${hi} more in every 100 ${range}.`,
    };
  if (100 * high <= MARGIN)
    return {
      lo,
      hi,
      words: `Leaving ${name} out made little difference: at most ${Math.max(0, hi)} more builds in every 100 came back without it (nine chances in ten that the true difference is no more than that). Before the trial, a difference of up to ${MARGIN} in every 100 was set as too small to matter.`,
    };
  return {
    lo,
    hi,
    words: `Not known yet: without ${name}, the builds that come back may be anywhere from ${Math.abs(lo)} fewer to ${hi} more in every 100 ${range}. That is too wide to say whether leaving the review out matters.`,
  };
}

/** The median of a list's numbers, null for none. */
function median(list) {
  const sorted = list.filter((n) => typeof n === "number").sort((x, y) => x - y);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const dollars = (n) => `$${(n || 0).toFixed(2)}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The reviews `plans worth` gives a line each, in its order. */
const REVIEWS = [
  {
    name: "plan",
    key: "plan",
    cost: "planReview",
    words: "The review of the build against its plan",
  },
  { name: "code-review", key: "codeReview", cost: "codeReview", words: "The code review" },
  {
    name: "codex",
    key: "codex",
    cost: null,
    words: "Codex's review, a second review of the code by a model that is not Claude",
  },
  {
    name: "result",
    key: "result",
    cost: "resultReview",
    words: "The result review, which judges what the build gives the person who asked",
  },
];

/**
 * Whether a review ran in a build: its line in "Built" unless that says
 * "not run"; with none, dollars spent on it, or the `Reviews:` line naming it
 * (Codex, which costs these chats nothing, only by its own line).
 */
function ranIn(build, review) {
  const said = build.findings?.[review.key];
  if (said) return said.ran !== false;
  if (review.cost && build.cost?.[review.cost] > 0) return true;
  return review.name !== "codex" && Boolean(build.reviews?.includes(review.name));
}

/** A review's line, or none when it ran in no build. */
function reviewLine(builds, review) {
  const ran = builds.filter((build) => ranIn(build, review));
  if (!ran.length) return null;
  const said = ran.map((build) => build.findings?.[review.key]).filter((f) => f && f.ran !== false);
  const found = said.reduce((sum, f) => sum + (f.found || 0), 0);
  const fixed = said.reduce((sum, f) => sum + (f.fixed || 0), 0);
  // Every build it ran in that fixed nothing, a build whose line is not on record included (result review R2).
  const none = ran.length - said.filter((f) => f.fixed > 0).length;
  const problems = `it reported ${plural(found, "problem")}, ${fixed} of them fixed`;
  const noFix = `in ${none} of those builds it led to no fix.`;
  if (!review.cost)
    return `${review.words}: ran in ${plural(ran.length, "build")}, not paid for through Claude, so no dollars here; ${problems}; ${noFix}`;
  const paid = ran.filter((build) => build.cost);
  const spent = paid.reduce((sum, build) => sum + (build.cost[review.cost] || 0), 0);
  const each = paid.length ? spent / paid.length : 0;
  const perFix = fixed ? `, so ${dollars(spent / fixed)} for each problem fixed` : "";
  return `${review.words}: ran in ${plural(ran.length, "build")}, ${dollars(each)} a build; ${problems}${perFix}; ${noFix}`;
}

/** The cold readers' line, or none when they read in no build. */
function coldLine(builds) {
  const ran = builds.filter((build) => build.readCold || build.cost?.coldReaders > 0);
  if (!ran.length) return null;
  const paid = ran.filter((build) => build.cost);
  const each = paid.length
    ? paid.reduce((sum, build) => sum + build.cost.coldReaders, 0) / paid.length
    : 0;
  const readers = median(ran.map((build) => build.readCold?.readers));
  const rounds = median(ran.map((build) => build.readCold?.rounds));
  const how =
    readers === null
      ? ""
      : `; at the median ${plural(readers, "reader")} a build, in ${plural(rounds, "round")} (in a round the readers read and the text is then rewritten)`;
  return `Cold readers (agents that read a changed doc knowing nothing else): ran in ${plural(ran.length, "build")}, ${dollars(each)} a build${how}.`;
}

/** The builds of one half (`arm`, "with" or "without") of `trial`. */
function inTrial(builds, trial, arm) {
  return builds.filter(
    (b) =>
      b.trial?.part === trial.part &&
      b.trial.arm === arm &&
      (!b.trial.until || b.trial.until === trial.until),
  );
}

/**
 * A trial's two halves in `builds` (a record's entries), each `{ n, back }`:
 * the builds pushed more than seven days before `now` and how many of them
 * came back.
 */
export function trialScore(builds, trial, now = Date.now()) {
  const today = dayOf(now);
  const score = (arm) => {
    const old = inTrial(builds, trial, arm).filter((build) => counted(build, today));
    return { n: old.length, back: old.filter((build) => backBy(build).size).length };
  };
  return { with: score("with"), without: score("without") };
}

/**
 * **`plans worth`'s lines** (decisions.md#worth-by-trial), from
 * `recordBuilds`' record: the head; all builds, their median cost and how
 * many came back; a line each for the plan review, the code review, Codex,
 * the result review and the cold readers, one that ran in no build left out;
 * then the project's `trial` (`{ part, until }`) with its two halves and how
 * sure (`sureOf`), or that none is set. `owner` names the owner; `now` the day;
 * `where`, the words in the first line for whose builds these are, "in <n>
 * projects together" in `plans numbers` (decisions.md#numbers-compared).
 */
export function worthWords(
  record,
  { trial = null, owner = "the owner", now = Date.now(), where = "in this project" } = {},
) {
  const today = dayOf(now);
  const builds = Object.values(record?.builds || {})
    .filter((build) => build.built)
    .sort((x, y) => (x.built < y.built ? -1 : 1));
  const lines = [];
  if (!builds.length)
    lines.push(
      `What each review of a build costs and what it found, ${where}: no build is on record yet.`,
    );
  else {
    lines.push(
      `What each review of a build costs and what it found, ${where}, from ${dayWords(builds[0].built)} to ${dayWords(builds.at(-1).built)} (${plural(builds.length, "build")} on record). A build came back when, within seven days of its push, its checks failed on GitHub, a later plan fixed a fault in what the build made, or ${owner} asked for what it made to be changed.`,
    );
    const old = builds.filter((build) => counted(build, today));
    const causes = old.map(backBy);
    const by = (cause) => causes.filter((set) => set.has(cause)).length;
    const cost = median(builds.filter((b) => b.cost).map((b) => b.cost.all));
    lines.push(
      `All builds: a whole build cost ${dollars(cost)} at the median. Of the ${old.length} pushed more than seven days ago, ${causes.filter((set) => set.size).length} came back: ${by("run")} by failed checks, ${by("later")} by a fault found later, ${by("owner")} on ${owner}'s word. ${plural(builds.length - old.length, "newer build is", "newer builds are")} not among the ${old.length} yet.`,
    );
    for (const review of REVIEWS) {
      const line = reviewLine(builds, review);
      if (line) lines.push(line);
    }
    const cold = coldLine(builds);
    if (cold) lines.push(cold);
  }
  if (!trial) {
    lines.push("No trial is set here: no review is left out of any build at random.");
    return lines;
  }
  const half = (arm) => inTrial(builds, trial, arm);
  const { with: kept, without: left } = trialScore(builds, trial, now);
  const costs = ["with", "without"].map((arm) =>
    median(
      half(arm)
        .filter((b) => b.cost)
        .map((b) => b.cost.all),
    ),
  );
  const paid = costs.every((c) => c !== null)
    ? `; a whole build cost ${dollars(costs[0])} with the review and ${dollars(costs[1])} without, at the median`
    : "";
  lines.push(
    `Trial of ${partName(trial.part, { lower: true })}, left out at random of half of the builds of ${SMALL + 1} to ${TRIAL_MOST} changed lines that touch no sensitive path, until ${dayYear(trial.until)}: with the review ${kept.back} of ${plural(kept.n, "build")} came back, without it ${left.back} of ${left.n}${paid}.`,
    sureOf(kept.back, kept.n, left.back, left.n, trial.part).words,
  );
  return lines;
}
