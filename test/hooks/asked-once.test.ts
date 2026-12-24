import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  statSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  plannerContext,
  askingIn,
  buildingAdded,
  editedText,
  ANSWER_WINDOW,
  stateOf,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import { here, stateFile } from "./helpers";

/** plans/owner-questions-plain-and-once.md, part 1: a plan that asks stays with its planner. */
describe("asked once", () => {
  const MIN = 60_000;
  const now = Date.UTC(2026, 9, 28, 12, 0);
  const hhmm = (at: number) => new Date(at).toTimeString().slice(0, 5);
  const head = "# X\n\nPlan only, 28 October 2026, for Javi; the executor builds it.\n";
  const asks = `${head}\n## Decisions for Javi\n\n1. **The shape.** One (Recommended) or two.\n`;
  const ids = {
    planner: "a1000000-0000-0000-0000-000000000000",
    other: "a2000000-0000-0000-0000-000000000000",
    exec: "a3000000-0000-0000-0000-000000000000",
  };
  const row = {
    sessionId: ids.planner,
    name: "Asks Planner 3",
    kind: "background",
    status: "waiting",
    waitingFor: "input needed",
    state: "blocked",
  };
  const ready = (path: string) => ({ path, ...stateOf(asks) });
  /** The planner asked `minutesAgo` (none with null), as its tool hook records it. */
  const options = (minutesAgo: number | null, state: object = {}) => ({
    stateFor: () => ({
      agent: "planner",
      brief: "plans/asks.md",
      plans: [],
      ...(minutesAgo === null ? {} : { asked: { "plans/asks.md": now - minutesAgo * MIN } }),
      ...state,
    }),
    now,
  });

  it("askingIn: the live planner whose brief or plans name the plan, within thirty minutes of its question", () => {
    expect(ANSWER_WINDOW).toBe(30 * MIN);
    const held = askingIn(ready("plans/asks.md"), [row], options(5));
    expect(held).toMatchObject({ row: { sessionId: ids.planner }, until: now + 25 * MIN });
    expect(
      askingIn(ready("plans/asks.md"), [row], options(5, { brief: "", plans: ["plans/asks.md"] })),
    ).toMatchObject({ until: now + 25 * MIN });
    // A plan that does not ask; a planner not live; one naming another path;
    // a question past the window; a planner that never asked.
    expect(askingIn({ path: "plans/asks.md", ...stateOf(head) }, [row], options(5))).toBeNull();
    expect(askingIn(ready("plans/asks.md"), [], options(5))).toBeNull();
    expect(askingIn(ready("plans/asks.md"), [row], options(5, { brief: "plans/x.md" }))).toBeNull();
    expect(askingIn(ready("plans/asks.md"), [row], options(31))).toBeNull();
    expect(askingIn(ready("plans/asks.md"), [row], options(null))).toBeNull();
    // A planned plan (plans/plans-as-github-issues.md) asks as a ready one does (/code-review).
    const planned = stateOf(asks.replace("builds it.\n", "builds it.\n\nIssue: #12.\n"));
    expect(planned).toMatchObject({ state: "planned", asks: true });
    expect(askingIn({ path: "plans/asks.md", ...planned }, [row], options(5))).toMatchObject({
      until: now + 25 * MIN,
    });
    // A built or building plan; an owner's interactive planner, which the queue gave nothing.
    expect(
      askingIn({ path: "plans/asks.md", state: "building", asks: true }, [row], options(5)),
    ).toBeNull();
    expect(
      askingIn({ path: "plans/asks.md", state: "built", asks: true }, [row], options(5)),
    ).toBeNull();
    expect(
      askingIn(ready("plans/asks.md"), [{ ...row, kind: "interactive" }], options(5)),
    ).toBeNull();
    // Talking does not restart the window: a question long ago holds nothing,
    // however recent the planner's last turn (askingIn reads no transcript).
    expect(askingIn(ready("plans/asks.md"), [row], options(45))).toBeNull();
    expect(askingIn(ready("plans/asks.md"), [row], options(30))).toBeNull();
    // Each plan has its own question: another plan's does not hold this one.
    expect(
      askingIn(ready("plans/asks.md"), [row], {
        ...options(null),
        stateFor: () => ({
          agent: "planner",
          plans: ["plans/asks.md", "plans/b.md"],
          asked: { "plans/b.md": now - MIN },
        }),
      }),
    ).toBeNull();
    // Before its question, a plan is held from when it was written: the
    // planner writes the plan, then asks.
    expect(
      askingIn({ ...ready("plans/asks.md"), mtime: now - 2 * MIN }, [row], options(null)),
    ).toMatchObject({ until: now + 28 * MIN });
    expect(
      askingIn({ ...ready("plans/asks.md"), mtime: now - 40 * MIN }, [row], options(null)),
    ).toBeNull();
    // The question, once asked, is what counts, however recent the last edit.
    expect(
      askingIn({ ...ready("plans/asks.md"), mtime: now - MIN }, [row], options(40)),
    ).toBeNull();
  });

  // plans/handed-plan-asking-not-ahead.md: a handed plan is never the one of
  // two that goes first while asking, since it never asks.
  it("a handed plan is never asking, so it is never held from going first", () => {
    const handed = asks.replace(
      "\n## Decisions for",
      "\n## Handing over, 28 October 2026\n\nStep in hand: 2.\n\n## Decisions for",
    );
    const state = stateOf(handed);
    expect(state).toMatchObject({ state: "handed" });
    expect(state.asks).toBeFalsy();
    // Its planner live and asking within the window: still not asking.
    expect(askingIn({ path: "plans/asks.md", ...state }, [row], options(5))).toBeNull();
    expect(askingIn({ path: "plans/asks.md", ...state, asks: true }, [row], options(5))).toBeNull();
    // The same plan not yet handed over is asking.
    expect(askingIn(ready("plans/asks.md"), [row], options(5))).not.toBeNull();
  });

  it("plannerContext says how long the plan is held", () => {
    const texts: Record<string, string> = { "plans/asks.md": asks };
    const within = plannerContext(
      { plans: ["plans/asks.md"], retired: false },
      [row],
      (path) => texts[path],
      options(5),
    );
    expect(within).toBe(
      `plans/asks.md is in the queue and still yours. It asks Javi until ${hhmm(now + 25 * MIN)}.`,
    );
    const past = plannerContext(
      { plans: ["plans/asks.md"], retired: false },
      [row],
      (path) => texts[path],
      options(40),
    );
    expect(past).toBe(
      "plans/asks.md is in the queue and still yours. Its question went unanswered for thirty minutes.",
    );
  });

  describe("in a fixture", () => {
    let dir: string;
    let projects: string;
    const live = [
      { ...row, cwd: "" },
      {
        sessionId: ids.exec,
        name: "Asks Executor 1",
        kind: "background",
        status: "idle",
        state: "done",
      },
    ];
    /** The planner's question, `minutes` ago, in its state as its tool hook writes it. */
    const asked = (minutes: number) => {
      const at = Date.now() - minutes * MIN;
      writeFileSync(
        stateFile(ids.planner),
        JSON.stringify({
          agent: "planner",
          brief: "plans/asks.md",
          plans: [],
          asked: { "plans/asks.md": at },
        }),
      );
      return at;
    };
    const queue = (args: string[], input: object = {}, rows: object[] = live) =>
      execFileSync("node", [join(here, "plan-queue.mjs"), ...args], {
        input: JSON.stringify(input),
        encoding: "utf8",
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: dir,
          WORKFLOW_ROOT: dir,
          WORKFLOW_PROJECTS: projects,
          WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
          WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
          WORKFLOW_LIVE: JSON.stringify(rows.map((one) => ({ ...one, cwd: dir }))),
        },
      });
    // With no executor alive, so a start is not refused beside one.
    const start = (...paths: string[]) => queue(["start", "--dry", ...paths], {}, [live[0]]);

    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), "asks-"));
      projects = mkdtempSync(join(tmpdir(), "asks-projects-"));
      execFileSync("git", ["init", "-q"], { cwd: dir });
      mkdirSync(join(dir, ".claude"));
      mkdirSync(join(dir, "plans"));
      writeFileSync(join(dir, ".claude", "workflow.md"), "---\nname: Asks\nbranch: test\n---\n");
      writeFileSync(join(dir, "plans", "asks.md"), asks);
      writeFileSync(join(dir, "plans", "plain.md"), head);
      writeFileSync(
        join(dir, "plans", "topic.md"),
        "# T\n\nBrief for the planner, 28 October 2026.\n",
      );
      writeFileSync(
        stateFile(ids.planner),
        JSON.stringify({ agent: "planner", brief: "plans/asks.md", plans: [] }),
      );
    });
    afterAll(() => {
      for (const id of Object.values(ids)) rmSync(stateFile(id), { force: true });
      rmSync(dir, { recursive: true, force: true });
      rmSync(projects, { recursive: true, force: true });
    });

    it("lists a held plan under Asking Javi, and past the window under Ready", () => {
      const at = asked(5);
      const out = queue(["list"]);
      // The headings in order: Briefs, Asking, Ready.
      expect(out.indexOf("Briefs, oldest first")).toBeGreaterThan(0);
      expect(out.indexOf("Briefs, oldest first")).toBeLessThan(
        out.indexOf("Asking Javi, oldest first"),
      );
      expect(out.indexOf("Asking Javi, oldest first")).toBeLessThan(
        out.indexOf("Ready, oldest first"),
      );
      expect(out).toMatch(
        new RegExp(
          `plans/asks\\.md +Plan only, 28 October, in Asks Planner 3 \\[a1000000\\], waiting for input, the executor decides at ${hhmm(at + 30 * MIN)}`,
        ),
      );
      expect(out.slice(out.indexOf("Ready, oldest first"))).not.toContain("plans/asks.md");
      asked(40);
      const later = queue(["list"]);
      expect(later).not.toContain("Asking Javi");
      expect(later).toMatch(
        /plans\/asks\.md +Plan only, 28 October, unanswered, the executor decides/,
      );
    });

    it("plans start leaves a held plan out, refuses it by path, and starts it past the window", () => {
      const at = asked(5);
      const all = start();
      expect(all).toContain("plans/plain.md");
      expect(all).not.toContain("plans/asks.md");
      expect(start("plans/asks.md").trim()).toBe(
        `plans/asks.md asks Javi through the assistant chat until ${hhmm(at + 30 * MIN)}: he answers in the assistant chat, or the executor takes it then and decides by the recommended options.`,
      );
      // Refused whole, with another plan beside it.
      expect(start("plans/plain.md", "plans/asks.md")).not.toContain("Would run");
      // A deferred start, which nobody watches, starts the rest (/code-review).
      const deferred = execFileSync(
        "node",
        [
          "--input-type=module",
          "-e",
          `import { start } from ${JSON.stringify(join(here, "plan-queue.mjs"))};
           console.log(start(["plans/plain.md", "plans/asks.md"], { dry: true, timer: true }));`,
        ],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            CLAUDE_PROJECT_DIR: dir,
            WORKFLOW_ROOT: dir,
            WORKFLOW_PROJECTS: projects,
            WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
            WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
            WORKFLOW_LIVE: JSON.stringify([{ ...live[0], cwd: dir }]),
          },
        },
      );
      expect(deferred).toContain("Would run: claude");
      expect(deferred).toContain("plans/plain.md");
      expect(deferred).not.toContain("plans/asks.md");
      asked(40);
      expect(start("plans/asks.md")).toContain("Would run: claude");
    });

    // plans/two-takers-on-one-brief.md: a plan of a brief planned twice is held.
    const twinPlan = (other = "") =>
      `# Tw\n\nPlan only, 25 October 2026, for Javi; the executor builds it.\n\n${other ? `Twin: plans/${other}.md, planned apart.\n\n` : ""}## Done when\n\nX.\n`;
    const twinFiles = () => ["tw-a", "tw-b"].map((name) => join(dir, "plans", `${name}.md`));
    const held = (path: string) =>
      `${path} is held: this plan is one of two plans of one brief, and neither is built until Javi chooses one. Do nothing more with it now: once both plans are written the queue tells the assistant chat, so you need send no message.`;

    it("a plan written from a twin brief is held: left out of a start, refused by path and by a Building line, and listed under Two copies", () => {
      const [a, b] = twinFiles();
      writeFileSync(a, twinPlan("tw-b"));
      writeFileSync(b, twinPlan("tw-a"));
      asked(40);
      try {
        // The oldest plans, left out of a start with no path.
        const all = start();
        expect(all).toContain("Would run: claude");
        expect(all).not.toContain("plans/tw-");
        expect(start("plans/tw-a.md").trim()).toBe(held("plans/tw-a.md"));
        const out = queue(["tool"], {
          session_id: ids.exec,
          agent_type: "workflow:executor",
          cwd: join(dir, ".claude", "worktrees", "executor-1"),
          tool_name: "Edit",
          tool_input: {
            file_path: a,
            old_string: "## Done when",
            new_string: `## Building, 28 October 2026, session ${ids.exec}\n\n## Done when`,
          },
        });
        expect(JSON.parse(out).hookSpecificOutput.permissionDecisionReason).toBe(
          held("plans/tw-a.md"),
        );
        const listed = queue(["list"]);
        const title = "Two plans of one brief, waiting for Javi to choose";
        expect(listed).toContain(`\n${title}\n`);
        const group = listed.slice(listed.indexOf(title)).split("\n\n")[0];
        expect(group).toMatch(
          /plans\/tw-a\.md +Plan only, 25 October, the other copy is plans\/tw-b\.md/,
        );
        expect(group).toMatch(
          /plans\/tw-b\.md +Plan only, 25 October, the other copy is plans\/tw-a\.md/,
        );
        expect(listed.replace(group, "")).not.toContain("plans/tw-");
      } finally {
        for (const file of twinFiles()) rmSync(file, { force: true });
        rmSync(stateFile(ids.exec), { force: true });
      }
    });

    it("dropping one twin frees the other, and a twin that lost its line is still held by the other's", () => {
      const [a, b] = twinFiles();
      writeFileSync(a, twinPlan("tw-b"));
      writeFileSync(b, twinPlan());
      asked(40);
      try {
        expect(start("plans/tw-b.md").trim()).toBe(held("plans/tw-b.md"));
        expect(start("plans/tw-a.md").trim()).toBe(held("plans/tw-a.md"));
        // A Building line written with the last link taken out is refused (Codex C3).
        const out = queue(["tool"], {
          session_id: ids.exec,
          agent_type: "workflow:executor",
          cwd: join(dir, ".claude", "worktrees", "executor-1"),
          tool_name: "Write",
          tool_input: {
            file_path: a,
            content: `## Building, 28 October 2026, session ${ids.exec}\n\n${twinPlan()}`,
          },
        });
        expect(JSON.parse(out).hookSpecificOutput.permissionDecisionReason).toBe(
          held("plans/tw-a.md"),
        );
        appendFileSync(b, "\n## Dropped, 5 December 2026\n\nJavi chose plans/tw-a.md.\n");
        const freed = start("plans/tw-a.md");
        expect(freed).toContain("Would run: claude");
        expect(freed).toContain("plans/tw-a.md");
      } finally {
        for (const file of twinFiles()) rmSync(file, { force: true });
        rmSync(stateFile(ids.exec), { force: true });
      }
    });

    const deferredFile = () => join(dir, ".claude", "asking.deferred");
    /** The deferral the hook wrote, its timer killed so nothing fires after the test. */
    const takeDeferral = () => {
      const written = JSON.parse(readFileSync(deferredFile(), "utf8"));
      try {
        process.kill(written.pid);
      } catch {
        // Gone already.
      }
      rmSync(deferredFile(), { force: true });
      return written;
    };
    // plans/one-assistant-chat.md, part 3: the question is a message to the assistant chat.
    const question = (
      state: { brief?: string; asked?: object },
      message = `Question for Javi: ${state.brief || "plans/asks.md"}.\nThe header; the question.`,
    ) => {
      writeFileSync(
        stateFile(ids.planner),
        JSON.stringify({ agent: "planner", plans: [], ...state }),
      );
      const before = Date.now();
      const out = queue(["tool"], {
        session_id: ids.planner,
        agent_type: "workflow:planner",
        tool_name: "SendMessage",
        tool_input: { to: "Test Assistant", message },
      });
      return { out, before, state: JSON.parse(readFileSync(stateFile(ids.planner), "utf8")) };
    };

    it("the planner's Question for message records its time and defers a start of the plan it asks about", () => {
      rmSync(deferredFile(), { force: true });
      // A usage limit's deferral stands apart: the question neither moves nor merges it.
      const usageDeferral = join(dir, ".claude", "executor.deferred");
      const usage = { until: Date.now() + 5 * MIN, why: "the usage limit", paths: ["plans/x.md"] };
      writeFileSync(usageDeferral, JSON.stringify({ ...usage, pid: null }));
      const { out, before, state } = question({ brief: "plans/asks.md" });
      expect(out).toBe("");
      const at = state.asked["plans/asks.md"];
      expect(at).toBeGreaterThanOrEqual(before);
      // Then plans lists it under Asking Javi until thirty minutes on, and no executor takes it.
      expect(queue(["list"])).toMatch(
        new RegExp(
          `Asking Javi, oldest first\\n {2}plans/asks\\.md .*decides at ${hhmm(at + 30 * MIN)}`,
        ),
      );
      expect(start("plans/asks.md")).not.toContain("Would run");
      const written = takeDeferral();
      expect(written.paths).toEqual(["plans/asks.md"]);
      expect(written.why).toBe("Javi has thirty minutes to answer");
      expect(written.until).toBeGreaterThanOrEqual(at + 30 * MIN);
      expect(written.until).toBeLessThanOrEqual(at + 30 * MIN + 10_000);
      expect(written.pid).toBeGreaterThan(0);
      expect(JSON.parse(readFileSync(usageDeferral, "utf8"))).toMatchObject(usage);
      rmSync(usageDeferral);
      // A question about a plan that asks nothing, or before any plan: nothing held.
      const plain = question({ brief: "plans/plain.md" });
      expect(plain.out).toBe("");
      expect(plain.state.asked).toBeUndefined();
      expect(existsSync(deferredFile())).toBe(false);
      expect(question({ brief: "" }).state.asked).toBeUndefined();
      expect(existsSync(deferredFile())).toBe(false);
      // Another message, or one naming a plan the planner does not hold: nothing held.
      expect(
        question({ brief: "plans/asks.md" }, "Planned: plans/asks.md.").state.asked,
      ).toBeUndefined();
      expect(
        question({ brief: "plans/plain.md" }, "Question for Javi: plans/asks.md.").state.asked,
      ).toBeUndefined();
      expect(existsSync(deferredFile())).toBe(false);
      // A plan whose window ran out is not held again by a later question.
      const late = question({
        brief: "plans/asks.md",
        asked: { "plans/asks.md": Date.now() - 40 * MIN },
      });
      expect(late.state.asked["plans/asks.md"]).toBeLessThan(late.before);
      expect(existsSync(deferredFile())).toBe(false);
      // A second round inside the window holds it from the new question.
      const second = question({
        brief: "plans/asks.md",
        asked: { "plans/asks.md": Date.now() - 10 * MIN },
      });
      expect(second.state.asked["plans/asks.md"]).toBeGreaterThanOrEqual(second.before);
      takeDeferral();
      // The executor's message is never refused by the lock.
      writeFileSync(
        join(dir, ".claude", "executor.1.lock"),
        JSON.stringify({ sessionId: ids.other, pid: process.pid, released: false }),
      );
      try {
        expect(
          queue(["tool"], {
            session_id: ids.exec,
            agent_type: "workflow:executor",
            tool_name: "SendMessage",
            tool_input: { to: "Test Assistant", message: "Built: plans/x.md." },
          }),
        ).toBe("");
      } finally {
        rmSync(join(dir, ".claude", "executor.1.lock"), { force: true });
      }
    });

    /**
     * **A plan leaves the asking deferral once it is decided or taken**
     * (plans/research-order-and-asking-cleared.md): the planner's write of a
     * full "Decided", then an executor's Building line, in either path form.
     */
    it("a decided plan, then a taken one, leaves the asking deferral", () => {
      const plan = (name: string, text: string) =>
        writeFileSync(join(dir, "plans", `${name}.md`), text);
      writeFileSync(
        deferredFile(),
        JSON.stringify({
          until: Date.now() + 30 * MIN,
          why: "Javi has thirty minutes to answer",
          paths: ["plans/decided.md", "plans/taken.md"],
          pid: null,
        }),
      );
      const paths = () => JSON.parse(readFileSync(deferredFile(), "utf8")).paths;
      const planner = (file: string) =>
        queue(["wrote"], {
          session_id: ids.planner,
          agent_type: "workflow:planner",
          tool_name: "Edit",
          tool_input: { file_path: file },
        });
      // Still asking: it stays.
      plan("decided", asks.replace("# X", "# Decided"));
      planner(join(dir, "plans", "decided.md"));
      expect(paths()).toEqual(["plans/decided.md", "plans/taken.md"]);
      // Decided, by an absolute path: it goes, and the other stays.
      plan(
        "decided",
        `${asks.replace("# X", "# Decided")}\n## Decided, 28 October 2026\n\n1. One.\n`,
      );
      planner(join(dir, "plans", "decided.md"));
      expect(paths()).toEqual(["plans/taken.md"]);
      // An executor's Building line, by a relative path: the last one goes, and the file.
      plan("taken", `${head}\n## Building, 28 October 2026, session ${ids.exec}\n`);
      queue(["wrote"], {
        session_id: ids.exec,
        agent_type: "workflow:executor",
        tool_name: "Edit",
        tool_input: { file_path: "plans/taken.md" },
      });
      expect(existsSync(deferredFile())).toBe(false);
      // A shell command names no file: every plan the deferral holds is read.
      writeFileSync(
        deferredFile(),
        JSON.stringify({ until: Date.now() + 30 * MIN, why: "w", paths: ["plans/decided.md"] }),
      );
      queue(["wrote"], {
        session_id: ids.planner,
        agent_type: "workflow:planner",
        tool_name: "Bash",
        tool_input: { command: "cat >> plans/decided.md" },
      });
      expect(existsSync(deferredFile())).toBe(false);
      rmSync(join(dir, "plans", "decided.md"));
      rmSync(join(dir, "plans", "taken.md"));
      rmSync(stateFile(ids.exec), { force: true });
    });

    /**
     * **A dropped plan is never started** (plans/dropped-plan-state.md): left
     * out with no path, refused by path, dropped by a timer, and out of the
     * asking deferral the moment the planner writes the section.
     */
    it("a dropped plan is never started, and its drop takes it out of the asking deferral", () => {
      const file = join(dir, "plans", "dropped.md");
      writeFileSync(
        file,
        `${asks.replace("# X", "# Dropped")}\n## Dropped, 30 October 2026\n\nDropped on Javi's word: #31 already decides it.\n`,
      );
      try {
        expect(start()).not.toContain("plans/dropped.md");
        expect(start("plans/dropped.md").trim()).toBe(
          "plans/dropped.md is dropped (30 October 2026): nothing to build.",
        );
        // Refused whole, with another plan beside it.
        expect(start("plans/plain.md", "plans/dropped.md")).not.toContain("Would run");
        // The same path in another spelling (Codex, 30 October).
        for (const spelled of ["./plans/dropped.md", file])
          expect(start(spelled).trim(), spelled).toBe(
            "plans/dropped.md is dropped (30 October 2026): nothing to build.",
          );
        const timer = execFileSync(
          "node",
          [
            "--input-type=module",
            "-e",
            `import { start } from ${JSON.stringify(join(here, "plan-queue.mjs"))};
             console.log(start(["plans/dropped.md"], { dry: true, timer: true }));`,
          ],
          {
            encoding: "utf8",
            env: {
              ...process.env,
              CLAUDE_PROJECT_DIR: dir,
              WORKFLOW_ROOT: dir,
              WORKFLOW_PROJECTS: projects,
              WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
              WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
              WORKFLOW_LIVE: JSON.stringify([{ ...live[0], cwd: dir }]),
            },
          },
        );
        expect(timer.trim()).toBe("Nothing is waiting in the queue.");
        writeFileSync(
          deferredFile(),
          JSON.stringify({
            until: Date.now() + 30 * MIN,
            why: "Javi has thirty minutes to answer",
            paths: ["plans/dropped.md", "plans/asks.md"],
            pid: null,
          }),
        );
        queue(["wrote"], {
          session_id: ids.planner,
          agent_type: "workflow:planner",
          tool_name: "Edit",
          tool_input: { file_path: file },
        });
        expect(JSON.parse(readFileSync(deferredFile(), "utf8")).paths).toEqual(["plans/asks.md"]);
        // The assistant drops a plan too: its write takes it out the same way (/code-review).
        writeFileSync(
          deferredFile(),
          JSON.stringify({
            until: Date.now() + 30 * MIN,
            why: "w",
            paths: ["plans/dropped.md", "plans/asks.md"],
            pid: null,
          }),
        );
        queue(["wrote"], {
          session_id: ids.planner,
          agent_type: "workflow:assistant",
          tool_name: "Edit",
          tool_input: { file_path: "plans/dropped.md" },
        });
        expect(JSON.parse(readFileSync(deferredFile(), "utf8")).paths).toEqual(["plans/asks.md"]);
        // An executor's Building line on it is refused, with the start's words (/code-review).
        const building = queue(["tool"], {
          session_id: ids.exec,
          agent_type: "workflow:executor",
          tool_name: "Edit",
          tool_input: {
            file_path: file,
            old_string: "# Dropped\n",
            new_string: `# Dropped\n\n## Building, 30 October 2026, session ${ids.exec}\n`,
          },
        });
        expect(JSON.parse(building).hookSpecificOutput.permissionDecisionReason).toBe(
          "plans/dropped.md is dropped (30 October 2026): nothing to build.",
        );
      } finally {
        rmSync(deferredFile(), { force: true });
        rmSync(file, { force: true });
        rmSync(stateFile(ids.exec), { force: true });
      }
    });

    // plans/plans-as-github-issues.md, part 3: a planned plan waits for Ready.
    it("a planned plan is skipped by the default pick, refused by path and listed with its issue", () => {
      const file = join(dir, "plans", "planned.md");
      const planned = `${head.replace("# ", "# Planned ")}\nIssue: #12.\n\n## What was asked\n`;
      writeFileSync(file, planned);
      const words =
        'plans/planned.md is planned and waits on GitHub (#12): it is built once the issue is labelled status: ready, or Javi says so in the assistant\'s chat, which writes its "Ready" section.';
      try {
        expect(start()).not.toContain("plans/planned.md");
        expect(start("plans/planned.md").trim()).toBe(words);
        expect(start("plans/plain.md", "plans/planned.md")).not.toContain("Would run");
        const out = queue(["list"]);
        expect(out).toMatch(
          /\nPlanned, waiting on GitHub\n {2}plans\/planned\.md +#12, since \d+ [A-Z][a-z]+\n/,
        );
        expect(out.slice(out.indexOf("Ready, oldest first"))).not.toContain("plans/planned.md");
        // An executor's Building line on it is refused, with the start's words.
        const building = queue(["tool"], {
          session_id: ids.exec,
          agent_type: "workflow:executor",
          tool_name: "Write",
          tool_input: {
            file_path: file,
            content: planned.replace(
              "\n## What was asked",
              `\n## Building, 3 November 2026, session ${ids.exec}\n\n## What was asked`,
            ),
          },
        });
        expect(JSON.parse(building).hookSpecificOutput.permissionDecisionReason).toBe(words);
        // Ready on GitHub: it is a plan like any other.
        writeFileSync(
          file,
          `${planned}\n## Ready, 4 November 2026\n\nReady on GitHub, 4 November.\n`,
        );
        expect(start("plans/planned.md")).toContain("Would run");
      } finally {
        rmSync(file, { force: true });
        rmSync(stateFile(ids.exec), { force: true });
      }
    });

    it("a timer whose plans were cleared leaves a newer deferral standing", () => {
      const newer = { until: Date.now() + 30 * MIN, why: "w", paths: ["plans/b.md"], pid: 1 };
      writeFileSync(deferredFile(), JSON.stringify(newer));
      // The old timer fires at once on a plan that is gone, and starts nothing.
      const out = queue(
        ["start", "--timer", String(Date.now()), "--deferral", "asking", "plans/gone.md"],
        {},
        [live[0]],
      );
      expect(out).toBe("");
      expect(JSON.parse(readFileSync(deferredFile(), "utf8"))).toEqual(newer);
      rmSync(deferredFile());
    });

    it("plans prints the window's deferral beside the Asking row, from the same question", () => {
      rmSync(deferredFile(), { force: true });
      const { state } = question({ brief: "plans/asks.md" });
      const at = state.asked["plans/asks.md"];
      const out = queue(["list"]);
      takeDeferral();
      expect(out).toContain(
        `Deferred until ${hhmm(at + 30 * MIN + 5000)}: Javi has thirty minutes to answer; plans/asks.md`,
      );
      expect(out).toContain(`the executor decides at ${hhmm(at + 30 * MIN)}`);
    });

    it("a timer's start takes only what is still waiting, and the window's replaces an idle executor", () => {
      const timerStart = (paths: string[], deferral = "asking") =>
        execFileSync(
          "node",
          [
            "--input-type=module",
            "-e",
            `import { start } from ${JSON.stringify(join(here, "plan-queue.mjs"))};
             console.log(start(${JSON.stringify(paths)}, { dry: true, timer: true, deferral: ${JSON.stringify(deferral)} }));`,
          ],
          {
            encoding: "utf8",
            env: {
              ...process.env,
              CLAUDE_PROJECT_DIR: dir,
              WORKFLOW_ROOT: dir,
              WORKFLOW_PROJECTS: projects,
              WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
              WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
              // The executor in its worktree, executor-1 (plans/parallel-executors.md).
              WORKFLOW_LIVE: JSON.stringify(
                live.map((one) => ({
                  ...one,
                  cwd: /Executor/.test(one.name)
                    ? join(dir, ".claude", "worktrees", "executor-1")
                    : dir,
                })),
              ),
            },
          },
        );
      asked(40);
      writeFileSync(
        join(dir, "plans", "built.md"),
        `${head}\n## Built, 28 October 2026\n\nCommit \`0123abcd\`.\n`,
      );
      writeFileSync(
        join(dir, "plans", "taken.md"),
        `${head}\n## Building, 28 October 2026, session ${ids.exec}\n`,
      );
      writeFileSync(stateFile(ids.exec), JSON.stringify({ agent: "executor" }));
      try {
        expect(timerStart(["plans/built.md", "plans/taken.md"]).trim()).toBe(
          "Nothing is waiting in the queue.",
        );
        rmSync(join(dir, "plans", "taken.md"));
        const out = timerStart(["plans/built.md", "plans/asks.md"]);
        expect(out).toContain("Would run: claude");
        expect(out).toContain("Build plans/asks.md.");
        expect(out).toContain(
          "Would retire Asks Executor 1 [a3000000]: idle while a plan's thirty minutes ran out, and the queue cannot message it.",
        );
        // A usage limit's timer refuses beside the live executor, as before.
        expect(timerStart(["plans/asks.md"], "")).toContain("An executor is alive");
        // A plan dated before the queue, deferred by path, is kept.
        writeFileSync(
          join(dir, "plans", "older.md"),
          "# O\n\nPlan only, 20 October 2026, for Javi.\n",
        );
        expect(timerStart(["plans/built.md", "plans/older.md"])).toContain("Build plans/older.md.");
      } finally {
        rmSync(join(dir, "plans", "older.md"), { force: true });
        rmSync(join(dir, "plans", "built.md"), { force: true });
        rmSync(join(dir, "plans", "taken.md"), { force: true });
        rmSync(stateFile(ids.exec), { force: true });
      }
    });

    it("a question does not hold a plan written over thirty minutes ago and never asked", () => {
      rmSync(deferredFile(), { force: true });
      const file = join(dir, "plans", "asks.md");
      const long = (Date.now() - 40 * MIN) / 1000;
      utimesSync(file, long, long);
      try {
        const { state } = question({ brief: "plans/asks.md" });
        expect(state.asked).toBeUndefined();
        expect(existsSync(deferredFile())).toBe(false);
      } finally {
        const fresh = Date.now() / 1000;
        utimesSync(file, fresh, fresh);
      }
    });

    it("the window's start, deferred by usage, stays the window's", () => {
      rmSync(deferredFile(), { force: true });
      asked(40);
      const usageFile = join(dir, ".claude", "usage.json");
      const now = Date.now() / 1000;
      writeFileSync(
        usageFile,
        JSON.stringify({ at: now, five_hour: { used_percentage: 90, resets_at: now + 3600 } }),
      );
      try {
        execFileSync(
          "node",
          [
            "--input-type=module",
            "-e",
            `import { start } from ${JSON.stringify(join(here, "plan-queue.mjs"))};
             console.log(start(["plans/asks.md"], { timer: true, deferral: "asking" }));`,
          ],
          {
            encoding: "utf8",
            env: {
              ...process.env,
              CLAUDE_PROJECT_DIR: dir,
              WORKFLOW_ROOT: dir,
              WORKFLOW_USAGE_FILE: usageFile,
              WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
              WORKFLOW_LIVE: JSON.stringify([{ ...live[0], cwd: dir }]),
            },
          },
        );
        expect(existsSync(join(dir, ".claude", "executor.deferred"))).toBe(false);
        expect(takeDeferral()).toMatchObject({
          paths: ["plans/asks.md"],
          why: "the five-hour window is at 90 percent",
        });
      } finally {
        rmSync(usageFile, { force: true });
      }
    });

    it("a window's timer that finds its plan asked again re-arms it at the new window", () => {
      rmSync(deferredFile(), { force: true });
      const at = asked(5);
      const out = execFileSync(
        "node",
        [
          "--input-type=module",
          "-e",
          `import { start } from ${JSON.stringify(join(here, "plan-queue.mjs"))};
           console.log(start(["plans/asks.md"], { timer: true, deferral: "asking" }));`,
        ],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            CLAUDE_PROJECT_DIR: dir,
            WORKFLOW_ROOT: dir,
            WORKFLOW_LIVE: JSON.stringify([{ ...live[0], cwd: dir }]),
          },
        },
      );
      expect(out).toContain("plans/asks.md asks Javi through the assistant chat until");
      const written = takeDeferral();
      expect(written.paths).toEqual(["plans/asks.md"]);
      expect(written.until).toBe(at + 30 * MIN + 5000);
    });

    describe("the executor's Building line on a held plan", () => {
      const file = () => join(dir, "plans", "asks.md");
      const line = `## Building, 28 October 2026, session ${ids.exec}`;
      const exec = (mode: string, tool_name: string, tool_input: object) =>
        queue([mode], {
          session_id: ids.exec,
          agent_type: "workflow:executor",
          cwd: join(dir, ".claude", "worktrees", "executor-1"),
          tool_name,
          tool_input,
        });
      const edit = (new_string: string) =>
        exec("tool", "Edit", {
          file_path: file(),
          old_string: "## Decisions for Javi",
          new_string,
        });
      const denied = (out: string) =>
        out ? JSON.parse(out).hookSpecificOutput?.permissionDecisionReason || "" : "";
      const words = (at: number) =>
        `plans/asks.md is still asking Javi (its planner's until ${hhmm(at + 30 * MIN)}): build the other plans first, and come back to it after ${hhmm(at + 30 * MIN)}, or once its "Decided" says Javi wants it built now.`;
      afterAll(() => {
        writeFileSync(file(), asks);
        rmSync(stateFile(ids.exec), { force: true });
      });

      it("the tool hook refuses it by Edit, MultiEdit or Write while the plan asks, with the words", () => {
        const at = asked(5);
        expect(denied(edit(`${line}\n\n## Decisions for Javi`))).toBe(words(at));
        expect(
          denied(
            exec("tool", "MultiEdit", {
              file_path: file(),
              edits: [{ old_string: "# X\n", new_string: `# X\n\n${line}\n` }],
            }),
          ),
        ).toBe(words(at));
        expect(
          denied(exec("tool", "Write", { file_path: file(), content: `${line}\n\n${asks}` })),
        ).toBe(words(at));
      });

      it("lets it through past the window, with a Decided, or with the planner gone", () => {
        asked(40);
        expect(edit(`${line}\n\n## Decisions for Javi`)).toBe("");
        asked(5);
        // Javi said in the executor's chat to build it now: his word in Decided, first or with the line.
        expect(
          edit(
            `${line}\n\n## Decided, 28 October 2026\n\nJavi said in the executor's chat to build it now.\n\n## Decisions for Javi`,
          ),
        ).toBe("");
        writeFileSync(file(), `${asks}\n## Decided, 28 October 2026\n\nBuild it now (Javi).\n`);
        try {
          expect(edit(`${line}\n\n## Decisions for Javi`)).toBe("");
        } finally {
          writeFileSync(file(), asks);
        }
        expect(
          queue(
            ["tool"],
            {
              session_id: ids.exec,
              agent_type: "workflow:executor",
              tool_name: "Edit",
              tool_input: {
                file_path: file(),
                old_string: "## Decisions for Javi",
                new_string: `${line}\n\n## Decisions for Javi`,
              },
            },
            [live[1]],
          ),
        ).toBe("");
      });

      it("lets the executor's other edits to the held plan through, and its edits elsewhere", () => {
        asked(5);
        expect(edit("A note.\n\n## Decisions for Javi")).toBe("");
        // A Building line already there is not added by an edit beside it.
        writeFileSync(file(), `${asks}\n${line}\n`);
        try {
          expect(edit("A note.\n\n## Decisions for Javi")).toBe("");
        } finally {
          writeFileSync(file(), asks);
        }
        expect(
          exec("tool", "Write", {
            file_path: join(dir, ".claude", "worktrees", "executor-1", "notes.md"),
            content: `${line}\n`,
          }),
        ).toBe("");
      });

      it("the wrote hook takes a line a shell wrote out again, and leaves one past the window", () => {
        const at = asked(5);
        rmSync(stateFile(ids.exec), { force: true });
        writeFileSync(file(), asks.replace("\n## Decisions", `\n${line}\n\n## Decisions`));
        const out = JSON.parse(exec("wrote", "Bash", { command: "sed -i ... plans/asks.md" }));
        expect(out.decision).toBe("block");
        expect(out.reason).toBe(`${words(at)} Its Building line was taken out.`);
        expect(readFileSync(file(), "utf8")).not.toContain("## Building, ");
        asked(40);
        writeFileSync(file(), asks.replace("\n## Decisions", `\n${line}\n\n## Decisions`));
        expect(exec("wrote", "Bash", { command: "sed -i ... plans/asks.md" })).toBe("");
        expect(readFileSync(file(), "utf8")).toContain(line);
        // Let through once, it is not judged again, a new question or not.
        expect(JSON.parse(readFileSync(stateFile(ids.exec), "utf8")).taken).toEqual([
          "plans/asks.md",
        ]);
        asked(5);
        expect(exec("wrote", "Bash", { command: "true" })).toBe("");
        expect(readFileSync(file(), "utf8")).toContain(line);
        // A plan whose line is gone drops from the list, and is judged afresh.
        writeFileSync(file(), asks);
        expect(exec("wrote", "Bash", { command: "true" })).toBe("");
        expect(JSON.parse(readFileSync(stateFile(ids.exec), "utf8")).taken).toEqual([]);
      });

      it("before any question, a shell's line is judged by the plan's time before the command", () => {
        // The planner wrote the plan just now and has not asked yet (Codex).
        writeFileSync(
          stateFile(ids.planner),
          JSON.stringify({ agent: "planner", brief: "plans/asks.md", plans: [] }),
        );
        rmSync(stateFile(ids.exec), { force: true });
        writeFileSync(file(), asks);
        const before = statSync(file()).mtimeMs;
        expect(exec("tool", "Bash", { command: "sed -i 's/x/y/' plans/asks.md" })).toBe("");
        expect(JSON.parse(readFileSync(stateFile(ids.exec), "utf8")).plansAt).toMatchObject({
          "plans/asks.md": before,
        });
        writeFileSync(file(), asks.replace("\n## Decisions", `\n${line}\n\n## Decisions`));
        const out = JSON.parse(exec("wrote", "Bash", { command: "sed -i 's/x/y/' plans/asks.md" }));
        expect(out.reason).toBe(`${words(before)} Its Building line was taken out.`);
        expect(readFileSync(file(), "utf8")).not.toContain("## Building, ");
        writeFileSync(file(), asks);
      });

      it("an Edit let through with no sessions read is judged again at the next command (Codex)", () => {
        asked(5);
        rmSync(stateFile(ids.exec), { force: true });
        const input = {
          session_id: ids.exec,
          agent_type: "workflow:executor",
          tool_name: "Edit",
          tool_input: {
            file_path: file(),
            old_string: "## Decisions for Javi",
            new_string: `${line}\n\n## Decisions for Javi`,
          },
        };
        const blind = execFileSync("node", [join(here, "plan-queue.mjs"), "tool"], {
          input: JSON.stringify(input),
          encoding: "utf8",
          env: { ...process.env, CLAUDE_PROJECT_DIR: dir, WORKFLOW_LIVE: "null" },
        });
        expect(blind).toBe("");
        expect(existsSync(stateFile(ids.exec))).toBe(false);
        writeFileSync(file(), asks.replace("\n## Decisions", `\n${line}\n\n## Decisions`));
        expect(JSON.parse(exec("wrote", "Bash", { command: "true" })).decision).toBe("block");
        expect(readFileSync(file(), "utf8")).not.toContain("## Building, ");
        writeFileSync(file(), asks);
      });
    });

    it("editedText and buildingAdded read an edit's result", () => {
      expect(editedText("Edit", { old_string: "a", new_string: "b" }, "aa")).toBe("ba");
      expect(
        editedText("Edit", { old_string: "a", new_string: "b", replace_all: true }, "aa"),
      ).toBe("bb");
      expect(editedText("Edit", { old_string: "z", new_string: "b" }, "aa")).toBe("aa");
      expect(editedText("Edit", { old_string: "", new_string: "new" }, "")).toBe("new");
      expect(editedText("Write", { content: "c" }, "aa")).toBe("c");
      expect(
        editedText(
          "MultiEdit",
          {
            edits: [
              { old_string: "a", new_string: "b" },
              { old_string: "b", new_string: "$&c" },
            ],
          },
          "a",
        ),
      ).toBe("$&c");
      const building = "## Building, 28 October 2026, session x";
      expect(buildingAdded("# X\n", `# X\n${building}\n`)).toEqual([building]);
      expect(buildingAdded(`${building}\n`, `${building}\nmore\n`)).toEqual([]);
      expect(buildingAdded("# X\n## Building it\n", "# X\n## Building it\n1.\n")).toEqual([]);
    });

    it("the executor's Stop hook names a held plan only past the window, or with its planner gone", () => {
      asked(5);
      rmSync(stateFile(ids.exec), { force: true });
      const reason = () =>
        JSON.parse(queue(["stop"], { session_id: ids.exec, agent_type: "executor" })).reason;
      const within = reason();
      expect(within).toContain("plans/plain.md");
      expect(within).not.toContain("plans/asks.md");
      // One plan a stop (plans/parallel-executors.md, part 2): plain.md set
      // aside, the held plan is the first free once it may be named.
      const plain = join(dir, "plans", "plain.md");
      const aside = join(dir, "plans", "plain.txt");
      renameSync(plain, aside);
      try {
        asked(40);
        rmSync(stateFile(ids.exec), { force: true });
        expect(reason()).toContain(
          'plans/asks.md (decisions unanswered: the recommended options, "Asked once")',
        );
        // The planner's chat gone: the plan is the executor's at once.
        asked(5);
        rmSync(stateFile(ids.exec), { force: true });
        const gone = JSON.parse(
          queue(["stop"], { session_id: ids.exec, agent_type: "executor" }, [live[1]]),
        ).reason;
        expect(gone).toContain("plans/asks.md (decisions unanswered");
      } finally {
        renameSync(aside, plain);
      }
    });
  });
});
