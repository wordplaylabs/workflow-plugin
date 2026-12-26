// **A small build runs the plan review alone** (docs/workflow.md;
// decisions.md#reviews-by-size): which of the project's reviews a build
// runs, decided from its diff and its plan by `plans reviews <start>
// <plan> [<plan> …]`, so no agent judges a build's size and "Built" records the line it printed.
// Read-only: it runs `git diff` and reads nothing else.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { basename } from "node:path";
import { dayYear } from "./chat-logs.mjs";
import { globToRegExp } from "./project.mjs";

/**
 * The most lines, added and deleted together, a small build changes. Measured
 * on 840 built plans of two projects: at 30 or fewer 74 percent of Codex's runs
 * and 63 percent of the code review's fixed nothing, and a fixed finding of the
 * code review cost $1.68 against $0.50 above it; from 31 lines on every review
 * pays.
 */
export const SMALL = 30;

/**
 * The most lines a build a trial draws a lot for changes
 * (decisions.md#worth-by-trial): half of this project's builds past small are
 * under it, and both reviews find most on the largest builds.
 */
export const TRIAL_MOST = 300;

/** The reviews a small build leaves out; the rest of the list runs. */
const LEFT_SMALL = ["code-review", "codex"];

/** Lockfiles, counted by no review: what they change is the install's, not the plan's. */
const LOCKFILES = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock"];

/** A path whose lines are not counted: the queue's plans, a lockfile or a snapshot. */
function uncounted(path) {
  const name = basename(path);
  return (
    path.startsWith("plans/") ||
    LOCKFILES.includes(name) ||
    name.endsWith(".lock") ||
    name.endsWith(".snap")
  );
}

/**
 * Whether a plan's `## The words` section holds a table row under its
 * header row and its `|---` row: a string the plan adds or changes. A
 * sentence there saying no string changes has none.
 */
export function changesWords(planText) {
  const text = planText.replace(/\r\n?/g, "\n");
  const section = /^## The words[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text)?.[1] ?? "";
  const lines = section.split("\n").map((line) => line.trim());
  const rule = lines.findIndex((line) => /^\|\s*:?-{3,}/.test(line));
  return rule > 0 && lines.slice(rule + 1).some((line) => line.startsWith("|"));
}

/** Whether a glob of `globs` matches `path`, as the edit-time hook reads `ui`. */
const matched = (globs, path) => globs.some((glob) => globToRegExp(glob).test(path));

/**
 * The line a plan asks for the result review by, above its first section
 * (decisions.md#result-review); the caller passes that part of the plan.
 */
export const asksResult = (head) => /^Result review:[ \t]+\S/m.test(head);

/**
 * A plan's half of a trial (decisions.md#worth-by-trial): `without` when the
 * first byte of the SHA-256 of `<part> <until> <plan's path>` is even, else
 * `with`, so the same plan gets the same half at every call and nothing is
 * stored.
 */
export function armOf({ part, until }, plan) {
  const first = createHash("sha256").update(`${part} ${until} ${plan}`).digest()[0];
  return first % 2 === 0 ? "without" : "with";
}

/** A plan that changes another person's part carries this line (docs/handing-on.md). */
const TOUCHES = /^Touches .*'s part \(/m;

/**
 * Whether a trial draws a lot for this build: a trial is set and `today` is
 * not after its last day; every review runs only by the build's size, a `ui`
 * path or a changed string, with no sensitive path; more than `SMALL` and at
 * most `TRIAL_MOST` lines changed; the list names the part; and every plan was
 * read, asks for no result review and touches no other person's part.
 */
function drawn({ trial, today, sorted, plans, asked }) {
  return Boolean(
    trial &&
    today &&
    today <= trial.until &&
    ["size", "ui", "words"].includes(sorted.why) &&
    !sorted.sensitive &&
    sorted.lines > SMALL &&
    sorted.lines <= TRIAL_MOST &&
    sorted.run.includes(trial.part) &&
    !asked &&
    plans.every(({ text }) => text != null && !TOUCHES.test(text)),
  );
}

/**
 * **Which reviews a build runs** (decisions.md#reviews-by-size), the first
 * rule that holds deciding, on the project's list without `result`: the
 * list as it is when it has no plan review or nothing a small build leaves
 * out (`project`); every review when
 * the diff from `start` cannot be read (`unread`), a counted file is not text
 * (`binary`), a counted path is a `ui` or a `sensitive` one (`ui`,
 * `sensitive`), the plan cannot be read (`noplan`) or changes a string
 * (`words`), or more than `SMALL` lines changed (`size`); else the list
 * without the code review and Codex (`small`). `plans` is the build's one plan,
 * or a group's in order, sorted as one build by its whole diff
 * (decisions.md#group-is-one-build): `{ path, text, asked }` each, `text` null
 * when it could not be read; what one of them has, the build has. Then `result` runs last, whatever the build's size,
 * when the project's list names it and a plan `asked` for it by its
 * `Result review:` line (decisions.md#result-review). `{ run, left, lines,
 * files, why, path, said, result }`: `path` the file that decided, `said`
 * git's message on a failed read, `result` "runs" (named and asked), "off"
 * (asked, not named), "alone" (the list is `result` only, not asked) or "".
 * Under the project's `trial` (`{ part, until }`, decisions.md#worth-by-trial)
 * a build `drawn` for gets its half by `armOf` from the first plan's path, and
 * `without` moves the part from `run` to `left`; `trial` is then `{ part,
 * until, arm }`, else null. `count` is how many plans. `today` is `yyyy-mm-dd`.
 */
