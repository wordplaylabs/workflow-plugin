import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  canStart,
  sessionsOf,
  statusOf,
  decideEnd,
  endedEdit,
  goneEdit,
  describeSession,
  stateOf,
  stoppedEdit,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import { here, stateFile, withOrigin } from "./helpers";

/** A finished chat ends an hour after it goes quiet. */
describe("a finished chat ends", () => {
  const MIN = 60_000;
  const now = Date.UTC(2026, 9, 27, 22, 0);
  const done = { kind: "background", state: "done", sessionId: "s", name: "Ends Executor 1" };
  const used = (minutes: number) => ({ context: 150_000, at: now - minutes * MIN });

  it("decideEnd: done, cold and nothing under way ends; anything else says why not", () => {
    expect(decideEnd({ row: done, usage: used(70), now })).toEqual({ end: true });
    expect(decideEnd({ row: done, usage: used(20), now })).toEqual({
      end: false,
      why: "its cache is still warm",
    });
    expect(decideEnd({ row: done, usage: used(20), now, force: true })).toEqual({ end: true });
    // A blocked chat whose turn is over with no prompt open is finished; one
    // with a prompt open, or with no process, is kept.
    const blocked = { ...done, state: "blocked" };
    expect(
      decideEnd({ row: { ...blocked, pid: 1, status: "idle" }, usage: used(70), now }),
    ).toEqual({ end: true });
    expect(
      decideEnd({ row: { ...blocked, pid: 1, status: "idle" }, usage: used(20), now }),
    ).toEqual({ end: false, why: "its cache is still warm" });
    expect(
      decideEnd({
        row: { ...blocked, pid: 1, status: "waiting", waitingFor: "input needed" },
        usage: used(70),
        now,
      }),
    ).toEqual({ end: false, why: "its state is blocked" });
    // One reading: a prompt `statusOf` reads standing keeps it, whatever `status` says.
    expect(
      decideEnd({
        row: { ...blocked, pid: 1, status: "idle", waitingFor: "permission prompt" },
        usage: used(70),
        now,
      }),
    ).toEqual({ end: false, why: "its state is blocked" });
    expect(decideEnd({ row: blocked, usage: used(70), now, force: true })).toEqual({
      end: false,
      why: "its state is blocked",
    });
    // `done` with a prompt standing is never finished.
    const prompted = { ...done, pid: 1, status: "waiting", waitingFor: "permission prompt" };
    const open = { end: false, why: "a question or a prompt is open in it" };
    expect(decideEnd({ row: prompted, usage: used(70), now })).toEqual(open);
    expect(decideEnd({ row: prompted, usage: used(70), now, force: true })).toEqual(open);
    expect(decideEnd({ row: prompted, usage: used(70), now, immediate: true })).toEqual({
      end: true,
    });
    // Its turn over and a command it started in the background still running,
    // whichever state Claude Code gives it: ending it would end the command.
    const running = { ...done, pid: 1, status: "busy" };
    const kept = { end: false, why: "it is busy" };
    expect(decideEnd({ row: running, usage: used(70), now })).toEqual(kept);
    expect(decideEnd({ row: running, usage: used(70), now, force: true })).toEqual(kept);
    expect(decideEnd({ row: running, usage: used(70), now, immediate: true })).toEqual({
      end: true,
    });
    expect(decideEnd({ row: { ...done, state: "working" }, now, force: true })).toEqual({
      end: false,
      why: "its state is working",
    });
    expect(decideEnd({ row: done, usage: used(70), on: "plans/x.md", now })).toEqual({
      end: false,
      why: "it has plans/x.md under way",
    });
    expect(decideEnd({ row: { ...done, kind: "interactive" }, usage: used(70), now })).toEqual({
      end: false,
      why: "it is not a background session of the queue",
    });
    expect(decideEnd({ row: null, now })).toMatchObject({ end: false });
    // No usage known: the timer fired an hour after the Stop that armed it.
    expect(decideEnd({ row: done, now })).toEqual({ end: true });
    // A planner holding an untaken plan ends like the rest (Decided 1): nothing in the rule reads it.
    expect(decideEnd({ row: { ...done, name: "Ends Planner 1" }, usage: used(70), now })).toEqual({
      end: true,
    });
  });

  // `--now` ends a named chat whatever it is doing.
  it("decideEnd: immediate ends a working or warm one, and returns the plan it had under way", () => {
    const working = { ...done, state: "working" };
    expect(decideEnd({ row: working, now, force: true })).toEqual({
      end: false,
      why: "its state is working",
    });
    expect(decideEnd({ row: working, now, immediate: true })).toEqual({ end: true });
    expect(decideEnd({ row: { ...done, state: "blocked" }, now, immediate: true })).toEqual({
      end: true,
    });
    expect(decideEnd({ row: done, usage: used(5), now, immediate: true })).toEqual({ end: true });
    expect(decideEnd({ row: working, on: "plans/x.md", now, immediate: true })).toEqual({
      end: true,
      on: "plans/x.md",
    });
    // Still only the queue's background sessions: the owner's own chat is his.
    expect(
      decideEnd({ row: { ...done, kind: "interactive" }, now, immediate: true }),
    ).toMatchObject({ end: false });
  });

  it("stoppedEdit puts a Stopped section in place of the build's lines and keeps the plan's head", () => {
    const head = "Short plan, 18 December 2026, by the assistant.\n\nLands: topic one.\n";
    const at = { path: "plans/a.md", day: "18 December 2026" };
    const words =
      "No executor takes the plan while this section stands. Whoever writes the change takes this section out and runs plans start plans/a.md. The next executor stashes what the ended chat left in that worktree (git stash, which deletes nothing, and which nobody else needs to run), then builds the plan from the plan's first step.";
    const out = stoppedEdit(
      `# A\n\n## Building, 18 December 2026, session abc\n\n${head}\n## The change\n\nIt.\n\n## Built, 18 December 2026\n\nCommit @@sha@@.\n`,
      { ...at, sessionId: "abc", branch: "a", tree: "executor-1", copy: "plans/a/stopped.md" },
    );
    expect(out).toBe(
      `# A\n\n${head}\n## Stopped, 18 December 2026, for a change to the plan\n\nThe executor's chat, session abc, was building this plan on branch \`a\` in worktree \`executor-1\`, and plans change ended that chat before the plan's work was pushed. ${words} The plan as it stood, with what that build wrote in it, is in plans/a/stopped.md.\n\n## The change\n\nIt.\n`,
    );
    expect(stateOf(out)).toMatchObject({
      state: "ready",
      stopped: { day: "18 December 2026" },
      lands: { kind: "topic", name: "one" },
    });
    // The chat gone before the command: said so, and with nothing else taken out no copy.
    expect(
      stoppedEdit(`# A\n\n## Building, 18 December 2026, session abc\n\n${head}\n## The change\n`, {
        ...at,
        sessionId: "abc",
        ended: false,
        copy: "plans/a/stopped.md",
      }),
    ).toBe(
      `# A\n\n${head}\n## Stopped, 18 December 2026, for a change to the plan\n\nThe executor's chat, session abc, was building this plan and had ended, and plans change stopped the plan before its work was pushed. ${words}\n\n## The change\n`,
    );
    // Handed over after a first hand-over: neither section names a step of the
    // build to come, and a head line under one is the plan's own.
    const handed = stoppedEdit(
      "# A\n\nShort plan, 18 December 2026, by the assistant.\n\n## Handing over, 18 December 2026\n\nStep in hand: 3.\n\n## Resumed, 18 December 2026, session old, at step 2\n\nStep in hand: 2.\n\nLands: topic one.\n\n## The change\n",
      { ...at, branch: "(unknown)" },
    );
    expect(handed).toBe(
      `# A\n\n${head}\n## Stopped, 18 December 2026, for a change to the plan\n\nThis plan was handed over, and plans change stopped it before the plan's work was pushed. ${words}\n\n## The change\n`,
    );
    // An example in a fenced block stops nothing.
    expect(
      stateOf(`# A\n\n${head}\n\`\`\`\n## Stopped, 1 December 2026\n\`\`\`\n`),
    ).not.toHaveProperty("stopped");
  });

  it("endedEdit hands a plan over, and puts a brief back in the queue", () => {
    const plan =
      "# A plan\n\n## Building, 28 October 2026, session abc\n\nShort plan, 28 October 2026, by the assistant.\n\n## The change\n";
    const out = endedEdit(plan, {
      sessionId: "abc",
      branch: "fix",
      day: "28 October 2026",
    });
    expect(out).not.toContain("## Building");
    expect(out).toContain(
      "Short plan, 28 October 2026, by the assistant.\n\n## Handing over, 28 October 2026, ended with plans end --now\n\nStep in hand: unknown, session abc was ended with plans end --now on branch `fix` in the middle of its work. Read the branch's commits for what it did.\n",
    );
    expect(stateOf(out)).toMatchObject({
      state: "handed",
      branch: "fix",
      step: expect.stringMatching(/^unknown/),
    });
    const brief =
      "# A brief\n\n## Planning, 28 October 2026, session abc\n\nBrief for the planner, 28 October 2026.\n\nWhat to plan.\n";
    // A brief only loses its Planning line: a Handing over line would read as an executor's taking.
    const back = endedEdit(brief, { sessionId: "abc", day: "28 October 2026" });
    expect(back).toBe("# A brief\n\nBrief for the planner, 28 October 2026.\n\nWhat to plan.\n");
    expect(stateOf(back)).toMatchObject({ kind: "Brief", state: "brief" });
    // Another session's line, or none (it wrote Built while it was stopped), is left as it is.
    expect(endedEdit(plan, { sessionId: "other" })).toBe(plan);
  });

  // `plans end --now` finds a plan by a short line, so the line it ends is the
  // short one too.
  it("endedEdit hands over a plan and frees a brief whose line names the session by a short id", () => {
    const id = "abcd1234-0000-4000-8000-000000000001";
    const plan = `# A plan\n\n## Building, 25 November 2026, session abcd1234\n\nShort plan, 25 November 2026, by the assistant.\n`;
    const out = endedEdit(plan, { sessionId: id, day: "25 November 2026" });
    expect(out).not.toContain("## Building");
    expect(stateOf(out)).toMatchObject({ state: "handed" });
    const brief = `# A brief\n\n## Planning, 25 November 2026, session abcd1234-00\n\nBrief for the planner, 25 November 2026.\n`;
    expect(endedEdit(brief, { sessionId: id })).toBe(
      "# A brief\n\nBrief for the planner, 25 November 2026.\n",
    );
    // Another session's start, or one under eight, is left as it is.
    const other = plan.replace("abcd1234", "abcd1239");
    expect(endedEdit(other, { sessionId: id })).toBe(other);
    const under = plan.replace("abcd1234", "abcd123");
    expect(endedEdit(under, { sessionId: id })).toBe(under);
  });

  it("reads a chat as waiting for input only while a prompt stands", () => {
    const usage = {
      at: now / 1000,
      five_hour: { used_percentage: 10, resets_at: now / 1000 + 3600 },
    };
    const base = { name: "Ends Planner 1", kind: "background", cwd: "/x" };
    const read = (row: object, at = now - MIN, context = 300_000) =>
      sessionsOf("planner", [{ sessionId: "b1000000-0000", ...base, ...row }], [], {
        trees: [{ path: "/x", branch: "" }],
        stateFor: () => ({ agent: "planner", plans: [] }),
        usageFor: () => ({ context, at }),
      } as never)[0];
    const start = (one: unknown) =>
      canStart({ kind: "planner", now, usage, name: "Ends", sessions: [one] as never });
    // The example: its turn is over on a refused token, no question open.
    const example = { pid: 159062, status: "idle", state: "blocked" };
    const quiet = read(example);
    expect(quiet.status).toBe("idle");
    expect(describeSession(quiet)).toContain("Ends Planner 1 [b1000000], idle");
    expect(describeSession(quiet)).not.toContain("waiting for input");
    // Warm and under its ceiling, it is sent the brief like any idle planner.
    const warm = start(read(example, now - MIN, 100_000));
    expect(warm).toMatchObject({ wait: true, held: true });
    expect(JSON.stringify(warm)).not.toMatch(/answers it|question or a prompt/);
    // Cold and over its ceiling, it is replaced like any idle planner.
    const cold = start(read(example, now - 130 * MIN));
    expect(cold).toMatchObject({ start: true });
    expect(cold.replace).toEqual([expect.objectContaining({ name: "Ends Planner 1" })]);
    expect(JSON.stringify(cold)).not.toMatch(/answers it|question or a prompt/);
    // A question open, and a permission prompt: waiting, started beside, never replaced.
    const question = { pid: 1, status: "waiting", waitingFor: "input needed", state: "blocked" };
    const permission = {
      pid: 1,
      status: "waiting",
      waitingFor: "permission prompt",
      state: "blocked",
    };
    for (const [row, words] of [
      [question, "waiting for input"],
      [permission, "waiting for input, permission prompt"],
    ] as const) {
      const one = read(row, now - 130 * MIN);
      expect(one.status).toBe(words);
      expect(describeSession(one)).toContain(`Ends Planner 1 [b1000000], ${words}`);
      const beside = start(one);
      expect(beside).toMatchObject({ start: true });
      expect(beside).not.toHaveProperty("replace");
      expect(beside.note).toContain(
        "a question or a prompt is open in its chat, and it takes nothing until Javi answers it",
      );
    }
    // An interactive chat with the question tool open reads the same.
    expect(
      statusOf({
        sessionId: "i",
        kind: "interactive",
        pid: 2,
        status: "waiting",
        waitingFor: "input needed",
      }),
    ).toBe("waiting for input");
    // No process: not running, started beside, never replaced.
    const gone = read({ state: "blocked" }, now - 130 * MIN);
    expect(gone.status).toBe("not running");
    expect(describeSession(gone)).toContain("Ends Planner 1 [b1000000], not running");
    const besideGone = start(gone);
    expect(besideGone).toMatchObject({ start: true });
    expect(besideGone).not.toHaveProperty("replace");
    expect(besideGone.note).toContain("(its process is not running)");
    // An executor waiting on its owner refuses the start.
    const executor = { ...read(question), kind: "executor" as const };
    expect(canStart({ now, usage, name: "Ends", sessions: [executor] })).toMatchObject({
      refuse: true,
    });
    // An executor with no process, holding the lock with a plan under way, is
    // not alive: the start replaces it.
    const goneId = "e1000000-0000";
    const lock = { sessionId: goneId, pid: 999_999, name: "Ends Executor 1" };
    const [goneExecutor] = sessionsOf(
      "executor",
      [{ sessionId: goneId, name: "Ends Executor 1", kind: "background", cwd: "/x" }],
      [lock],
      {
        trees: [{ path: "/x", branch: "" }],
        plans: [{ path: "plans/a.md", state: "building", session: goneId }],
        stateFor: () => ({ agent: "executor" }),
        usageFor: () => ({ context: 50_000, at: now - MIN }),
      } as never,
    );
    expect(goneExecutor).toMatchObject({
      status: "not running",
      on: "plans/a.md",
    });
    const takeOver = canStart({
      now,
      usage,
      name: "Ends",
      lock,
      alive: () => true,
      sessions: [goneExecutor],
    });
    expect(takeOver).toMatchObject({ start: true });
    expect(takeOver.replace).toEqual([
      expect.objectContaining({ name: "Ends Executor 1", why: "its process is not running" }),
    ]);
    // Beside a live executor still worth reusing, the start is refused as before.
    const liveOne = { ...goneExecutor, sessionId: "e2000000-0000", status: "busy", on: "" };
    expect(canStart({ now, usage, name: "Ends", sessions: [goneExecutor, liveOne] })).toMatchObject(
      { refuse: true },
    );
  });

  it("says when a chat ends, and where each plan a planner holds stands", () => {
    const at = Date.now() + 30 * MIN;
    const hhmm = new Date(at).toTimeString().slice(0, 5);
    const executor = {
      kind: "executor" as const,
      sessionId: "e1000000-0000",
      id: "",
      name: "Ends Executor 1",
      status: "idle",
      where: "checkout",
      branch: "",
      holdsLock: false,
      retired: false,
      on: "",
      endsAt: at,
    };
    expect(describeSession(executor)).toBe(
      `Ends Executor 1 [e1000000], idle, ends at ${hhmm} if left quiet, in the checkout`,
    );
    // A turn under way is not quiet.
    expect(describeSession({ ...executor, status: "busy" })).toBe(
      "Ends Executor 1 [e1000000], busy, in the checkout",
    );
    expect(describeSession({ ...executor, endsAt: Date.now() - MIN })).toBe(
      "Ends Executor 1 [e1000000], idle, in the checkout",
    );
    const live = [{ sessionId: "e1000000-0000", name: "Ends Executor 1" }];
    const plans = [
      { path: "plans/a.md", state: "ready" },
      { path: "plans/b.md", state: "ready", asks: true },
      { path: "plans/c.md", state: "built" },
      { path: "plans/d.md", state: "building", session: "e1000000-0000" },
    ];
    const [planner] = sessionsOf(
      "planner",
      [{ sessionId: "p1000000-0000", name: "Ends Planner 1", kind: "background", status: "idle" }],
      [],
      {
        trees: [],
        plans,
        stateFor: () => ({
          agent: "planner",
          plans: ["plans/a.md", "plans/b.md", "plans/c.md"],
          end: { pid: null, at },
        }),
        usageFor: () => null,
      } as never,
    );
    expect(describeSession(planner)).toBe(
      `Ends Planner 1 [p1000000], idle, ends at ${hhmm} if left quiet, holds plans/a.md (ready, for the executor), plans/b.md (unanswered, the executor decides) and plans/c.md (built)`,
    );
    // "Asked once": within thirty minutes of its question, the plan is this planner's.
    const last = Date.now() - 5 * MIN;
    const [asking] = sessionsOf(
      "planner",
      [{ sessionId: "p1000000-0000", name: "Ends Planner 1", kind: "background", status: "idle" }],
      [],
      {
        trees: [],
        plans,
        stateFor: () => ({
          agent: "planner",
          plans: ["plans/b.md"],
          asked: { "plans/b.md": last },
        }),
        usageFor: () => null,
      } as never,
    );
    expect(describeSession(asking)).toContain(
      `holds plans/b.md (asks Javi here until ${new Date(last + 30 * MIN).toTimeString().slice(0, 5)})`,
    );
    const [retired] = sessionsOf(
      "planner",
      [
        ...live,
        { sessionId: "p2000000-0000", name: "Ends Planner 2", kind: "background", status: "idle" },
      ],
      null,
      {
        trees: [],
        plans,
        stateFor: (id: string) =>
          id.startsWith("p2")
            ? { agent: "planner", retired: true, plans: ["plans/d.md", "plans/e.md"] }
            : { agent: "executor" },
        usageFor: () => null,
      } as never,
    );
    expect(describeSession(retired)).toBe(
      "Ends Planner 2 [p2000000], idle, retired, its plans plans/d.md (building, Ends Executor 1) and plans/e.md (gone)",
    );
  });

  describe("in a fixture", () => {
    let dir: string;
    let projects: string;
    let log: string;
    const exec = "e2000000-0000-0000-0000-000000000000";
    const planner = "p3000000-0000-0000-0000-000000000000";
    const asker = "p4000000-0000-0000-0000-000000000000";
    const lone = "p5000000-0000-0000-0000-000000000000";
    const tty = "e6000000-0000-0000-0000-000000000000";
    const rows = [
      {
        sessionId: exec,
        id: "bg-e",
        name: "Ends Executor 1",
        kind: "background",
        state: "done",
        status: "idle",
      },
      {
        sessionId: asker,
        id: "bg-a",
        pid: 4242,
        name: "Ends Planner 1",
        kind: "background",
        state: "blocked",
        status: "waiting",
        waitingFor: "input needed",
      },
      {
        sessionId: planner,
        id: "bg-p",
        name: "Ends Planner 2",
        kind: "background",
        state: "done",
        status: "idle",
      },
      {
        sessionId: tty,
        name: "Ends Executor 2",
        kind: "interactive",
        state: "done",
        status: "idle",
      },
      {
        sessionId: lone,
        id: "bg-l",
        name: "Ends Planner 3",
        kind: "background",
        // Its turn is over with no prompt open, read blocked from its text:
        // a finished chat.
        state: "blocked",
        status: "idle",
      },
    ];
    const env = () => ({
      CLAUDE_PROJECT_DIR: dir,
      WORKFLOW_ROOT: dir,
      WORKFLOW_STOP_LOG: log,
      WORKFLOW_PROJECTS: projects,
      WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
      WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
      WORKFLOW_LIVE: JSON.stringify(rows.map((row) => ({ ...row, cwd: dir }))),
    });
    const queue = (args: string[], input: object = {}) =>
      execFileSync("node", [join(here, "plan-queue.mjs"), ...args], {
        input: JSON.stringify(input),
        encoding: "utf8",
        env: { ...process.env, ...env() },
      });
    const logged = () =>
      existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : [];
    const endAt = (line: string) => Number(/ at (\d+)$/.exec(line)![1]);

    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), "ends-"));
      projects = mkdtempSync(join(tmpdir(), "ends-projects-"));
      log = join(dir, "stops.log");
      execFileSync("git", ["init", "-q"], { cwd: dir });
      withOrigin(dir);
      mkdirSync(join(dir, ".claude"));
      mkdirSync(join(dir, "plans"));
      writeFileSync(join(dir, ".claude", "workflow.md"), "---\nname: Ends\nbranch: test\n---\n");
      writeFileSync(
        join(dir, "plans", "taken.md"),
        `# Taken\n\n## Building, 27 October 2026, session ${exec}\n\nPlan only, 27 October 2026, for Javi.\n`,
      );
      writeFileSync(
        stateFile(planner),
        JSON.stringify({ agent: "planner", plans: ["plans/taken.md"] }),
      );
      writeFileSync(
        stateFile(asker),
        JSON.stringify({ agent: "planner", plans: ["plans/asks.md"] }),
      );
      writeFileSync(stateFile(lone), JSON.stringify({ agent: "planner", plans: [] }));
    });
    // Each case starts with no name held by the case before it: a failed
    // start keeps its name for two minutes.
    beforeEach(() => rmSync(join(dir, ".claude", "starts.log.names.json"), { force: true }));
    afterAll(() => {
      for (const id of [exec, planner, asker, lone, tty]) rmSync(stateFile(id), { force: true });
      rmSync(dir, { recursive: true, force: true });
      rmSync(projects, { recursive: true, force: true });
    });

    it("arms one end timer an hour on at each stop of an executor, and of a planner the queue gave work", () => {
      rmSync(log, { force: true });
      rmSync(stateFile(exec), { force: true });
      const before = Date.now();
      expect(queue(["stop"], { session_id: exec, agent_type: "executor" })).toBe("");
      const first = logged();
      expect(first).toHaveLength(1);
      expect(first[0]).toMatch(new RegExp(`^end ${exec} at \\d+$`));
      expect(Math.abs(endAt(first[0]) - (before + 60 * MIN))).toBeLessThan(MIN);
      expect(JSON.parse(readFileSync(stateFile(exec), "utf8")).end.at).toBe(endAt(first[0]));
      queue(["stop"], { session_id: exec, agent_type: "executor" });
      const second = logged();
      expect(second).toHaveLength(2);
      expect(endAt(second[1])).toBeGreaterThanOrEqual(endAt(second[0]));
      expect(JSON.parse(readFileSync(stateFile(exec), "utf8")).end.at).toBe(endAt(second[1]));
      // A planner with plans arms the same; one the queue gave nothing arms nothing.
      rmSync(log, { force: true });
      queue(["stop"], { session_id: planner, agent_type: "planner" });
      expect(logged()).toEqual([expect.stringMatching(new RegExp(`^end ${planner} at `))]);
      queue(["stop"], { session_id: lone, agent_type: "planner" });
      expect(logged()).toHaveLength(1);
      // The owner's interactive executor is never the queue's to end: no timer.
      queue(["stop"], { session_id: tty, agent_type: "executor" });
      expect(logged()).toHaveLength(1);
      // plans says when it ends.
      const hhmm = new Date(endAt(second[1])).toTimeString().slice(0, 5);
      expect(queue([])).toContain(
        `Ends Executor 1 [e2000000], idle, ends at ${hhmm} if left quiet`,
      );
    });

    it("arms it on the retire too", { timeout: 30_000 }, () => {
      rmSync(log, { force: true });
      const tired = "e3000000-0000-0000-0000-000000000000";
      writeFileSync(stateFile(tired), JSON.stringify({ agent: "executor" }));
      const transcript = join(dir, "tired.jsonl");
      writeFileSync(
        transcript,
        `${JSON.stringify({
          type: "assistant",
          timestamp: new Date().toISOString(),
          message: { usage: { input_tokens: 10, cache_read_input_tokens: 250_000 } },
        })}\n`,
      );
      writeFileSync(
        join(dir, "plans", "waiting.md"),
        "# Waiting\n\nPlan only, 27 October 2026, for Javi.\n",
      );
      // A start a minute ago with nothing built since: the next start is refused, so none launches.
      writeFileSync(
        join(dir, ".claude", "starts.log"),
        `${JSON.stringify({ at: Date.now() - MIN, name: "Ends Executor 1", paths: [] })}\n`,
      );
      try {
        const said = queue(["stop"], {
          session_id: tired,
          agent_type: "executor",
          transcript_path: transcript,
        });
        expect(said).toContain("Retired: its context is 250k tokens");
        expect(logged()).toEqual([expect.stringMatching(new RegExp(`^end ${tired} at `))]);
        expect(JSON.parse(readFileSync(stateFile(tired), "utf8")).retired).toBe(true);
      } finally {
        rmSync(stateFile(tired), { force: true });
        rmSync(transcript, { force: true });
        rmSync(join(dir, "plans", "waiting.md"), { force: true });
        rmSync(join(dir, ".claude", "starts.log"), { force: true });
      }
    });

    it("plans end ends the finished chats, says why not for the rest, and takes an id", () => {
      rmSync(log, { force: true });
      // The executor's Building line is gone, so nothing is under way.
      writeFileSync(
        join(dir, "plans", "taken.md"),
        `# Taken\n\n## Built, 27 October 2026\n\nCommit 1234abcd.\n\nPlan only, 27 October 2026, for Javi.\n`,
      );
      const out = queue(["end"]);
      expect(logged()).toEqual(["bg-e", "bg-p", "bg-l"]);
      expect(out).toContain("Ended Ends Executor 1 [e2000000]: done.");
      expect(out).toContain("Ended Ends Planner 2 [p3000000]: done.");
      expect(out).toContain("Ended Ends Planner 3 [p5000000]: idle.");
      expect(out).toContain("Not ended: Ends Planner 1 [p4000000], its state is blocked.");
      expect(out).toContain(
        "Not ended: Ends Executor 2 [e6000000], it is not a background session of the queue.",
      );
      expect(out).not.toContain("Nothing to end");
      expect(JSON.parse(readFileSync(stateFile(exec), "utf8"))).not.toHaveProperty("end");
      rmSync(log, { force: true });
      expect(queue(["end", "p3000000"])).toBe("Ended Ends Planner 2 [p3000000]: done.\n");
      expect(logged()).toEqual(["bg-p"]);
      expect(queue(["end", "bg-e"])).toBe("Ended Ends Executor 1 [e2000000]: done.\n");
      expect(queue(["end", "deadbeef"])).toBe(
        "deadbeef is no live session of this queue; plans lists them.\n",
      );
    });

    it("never signals a pid that is not the session's timer, and keeps the timer when the stop fails", async () => {
      // Codex, 27 October: a timer gone leaves its pid to be reused.
      writeFileSync(
        join(dir, "plans", "taken.md"),
        "# Taken\n\n## Built, 27 October 2026\n\nCommit 1234abcd.\n\nPlan only, 27 October 2026, for Javi.\n",
      );
      const other = spawn("sleep", ["30"], { stdio: "ignore" });
      try {
        writeFileSync(
          stateFile(exec),
          JSON.stringify({ agent: "executor", end: { pid: other.pid, at: Date.now() } }),
        );
        queue(["stop"], { session_id: exec, agent_type: "executor" });
        await new Promise((done) => setTimeout(done, 300));
        expect(other.exitCode).toBeNull();
        expect(other.signalCode).toBeNull();
      } finally {
        other.kill();
      }
      const kept = { pid: 1, at: Date.now() + 60 * MIN };
      writeFileSync(stateFile(exec), JSON.stringify({ agent: "executor", end: kept }));
      const failed = execFileSync("node", [join(here, "plan-queue.mjs"), "end", "bg-e"], {
        encoding: "utf8",
        env: { ...process.env, ...env(), WORKFLOW_STOP_LOG: "", WORKFLOW_CLAUDE: "/bin/false" },
      });
      expect(failed).toBe("Not ended: Ends Executor 1 [e2000000], claude stop failed.\n");
      expect(JSON.parse(readFileSync(stateFile(exec), "utf8")).end).toEqual(kept);
    });

    it("the timer ends the session when it fires, by the same rule", () => {
      rmSync(log, { force: true });
      expect(queue(["end", "--timer", String(Date.now() - 1), exec])).toBe("");
      expect(logged()).toEqual(["bg-e"]);
      queue(["end", "--timer", String(Date.now() - 1), asker]);
      expect(logged()).toEqual(["bg-e"]);
    });

    it(
      "plans end --now ends a named chat whatever it is doing, its plan handed over first",
      { timeout: 30_000 },
      () => {
        rmSync(log, { force: true });
        expect(queue(["end", "--now"])).toBe(
          "Not ended: name the chat to end now (plans end <id> --now); plans lists them.\n",
        );
        expect(logged()).toEqual([]);
        // Blocked: refused without --now, ended with it, and its subagents' tmux server too.
        expect(queue(["end", "bg-a"])).toBe(
          "Not ended: Ends Planner 1 [p4000000], its state is blocked.\n",
        );
        expect(queue(["end", "bg-a", "--now"])).toBe("Ended Ends Planner 1 [p4000000]: blocked.\n");
        expect(logged()).toEqual(["bg-a", "tmux claude-swarm-4242"]);
        // A plan under way is refused without --now, and handed over with it.
        rmSync(log, { force: true });
        const taken = join(dir, "plans", "taken.md");
        writeFileSync(
          taken,
          `# Taken\n\n## Building, 28 October 2026, session ${exec}\n\nPlan only, 28 October 2026, for Javi.\n\n## The change\n`,
        );
        expect(queue(["end", "bg-e"])).toBe(
          "Not ended: Ends Executor 1 [e2000000], it has plans/taken.md under way.\n",
        );
        // The queue resumes it now: a fresh executor started in its place (WORKFLOW_CLAUDE stands in).
        const ended = execFileSync("node", [join(here, "plan-queue.mjs"), "end", "--now", "bg-e"], {
          encoding: "utf8",
          env: { ...process.env, ...env(), WORKFLOW_CLAUDE: "/bin/true" },
        });
        expect(ended).toMatch(
          /^Ended Ends Executor 1 \[e2000000\]: done\. plans\/taken\.md is handed over\.\n/,
        );
        // start's own answer follows: the owner's chat in the checkout is no
        // executor's number, so a fresh one is started.
        expect(ended).toContain("Ends Executor 3 (lab) was started");
        expect(logged()).toEqual(["bg-e"]);
        const text = readFileSync(taken, "utf8");
        expect(text).not.toContain("## Building");
        expect(text).toMatch(
          /^## Handing over, [^,\n]+, ended with plans end --now\n\nStep in hand: unknown, session [^\n]+ was ended with plans end --now[^\n]* in the middle of its work\. Read the branch's commits for what it did\.$/m,
        );
        expect(stateOf(text)).toMatchObject({ state: "handed" });
        // A failed stop leaves the plan as it was.
        const before = `# Taken\n\n## Building, 28 October 2026, session ${exec}\n\nPlan only, 28 October 2026, for Javi.\n`;
        writeFileSync(taken, before);
        const failed = execFileSync(
          "node",
          [join(here, "plan-queue.mjs"), "end", "bg-e", "--now"],
          {
            encoding: "utf8",
            env: { ...process.env, ...env(), WORKFLOW_STOP_LOG: "", WORKFLOW_CLAUDE: "/bin/false" },
          },
        );
        expect(failed).toBe("Not ended: Ends Executor 1 [e2000000], claude stop failed.\n");
        expect(readFileSync(taken, "utf8")).toBe(before);
      },
    );

    describe("plans change", () => {
      const path = "plans/changed.md";
      const other = "e8000000-0000-0000-0000-000000000000";
      const text = (line: string, rest = "") =>
        `# Changed\n${line ? `\n${line}\n` : ""}\nPlan only, 18 December 2026, for Javi.\n\nFrom: Ends, /x.\n\n## The change\n${rest}`;
      const building = text(`## Building, 18 December 2026, session ${exec}`);
      const file = () => join(dir, path);
      const claimsFile = () => join(dir, ".claude", "executor.claims.json");
      const changedFile = () => join(dir, ".claude", "executor.changed.json");
      const startsLog = () => join(dir, ".claude", "starts.log");
      const starts = () => (existsSync(startsLog()) ? readFileSync(startsLog(), "utf8") : "");
      /** A command's status and its output, `claude` a stand-in that starts nothing. */
      const run = (args: string[], extra: Record<string, string> = {}, input: object = {}) => {
        const done = spawnSync("node", [join(here, "plan-queue.mjs"), ...args], {
          input: JSON.stringify(input),
          encoding: "utf8",
          env: {
            ...process.env,
            ...env(),
            WORKFLOW_CLAUDE: "/bin/true",
            WORKFLOW_LIVE: JSON.stringify([
              { ...rows[0], cwd: join(dir, ".claude", "worktrees", "executor-1") },
              // The planner whose plan it is, and another executor's row for the hook.
              { ...rows[2], cwd: dir },
            ]),
            ...extra,
          },
        });
        return { status: done.status, out: done.stdout };
      };
      beforeEach(() => {
        for (const one of [log, startsLog(), claimsFile(), changedFile()])
          rmSync(one, { force: true });
        writeFileSync(
          join(dir, "plans", "taken.md"),
          "# Taken\n\nPlan only, 27 October 2026, for Javi.\n\n## Built, 27 October 2026\n\nCommit 1234abcd.\n",
        );
        writeFileSync(stateFile(exec), JSON.stringify({ agent: "executor" }));
        writeFileSync(file(), building);
      });
      afterEach(() => {
        for (const one of [
          file(),
          startsLog(),
          claimsFile(),
          changedFile(),
          stateFile(exec),
          stateFile(other),
        ])
          rmSync(one, { force: true });
        rmSync(join(dir, "plans", "changed"), { recursive: true, force: true });
      });

      it("plans change stops a plan's build and starts nothing on it", { timeout: 60_000 }, () => {
        // The claim its start made a minute ago would hold the next start off.
        writeFileSync(
          claimsFile(),
          JSON.stringify({
            [path]: {
              holder: exec,
              name: "Ends Executor 1",
              at: Date.now() - MIN,
              started: Date.now() - MIN,
              until: Date.now() + 20 * MIN,
              number: 1,
            },
          }),
        );
        // Its own start, a moment old: ended on his word, it is no quick death.
        const started = `${JSON.stringify({ at: Date.now() - 2 * MIN, name: "Ends Executor 1", paths: [path] })}\n`;
        writeFileSync(startsLog(), started);
        // A stop that fails writes nothing, and gives the claim back.
        expect(
          run(["change", path], { WORKFLOW_STOP_LOG: "", WORKFLOW_CLAUDE: "/bin/false" }),
        ).toEqual({
          status: 1,
          out: `Not stopped: Ends Executor 1 [e2000000], claude stop failed. The chat may still be building the plan: run plans change ${path} again.\n`,
        });
        expect(readFileSync(file(), "utf8")).toBe(building);
        expect(JSON.parse(readFileSync(claimsFile(), "utf8"))[path].holder).toBe(exec);
        expect(run(["change", path])).toEqual({
          status: 0,
          out: `Stopped ${path}: Ends Executor 1 [e2000000] is ended. No executor will take the plan until you run plans start on it. First write the change into the plan's file and take out the "Stopped" section this command has just written into that file, then run: plans start ${path}\n`,
        });
        expect(logged()).toEqual(["bg-e"]);
        expect(JSON.parse(readFileSync(claimsFile(), "utf8"))).toEqual({});
        expect(JSON.parse(readFileSync(stateFile(exec), "utf8")).retired).toBe(true);
        const stopped = readFileSync(file(), "utf8");
        expect(stopped).not.toContain("## Building");
        expect(stopped).toMatch(
          new RegExp(
            `^## Stopped, [^,\\n]+, for a change to the plan\\n\\nThe executor's chat, session ${exec}, was building this plan(?: on branch \`[^\`]+\`)? in worktree \`executor-1\`, and plans change ended that chat`,
            "m",
          ),
        );
        const day = stateOf(stopped)?.stopped?.day;
        expect(run(["change", path])).toEqual({
          status: 0,
          out: `${path} is stopped already, since ${day}. Write the change into the plan's file and take the plan's "Stopped" section out, then run: plans start ${path}\n`,
        });
        // Nothing starts on it: by no path, by its path, by a timer's sweep or at a stop.
        expect(run(["start"]).out).toMatch(/Nothing is waiting in the queue\.\n$/);
        expect(run(["start", path]).out).toContain(
          `${path} is stopped for a change since ${day}. It waits for whoever is writing the change: once the change is in the plan's file, take the plan's "Stopped" section out and run plans start on it again.\n`,
        );
        run(["end", "--timer", String(Date.now() - 1), other]);
        expect(run(["stop"], {}, { session_id: planner, agent_type: "planner" }).out).not.toContain(
          "was started",
        );
        writeFileSync(stateFile(other), JSON.stringify({ agent: "executor" }));
        expect(run(["stop"], {}, { session_id: other, agent_type: "executor" }).out).not.toContain(
          path,
        );
        expect(starts()).toBe(started);
        expect(run(["list"]).out).toMatch(
          /Ready, oldest first\n {2}plans\/changed\.md +Plan only, 18 December, stopped for a change\n/,
        );
        // No Building line goes on it, beside the section, in its place or by a shell command.
        const refusal = `${path} is stopped for a change: build the other plans first, and come back to it once the queue names it again.`;
        const line = `## Building, 18 December 2026, session ${other}`;
        for (const [from, to] of [
          ["# Changed\n", `# Changed\n\n${line}\n`],
          [/^## Stopped, .*$/m.exec(stopped)![0], line],
          [
            /^## Stopped, .*$/m.exec(stopped)![0],
            `## Resumed, 18 December 2026, session ${other}, at step 2`,
          ],
        ]) {
          const said = run(
            ["tool"],
            {},
            {
              session_id: other,
              agent_type: "workflow:executor",
              tool_name: "Edit",
              tool_input: { file_path: file(), old_string: from, new_string: to },
            },
          ).out;
          expect(JSON.parse(said).hookSpecificOutput.permissionDecisionReason).toBe(refusal);
        }
        writeFileSync(file(), stopped.replace("# Changed\n", `# Changed\n\n${line}\n`));
        const wrote = run(
          ["wrote"],
          {},
          {
            session_id: other,
            agent_type: "workflow:executor",
            tool_name: "Bash",
            tool_input: { command: "cat >> plans/changed.md" },
          },
        ).out;
        expect(JSON.parse(wrote).reason).toBe(`${refusal} Its Building line was taken out.`);
        // The section out, it is built from its first step, not resumed.
        writeFileSync(
          file(),
          stopped.replace(/^## Stopped, [\s\S]*?(?=^## )/m, "").replace("# Changed", "# New"),
        );
        const dry = run(["start", "--dry", path]).out;
        expect(dry).toContain(`Build ${path}.`);
        expect(dry).not.toContain("Resume");
      });

      it("plans change refuses a pushed plan and one nobody builds", { timeout: 60_000 }, () => {
        const follow = `Write the change as a follow-up plan: a new plan with this line under its title, copied as it is, the word owner included: Follows: ${path}, owner`;
        const cases = [
          [
            text(
              `## Building, 18 December 2026, session ${exec}`,
              '\n## Draft of "Built", 18 December 2026\n\nPushed to test as commit 1a2b3c4d5e.\n',
            ),
            `Not stopped: ${path} is too far on. Its draft of "Built" names commit 1a2b3c4d, which means its work is pushed or is being pushed. ${follow}`,
          ],
          [
            text("", "\n## Built, 18 December 2026\n\nCommit 1a2b3c4d.\n"),
            `Not stopped: ${path} is built. ${follow}`,
          ],
          [
            text(""),
            `Not stopped: nobody is building ${path}. If the command "plans" lists a planner chat as holding it, send the change to that chat; if not, edit the plan's file.`,
          ],
          [
            text("", "\n## Dropped, 18 December 2026\n\nOn Javi's word.\n"),
            `${path} is dropped (18 December 2026): nothing to build.`,
          ],
          [
            "# Changed\n\nBrief for the planner, 18 December 2026.\n",
            `${path} is not a plan in the queue; plans shows them.`,
          ],
        ];
        for (const [was, said] of cases) {
          writeFileSync(file(), was);
          expect(run(["change", path])).toEqual({ status: 1, out: `${said}\n` });
          expect(readFileSync(file(), "utf8")).toBe(was);
        }
        expect(run(["change"]).out).toBe(
          "plans change takes one path: plans change plans/<x>.md.\n",
        );
        expect(logged()).toEqual([]);
        expect(starts()).toBe("");
      });

      // The reviews' findings: an executor started on a plan and not yet on its line,
      // a chat gone, a push with no draft yet, a line that names another agent's chat.
      it(
        "plans change ends an executor still reading the plan it was started on",
        { timeout: 60_000 },
        () => {
          const claim = {
            holder: exec,
            name: "Ends Executor 1",
            at: Date.now(),
            until: Date.now() + MIN,
          };
          for (const was of [
            text(""),
            text("## Handing over, 18 December 2026\n\nStep in hand: 3, on branch `fix`."),
          ]) {
            rmSync(log, { force: true });
            // The pass before ended the chat, which retires it.
            writeFileSync(stateFile(exec), JSON.stringify({ agent: "executor" }));
            writeFileSync(file(), was);
            writeFileSync(claimsFile(), JSON.stringify({ [path]: claim }));
            expect(run(["change", path]).out).toMatch(
              /^Stopped plans\/changed\.md: Ends Executor 1 \[e2000000\] is ended\./,
            );
            expect(logged()).toEqual(["bg-e"]);
            expect(stateOf(readFileSync(file(), "utf8"))).toHaveProperty("stopped");
          }
          expect(readFileSync(join(dir, "plans", "changed", "stopped.md"), "utf8")).toContain(
            "Step in hand: 3",
          );
        },
      );

      it("plans change holds a plan whose executor is gone", { timeout: 60_000 }, () => {
        writeFileSync(file(), text(`## Building, 18 December 2026, session ${other}`));
        expect(run(["change", path]).out).toMatch(/^Stopped plans\/changed\.md\. No executor/);
        expect(logged()).toEqual([]);
        expect(readFileSync(file(), "utf8")).toContain(
          `session ${other}, was building this plan and had ended`,
        );
      });

      it(
        "plans change ends no chat for a pushed plan, or one that is no executor's",
        { timeout: 60_000 },
        () => {
          writeFileSync(file(), text(`## Building, 18 December 2026, session ${planner}`));
          expect(run(["change", path])).toEqual({
            status: 1,
            out: "Not stopped: Ends Planner 2 [p3000000], it is no executor's chat.\n",
          });
          // The commit on a remote branch, the draft of "Built" not written yet.
          writeFileSync(file(), building);
          const git = (...args: string[]) =>
            execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
              cwd: dir,
              encoding: "utf8",
            }).trim();
          const tree = git("rev-parse", "HEAD^{tree}");
          const sha = git("commit-tree", tree, "-m", `A change\n\nPlan: ${path}`);
          git("update-ref", "refs/remotes/origin/changed", sha);
          try {
            expect(run(["change", path])).toEqual({
              status: 1,
              out: `Not stopped: ${path} is too far on. Its work is pushed, as commit ${sha.slice(0, 8)}. Write the change as a follow-up plan: a new plan with this line under its title, copied as it is, the word owner included: Follows: ${path}, owner\n`,
            });
          } finally {
            git("update-ref", "-d", "refs/remotes/origin/changed");
          }
          expect(logged()).toEqual([]);
          expect(readFileSync(file(), "utf8")).toBe(building);
        },
      );

      it("plans change stops a plan handed over, with no chat to end", { timeout: 60_000 }, () => {
        writeFileSync(
          file(),
          text(
            "## Handing over, 18 December 2026\n\nStep in hand: 3, on branch `fix` in worktree `executor-1`.",
          ),
        );
        expect(run(["change", path]).out).toMatch(
          /^Stopped plans\/changed\.md\. No executor will take the plan until/,
        );
        expect(logged()).toEqual([]);
        expect(readFileSync(file(), "utf8")).toMatch(
          /^This plan was handed over on branch `fix` in worktree `executor-1`, and plans change stopped it/m,
        );
        expect(stateOf(readFileSync(file(), "utf8"))).toMatchObject({
          state: "ready",
          stopped: {},
        });
      });
    });

    it("plans start hands a plan over from an executor with no process, and starts a fresh one on it", () => {
      const gone = "e7000000-0000-0000-0000-000000000000";
      const plan = join(dir, "plans", "gone.md");
      const lockFile = join(dir, ".claude", "executor.1.lock");
      const building = `# Gone\n\n## Building, 13 November 2026, session ${gone}\n\nPlan only, 13 November 2026, for Javi.\n\n## The change\n`;
      writeFileSync(plan, building);
      writeFileSync(stateFile(gone), JSON.stringify({ agent: "executor" }));
      writeFileSync(
        lockFile,
        JSON.stringify({ sessionId: gone, pid: 999_999, name: "Ends Executor 7", at: Date.now() }),
      );
      const goneRows = [
        // In its worktree, executor-1, whose lock it holds.
        {
          sessionId: gone,
          id: "bg-g",
          name: "Ends Executor 7",
          kind: "background",
          cwd: join(dir, ".claude", "worktrees", "executor-1"),
        },
        // A planner with no process is still started beside, not touched.
        {
          sessionId: lone,
          id: "bg-l",
          name: "Ends Planner 3",
          kind: "background",
          state: "blocked",
          cwd: dir,
        },
      ];
      // A stand-in for claude: `agents` lists the rows, `--bg` adds the chat it
      // starts and says so, since a row counts as the start's own once its
      // launcher has spoken.
      const rowsFile = join(dir, "gone-rows.json");
      const script = join(dir, "gone-claude.js");
      writeFileSync(rowsFile, JSON.stringify(goneRows));
      writeFileSync(
        script,
        `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "agents") process.stdout.write(fs.readFileSync(${JSON.stringify(rowsFile)}, "utf8"));
else if (args.includes("--bg")) {
  const all = JSON.parse(fs.readFileSync(${JSON.stringify(rowsFile)}, "utf8"));
  all.push({ sessionId: "gone-next", name: args[args.indexOf("--name") + 1], kind: "background", cwd: process.cwd() });
  fs.writeFileSync(${JSON.stringify(rowsFile)}, JSON.stringify(all));
  console.log("Started " + args[args.indexOf("--name") + 1]);
}
`,
      );
      chmodSync(script, 0o755);
      const { WORKFLOW_LIVE: _, ...rest } = { ...process.env, ...env() };
      try {
        // A refused start writes nothing: the hand-over goes with the retirement (/code-review).
        const paused = { ...rest, WORKFLOW_CLAUDE: script };
        execFileSync("node", [join(here, "plan-queue.mjs"), "pause"], { env: paused });
        expect(
          execFileSync("node", [join(here, "plan-queue.mjs"), "start"], {
            encoding: "utf8",
            env: paused,
          }),
        ).toContain("The queue is paused");
        execFileSync("node", [join(here, "plan-queue.mjs"), "resume"], { env: paused });
        expect(readFileSync(plan, "utf8")).toBe(building);
        // A launch that fails gives the plan back with the lock and the state (Codex C1).
        const silent = join(dir, "gone-silent.js");
        writeFileSync(
          silent,
          `#!/usr/bin/env node\nif (process.argv[2] === "agents") process.stdout.write(require("node:fs").readFileSync(${JSON.stringify(rowsFile)}, "utf8"));\n`,
        );
        chmodSync(silent, 0o755);
        const failed = execFileSync("node", [join(here, "plan-queue.mjs"), "start"], {
          encoding: "utf8",
          env: { ...rest, WORKFLOW_CLAUDE: silent },
        });
        expect(failed).toContain("has not appeared in claude agents");
        // Not seen, the start keeps its own output file and names it.
        const kept = /its output is in \.claude\/(executor\.\d+\.started)\./.exec(failed);
        expect(kept).not.toBeNull();
        expect(existsSync(join(dir, ".claude", kept![1]))).toBe(true);
        expect(readFileSync(plan, "utf8")).toBe(building);
        expect(JSON.parse(readFileSync(lockFile, "utf8")).released).toBeFalsy();
        expect(JSON.parse(readFileSync(stateFile(gone), "utf8")).retired).toBeFalsy();
        rmSync(silent, { force: true });
        // A dry start says what a real one would do, and writes nothing (Codex C2).
        const dry = execFileSync("node", [join(here, "plan-queue.mjs"), "start", "--dry"], {
          encoding: "utf8",
          env: { ...rest, WORKFLOW_CLAUDE: script },
        });
        expect(dry).toContain("plans/gone.md");
        expect(dry).toContain(
          "Would retire Ends Executor 7 [e7000000]: its process is not running.",
        );
        expect(readFileSync(plan, "utf8")).toBe(building);
        const started = execFileSync("node", [join(here, "plan-queue.mjs"), "start"], {
          encoding: "utf8",
          env: { ...rest, WORKFLOW_CLAUDE: script },
        });
        expect(started).not.toContain("An executor is alive");
        expect(started).toContain(
          "Ends Executor 7 [e7000000] was retired: its process is not running.",
        );
        const text = readFileSync(plan, "utf8");
        expect(text).not.toContain("## Building");
        expect(text).toMatch(
          /^Plan only, 13 November 2026, for Javi\.\n\n## Handing over, [^,\n]+, by the queue\n\nStep in hand: unknown, session e7000000-0000-0000-0000-000000000000's process was not running when a start looked, on branch `[^`]+` in worktree `executor-1`\. Read the branch's commits for what it did\.\n/m,
        );
        expect(stateOf(text)).toMatchObject({ state: "handed" });
        expect(JSON.parse(readFileSync(lockFile, "utf8")).released).toBeTruthy();
        expect(JSON.parse(readFileSync(stateFile(gone), "utf8")).retired).toBe(true);
        const starts = readFileSync(join(dir, ".claude", "starts.log"), "utf8")
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line));
        const last = starts.at(-1);
        expect(last.paths[0]).toBe("plans/gone.md");
        expect(last.why).toContain(
          "Ends Executor 7 [e7000000] was retired: its process is not running.",
        );
        expect(JSON.parse(readFileSync(stateFile(lone), "utf8")).retired).toBeFalsy();
      } finally {
        rmSync(plan, { force: true });
        rmSync(lockFile, { force: true });
        rmSync(stateFile(gone), { force: true });
        rmSync(rowsFile, { force: true });
        rmSync(script, { force: true });
      }
    }, 40_000);

    it("goneEdit writes the queue's hand-over in place of the Building line", () => {
      const text =
        "# A plan\n\n## Building, 13 November 2026, session abc\n\nShort plan, 13 November 2026, by the assistant.\n\n## The change\n";
      expect(goneEdit(text, { sessionId: "abc", branch: "fix", day: "14 November 2026" })).toBe(
        "# A plan\n\nShort plan, 13 November 2026, by the assistant.\n\n## Handing over, 14 November 2026, by the queue\n\nStep in hand: unknown, session abc's process was not running when a start looked, on branch `fix`. Read the branch's commits for what it did.\n\n## The change\n",
      );
      expect(goneEdit(text, { sessionId: "abc", branch: "", day: "14 November 2026" })).toContain(
        "Step in hand: unknown, session abc's process was not running when a start looked. Read the branch's commits",
      );
    });
  });
});
