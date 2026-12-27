// **What every project shows changes the plugin; what one shows changes its
// setup** (docs/workflow.md; decisions.md#numbers-compared): each project's
// weekly numbers written to one folder on its machine, which a sync the owner
// sets up carries between machines, and `plans numbers`' comparison of every
// project's. The plugin sends nothing and names no server. No model call.

import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  FEW_BUILDS,
  dayOf,
  dayStart,
  daysBefore,
  dayWords,
  dollars,
  median,
  thousands,
} from "./chat-logs.mjs";
import { inputsOf, measure } from "./cost.mjs";
import { SMALL, TRIAL_MOST, partName } from "./reviews.mjs";
import { readJson, writeJson } from "./store.mjs";
import { timesOf } from "./times.mjs";
import { SIGNALS, pastLimit, recommendedShare } from "./tokens.mjs";
import { trialScore, worthWords } from "./worth.mjs";

/** The file's form; a file of another is passed over. */
const VERSION = 1;
/** The most bytes a file holds, which the sync carries no more than. */
export const MOST_BYTES = 4_000_000;
/** A week counts when it ended within this many days of today. */
const COUNTED_DAYS = 28;
/** A project is judged once this many of its weeks count. */
const JUDGED_WEEKS = 2;
const MINUTE = 60_000;

/** The folder every project of this machine writes its numbers to. */
export function poolDir(env = process.env) {
  return env.WORKFLOW_NUMBERS || join(homedir(), ".claude", "workflow-numbers");
}

/**
 * A name as the sync carries it: each run of characters other than letters,
 * digits, dots, underscores and hyphens made a hyphen, dots at the start taken
 * off, cut to `most` characters, `unnamed` when nothing is left.
 */