export function reviewsOf({ root, start, plans, project, trial = null, today = "" }) {
  const asked = plans.some((plan) => plan.asked);
  const named = project.reviews.includes("result");
  const others = project.reviews.filter((one) => one !== "result");
  const result = named ? (asked ? "runs" : others.length ? "" : "alone") : asked ? "off" : "";
  const sorted = sortReviews({
    root,
    start,
    plans,
    list: others,
    project,
  });
  const lot = drawn({ trial, today, sorted, plans, asked })
    ? { part: trial.part, until: trial.until, arm: armOf(trial, plans[0].path) }
    : null;
  const run = lot?.arm === "without" ? sorted.run.filter((one) => one !== lot.part) : sorted.run;
  const { sensitive: _sensitive, ...rest } = sorted;
  return {
    ...rest,
    run: result === "runs" ? [...run, "result"] : run,
    left: lot?.arm === "without" ? [...sorted.left, lot.part] : sorted.left,
    result,
    trial: lot,
    count: plans.length,
  };
}

/** `reviewsOf` on a list without `result`: the build's size decides. */
function sortReviews({ root, start, plans, list, project }) {
  const every = (why, more = {}) => ({
    run: list,
    left: [],
    lines: 0,
    files: 0,
    why,
    path: "",
    said: "",
    ...more,
  });
  if (!list.includes("plan") || !list.some((one) => LEFT_SMALL.includes(one)))
    return every("project");
  const diff = spawnSync(
    "git",
    ["diff", "--numstat", "--no-renames", "-z", `${start}...HEAD`, "--"],
    { cwd: root, encoding: "utf8", timeout: 30_000, maxBuffer: 64 * 1024 * 1024 },
  );
  if (diff.status !== 0)
    return every("unread", {
      said: (diff.stderr || diff.error?.message || "").replace(/\s+/g, " ").trim(),
    });
  // With -z each file is `<added>\t<deleted>\t<path>\0`; a file that is not
  // text gives `-` for both counts.
  const all = diff.stdout
    .split("\0")
    .filter(Boolean)
    .map((record) => {
      const [added, deleted, ...path] = record.split("\t");
      return { added, deleted, path: path.join("\t") };
    });
  // Nothing committed since the start: the work is not committed yet, or the
  // start is the head, and nothing says the build is small.
  if (!all.length) return every("empty");
  const changed = all.filter((one) => !uncounted(one.path));
  const files = changed.length;
  const binary = changed.find((one) => one.added === "-" || one.deleted === "-");
  if (binary) return every("binary", { files, path: binary.path });
  const lines = changed.reduce((sum, one) => sum + Number(one.added) + Number(one.deleted), 0);
  const counted = { lines, files };
  // A lockfile or a snapshot is not counted but is still matched: a snapshot
  // of a screen is a change a user sees. The queue's own plans are neither.
  for (const { path } of all.filter((one) => !one.path.startsWith("plans/"))) {
    // A sensitive path after it still bars a trial's lot.
    if (matched(project.ui, path))
      return every("ui", {
        ...counted,
        path,
        sensitive: all.some(
          (one) => !one.path.startsWith("plans/") && matched(project.sensitive, one.path),
        ),
      });
    if (matched(project.sensitive, path)) return every("sensitive", { ...counted, path });
  }
  const missing = plans.find(({ text }) => text == null);
  if (missing) return every("noplan", { ...counted, path: missing.path });
  if (plans.some(({ text }) => changesWords(text))) return every("words", counted);
  if (lines > SMALL) return every("size", counted);
  return {
    run: list.filter((one) => !LEFT_SMALL.includes(one)),
    left: list.filter((one) => LEFT_SMALL.includes(one)),
    ...counted,
    why: "small",
    path: "",
    said: "",
  };
}

const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * The one line `plans reviews` prints and "Built" carries, for `reviewsOf`'s
 * result; `start` as given.
 *
 * It begins `Reviews:`, names the reviews that run and why (the build is
 * small, or what about it is not), says when a trial leaves one out by lot,
 * and whether the result review was asked for. A group's says "these <n> plans
 * together" where one plan's says "this build".
 */
