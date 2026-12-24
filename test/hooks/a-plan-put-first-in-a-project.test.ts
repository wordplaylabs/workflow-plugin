import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { firstOf, stateOf } from "../../plugins/workflow/scripts/plan-queue.mjs";
import { here, stateFile, headerLine } from "./helpers";

// plans/priority-queue.md: the owner puts a plan first, and the executor builds it next.
describe("a plan put first, in a project", () => {
  const ids = {
    exec: "f1000000-0000-0000-0000-000000000000",
    planner: "f2000000-0000-0000-0000-000000000000",
    other: "f3000000-0000-0000-0000-000000000000",
  };
  const execRow = {
    sessionId: ids.exec,
    name: "First Executor 1",
    kind: "background",
    status: "busy",
    state: "working",
  };
  let dir: string;
  let projects: string;
  const env = (rows: object[] | null) => ({
    ...process.env,
    CLAUDE_PROJECT_DIR: dir,
    WORKFLOW_ROOT: dir,
    WORKFLOW_PROJECTS: projects,
    WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
    WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
    WORKFLOW_LIVE:
      rows === null ? "null" : JSON.stringify(rows.map((one) => ({ ...one, cwd: dir }))),
  });
  const run = (args: string[], input: object = {}, rows: object[] | null = []) =>
    spawnSync("node", [join(here, "plan-queue.mjs"), ...args], {
      input: JSON.stringify(input),
      encoding: "utf8",
      env: env(rows),
    });
  const queue = (args: string[], input: object = {}, rows: object[] | null = []) =>
    run(args, input, rows).stdout;
  const file = (name: string) => join(dir, "plans", name);
  const plan = (day: string, extra = "") =>
    `# P\n\nPlan only, ${day}, for Javi; the executor builds it.\n\n${extra}## What was asked\n\nA change.\n`;
  /** The queue as each case starts it: a.md of 12 November, b.md and c.md of 13 November. */
  const reset = () => {
    rmSync(join(dir, "plans"), { recursive: true, force: true });
    mkdirSync(join(dir, "plans"));
    writeFileSync(file("a.md"), plan("12 November 2026"));
    writeFileSync(file("b.md"), plan("13 November 2026"));
    for (const id of Object.values(ids)) rmSync(stateFile(id), { force: true });
  };
  const rows = (out: string, title: string) => {
    const at = out.indexOf(`\n${title}\n`);
    if (at < 0) return [];
    const block = out.slice(at + title.length + 2).split("\n\n")[0];
    return block.split("\n").filter((line) => line.startsWith("  "));
  };
  const SINCE = /first since \d{1,2} [A-Z][a-z]+ \d{2}:\d{2}/;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "first-"));
    projects = mkdtempSync(join(tmpdir(), "first-projects-"));
    execFileSync("git", ["init", "-q"], { cwd: dir });
    mkdirSync(join(dir, ".claude"));
    writeFileSync(join(dir, ".claude", "workflow.md"), "---\nname: First\nbranch: test\n---\n");
  });
  afterAll(() => {
    for (const id of Object.values(ids)) rmSync(stateFile(id), { force: true });
    rmSync(dir, { recursive: true, force: true });
    rmSync(projects, { recursive: true, force: true });
  });

  it("plans first puts a ready plan at the top and says since when", () => {
    reset();
    const before = statSync(file("b.md"));
    const said = run(["first", "plans/b.md"]);
    expect(said.status).toBe(0);
    expect(said.stdout).toMatch(
      /^plans\/b\.md is first since \d{1,2} [A-Z][a-z]+ \d{2}:\d{2}: plans lists it at the top, and it is taken next, after the work in hand\.\n$/,
    );
    const after = statSync(file("b.md"));
    const text = readFileSync(file("b.md"), "utf8");
    expect(text).toMatch(
      /builds it\.\n\nFirst: \d{1,2} [A-Z][a-z]+ \d{4} \d{2}:\d{2}:\d{2}\.\n\n## What was asked/,
    );
    expect(Math.round(after.mtimeMs)).toBe(Math.round(before.mtimeMs));
    expect(Math.round(after.atimeMs)).toBe(Math.round(before.atimeMs));
    const listed = queue(["list"]);
    expect(listed).not.toContain("Ready, oldest first");
    const ready = rows(listed, "Ready, put first, then oldest first");
    expect(ready[0]).toMatch(/^ {2}plans\/b\.md +Plan only, 13 November, first since /);
    expect(ready[0]).toMatch(SINCE);
    expect(ready[1]).toMatch(/^ {2}plans\/a\.md +Plan only, 12 November$/);
    // Run again, the line is replaced, not doubled.
    run(["first", "plans/b.md"]);
    expect(readFileSync(file("b.md"), "utf8").match(/^First:/gm)).toHaveLength(1);
    // A path in any shape the start reads.
    expect(run(["first", "./plans/a.md"]).stdout).toMatch(/^plans\/a\.md is first since/);
  });

  it("plans first writes under a plan's own header, below a brief's line kept above it", () => {
    reset();
    // The brief's paragraph kept above the plan's header, which is on line 11.
    const kept =
      "# P\n\nBrief for the planner, 12 November 2026, by Workflow Assistant 6 from\nplans/x.md, a paragraph the planner kept above its plan's header, wrapped\nover\nseven\nlines\nof\nprose.\n\nPlan only, 13 November 2026, for Javi; the executor builds it.\n\n## What was asked\n\nA change.\n";
    expect(kept.split("\n")[10]).toMatch(/^Plan only, /);
    writeFileSync(file("b.md"), kept);
    expect(run(["first", "plans/b.md"]).status).toBe(0);
    const text = readFileSync(file("b.md"), "utf8");
    expect(text).toMatch(
      /builds it\.\n\nFirst: \d{1,2} [A-Z][a-z]+ \d{4} \d{2}:\d{2}:\d{2}\.\n\n## What was asked/,
    );
    const ready = rows(queue(["list"]), "Ready, put first, then oldest first");
    expect(ready[0]).toMatch(/^ {2}plans\/b\.md +Plan only, 13 November, first since /);
    expect(run(["first", "--undo", "plans/b.md"]).status).toBe(0);
    expect(readFileSync(file("b.md"), "utf8")).toBe(kept);
  });

  it("plans first writes above a section the header sits under (plans/put-first-review-fixes-follow-up.md)", () => {
    reset();
    // The header on line 7, under a `## ` section of its own.
    const under =
      "# P\n\n## Context\n\nA note kept above the header.\n\nPlan only, 13 November 2026, for Javi; the executor builds it.\n\n## What was asked\n\nA change.\n";
    expect(under.split("\n")[6]).toMatch(/^Plan only, /);
    writeFileSync(file("b.md"), under);
    expect(run(["first", "plans/b.md"]).status).toBe(0);
    expect(readFileSync(file("b.md"), "utf8")).toMatch(
      /^# P\n\nFirst: \d{1,2} [A-Z][a-z]+ \d{4} \d{2}:\d{2}:\d{2}\.\n\n## Context\n/,
    );
    const listed = queue(["list"]);
    expect(listed).not.toContain("First line not read");
    const ready = rows(listed, "Ready, put first, then oldest first");
    expect(ready[0]).toMatch(/^ {2}plans\/b\.md +Plan only, 13 November, first since /);
    expect(run(["first", "--undo", "plans/b.md"]).status).toBe(0);
    expect(readFileSync(file("b.md"), "utf8")).toBe(under);
    // The header on line 12, the last the queue reads it on: the two lines
    // written above it do not push it out (Codex C1).
    const edge = under.replace(
      "A note kept above the header.\n",
      "A\nnote\nkept\nabove\nthe\nheader.\n",
    );
    expect(edge.split("\n")[11]).toMatch(/^Plan only, /);
    writeFileSync(file("b.md"), edge);
    expect(run(["first", "plans/b.md"]).status).toBe(0);
    const ready12 = rows(queue(["list"]), "Ready, put first, then oldest first");
    expect(ready12[0]).toMatch(/^ {2}plans\/b\.md +Plan only, 13 November, first since /);
    expect(run(["first", "--undo", "plans/b.md"]).status).toBe(0);
    expect(readFileSync(file("b.md"), "utf8")).toBe(edge);
  });

  it("a First line on a day the calendar does not have is not read", () => {
    reset();
    for (const day of ["31 February 2026 10:00", "2026-02-31"]) {
      writeFileSync(file("b.md"), plan("13 November 2026", `First: ${day}.\n\n`));
      const listed = queue(["list"]);
      expect(listed, day).toContain("\nFirst line not read: plans/b.md\n");
      expect(listed, day).toContain("\nReady, oldest first\n");
      expect(listed, day).not.toContain("first since");
    }
  });

  it("the latest put first is on top", () => {
    reset();
    writeFileSync(file("c.md"), plan("13 November 2026"));
    writeFileSync(file("b.md"), plan("13 November 2026", "First: 1 January 2026 09:00:00.\n\n"));
    expect(run(["first", "plans/c.md"]).status).toBe(0);
    const ready = rows(queue(["list"]), "Ready, put first, then oldest first");
    expect(ready.map((line) => line.trim().split(/\s+/)[0])).toEqual([
      "plans/c.md",
      "plans/b.md",
      "plans/a.md",
    ]);
    expect(ready[1]).toContain("first since 1 January 09:00");
  });

  it("a mark within the same second as another is still the later (Codex C3)", () => {
    reset();
    // Another plan marked a minute ahead of the clock: the next mark goes a second past it.
    const ahead = new Date(Date.now() + 60_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    const months =
      "January February March April May June July August September October November December".split(
        " ",
      );
    const stamp = `${ahead.getDate()} ${months[ahead.getMonth()]} ${ahead.getFullYear()} ${pad(ahead.getHours())}:${pad(ahead.getMinutes())}:${pad(ahead.getSeconds())}`;
    writeFileSync(file("a.md"), plan("12 November 2026", `First: ${stamp}.\n\n`));
    expect(run(["first", "plans/b.md"]).status).toBe(0);
    const ready = rows(queue(["list"]), "Ready, put first, then oldest first");
    expect(ready.map((one) => one.trim().split(/\s+/)[0])).toEqual(["plans/b.md", "plans/a.md"]);
    const b = firstOf(readFileSync(file("b.md"), "utf8"));
    const a = firstOf(readFileSync(file("a.md"), "utf8"));
    expect(b!.at - a!.at).toBe(1000);
  });

  it("a First line under a hand-over or a Planning line is still read, and undone (/code-review)", () => {
    reset();
    run(["first", "plans/b.md"]);
    const marked = readFileSync(file("b.md"), "utf8");
    // A hand-over written after the header paragraph, above the First line.
    const handed = marked.replace(
      "builds it.\n\n",
      "builds it.\n\n## Handing over, 13 November 2026\n\nStep in hand: 2\n\n",
    );
    expect(firstOf(handed)).not.toBeNull();
    expect(stateOf(handed)?.first).not.toBeNull();
    writeFileSync(
      file("x.md"),
      `# X\n\nBrief for the planner, 13 November 2026.\n\n## Planning, 13 November 2026, session ${ids.planner}\n\nFirst: 13 November 2026 10:00:00.\n\n## What\n`,
    );
    expect(run(["first", "--undo", "plans/x.md"]).stdout).toBe("plans/x.md is no longer first.\n");
    expect(readFileSync(file("x.md"), "utf8")).not.toContain("First:");
    // Prose that starts with the word is no mark, and stays.
    writeFileSync(
      file("b.md"),
      plan("13 November 2026").replace("builds it.\n", "builds it.\nFirst: the hook reads it.\n"),
    );
    run(["first", "plans/b.md"]);
    run(["first", "--undo", "plans/b.md"]);
    expect(readFileSync(file("b.md"), "utf8")).toContain("First: the hook reads it.\n");
  });

  it("a First line under a section holding a fenced heading is still read, and undone (Codex C2)", () => {
    reset();
    // A hand-over above the First line that shows a section in an example.
    const fenced = "```markdown\n## Example\n\nA line.\n```\n\n";
    writeFileSync(
      file("b.md"),
      plan(
        "13 November 2026",
        `## Handing over, 13 November 2026\n\nStep in hand: 2\n\n${fenced}First: 13 November 2026 10:00:00.\n\n`,
      ),
    );
    expect(firstOf(readFileSync(file("b.md"), "utf8"))).not.toBeNull();
    const listed = queue(["list"]);
    expect(listed).not.toContain("First line not read");
    expect(listed).toContain("first since 13 November 10:00");
    writeFileSync(
      file("x.md"),
      `# X\n\nBrief for the planner, 13 November 2026.\n\n## Planning, 13 November 2026, session ${ids.planner}\n\n${fenced}First: 13 November 2026 10:00:00.\n\n## What\n`,
    );
    expect(run(["first", "--undo", "plans/x.md"]).stdout).toBe("plans/x.md is no longer first.\n");
    expect(readFileSync(file("x.md"), "utf8")).not.toContain("First:");
    expect(readFileSync(file("x.md"), "utf8")).toContain("## Example\n");
    // A fence inside a longer one is the longer one's text: the mark under both is taken out.
    const nested = `\`\`\`\`markdown\n${fenced}\`\`\`\`\n\n`;
    writeFileSync(
      file("x.md"),
      `# X\n\nBrief for the planner, 13 November 2026.\n\n## Planning, 13 November 2026, session ${ids.planner}\n\n${nested}First: 13 November 2026 10:00:00.\n\n## What\n`,
    );
    expect(firstOf(readFileSync(file("x.md"), "utf8"))).not.toBeNull();
    expect(run(["first", "--undo", "plans/x.md"]).stdout).toBe("plans/x.md is no longer first.\n");
    expect(readFileSync(file("x.md"), "utf8")).not.toContain("First:");
    expect(readFileSync(file("x.md"), "utf8")).toContain(nested);
  });

  it("a built plan is no longer first", () => {
    reset();
    run(["first", "plans/b.md"]);
    writeFileSync(
      file("b.md"),
      `${readFileSync(file("b.md"), "utf8")}\n## Built, 13 November 2026\n\nCommit 0123abcd.\n`,
    );
    const listed = queue(["list"]);
    expect(listed).toContain("\nReady, oldest first\n");
    expect(listed).not.toContain("first since");
  });

  it("undo takes the line out", () => {
    reset();
    run(["first", "plans/b.md"]);
    const before = statSync(file("b.md"));
    expect(run(["first", "--undo", "plans/b.md"]).stdout).toBe("plans/b.md is no longer first.\n");
    expect(readFileSync(file("b.md"), "utf8")).toBe(plan("13 November 2026"));
    expect(Math.round(statSync(file("b.md")).mtimeMs)).toBe(Math.round(before.mtimeMs));
    const listed = queue(["list"]);
    expect(listed).toContain("\nReady, oldest first\n");
    expect(listed).not.toContain("first since");
    const again = run(["first", "--undo", "plans/b.md"]);
    expect([again.stdout, again.status]).toEqual(["plans/b.md was not first.\n", 0]);
  });

  it("a brief put first is planned first", () => {
    reset();
    writeFileSync(file("x.md"), "# X\n\nBrief for the planner, 12 November 2026.\n\n## What\n");
    writeFileSync(file("y.md"), "# Y\n\nBrief for the planner, 13 November 2026.\n\n## What\n");
    expect(run(["first", "plans/y.md"]).status).toBe(0);
    const briefs = rows(queue(["list"]), "Briefs, put first, then oldest first");
    expect(briefs[0]).toMatch(/^ {2}plans\/y\.md +brief, 13 November, first since /);
    expect(briefs[1]).toMatch(/^ {2}plans\/x\.md +brief, 12 November$/);
    const dry = queue(["start", "--dry", "--agent", "planner"]);
    expect(dry).toContain("Plan plans/y.md: it is a brief.");
    expect(dry).not.toContain("plans/x.md");
  });

  it("the planner's tool hook keeps a waiting file's First line", () => {
    reset();
    const mark = "First: 13 November 2026 10:00:00.";
    const brief = `# X\n\nBrief for the planner, 13 November 2026.\n\n${mark}\n\n## What\n\nA change.\n`;
    writeFileSync(file("x.md"), brief);
    const hook = (tool_name: string, tool_input: object) =>
      queue(["tool"], {
        session_id: ids.planner,
        agent_type: "workflow:planner",
        tool_name,
        tool_input: { file_path: file("x.md"), ...tool_input },
      });
    const denied = (out: string) =>
      out ? JSON.parse(out).hookSpecificOutput?.permissionDecisionReason || "" : "";
    const words = `plans/x.md is first (since 13 November 10:00): keep its line, ${mark}, above the first ## section. Only Javi's word takes it out: plans first --undo plans/x.md.`;
    // The plan written over the brief without the line.
    const planText = plan("13 November 2026");
    expect(denied(hook("Write", { content: planText }))).toBe(words);
    // The same write with the line kept passes.
    expect(hook("Write", { content: plan("13 November 2026", `${mark}\n\n`) })).toBe("");
    // The line moved under a `## ` section is not read there.
    expect(
      denied(
        hook("Edit", {
          old_string: `${mark}\n\n## What\n\nA change.\n`,
          new_string: `## What\n\nA change.\n\n${mark}\n`,
        }),
      ),
    ).toBe(words);
    // Another day the queue reads is the line still there.
    expect(
      hook("Edit", { old_string: mark, new_string: "First: 13 November 2026 11:00:00." }),
    ).toBe("");
    // An edit elsewhere in the file passes.
    expect(hook("Edit", { old_string: "A change.", new_string: "A change, said." })).toBe("");
    // A file not waiting, or not put first, is not held.
    writeFileSync(file("x.md"), brief.replace(`${mark}\n\n`, ""));
    expect(hook("Write", { content: planText })).toBe("");
    writeFileSync(file("x.md"), `${brief}\n## Dropped, 13 November 2026\n\nGone.\n`);
    expect(hook("Write", { content: planText })).toBe("");
  });

  it("the planner's tool hook names one place for a header under the first section (plans/put-first-any-header-place.md)", () => {
    const header = headerLine("13 November 2026");
    reset();
    const mark = "First: 13 November 2026 10:00:00.";
    const body = `## Context\n\nA note kept above the header.\n\n${header}\n\n## What was asked\n\nA change.\n`;
    writeFileSync(file("x.md"), `# P\n\n${mark}\n\n${body}`);
    const hook = (tool_name: string, tool_input: object) =>
      queue(["tool"], {
        session_id: ids.planner,
        agent_type: "workflow:planner",
        tool_name,
        tool_input: { file_path: file("x.md"), ...tool_input },
      });
    const denied = (out: string) =>
      out ? JSON.parse(out).hookSpecificOutput?.permissionDecisionReason || "" : "";
    const words = `plans/x.md is first (since 13 November 10:00): keep its line, ${mark}, above the first ## section. Only Javi's word takes it out: plans first --undo plans/x.md.`;
    // The line dropped.
    expect(denied(hook("Write", { content: `# P\n\n${body}` }))).toBe(words);
    // The line moved under the header paragraph, inside the section, is not read there.
    expect(
      denied(
        hook("Write", {
          content: `# P\n\n${body.replace(`${header}\n`, `${header}\n\n${mark}\n`)}`,
        }),
      ),
    ).toBe(words);
    // The line put back above that section passes.
    expect(
      hook("Write", {
        content: `# P\n\n${mark}\n\n${body.replace("A change.", "A change, said.")}`,
      }),
    ).toBe("");
    // A plan with this shape written over a brief whose header is at the top
    // is told the place in the plan it writes (Codex C1).
    writeFileSync(
      file("x.md"),
      `# P\n\nBrief for the planner, 13 November 2026.\n\n${mark}\n\n## What\n\nA change.\n`,
    );
    expect(denied(hook("Write", { content: `# P\n\n${body}` }))).toBe(words);
    expect(hook("Write", { content: `# P\n\n${mark}\n\n${body}` })).toBe("");
  });

  it("a header under a later section: the line is kept and written above the first section (plans/put-first-any-header-place.md)", () => {
    const header = headerLine("13 November 2026");
    reset();
    const mark = "First: 13 November 2026 10:00:00.";
    const body = `## Context\n\nA note.\n\n## Plan\n\n${header}\n\n## What was asked\n\nA change.\n`;
    // The header within twelve lines once the mark is taken out.
    expect(`# P\n\n${body}`.split("\n")[8]).toBe(header);
    const marked = `# P\n\n${mark}\n\n${body}`;
    writeFileSync(file("x.md"), marked);
    const hook = (tool_name: string, tool_input: object) =>
      queue(["tool"], {
        session_id: ids.planner,
        agent_type: "workflow:planner",
        tool_name,
        tool_input: { file_path: file("x.md"), ...tool_input },
      });
    const denied = (out: string) =>
      out ? JSON.parse(out).hookSpecificOutput?.permissionDecisionReason || "" : "";
    const words = `plans/x.md is first (since 13 November 10:00): keep its line, ${mark}, above the first ## section. Only Javi's word takes it out: plans first --undo plans/x.md.`;
    // The line dropped.
    expect(denied(hook("Write", { content: `# P\n\n${body}` }))).toBe(words);
    // The line straight above the section the header sits under is not read there.
    expect(
      denied(
        hook("Write", { content: `# P\n\n${body.replace("## Plan\n", `${mark}\n\n## Plan\n`)}` }),
      ),
    ).toBe(words);
    // The line above the first section passes, and the queue reads it there.
    const kept = `# P\n\n${mark}\n\n${body.replace("A note.", "A note, said.")}`;
    expect(hook("Write", { content: kept })).toBe("");
    writeFileSync(file("x.md"), kept);
    const listed = queue(["list"]);
    expect(listed).not.toContain("First line not read");
    const ready = rows(listed, "Ready, put first, then oldest first");
    expect(ready[0]).toMatch(/^ {2}plans\/x\.md +Plan only, 13 November, first since /);
    // plans first writes it there, and --undo gives the file back.
    const bare = `# P\n\n${body}`;
    writeFileSync(file("x.md"), bare);
    expect(run(["first", "plans/x.md"]).status).toBe(0);
    expect(readFileSync(file("x.md"), "utf8")).toMatch(
      /^# P\n\nFirst: \d{1,2} [A-Z][a-z]+ \d{4} \d{2}:\d{2}:\d{2}\.\n\n## Context\n/,
    );
    expect(run(["first", "--undo", "plans/x.md"]).status).toBe(0);
    expect(readFileSync(file("x.md"), "utf8")).toBe(bare);
  });

  it("plans first writes under the header the queue read, with a hand-over above it (plans/put-first-any-header-place.md, part 3)", () => {
    const header = headerLine("13 November 2026");
    reset();
    const handed = (step: string) =>
      `# P\n\n## Handing over, 13 November 2026, by the queue\n\n${step}\n\n${header}\n\n## What was asked\n\nA change.\n`;
    for (const [said, step, under] of [
      ["the plan's header", "Step in hand: 2.", header],
      [
        "a header-looking line quoted in the hand-over",
        "Step in hand: 2.\nPlan only, 12 November 2026, an earlier draft.",
        "Plan only, 12 November 2026, an earlier draft.",
      ],
    ]) {
      const text = handed(step);
      writeFileSync(file("x.md"), text);
      expect(run(["first", "plans/x.md"]).status, said).toBe(0);
      const written = readFileSync(file("x.md"), "utf8");
      const after = written.split(`${under}\n\n`)[1] ?? "";
      expect(after, said).toMatch(/^First: \d{1,2} [A-Z][a-z]+ \d{4} \d{2}:\d{2}:\d{2}\.\n\n/);
      const listed = queue(["list"]);
      expect(listed, said).not.toContain("First line not read");
      expect(listed, said).toMatch(/plans\/x\.md .*first since /);
      expect(run(["first", "--undo", "plans/x.md"]).status, said).toBe(0);
      expect(readFileSync(file("x.md"), "utf8"), said).toBe(text);
    }
  });

  it("plans first refuses what is not waiting", () => {
    reset();
    writeFileSync(
      file("building.md"),
      plan("13 November 2026").replace(
        "# P\n\n",
        `# P\n\n## Building, 13 November 2026, session ${ids.exec}\n\n`,
      ),
    );
    writeFileSync(
      file("built.md"),
      `${plan("13 November 2026")}\n## Built, 13 November 2026\n\nCommit 0123abcd.\n`,
    );
    writeFileSync(
      file("dropped.md"),
      `${plan("13 November 2026")}\n## Dropped, 13 November 2026\n\nDropped on Javi's word: gone.\n`,
    );
    const refused = (args: string[]) => {
      const out = run(["first", ...args], {}, [execRow]);
      expect(out.status, args.join(" ")).toBe(1);
      return out.stdout;
    };
    expect(refused(["plans/building.md"])).toBe(
      "plans/building.md is being built by First Executor 1: nothing to put first.\n",
    );
    expect(refused(["plans/built.md"])).toBe("plans/built.md is built: nothing to put first.\n");
    expect(refused(["plans/dropped.md"])).toBe(
      "plans/dropped.md is dropped (13 November 2026): nothing to build.\n",
    );
    expect(refused(["plans/nowhere.md"])).toBe(
      "plans/nowhere.md is not a plan or a brief in the queue; plans shows them.\n",
    );
    expect(refused([])).toBe(
      "A path is needed: plans first plans/<x>.md; plans shows the queue.\n",
    );
    for (const name of ["building.md", "built.md", "dropped.md"])
      expect(readFileSync(file(name), "utf8")).not.toContain("First:");
    // One path at a time, and no option but --undo (plans/put-first-review-fixes.md, part 3).
    const one =
      "plans first takes one path at a time: plans first plans/<x>.md, or plans first --undo plans/<x>.md.\n";
    const before = ["a.md", "b.md"].map((name) => readFileSync(file(name), "utf8"));
    expect(refused(["plans/a.md", "plans/b.md"])).toBe(one);
    expect(refused(["--undo", "plans/a.md", "plans/b.md"])).toBe(one);
    expect(refused(["--undo=plans/a.md"])).toBe(one);
    expect(refused(["--now", "plans/a.md"])).toBe(one);
    expect(["a.md", "b.md"].map((name) => readFileSync(file(name), "utf8"))).toEqual(before);
  });

  it("says a First line it does not read", () => {
    reset();
    writeFileSync(file("b.md"), plan("13 November 2026", "First: soon.\n\n"));
    const listed = queue(["list"]);
    expect(listed).toContain("\nFirst line not read: plans/b.md\n");
    expect(listed).toContain("\nReady, oldest first\n");
  });

  describe("the executor", () => {
    const line = `## Building, 13 November 2026, session ${ids.exec}`;
    const edit = (name: string, rows: object[] | null = [execRow]) =>
      queue(
        ["tool"],
        {
          session_id: ids.exec,
          agent_type: "workflow:executor",
          tool_name: "Edit",
          tool_input: {
            file_path: file(name),
            old_string: "# P\n",
            new_string: `# P\n\n${line}\n`,
          },
        },
        rows,
      );
    const denied = (out: string) =>
      out ? JSON.parse(out).hookSpecificOutput?.permissionDecisionReason || "" : "";
    const words = (path: string, since: string) =>
      `plans/b.md is first (since ${since}): build it before ${path}. Only Javi's word, through the assistant chat, changes the order.`;
    const putFirst = () =>
      writeFileSync(
        file("b.md"),
        plan("13 November 2026", "First: 13 November 2026 15:42:07.\n\n"),
      );

    it("the tool hook refuses a Building line out of turn", () => {
      reset();
      putFirst();
      expect(denied(edit("a.md"))).toBe(words("plans/a.md", "13 November 15:42"));
      expect(edit("b.md")).toBe("");
      // A plan put first later than b.md is not behind it.
      writeFileSync(file("c.md"), plan("13 November 2026", "First: 13 November 2026 16:00.\n\n"));
      expect(edit("c.md")).toBe("");
      // With the sessions unread it refuses nothing.
      expect(edit("a.md", null)).toBe("");
      // The plan put first, still asking its owner, holds nothing back.
      rmSync(file("c.md"));
      writeFileSync(
        file("b.md"),
        `${plan("13 November 2026", "First: 13 November 2026 15:42:07.\n\n")}\n## Decisions for Javi\n\n1. **One.** A (Recommended) or B.\n`,
      );
      writeFileSync(
        stateFile(ids.planner),
        JSON.stringify({
          agent: "planner",
          plans: ["plans/b.md"],
          asked: { "plans/b.md": Date.now() },
        }),
      );
      const planner = {
        sessionId: ids.planner,
        name: "First Planner 2",
        kind: "background",
        status: "waiting",
        waitingFor: "input needed",
        state: "blocked",
      };
      expect(edit("a.md", [execRow, planner])).toBe("");
    });

    it("a shell command's Building line out of turn is taken out", () => {
      reset();
      putFirst();
      writeFileSync(file("a.md"), plan("12 November 2026").replace("# P\n", `# P\n\n${line}\n`));
      const out = queue(
        ["wrote"],
        {
          session_id: ids.exec,
          agent_type: "workflow:executor",
          tool_name: "Bash",
          tool_input: { command: "sed -i ... plans/a.md" },
        },
        [execRow],
      );
      expect(JSON.parse(out)).toEqual({
        decision: "block",
        reason: `${words("plans/a.md", "13 November 15:42")} Its Building line was taken out.`,
      });
      expect(readFileSync(file("a.md"), "utf8")).not.toContain("## Building, ");
      // On the plan put first, it stays.
      writeFileSync(
        file("b.md"),
        plan("13 November 2026", "First: 13 November 2026 15:42:07.\n\n").replace(
          "# P\n",
          `# P\n\n${line}\n`,
        ),
      );
      rmSync(stateFile(ids.exec), { force: true });
      expect(
        queue(
          ["wrote"],
          {
            session_id: ids.exec,
            agent_type: "workflow:executor",
            tool_name: "Bash",
            tool_input: { command: "sed -i ... plans/b.md" },
          },
          [execRow],
        ),
      ).toBe("");
      expect(readFileSync(file("b.md"), "utf8")).toContain(line);
    });

    it("a handed-over plan is resumed whatever is first (Codex C1)", () => {
      reset();
      putFirst();
      writeFileSync(
        file("a.md"),
        plan("12 November 2026", "## Handing over, 13 November 2026\n\nStep in hand: 2\n\n"),
      );
      expect(edit("a.md")).toBe("");
      writeFileSync(
        file("a.md"),
        plan(
          "12 November 2026",
          `## Resumed, 13 November 2026, session ${ids.exec}, at step 2\n\nStep in hand: 2\n\n`,
        ),
      );
      expect(edit("a.md")).toBe("");
    });

    it("one shell command claiming two plans keeps only the first's (Codex C2)", () => {
      reset();
      putFirst();
      writeFileSync(file("a.md"), plan("12 November 2026").replace("# P\n", `# P\n\n${line}\n`));
      writeFileSync(
        file("b.md"),
        plan("13 November 2026", "First: 13 November 2026 15:42:07.\n\n").replace(
          "# P\n",
          `# P\n\n${line}\n`,
        ),
      );
      const out = queue(
        ["wrote"],
        {
          session_id: ids.exec,
          agent_type: "workflow:executor",
          tool_name: "Bash",
          tool_input: { command: "sed -i ... plans/a.md plans/b.md" },
        },
        [execRow],
      );
      expect(JSON.parse(out).reason).toBe(
        `${words("plans/a.md", "13 November 15:42")} Its Building line was taken out.`,
      );
      expect(readFileSync(file("a.md"), "utf8")).not.toContain("## Building, ");
      expect(readFileSync(file("b.md"), "utf8")).toContain(line);
    });

    it("a shell command claiming the first plan, still asking, judges it by its time before (Codex C1)", () => {
      reset();
      // b.md put first with a decision unanswered, its planner live, no question
      // recorded, and its window over by its time before the command.
      writeFileSync(
        file("b.md"),
        `${plan("13 November 2026", "First: 13 November 2026 15:42:07.\n\n")}\n## Decisions for Javi\n\n1. **One.** A (Recommended) or B.\n`,
      );
      writeFileSync(
        stateFile(ids.planner),
        JSON.stringify({ agent: "planner", plans: ["plans/b.md"] }),
      );
      const planner = {
        sessionId: ids.planner,
        name: "First Planner 2",
        kind: "background",
        status: "busy",
        state: "working",
      };
      const before = Date.now() - 40 * 60_000;
      writeFileSync(
        stateFile(ids.exec),
        JSON.stringify({ plansAt: { "plans/a.md": before, "plans/b.md": before } }),
      );
      writeFileSync(file("a.md"), plan("12 November 2026").replace("# P\n", `# P\n\n${line}\n`));
      writeFileSync(
        file("b.md"),
        readFileSync(file("b.md"), "utf8").replace("# P\n", `# P\n\n${line}\n`),
      );
      const out = queue(
        ["wrote"],
        {
          session_id: ids.exec,
          agent_type: "workflow:executor",
          tool_name: "Bash",
          tool_input: { command: "sed -i ... plans/a.md plans/b.md" },
        },
        [execRow, planner],
      );
      // The window is not revived by the command's own write: b.md is not
      // asking, keeps its line, and still holds a.md back.
      expect(JSON.parse(out).reason).toBe(
        `${words("plans/a.md", "13 November 15:42")} Its Building line was taken out.`,
      );
      expect(readFileSync(file("a.md"), "utf8")).not.toContain("## Building, ");
      expect(readFileSync(file("b.md"), "utf8")).toContain(line);
    });

    it("a plan put first still asking by the hook's time holds nothing back (plans/put-first-review-fixes-follow-up.md)", () => {
      reset();
      // b.md put first with a decision unanswered, its planner live, no
      // question recorded: its window is the hook's time for it.
      const asks = `${plan("13 November 2026", "First: 13 November 2026 15:42:07.\n\n")}\n## Decisions for Javi\n\n1. **One.** A (Recommended) or B.\n`;
      writeFileSync(file("b.md"), asks);
      writeFileSync(
        stateFile(ids.planner),
        JSON.stringify({ agent: "planner", plans: ["plans/b.md"] }),
      );
      const planner = {
        sessionId: ids.planner,
        name: "First Planner 2",
        kind: "background",
        status: "busy",
        state: "working",
      };
      const rows = [execRow, planner];
      const asking = /^plans\/b\.md is still asking Javi \(its planner's until \d{2}:\d{2}\)/;
      // By Write: the hook's time is the file's, just written, so b.md asks.
      expect(edit("a.md", rows)).toBe("");
      expect(denied(edit("b.md", rows))).toMatch(asking);
      // By a shell command: the hook's time is the one before the command
      // (`plansAt`), inside the window, while the file's mtime is past it.
      const old = (Date.now() - 40 * 60_000) / 1000;
      utimesSync(file("b.md"), old, old);
      writeFileSync(
        stateFile(ids.exec),
        JSON.stringify({ plansAt: { "plans/a.md": old * 1000, "plans/b.md": Date.now() } }),
      );
      writeFileSync(file("a.md"), plan("12 November 2026").replace("# P\n", `# P\n\n${line}\n`));
      const shell = (command: string) =>
        queue(
          ["wrote"],
          {
            session_id: ids.exec,
            agent_type: "workflow:executor",
            tool_name: "Bash",
            tool_input: { command },
          },
          rows,
        );
      expect(shell("sed -i ... plans/a.md")).toBe("");
      expect(readFileSync(file("a.md"), "utf8")).toContain(line);
      writeFileSync(file("b.md"), asks.replace("# P\n", `# P\n\n${line}\n`));
      utimesSync(file("b.md"), old, old);
      const out = JSON.parse(shell("sed -i ... plans/b.md"));
      expect(out.reason).toMatch(asking);
      expect(out.reason).toMatch(/ Its Building line was taken out\.$/);
      expect(readFileSync(file("b.md"), "utf8")).not.toContain("## Building, ");
      // Written during the command, not in `plansAt`: its file's time is the
      // hook's (/code-review 1), so it is asking and holds nothing back.
      writeFileSync(file("b.md"), asks);
      writeFileSync(file("a.md"), plan("12 November 2026").replace("# P\n", `# P\n\n${line}\n`));
      writeFileSync(stateFile(ids.exec), JSON.stringify({ plansAt: { "plans/a.md": old * 1000 } }));
      expect(shell("sed -i ... plans/a.md")).toBe("");
      expect(readFileSync(file("a.md"), "utf8")).toContain(line);
    });

    it("a fresh executor's prompt names the first plan first", () => {
      reset();
      putFirst();
      // One plan a start (plans/parallel-executors.md, part 2): the first.
      expect(queue(["start", "--dry"])).toContain("Build plans/b.md.");
      // A timer's start, its paths in the queue's order as it is then.
      const timer = execFileSync(
        "node",
        [
          "--input-type=module",
          "-e",
          `import { start } from ${JSON.stringify(join(here, "plan-queue.mjs"))};
           console.log(start(["plans/a.md", "plans/b.md"], { dry: true, timer: true, deferral: "executor" }));`,
        ],
        { encoding: "utf8", env: env([]) },
      );
      expect(timer).toContain("Build plans/b.md.");
      // Paths given on the command line keep the order given.
      expect(queue(["start", "--dry", "plans/a.md", "plans/b.md"])).toContain("Build plans/a.md.");
    });

    it("the Stop hook names the first plan first", () => {
      reset();
      putFirst();
      writeFileSync(stateFile(ids.exec), JSON.stringify({ agent: "executor" }));
      const reason = JSON.parse(
        queue(["stop"], { session_id: ids.exec, agent_type: "executor" }, [execRow]),
      ).reason;
      expect(reason).toContain("can take it: plans/b.md (first since 13 November 15:42");
      expect(reason).not.toContain("plans/a.md");
    });
  });
});