export function placeName(name, most) {
  const clean = String(name ?? "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^\.+/, "")
    .slice(0, most);
  return clean || "unnamed";
}

/** Where a project's file of one machine is kept under `dir`'s `mine/`. */
export function poolPath(dir, project, machine) {
  return join(
    dir,
    "mine",
    placeName(String(project ?? "").toLowerCase(), 100),
    `${placeName(machine, 95)}.json`,
  );
}

/** Whether a string names a plan's file. */
const PLAN_PATH = /(?:^|[\s/(`"'])plans\/[^\s]*\.md\b/;

/** A value with every string that names a plan's path taken out, and every key that does. */
function withoutPlans(value) {
  if (Array.isArray(value))
    return value
      .filter((one) => !(typeof one === "string" && PLAN_PATH.test(` ${one}`)))
      .map(withoutPlans);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([key, one]) =>
          !PLAN_PATH.test(` ${key}`) && !(typeof one === "string" && PLAN_PATH.test(` ${one}`)),
      )
      .map(([key, one]) => [key, withoutPlans(one)]),
  );
}

/**
 * The plans of a build's group as numbers, the same in each of its builds and
 * in every file of the project, so a trial still counts the group once, and
 * each plan of it once by its own (`member`)
 * (decisions.md#group-is-one-build) and no plan is named.
 */
const groupNumbers = (project, plans) =>
  plans.map((plan) =>
    parseInt(createHash("sha256").update(`${project} ${plan}`).digest("hex").slice(0, 12), 16),
  );

/**
 * A week's builds as `timesOf` gives them, made numbers: `grouped` and
 * `aloneSmall`, the median minutes of a group's plans and of the small plans
 * built alone (decisions.md#grouped-beside-small-alone), null with none, and
 * `each`, every plan's of the two, from which weeks are added.
 */
function timesSaid({ builds }) {
  const pushed = builds.filter((one) => one.push);
  const tenth = (minutes) => Math.round(10 * minutes) / 10;
  const minutes = (list) => list.map((one) => tenth(one.minutes));
  const each = {
    grouped: minutes(pushed.filter((one) => one.grouped)),
    aloneSmall: minutes(pushed.filter((one) => !one.grouped && one.small)),
  };
  return {
    started: builds.length,
    pushed: pushed.length,
    minutes: minutes(pushed),
    grouped: median(each.grouped),
    aloneSmall: median(each.aloneSmall),
    each,
    shell: pushed.reduce((sum, one) => sum + one.shell, 0),
    total: pushed.reduce((sum, one) => sum + one.minutes * MINUTE, 0),
  };
}

/**
 * **This project's file on this machine**: `{ v, project, machine, at,
 * weeks, builds, trial }`. `weeks`, one a review `.claude/tokens.json` under
 * `root` keeps, `{ since, until, numbers, flags, times, chats }`, `times` and
 * `chats` measured in `dirs` (the folders of the project's chat logs) when a
 * week is first sent and taken from `last`, the file last written, after;
 * `builds`, each entry of `.claude/builds.json` with no plan's path, the plans
 * of its group as numbers (`groupNumbers`); `trial`, the project file's
 * (`trialOf`'s), or null. `small` says whether a build's plan is small, for
 * `timesOf`; the dollars of the small plans are in the review's `numbers`.
 */
export function poolFile({
  root,
  dirs = [],
  last = null,
  now = Date.now(),
  project,
  machine,
  trial = null,
  small,
}) {
  const reviews = readJson(join(root, ".claude", "tokens.json"))?.reviews;
  const kept = (Array.isArray(reviews) ? reviews : []).filter(
    (one) => one?.since && one.until && one.numbers,
  );
  const before = new Map(
    (Array.isArray(last?.weeks) ? last.weeks : []).map((week) => [
      `${week.since} ${week.until}`,
      week,
    ]),
  );
  const fresh = kept.filter((one) => !before.get(`${one.since} ${one.until}`)?.times);
  // Each chat measured once, from the first day of the first week not sent yet.
  const since = fresh.map((one) => one.since).sort()[0];
  const rows = since ? dirs.flatMap((dir) => measure(dir, { since })) : [];
  const weeks = kept.map((one) => {
    const old = before.get(`${one.since} ${one.until}`);
    const from = dayStart(one.since);
    const end = dayStart(daysBefore(dayStart(one.until), -1));
    return {
      since: one.since,
      until: one.until,
      numbers: one.numbers,
      flags: one.flags || [],
      times: old?.times || timesSaid(timesOf(dirs, { since: one.since, until: one.until, small })),
      chats: old?.chats || inputsOf(rows.filter((row) => row.start >= from && row.start < end)),
    };
  });
  const record = readJson(join(root, ".claude", "builds.json"));
  const builds = Object.values(
    record?.builds && typeof record.builds === "object" ? record.builds : {},
  ).map((one) =>
    withoutPlans(
      Array.isArray(one?.together)
        ? {
            ...one,
            together: groupNumbers(project, one.together),
            member: groupNumbers(project, [one.plan])[0],
          }
        : one,
    ),
  );
  return { v: VERSION, project, machine, at: now, weeks, builds, trial: trial || null };
}

/** A file's bytes as JSON. */
const bytesOf = (value) => Buffer.byteLength(JSON.stringify(value));

/**
 * **A project's file kept in the folder**: written to
 * `<dir>/mine/<project>/<machine>.json`, the folders made; over `MOST_BYTES`,
 * its oldest builds left out until it fits; not written when it equals the
 * one there but for `at`. The path, and whether it was written.
 */
export function keepPool({ file, dir }) {
  const path = poolPath(dir, file.project, file.machine);
  let kept = file;
  let size = bytesOf(kept);
  if (size > MOST_BYTES) {
    const builds = [...file.builds].sort((a, b) =>
      (a?.built || "") < (b?.built || "") ? -1 : (a?.built || "") > (b?.built || "") ? 1 : 0,
    );
    let drop = 0;
    while (size > MOST_BYTES && drop < builds.length) {
      size -= bytesOf(builds[drop]) + 1;
      drop++;
    }
    kept = { ...file, builds: builds.slice(drop) };
  }
  const old = readJson(path);
  if (old && JSON.stringify({ ...old, at: 0 }) === JSON.stringify({ ...kept, at: 0 }))
    return { path, written: false };
  writeJson(path, kept);
  return { path, written: true };
}

/**
 * **Every project's files in the folder**: `{ files, fetched }`, `files` each
 * `<project>/<machine>.json` under `all/` and `mine/`, the newer `at` where
 * both hold one place, a file that is no JSON or of another form passed over;
 * `fetched`, the `at` of `all/fetched.json`, which the sync writes after a
 * complete fetch, or null.
 */
export function readPool({ dir }) {
  const places = new Map();
  for (const side of ["all", "mine"]) {
    let projects = [];
    try {
      projects = readdirSync(join(dir, side), { withFileTypes: true }).filter((one) =>
        one.isDirectory(),
      );
    } catch {
      continue;
    }
    for (const project of projects) {
      let names = [];
      try {
        names = readdirSync(join(dir, side, project.name)).filter((name) => name.endsWith(".json"));
      } catch {
        continue;
      }
      for (const name of names) {
        const file = readJson(join(dir, side, project.name, name));
        if (!file || typeof file !== "object" || file.v !== VERSION || !file.project) continue;
        const place = `${project.name}/${name}`;
        const there = places.get(place);
        if (!there || (Number(file.at) || 0) >= (Number(there.at) || 0)) places.set(place, file);
      }
    }
  }
  const fetched = Number(readJson(join(dir, "all", "fetched.json"))?.at) || null;
  return { files: [...places.values()], fetched };
}

const sum = (list, f) => list.reduce((a, one) => a + (Number(f(one)) || 0), 0);

/**
 * A set of weeks' numbers added (decisions.md#numbers-compared): dollars and
 * plans summed; a share weighted by each week's dollars, over the weeks that
 * hold it (a signal renamed or new is in no older week); `longAlone` by the
 * plans built, over the weeks that hold a number for it (one kept as `long`,
 * or one of too few builds, holds none); `commands` from its two sums; the
 * first turn and a chat's turns the median of the weeks' medians, by agent; a
 * build's minutes the median of them all; the wait on a shell command its
 * milliseconds over the builds'; `grouped` and `aloneSmall`, the plans built in
 * a group and the small ones built alone (decisions.md#group-shared-equally,
 * decisions.md#grouped-beside-small-alone), each `{ plans, minutes, dollars }`,
 * the dollars a plan's average and the minutes the median of them all, over the
 * weeks that hold that side (one kept as `alone`, of every size, is no
 * `aloneSmall`), null for under `FEW_BUILDS` minutes of `aloneSmall`; `questions`, the
 * questions put to the owner summed over the weeks that count them, and how
 * many `weeks` those are.
 */
export function weeksAdded(weeks) {
  const total = sum(weeks, (w) => w.numbers?.total);
  const pushed = sum(weeks, (w) => w.numbers?.pushed);
  const planned = sum(weeks, (w) => w.numbers?.planned);
  const signals = {};
  for (const signal of SIGNALS) {
    const key = signal.key;
    if (key === "buildChange") continue;
    if (signal.unit === "share") {
      const held = weeks.filter((w) => typeof w.numbers?.signals?.[key] === "number");
      const of = sum(held, (w) => w.numbers.total);
      signals[key] = of ? sum(held, (w) => w.numbers.signals[key] * w.numbers.total) / of : null;
    } else if (key === "longAlone") {
      const held = weeks.filter((w) => typeof w.numbers?.signals?.[key] === "number");
      const of = sum(held, (w) => w.numbers.pushed);
      signals[key] = of ? sum(held, (w) => w.numbers.signals[key] * w.numbers.pushed) / of : null;
    } else if (key === "commands") {
      const counted = weeks.filter((w) => w.numbers?.counts);
      const calls = sum(counted, (w) => w.numbers.counts.withCalls);
      signals[key] = calls ? sum(counted, (w) => w.numbers.counts.commands) / calls : null;
    } else if (key === "firstTurn")
      signals[key] = {
        executor: median(weeks.map((w) => w.numbers?.signals?.firstTurn?.executor)),
        planner: median(weeks.map((w) => w.numbers?.signals?.firstTurn?.planner)),
      };
  }
  const times = weeks.map((w) => w.times).filter(Boolean);
  const buildTime = sum(times, (t) => t.total);
  const side = (key) => {
    const held = weeks.filter((w) => w.numbers?.[key]);
    const plans = sum(held, (w) => w.numbers[key].plans);
    const spent = sum(held, (w) => w.numbers[key].plans * w.numbers[key].dollars);
    const minutes = held.flatMap((w) => w.times?.each?.[key] ?? []);
    // Plans are counted by their push and minutes by their start, so a week can
    // hold fewer minutes than plans.
    const few = key === "aloneSmall" && minutes.length < FEW_BUILDS;
    return {
      plans,
      minutes: few ? null : median(minutes),
      dollars: plans ? spent / plans : null,
    };
  };
  const asking = weeks.filter((w) => w.numbers?.counts?.questions);
  const put = (key) => sum(asking, (w) => w.numbers.counts.questions[key]);
  return {
    total,
    pushed,
    planned,
    build: pushed ? sum(weeks, (w) => w.numbers?.agents?.executor) / pushed : null,
    plan: planned ? sum(weeks, (w) => w.numbers?.agents?.planner) / planned : null,
    minutes: median(times.flatMap((t) => (Array.isArray(t.minutes) ? t.minutes : []))),
    shell: buildTime ? sum(times, (t) => t.shell) / buildTime : null,
    grouped: side("grouped"),
    aloneSmall: side("aloneSmall"),
    turns: {
      executor: median(weeks.map((w) => w.chats?.executor?.turns)),
      planner: median(weeks.map((w) => w.chats?.planner?.turns)),
    },
    signals,
    questions: {
      // Two machines' numbers of one week are one week of his answers.
      weeks: new Set(asking.map((w) => w.until)).size,
      asked: put("asked"),
      answered: put("answered"),
      recommended: put("recommended"),
    },
  };
}

/**
 * **The comparison** of every project's files (decisions.md#numbers-compared):
 * `{ projects, all, from, to }`, `projects` each `{ name, machines, weeks,
 * measuredWeeks, numbers, builds, trial }`, `measuredWeeks` the weeks that hold
 * a number for each signal, by its key; a project being every file of one
 * `project` and its weeks those that ended within 28 days of `now`, on any of
 * its machines; a project other than `project` with none left out. `all`, every
 * listed project's weeks added; `from` and `to`, the first and last week's end.
 */
export function poolOf(files, { now = Date.now(), project = "" } = {}) {
  const today = dayOf(now);
  const oldest = daysBefore(dayStart(today), COUNTED_DAYS);
  const byName = new Map();
  // A week or a build two files of one project both hold is counted once, the
  // newest file's: a checkout whose machine was renamed (a container's
  // hostname changes when it is rebuilt) leaves its old file behind. Within
  // one file, two equal builds are two builds.
  const seen = new Set();
  const keyOf = (project, value) => `${project}\n${JSON.stringify(value)}`;
  const once = (project, value, adding) => {
    const key = keyOf(project, value);
    if (seen.has(key)) return false;
    adding.add(key);
    return true;
  };
  const newest = [...files].sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
  for (const file of newest) {
    const adding = new Set();
    const one = byName.get(file.project) || {
      name: file.project,
      machines: new Set(),
      weeks: [],
      builds: [],
      trial: null,
      at: -1,
    };
    for (const week of Array.isArray(file.weeks) ? file.weeks : [])
      if (
        week?.until &&
        week.until > oldest &&
        week.until <= today &&
        week.numbers &&
        once(file.project, { since: week.since, until: week.until, numbers: week.numbers }, adding)
      ) {
        one.weeks.push(week);
        one.machines.add(file.machine);
      }
    for (const build of Array.isArray(file.builds) ? file.builds : [])
      if (once(file.project, build, adding)) one.builds.push(build);
    for (const key of adding) seen.add(key);
    // The newest file says the project's trial.
    if ((Number(file.at) || 0) > one.at) {
      one.at = Number(file.at) || 0;
      one.trial = file.trial || null;
    }
    byName.set(file.project, one);
  }
  if (project && !byName.has(project))
    byName.set(project, {
      name: project,
      machines: new Set(),
      weeks: [],
      builds: [],
      trial: null,
    });
  const projects = [...byName.values()]
    .filter((one) => one.weeks.length || one.name === project)
    .map((one) => ({
      name: one.name,
      machines: one.machines.size,
      weeks: one.weeks.length,
      measuredWeeks: Object.fromEntries(
        SIGNALS.map((signal) => [
          signal.key,
          one.weeks.filter((week) => measuredIn(signal, week)).length,
        ]),
      ),
      numbers: weeksAdded(one.weeks),
      builds: one.builds,
      trial: one.trial,
      own: one.name === project,
    }))
    .sort((a, b) => (a.own !== b.own ? (a.own ? -1 : 1) : b.numbers.total - a.numbers.total));
  const weeks = [...byName.values()].flatMap((one) => one.weeks);
  const ends = weeks.map((w) => w.until).sort();
  return { projects, all: weeksAdded(weeks), from: ends[0] || today, to: ends.at(-1) || today };
}

/** Names joined with commas and "and". */
function joined(names) {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

const plansOf = (n, what) => `${n} plan${n === 1 ? "" : "s"} ${what}`;
const tokens = (n) => thousands(Math.round(n / 100) * 100);

/** A signal's number as `signalLine` writes it, null when not measured. */
function valueWords(signal, value) {
  if (signal.unit === "tokens") {
    const who = ["executor", "planner"].filter((agent) => typeof value?.[agent] === "number");
    if (!who.length) return null;
    return who.map((agent) => `${tokens(value[agent])} for ${agent}s`).join(" and ");
  }
  if (typeof value !== "number") return null;
  if (signal.unit === "share") return `${value.toFixed(1)}%`;
  return value.toFixed(2);
}

/** A signal's limit as `signalLine` writes it. */
function limitWords(signal) {
  if (signal.unit === "share") return `${signal.limit}%`;
  if (signal.unit === "tokens") return `${thousands(signal.limit)} for each`;
  return signal.atLeast ? `at least ${signal.limit}` : `${signal.limit}`;
}

/**
 * Whether a week measured a signal: it holds a number for it, or, for
 * `commands`, its two sums, which weeks written before `counts` was kept do not.
 */
const measuredIn = (signal, week) =>
  signal.key === "commands"
    ? !!week.numbers.counts
    : valueWords(signal, week.numbers.signals?.[signal.key]) !== null;

/** The weeks a project measured a signal in. */
const weeksFor = (signal, one) => one.measuredWeeks[signal.key];

/**
 * Which of the five cases a signal's line ends with: `alone`, fewer than two
 * projects measured it; `early`, fewer than two of those judged; `none`, no
 * judged project past its limit; `all`, every judged one past it; `some`, the
 * rest. `past` and `within`, the judged projects' names on each side; for
 * `alone`, `pastThere`, whether the one measured project is past its limit,
 * however many weeks it has.
 */
export function signalCase(signal, projects) {
  const measured = projects.filter((one) => valueWords(signal, one.numbers.signals[signal.key]));
  const judged = measured.filter((one) => weeksFor(signal, one) >= JUDGED_WEEKS);
  const past = judged.filter((one) => pastLimit(signal, one.numbers.signals[signal.key]));
  const names = (list) => list.map((one) => one.name);
  const within = judged.filter((one) => !past.includes(one));
  const said = { measured: names(measured), past: names(past), within: names(within) };
  if (measured.length < 2) {
    const pastThere = measured.some((one) => pastLimit(signal, one.numbers.signals[signal.key]));
    return { case: "alone", ...said, pastThere };
  }
  if (judged.length < 2) return { case: "early", ...said };
  if (!past.length) return { case: "none", ...said };
  if (!within.length) return { case: "all", ...said };
  return { case: "some", ...said };
}

/** A signal's line, with the sentence of its case. */
function signalWords(signal, projects, all) {
  const values = projects
    .map((one) => {
      const value = valueWords(signal, one.numbers.signals[signal.key]);
      if (!value) return null;
      return `${one.name} ${value}${weeksFor(signal, one) === 1 ? " (from 1 week only)" : ""}`;
    })
    .filter(Boolean);
  const together = valueWords(signal, all.signals[signal.key]);
  const limit = `limit ${limitWords(signal)}`;
  // A week written before the number was kept has none: `counts`, for commands.
  if (!values.length) return `${signal.name}: not measured in any project's weeks yet (${limit}).`;
  const head = `${signal.name}: ${values.join(", ")}, all together ${together} (${limit}).`;
  const one = signalCase(signal, projects);
  const ends = {
    alone: `Only ${one.measured[0]} measured it, so there is nothing to compare it with; it is ${one.pastThere ? "past" : "within"} its limit there.`,
    early:
      "Too early to say: a project is judged once it has two weeks of numbers, and fewer than two projects have them.",
    none: "Within its limit in every project.",
    all: "Past its limit in every project, which points at the workflow itself and not at one project: the fix would be in the workflow plugin.",
    some: `Past its limit in ${joined(one.past)} and within it in ${joined(one.within)}, which points at something set up differently in ${joined(one.past)}: the fix would be in the setup of ${joined(one.past)}. What in a project's setup moves this number, and so where to look (.claude/workflow.md is the project's file of settings for the workflow): ${signal.setup}.`,
  };
  return `${head} ${ends[one.case]}`;
}

/** What a set of weeks spent and how its builds ran, after a project's name. */
function spentWords(n) {
  const built = n.pushed
    ? `${plansOf(n.pushed, "built")} at $${(n.build || 0).toFixed(2)} each`
    : plansOf(0, "built");
  const written = n.planned
    ? `${plansOf(n.planned, "written")} at $${(n.plan || 0).toFixed(2)} each`
    : plansOf(0, "written");
  const time =
    n.minutes === null
      ? ""
      : `; building a plan took ${Math.round(n.minutes)} minutes at the median, from the start of the work to its first push${n.grouped.plans ? " (a plan built in a group counts its equal share of the group's time)" : ""}, and for ${Math.round(100 * (n.shell || 0))}% of all that building time the executor was waiting for a shell command to end`;
  return `${dollars(n.total)} spent; ${built} and ${written}${time}.`;
}

/** A project's line, with the questions its owner was asked when a week counts them. */
function projectWords(one, owner) {
  if (!one.weeks) return `${one.name} (no week yet).`;
  const weeks = `${one.weeks} week${one.weeks === 1 ? "" : "s"}`;
  const machines = one.machines > 1 ? `, ${one.machines} machines` : "";
  const asked = one.numbers.questions;
  const questions = asked.weeks
    ? ` Questions put to ${owner}: on average ${Math.round(asked.answered / asked.weeks)} answered a week, and in ${recommendedShare(asked)} he chose the option marked as recommended.`
    : "";
  return `${one.name} (${weeks}${machines}): ${spentWords(one.numbers)}${questions}`;
}

/**
 * A project's two rows, its plans built in a group and the small ones built
 * alone (decisions.md#grouped-beside-small-alone); none for a project whose
 * weeks hold no group.
 */
function sidesWords({ name, numbers: { grouped, aloneSmall } }) {
  if (!grouped.plans) return [];
  const each = ({ dollars: cost, minutes }) =>
    `average $${cost.toFixed(2)} a plan${minutes === null ? "" : `, median ${Math.round(minutes)} minutes`}.`;
  const n = aloneSmall.plans;
  const small = `${name}, alone: ${n} ${n === 1 ? "short plan or fix" : "short plans and fixes"}`;
  return [
    `${name}, grouped: ${plansOf(grouped.plans, "built in groups")}, each counted at an equal share of its group's cost and time: ${each(grouped)}`,
    n < FEW_BUILDS
      ? `${small}, too few to compare.`
      : `${small} built one at a time (the only kinds grouped): ${each(aloneSmall)}`,
  ];
}

/** The chats' line: each project's median turns a chat, by agent. */
function chatsWords(projects) {
  const agent = (key) =>
    projects
      .filter((one) => typeof one.numbers.turns[key] === "number")
      .map((one) => `${one.name} ${Math.round(one.numbers.turns[key])}`)
      .join(", ");
  const parts = [
    ["An executor", agent("executor")],
    ["A planner", agent("planner")],
  ].filter(([, said]) => said);
  if (!parts.length) return null;
  return `How many replies an agent gave in one chat, at the median. ${parts.map(([who, said]) => `${who}: ${said}.`).join(" ")}`;
}

/**
 * The trial shared by two projects or more: `{ part, until, projects }`, the
 * review most of them try, its latest last day, and their names; or null.
 *
 * Those projects' builds are added into one result, beside each one's counts.
 */
function sharedTrial(projects) {
  const byPart = new Map();
  for (const one of projects) {
    if (!one.trial?.part) continue;
    const list = byPart.get(one.trial.part) || [];
    list.push(one);
    byPart.set(one.trial.part, list);
  }
  const best = [...byPart.values()]
    .filter((list) => list.length >= 2)
    .sort((a, b) => b.length - a.length)[0];
  if (!best) return null;
  const until = best
    .map((one) => one.trial.until || "")
    .sort()
    .at(-1);
  return { part: best[0].trial.part, until, projects: best };
}

/** One project's builds of a trial, each read as the shared trial's. */
function asShared(one, trial) {
  return one.builds.map((build) =>
    build?.trial?.part === trial.part &&
    (!build.trial.until || build.trial.until === one.trial.until)
      ? { ...build, trial: { ...build.trial, until: trial.until } }
      : build,
  );
}

/**
 * **`plans numbers`' lines** (decisions.md#numbers-compared), from `poolOf`'s
 * comparison: the head; with nothing `fetched`, that only this machine's
 * projects are compared; a line a project, this one first, with its two rows
 * when it built a group (`sidesWords`); all together; the chats; the signals' head and a line each; then what each review is worth,
 * every project's builds together (`worthWords`).
 */
export function numbersWords(pool, { fetched = null, owner = "the owner", now = Date.now() } = {}) {
  const listed = pool.projects.filter((one) => one.weeks);
  const lines = [
    `The numbers of ${listed.length} project${listed.length === 1 ? "" : "s"}, each one's last 4 weeks at most (${pool.from === pool.to ? `weeks ending on ${dayWords(pool.to)}` : `weeks ending between ${dayWords(pool.from)} and ${dayWords(pool.to)}`}). A plan is one change to a project: one agent, the planner, writes it and another, the executor, builds it. Once a week each project measures what its agents' chats cost (a chat is one session of one agent) and writes the result to the folder ~/.claude/workflow-numbers on its machine: numbers, dates and the names of projects and machines, and no text of any project.${fetched ? ` The other machines' numbers are those brought to that folder on ${dayWords(fetched)}.` : ""}`,
  ];
  if (!fetched)
    lines.push(
      "Only the projects on this machine are compared: nothing has brought other machines' numbers to the folder ~/.claude/workflow-numbers/all yet. The workflow plugin sends nothing anywhere; a sync that the owner sets up carries that folder between machines.",
    );
  for (const one of pool.projects) lines.push(projectWords(one, owner), ...sidesWords(one));
  // One project's line already says what all together would.
  if (listed.length > 1)
    lines.push(`All ${listed.length} projects together: ${spentWords(pool.all)}`);
  const chats = chatsWords(listed);
  if (chats) lines.push(chats);
  lines.push(
    'The numbers each project checks against a limit once a week. Each line gives each project\'s number, then the number for all projects together, then the limit. A number is past its limit when it is above the limit; where the limit reads "at least", when the number is below it. In the number for all projects together each project counts by the dollars it spent, so that number is close to the one of the project that spends most. That is why the last sentence of each line does not use that number: it holds each project against the limit by itself and counts how many are past it.',
  );
  for (const signal of SIGNALS)
    if (signal.key !== "buildChange") lines.push(signalWords(signal, listed, pool.all));
  const trial = sharedTrial(listed);
  const builds = trial
    ? listed.flatMap((one) => (trial.projects.includes(one) ? asShared(one, trial) : one.builds))
    : listed.flatMap((one) => one.builds);
  const worth = worthWords(
    { builds: Object.fromEntries(builds.map((build, i) => [i, build])) },
    {
      trial,
      owner,
      now,
      where: listed.length === 1 ? "in 1 project" : `in ${listed.length} projects together`,
    },
  );
  if (!trial) {
    worth[worth.length - 1] =
      'Right now fewer than two projects have a trial of the same review (a check of a build by another agent, left out of some builds at random to see what it is worth), so no builds of two projects are added together here. The command "plans worth", run in a project, says what each review costs and finds there.';
    return [...lines, ...worth];
  }
  const part = partName(trial.part, { lower: true, first: false });
  const each = trial.projects.map((one) => {
    const score = trialScore(asShared(one, trial), trial, now);
    return `${one.name}: with the review, ${score.with.back} of ${score.with.n} builds came back; without it, ${score.without.back} of ${score.without.n}.`;
  });
  const byProject = `The trial of ${part}, by project. In this trial ${part}, a check of a build by another agent, is left out, at random, of half of the builds of ${SMALL + 1} to ${TRIAL_MOST} changed lines, to see whether the builds that went without it need fixing more often. A build came back when that build needed fixing within seven days of its push. ${each.join(" ")}`;
  worth.splice(worth.length - 2, 0, byProject);
  return [...lines, ...worth];
}