export function reviewsWords(result, { start = "" } = {}) {
  const many = result.count > 1;
  const asks = many ? "one of the plans asks" : "the plan asks";
  if (result.result === "alone")
    return `Reviews: none. The list under reviews: in .claude/workflow.md names only the result review, which judges what a build gives the person who asked, and ${many ? "none of the plans has a" : "the plan has no"} line beginning "Result review:" to ask for it.`;
  const asked = {
    runs: ` The result review, which judges what the build gives the person who asked, is among them: ${asks} for it by a line beginning "Result review:".`,
    off: ` The result review, which judges what the build gives the person who asked, does not run: ${asks} for it by a line beginning "Result review:", but the list under reviews: in .claude/workflow.md does not name it.`,
  };
  if (result.trial?.arm === "without")
    return `Reviews: ${result.run.length ? result.run.join(", ") : "none"}. ${countsWords(result)}. ${partName(result.trial.part)} is left out of ${buildWords(result)}.${trialWords(result.trial)}`;
  const trial = result.trial
    ? ` ${partName(result.trial.part)} runs on ${buildWords(result)}.${trialWords(result.trial)}`
    : "";
  return `${sortedWords(result, { start })}${trial}${asked[result.result] ?? ""}`;
}

/** What was built, inside a sentence: one plan's build, or a group's plans. */
const buildWords = ({ count }) => (count > 1 ? `these ${count} plans together` : "this build");

/** The lines and files changed, and by how many plans when several. */
const countsWords = ({ lines, files, count }) =>
  `${plural(lines, "line")} added or deleted in ${plural(files, "file")}${count > 1 ? ` by ${count} plans together` : ""}`;

/**
 * A trial's part (decisions.md#worth-by-trial), at a sentence's start;
 * `lower` lower-cases it inside a sentence, and `first`, where a line first
 * names it, says what Codex is.
 */
export function partName(part, { lower = false, first = true } = {}) {
  const codex = first ? "Codex's review (by a model that is not Claude)" : "Codex's review";
  const name = part === "codex" ? codex : "The code review";
  return lower ? name.replace(/^The /, "the ") : name;
}

/** The sentence a `Reviews:` line under a trial ends with. */
function trialWords({ until }) {
  return ` Until ${dayYear(until)} that review is left out, at random, of half of the builds of ${SMALL + 1} to ${TRIAL_MOST} changed lines that touch no path listed as sensitive in .claude/workflow.md (paths where every review always runs), so that the command "plans worth" can say what the review is worth.`;
}

/** `reviewsWords`'s line as the build's size decides it, before the result review's sentence. */
function sortedWords(result, { start }) {
  const { run, left, why, said, count } = result;
  const many = count > 1;
  const build = buildWords(result);
  // One line, whatever a file's name holds.
  const path = result.path.replace(/[\r\n]+/g, " ");
  const head = `Reviews: ${run.length ? run.join(", ") : "none"}.`;
  const counts = countsWords(result);
  const commit = (/^[0-9a-f]{8,40}$/.test(start) ? start.slice(0, 7) : start).replace(
    /[\r\n]+/g,
    " ",
  );
  switch (why) {
    case "project":
      return run.length
        ? `${head} Every review .claude/workflow.md names runs, whatever the build's size.`
        : `${head} .claude/workflow.md names no review.`;
    case "unread":
      return `${head} Every review runs: the changes since commit ${commit}, where ${build} began, could not be read.${said ? ` Git said: ${said}` : ""}`;
    case "empty":
      return `${head} Every review runs: nothing has changed since commit ${commit}, where ${build} began; commit the build's work before running plans reviews.`;
    case "binary":
      return `${head} Every review runs: ${path} is not text, so the lines changed cannot be counted.`;
    case "ui":
      return `${head} Every review runs: ${counts}, and ${path} is part of what a user sees on screen (the ui list in .claude/workflow.md).`;
    case "sensitive":
      return `${head} Every review runs: ${counts}, and ${path} is listed as sensitive (the sensitive list in .claude/workflow.md).`;
    case "noplan":
      return `${head} Every review runs: ${path} could not be read, so whether ${many ? "that" : "the"} plan changes wording a user reads is not known.`;
    case "words":
      return `${head} Every review runs: ${counts}, and ${many ? "one of the plans" : "the plan"} asks for a change to wording a user reads.`;
    case "size":
      return `${head} Every review runs: ${counts}, and a small build changes ${SMALL} lines at most.`;
    default:
      return `${head}${run.length === 1 ? " Only the review of the build against its plan runs." : ""} ${many ? `These ${count} plans together are` : "This build is"} small: ${counts}, no changed file is part of what a user sees on screen or listed as sensitive (the ui and sensitive lists in .claude/workflow.md), and ${many ? "none of the plans asks for a" : "the plan asks for no"} change to wording a user reads. ${left.join(" and ")} ${left.length === 1 ? "is" : "are"} left out.`;
  }
}
