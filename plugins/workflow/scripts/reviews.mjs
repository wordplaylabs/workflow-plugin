// **A small build runs the plan review alone** (docs/workflow.md;
// decisions.md#reviews-by-size): which of the project's reviews a build
// runs, decided from its diff and its plan by `plans reviews <start> <plan>`,
// so no agent judges a build's size and "Built" records the line it printed.
// Read-only: it runs `git diff` and reads nothing else.
import { spawnSync } from "node:child_process";
import { basename } from "node:path";
import { globToRegExp } from "./turn-audit.mjs";

/**
 * The most lines, added and deleted together, a small build changes. Measured
 * on 840 built plans of two projects (plans/reviews-by-value.md): at 30 or
 * fewer 74 percent of Codex's runs and 63 percent of the code review's fixed
 * nothing, and a fixed finding of the code review cost $1.68 against $0.50
 * above it; from 31 lines on every review pays.
 */
export const SMALL = 30;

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

/** Whether a glob of `globs` matches `path`, as the turn audit reads `ui`. */
const matched = (globs, path) => globs.some((glob) => globToRegExp(glob).test(path));

/**
 * The line a plan asks for the result review by, above its first section
 * (decisions.md#result-review); the caller passes that part of the plan.
 */
export const asksResult = (head) => /^Result review:[ \t]+\S/m.test(head);

/**
 * **Which reviews a build runs** (decisions.md#reviews-by-size), the first
 * rule that holds deciding, on the project's list without `result`: the
 * list as it is when it has no plan review or nothing a small build leaves
 * out (`project`); every review when
 * the diff from `start` cannot be read (`unread`), a counted file is not text
 * (`binary`), a counted path is a `ui` or a `sensitive` one (`ui`,
 * `sensitive`), the plan cannot be read (`noplan`) or changes a string
 * (`words`), or more than `SMALL` lines changed (`size`); else the list
 * without the code review and Codex (`small`). `planText` is null when the
 * plan could not be read. Then `result` runs last, whatever the build's size,
 * when the project's list names it and the plan `asked` for it by its
 * `Result review:` line (decisions.md#result-review). `{ run, left, lines,
 * files, why, path, said, result }`: `path` the file that decided, `said`
 * git's message on a failed read, `result` "runs" (named and asked), "off"
 * (asked, not named), "alone" (the list is `result` only, not asked) or "".
 */
export function reviewsOf({ root, start, planText, project, asked = false }) {
  const named = project.reviews.includes("result");
  const others = project.reviews.filter((one) => one !== "result");
  const result = named ? (asked ? "runs" : others.length ? "" : "alone") : asked ? "off" : "";
  const sorted = sortReviews({
    root,
    start,
    planText,
    list: others,
    project,
  });
  return {
    ...sorted,
    run: result === "runs" ? [...sorted.run, "result"] : sorted.run,
    result,
  };
}

/** `reviewsOf` on a list without `result`: the build's size decides. */
function sortReviews({ root, start, planText, list, project }) {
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
    if (matched(project.ui, path)) return every("ui", { ...counted, path });
    if (matched(project.sensitive, path)) return every("sensitive", { ...counted, path });
  }
  if (planText == null) return every("noplan", counted);
  if (changesWords(planText)) return every("words", counted);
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

/** The one line `plans reviews` prints and "Built" carries, for `reviewsOf`'s result; `start` and `plan` as given. */
export function reviewsWords(result, { start = "", plan = "" } = {}) {
  if (result.result === "alone")
    return 'Reviews: none. The list under reviews: in .claude/workflow.md names only the result review, which judges what a build gives the person who asked, and the plan has no line beginning "Result review:" to ask for it.';
  const asked = {
    runs: ' The result review, which judges what the build gives the person who asked, is among them: the plan asks for it by a line beginning "Result review:".',
    off: ' The result review, which judges what the build gives the person who asked, does not run: the plan asks for it by a line beginning "Result review:", but the list under reviews: in .claude/workflow.md does not name it.',
  };
  return `${sortedWords(result, { start, plan })}${asked[result.result] ?? ""}`;
}

/** `reviewsWords`'s line as the build's size decides it, before the result review's sentence. */
function sortedWords(result, { start, plan }) {
  const { run, left, lines, files, why, said } = result;
  // One line, whatever a file's name holds.
  const path = result.path.replace(/[\r\n]+/g, " ");
  const head = `Reviews: ${run.length ? run.join(", ") : "none"}.`;
  const counts = `${plural(lines, "line")} added or deleted in ${plural(files, "file")}`;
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
      return `${head} Every review runs: the changes since commit ${commit}, where this build began, could not be read.${said ? ` Git said: ${said}` : ""}`;
    case "empty":
      return `${head} Every review runs: nothing has changed since commit ${commit}, where this build began; commit the build's work before running plans reviews.`;
    case "binary":
      return `${head} Every review runs: ${path} is not text, so the lines changed cannot be counted.`;
    case "ui":
      return `${head} Every review runs: ${counts}, and ${path} is part of what a user sees on screen (the ui list in .claude/workflow.md).`;
    case "sensitive":
      return `${head} Every review runs: ${counts}, and ${path} is listed as sensitive (the sensitive list in .claude/workflow.md).`;
    case "noplan":
      return `${head} Every review runs: ${plan.replace(/[\r\n]+/g, " ")} could not be read, so whether the plan changes wording a user reads is not known.`;
    case "words":
      return `${head} Every review runs: ${counts}, and the plan asks for a change to wording a user reads.`;
    case "size":
      return `${head} Every review runs: ${counts}, and a small build changes ${SMALL} lines at most.`;
    default:
      return `${head}${run.length === 1 ? " Only the review of the build against its plan runs." : ""} This build is small: ${counts}, no changed file is part of what a user sees on screen or listed as sensitive (the ui and sensitive lists in .claude/workflow.md), and the plan asks for no change to wording a user reads. ${left.join(" and ")} ${left.length === 1 ? "is" : "are"} left out.`;
  }
}
