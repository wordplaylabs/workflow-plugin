import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { trialOf } from "../../plugins/workflow/scripts/project.mjs";
import { armOf } from "../../plugins/workflow/scripts/reviews.mjs";
import { here, temp, g, header, fixture } from "./helpers";

/** `plans reviews <start> <plan>` names the reviews a build runs. */
describe("plans reviews", () => {
  /** A repository with a project file (`front` in its frontmatter) and one commit. */
  const repoWith = (front = "") => {
    const dir = fixture("Reviews", front);
    writeFileSync(join(dir, "README.md"), "a\n");
    g(dir, "add", ".");
    g(dir, "commit", "-q", "-m", "one");
    return dir;
  };
  /** `n` lines of text. */
  const lines = (n: number, word = "line") =>
    Array.from({ length: n }, (_, i) => `${word} ${i}`).join("\n") + "\n";
  /** Writes `files` (path to text or bytes) and commits them; the commit before, the build's start. */
  const build = (dir: string, files: Record<string, string | Buffer>) => {
    const start = g(dir, "rev-parse", "HEAD");
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    g(dir, "add", "-f", ".");
    g(dir, "commit", "-q", "-m", "build");
    return start;
  };
  const plan = (dir: string, words = "No string a person reads changes.\n") => {
    writeFileSync(
      join(dir, "plans", "x.md"),
      `${header("3 December 2026")}## The words\n\n${words}\n## Building it\n\n1. Build it.\n`,
    );
    return "plans/x.md";
  };
  const reviews = (dir: string, args: string[]) =>
    spawnSync("node", [join(here, "plan-queue.mjs"), "reviews", ...args], {
      cwd: dir,
      input: "",
      encoding: "utf8",
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, WORKFLOW_ROOT: dir, WORKFLOW_LIVE: "[]" },
    });
  const every = "Reviews: plan, code-review, codex. Every review runs: ";

  it("plans reviews draws a lot under a trial for a build of 31 to 300 lines, the same at every call, and says which half", () => {
    const trial = { part: "code-review", until: "2027-04-15" };
    const dir = repoWith(
      `trial: code-review until 2027-04-15\nsensitive:\n  - "db/**"\nui:\n  - "web/**"\n`,
    );
    // A plan of each half, by the lot's own hash.
    const names = Array.from({ length: 40 }, (_, i) => `plans/p${i}.md`);
    const withPath = names.find((one) => armOf(trial, one) === "with")!;
    const withoutPath = names.find((one) => armOf(trial, one) === "without")!;
    const write = (path: string, { head = "", asked = "" } = {}) =>
      writeFileSync(
        join(dir, path),
        `${header("10 December 2026")}${head}## What was asked\n\n${asked}It asks.\n\n## The words\n\nNo string a person reads changes.\n\n## Building it\n\n1. Build it.\n`,
      );
    write(withPath);
    write(withoutPath);
    const at = (args: string[], now = new Date(2026, 11, 10, 12).getTime()) =>
      spawnSync("node", [join(here, "plan-queue.mjs"), "reviews", ...args], {
        cwd: dir,
        input: "",
        encoding: "utf8",
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: dir,
          WORKFLOW_ROOT: dir,
          WORKFLOW_LIVE: "[]",
          WORKFLOW_NOW: String(now),
        },
      }).stdout;
    const until =
      ' Until 15 April 2027 that review is left out, at random, of half of the builds of 31 to 300 changed lines that touch no path listed as sensitive in .claude/workflow.md (paths where every review always runs), so that the command "plans worth" can say what the review is worth.';
    const start = build(dir, { "src/a.js": lines(50) });
    const withLine = `${every}50 lines added or deleted in 1 file, and a small build changes 30 lines at most. The code review runs on this build.${until}\n`;
    const withoutLine = `Reviews: plan, codex. 50 lines added or deleted in 1 file. The code review is left out of this build.${until}\n`;
    expect(at([start, withPath])).toBe(withLine);
    expect(at([start, withoutPath])).toBe(withoutLine);
    // The same plan gets the same half at a second call.
    expect(at([start, withoutPath])).toBe(withoutLine);
    expect(at([start, withPath])).toBe(withLine);
    // A ui path does not bar the lot; a sensitive path beside it does.
    const ui = build(dir, { "web/page.tsx": lines(40) });
    expect(at([ui, withoutPath])).toMatch(
      /^Reviews: plan, codex\. 40 lines .* is left out of this build\./,
    );
    const uiAndSensitive = build(dir, { "web/b.tsx": lines(40), "db/schema.sql": lines(2) });
    expect(at([uiAndSensitive, withoutPath])).not.toContain("Until");
    // No lot: a small build, one over 300 lines, a sensitive path, after the last day.
    const small = build(dir, { "src/b.js": lines(30) });
    expect(at([small, withoutPath])).toMatch(/^Reviews: plan\. Only the review/);
    expect(at([small, withoutPath])).not.toContain("Until");
    const large = build(dir, { "src/c.js": lines(301) });
    expect(at([large, withoutPath])).toBe(
      `${every}301 lines added or deleted in 1 file, and a small build changes 30 lines at most.\n`,
    );
    const sensitive = build(dir, { "db/table.sql": lines(50) });
    expect(at([sensitive, withoutPath])).toBe(
      `${every}50 lines added or deleted in 1 file, and db/table.sql is listed as sensitive (the sensitive list in .claude/workflow.md).\n`,
    );
    const plain = `${every}50 lines added or deleted in 1 file, and a small build changes 30 lines at most.\n`;
    // The diff runs from the start to the head: a build of its own for the rest.
    const again = build(dir, { "src/d.js": lines(50) });
    expect(at([again, withoutPath], new Date(2027, 3, 16, 9).getTime())).toBe(plain);
    expect(at([again, withoutPath], new Date(2027, 3, 15, 23).getTime())).toBe(withoutLine);
    // No lot for a plan with a Touches line or a Result review: line.
    write(withoutPath, {
      asked: "Touches Ana's part (the schema), by the project file's People.\n\n",
    });
    expect(at([again, withoutPath])).toBe(plain);
    write(withoutPath, { head: "Result review: the page shows the total.\n\n" });
    expect(at([again, withoutPath])).toMatch(
      /^Reviews: plan, code-review, codex, result\. Every review runs: 50 lines.*The result review, which judges/,
    );
    expect(at([again, withoutPath])).not.toContain("Until");
    // The key as written.
    expect(trialOf("codex until 2027-01-31")).toEqual({ part: "codex", until: "2027-01-31" });
    expect(trialOf("code-review until 2027-02-30")).toBe(null);
    expect(trialOf("plan until 2027-01-31")).toBe(null);
  });

  it("plans reviews names the plan review alone for a small build", () => {
    const dir = repoWith();
    const path = plan(dir);
    // 30 lines in two files; a lockfile's and a plans/ file's lines are not counted.
    const start = build(dir, {
      "src/a.js": lines(20),
      "src/b.js": lines(10),
      "package-lock.json": lines(200),
      "plans/x/notes.md": lines(50),
    });
    const done = reviews(dir, [start, path]);
    expect(done.status).toBe(0);
    expect(done.stdout).toBe(
      "Reviews: plan. Only the review of the build against its plan runs. This build is small: 30 lines added or deleted in 2 files, no changed file is part of what a user sees on screen or listed as sensitive (the ui and sensitive lists in .claude/workflow.md), and the plan asks for no change to wording a user reads. code-review and codex are left out.\n",
    );
  });

  it("plans reviews names every review past 30 lines, in a ui path, in a sensitive path, for a plan that changes words and for a file that is not text", () => {
    // A brace never closed is read as a character, not looped on.
    const dir = repoWith(
      'ui:\n  - "src/components/**"\nsensitive:\n  - "db/{schema"\n  - "prisma/**"\n',
    );
    const path = plan(dir);
    const said = (files: Record<string, string | Buffer>) =>
      reviews(dir, [build(dir, files), path]).stdout;
    expect(said({ "src/a.js": lines(31) })).toBe(
      `${every}31 lines added or deleted in 1 file, and a small build changes 30 lines at most.\n`,
    );
    expect(said({ "src/components/Bar.tsx": lines(12) })).toBe(
      `${every}12 lines added or deleted in 1 file, and src/components/Bar.tsx is part of what a user sees on screen (the ui list in .claude/workflow.md).\n`,
    );
    expect(said({ "prisma/schema.prisma": lines(12) })).toBe(
      `${every}12 lines added or deleted in 1 file, and prisma/schema.prisma is listed as sensitive (the sensitive list in .claude/workflow.md).\n`,
    );
    // A snapshot of a screen is not counted, and still gets every review.
    expect(said({ "src/d.js": lines(2), "src/components/Bar.snap": lines(5) })).toBe(
      `${every}2 lines added or deleted in 1 file, and src/components/Bar.snap is part of what a user sees on screen (the ui list in .claude/workflow.md).\n`,
    );
    expect(said({ "docs/logo.png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 1, 2, 0, 3]) })).toBe(
      `${every}docs/logo.png is not text, so the lines changed cannot be counted.\n`,
    );
    // A plan saved with CRLF line endings is read as one with LF.
    writeFileSync(
      join(dir, path),
      readFileSync(join(dir, path), "utf8")
        .replace(
          "No string a person reads changes.\n",
          "| String | Where |\n|---|---|\n| `Saved.` | the toast |\n",
        )
        .replace(/\n/g, "\r\n"),
    );
    expect(said({ "src/c.js": lines(12) })).toBe(
      `${every}12 lines added or deleted in 1 file, and the plan asks for a change to wording a user reads.\n`,
    );
  });

  it("plans reviews in an executor's worktree adds the ui and sensitive lists of that worktree's project file to the checkout's", () => {
    const dir = repoWith();
    const path = plan(dir);
    const tree = join(temp("queue-reviews-tree-"), "executor-1");
    g(dir, "worktree", "add", "-q", "-b", "work", tree, "HEAD");
    const inTree = (args: string[]) =>
      spawnSync("node", [join(here, "plan-queue.mjs"), "reviews", ...args], {
        cwd: tree,
        input: "",
        encoding: "utf8",
        env: { ...process.env, CLAUDE_PROJECT_DIR: tree, WORKFLOW_ROOT: tree, WORKFLOW_LIVE: "[]" },
      }).stdout;
    // The build adds a folder to the sensitive list in its own commit, a list
    // the checkout's file does not have yet.
    const project = readFileSync(join(tree, ".claude", "workflow.md"), "utf8");
    const listed = project.replace("---\n", '---\nsensitive:\n  - "db/**"\n');
    const start = build(tree, { ".claude/workflow.md": listed, "db/a.sql": lines(3) });
    expect(inTree([start, path])).toBe(
      `${every}5 lines added or deleted in 2 files, and db/a.sql is listed as sensitive (the sensitive list in .claude/workflow.md).\n`,
    );
    // So is a path the worktree's file alone lists as ui.
    const shown = readFileSync(join(tree, ".claude", "workflow.md"), "utf8");
    const onScreen = build(tree, {
      ".claude/workflow.md": shown.replace("---\n", '---\nui:\n  - "src/**"\n'),
      "src/b.js": lines(3),
    });
    expect(inTree([onScreen, path])).toBe(
      `${every}5 lines added or deleted in 2 files, and src/b.js is part of what a user sees on screen (the ui list in .claude/workflow.md).\n`,
    );
    // A glob only the checkout's file lists still counts: a build's file
    // that drops it, breaks it or is gone loosens nothing.
    writeFileSync(
      join(dir, ".claude", "workflow.md"),
      project.replace("---\n", '---\nsensitive:\n  - "lib/**"\n'),
    );
    const kept = build(tree, {
      ".claude/workflow.md": "---\nui: [unclosed\n---\n",
      "lib/c.js": lines(3),
    });
    const loosened = `${every}10 lines added or deleted in 2 files, and lib/c.js is listed as sensitive (the sensitive list in .claude/workflow.md).\n`;
    expect(inTree([kept, path])).toBe(loosened);
    rmSync(join(tree, ".claude", "workflow.md"));
    expect(inTree([kept, path])).toBe(loosened);
  });

  it("plans reviews leaves a project without the plan review as it is", () => {
    const dir = repoWith("reviews:\n  - code-review\n");
    const path = plan(dir);
    expect(reviews(dir, [build(dir, { "src/a.js": lines(3) }), path]).stdout).toBe(
      "Reviews: code-review. Every review .claude/workflow.md names runs, whatever the build's size.\n",
    );
    const none = repoWith("reviews:\n");
    plan(none);
    expect(reviews(none, [build(none, { "src/a.js": lines(3) }), path]).stdout).toBe(
      "Reviews: none. .claude/workflow.md names no review.\n",
    );
  });

  it("plans reviews names every review when the diff cannot be read", () => {
    const dir = repoWith();
    const path = plan(dir);
    build(dir, { "src/a.js": lines(3) });
    // Nothing committed since the start is no small build.
    const head = g(dir, "rev-parse", "HEAD");
    expect(reviews(dir, [head, path]).stdout).toBe(
      `${every}nothing has changed since commit ${head.slice(0, 7)}, where this build began; commit the build's work before running plans reviews.\n`,
    );
    const done = reviews(dir, ["nosuchcommit", path]);
    expect(done.status).toBe(0);
    expect(done.stdout).toMatch(
      new RegExp(
        `^${every.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}the changes since commit nosuchcommit, where this build began, could not be read\\. Git said: \\S.*\\n$`,
      ),
    );
  });

  /** The plan of `plan`, with `line` among its header lines. */
  const asking = (dir: string, line = "Result review: a new screen.") => {
    const path = plan(dir);
    const text = readFileSync(join(dir, path), "utf8");
    writeFileSync(join(dir, path), text.replace("## The words", `${line}\n\n## The words`));
    return path;
  };
  const runs =
    ' The result review, which judges what the build gives the person who asked, is among them: the plan asks for it by a line beginning "Result review:".\n';

  it("plans reviews names the result review for a plan that asks for it, whatever the build's size", () => {
    const dir = repoWith();
    const path = asking(dir);
    // A small build: the plan review, then the result review last.
    expect(reviews(dir, [build(dir, { "src/a.js": lines(3) }), path]).stdout).toBe(
      `Reviews: plan, result. This build is small: 3 lines added or deleted in 1 file, no changed file is part of what a user sees on screen or listed as sensitive (the ui and sensitive lists in .claude/workflow.md), and the plan asks for no change to wording a user reads. code-review and codex are left out.${runs}`,
    );
    // A large one: every review, the result review last.
    expect(reviews(dir, [build(dir, { "src/b.js": lines(31) }), path]).stdout).toBe(
      `Reviews: plan, code-review, codex, result. Every review runs: 31 lines added or deleted in 1 file, and a small build changes 30 lines at most.${runs}`,
    );
    // A project whose list names only the result review runs it alone.
    const only = repoWith("reviews:\n  - result\n");
    asking(only);
    expect(reviews(only, [build(only, { "src/a.js": lines(3) }), path]).stdout).toBe(
      `Reviews: result. Every review .claude/workflow.md names runs, whatever the build's size.${runs}`,
    );
  });

  it("plans reviews names no result review for a plan without the line", () => {
    const dir = repoWith();
    const path = plan(dir);
    expect(reviews(dir, [build(dir, { "src/a.js": lines(31) }), path]).stdout).toBe(
      `${every}31 lines added or deleted in 1 file, and a small build changes 30 lines at most.\n`,
    );
    // A line that names no reason asks for nothing.
    const bare = repoWith();
    asking(bare, "Result review:");
    expect(reviews(bare, [build(bare, { "src/a.js": lines(31) }), path]).stdout).toBe(
      `${every}31 lines added or deleted in 1 file, and a small build changes 30 lines at most.\n`,
    );
    // A list of the result review only, under a plan that does not ask, runs none.
    const only = repoWith("reviews:\n  - result\n  - result\n");
    plan(only);
    expect(reviews(only, [build(only, { "src/a.js": lines(3) }), path]).stdout).toBe(
      'Reviews: none. The list under reviews: in .claude/workflow.md names only the result review, which judges what a build gives the person who asked, and the plan has no line beginning "Result review:" to ask for it.\n',
    );
  });

  it("plans reviews says when the project's list leaves out a result review the plan asks for", () => {
    const dir = repoWith("reviews:\n  - plan\n  - code-review\n  - codex\n");
    const path = asking(dir, "Result review: a fix that changes what the list shows first.");
    expect(reviews(dir, [build(dir, { "src/a.js": lines(31) }), path]).stdout).toBe(
      `${every}31 lines added or deleted in 1 file, and a small build changes 30 lines at most. The result review, which judges what the build gives the person who asked, does not run: the plan asks for it by a line beginning "Result review:", but the list under reviews: in .claude/workflow.md does not name it.\n`,
    );
  });

  it("plans reviews reads the Result review line only above the plan's first section", () => {
    const dir = repoWith();
    const path = plan(dir);
    const text = readFileSync(join(dir, path), "utf8");
    // Under a section, and in a fenced block above the first one, it asks for nothing.
    writeFileSync(
      join(dir, path),
      text
        .replace("## The words", "```\nResult review: a new screen.\n```\n\n## The words")
        .replace("1. Build it.", "1. Build it.\n\nResult review: a new screen."),
    );
    expect(reviews(dir, [build(dir, { "src/a.js": lines(31) }), path]).stdout).toBe(
      `${every}31 lines added or deleted in 1 file, and a small build changes 30 lines at most.\n`,
    );
    // Past a status section under the title, the header's line still asks.
    writeFileSync(
      join(dir, path),
      text
        .replace("# A plan\n\n", "# A plan\n\n## Building, 7 December 2026, session abc\n\n")
        .replace("## The words", "Result review: a new screen.\n\n## The words"),
    );
    expect(reviews(dir, [build(dir, { "src/c.js": lines(31) }), path]).stdout).toBe(
      `Reviews: plan, code-review, codex, result. Every review runs: 31 lines added or deleted in 1 file, and a small build changes 30 lines at most.${runs}`,
    );
  });

  /** Two plans, `a.md` and `b.md`, each a commit of `n` lines, and the start of both. */
  const group = (dir: string, n: number, words = "None changes.\n", head = "") => {
    const paths = ["a", "b"].map((name) => {
      writeFileSync(
        join(dir, "plans", `${name}.md`),
        `${header("26 December 2026")}${name === "b" ? head : ""}## The words\n\n${name === "b" ? words : "None changes.\n"}`,
      );
      return `plans/${name}.md`;
    });
    const start = build(dir, { "src/a.js": lines(n) });
    build(dir, { "src/b.js": lines(n) });
    return [start, ...paths];
  };

  it("a group is sorted by its whole diff", () => {
    const dir = repoWith();
    expect(reviews(dir, group(dir, 20)).stdout).toBe(
      `${every}40 lines added or deleted in 2 files by 2 plans together, and a small build changes 30 lines at most.\n`,
    );
    const small = repoWith();
    expect(reviews(small, group(small, 10)).stdout).toBe(
      "Reviews: plan. Only the review of the build against its plan runs. These 2 plans together are small: 20 lines added or deleted in 2 files by 2 plans together, no changed file is part of what a user sees on screen or listed as sensitive (the ui and sensitive lists in .claude/workflow.md), and none of the plans asks for a change to wording a user reads. code-review and codex are left out.\n",
    );
    // What the second plan has, the group has.
    const words = repoWith();
    const table = "| String | Where |\n|---|---|\n| `Saved.` | the toast |\n";
    expect(reviews(words, group(words, 10, table)).stdout).toBe(
      `${every}20 lines added or deleted in 2 files by 2 plans together, and one of the plans asks for a change to wording a user reads.\n`,
    );
    const asks = repoWith();
    expect(
      reviews(asks, group(asks, 10, undefined, "Result review: the page.\n\n")).stdout,
    ).toContain(
      'is among them: one of the plans asks for it by a line beginning "Result review:".\n',
    );
    const [start, first] = group(dir, 5);
    expect(reviews(dir, [start, first, "plans/gone.md"]).stdout).toBe(
      `${every}plans/gone.md could not be read, so whether that plan changes wording a user reads is not known.\n`,
    );
  });

  it("a group's lot is its first plan's", () => {
    const trial = { part: "code-review", until: "2027-04-15" };
    const dir = repoWith("trial: code-review until 2027-04-15\n");
    const names = Array.from({ length: 40 }, (_, i) => `plans/p${i}.md`);
    const withPath = names.find((one) => armOf(trial, one) === "with")!;
    const without = names.find((one) => armOf(trial, one) === "without")!;
    for (const path of [withPath, without])
      writeFileSync(join(dir, path), header("26 December 2026"));
    const start = build(dir, { "src/a.js": lines(40) });
    const said = (...paths: string[]) => reviews(dir, [start, ...paths]).stdout;
    expect(said(without, withPath)).toContain(
      "Reviews: plan, codex. 40 lines added or deleted in 1 file by 2 plans together. The code review is left out of these 2 plans together. Until",
    );
    expect(said(withPath, without)).toContain(
      "The code review runs on these 2 plans together. Until",
    );
    // One plan that touches another person's part bars the lot.
    writeFileSync(
      join(dir, withPath),
      `${header("26 December 2026")}Touches Ana's part (the player).\n`,
    );
    expect(said(without, withPath)).not.toContain("Until");
  });

  it("plans reviews without a start and a plan is refused with exit 2", () => {
    const dir = repoWith();
    const path = plan(dir);
    const refusal =
      "plans: plans reviews takes the commit the build began from and the plan's path: plans reviews <start> plans/<topic>.md";
    for (const args of [[], ["HEAD"], ["HEAD", path, ""], ["", path]]) {
      const done = reviews(dir, args);
      expect(done.status).toBe(2);
      expect(done.stdout).toBe("");
      expect(done.stderr.split("\n")[0]).toBe(refusal);
    }
    const flag = reviews(dir, ["HEAD", path, "--dry"]);
    expect(flag.status).toBe(2);
    expect(flag.stderr.split("\n")[0]).toBe('plans: unknown option "--dry"');
  });
});
