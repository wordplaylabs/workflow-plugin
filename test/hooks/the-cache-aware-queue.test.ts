import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ceilingsLine,
  lastFreshLines,
  tiredFor,
  usageWords,
  withShare,
  sweepTemp,
  canStart,
  decidePlannerStop,
  decideStop,
  mayReuse,
  sessionUsage,
  transcriptOf,
  describeSession,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import { noteSeen, seenFile } from "../../plugins/workflow/scripts/seen.mjs";
import { here, stateFile } from "./helpers";

/** **The cache-aware queue**: reuse by context and the cache. */
describe("the cache-aware queue", () => {
  const MIN = 60_000;
  const now = Date.UTC(2026, 9, 27, 14, 0);
  const at = (minutes: number, k: number) => ({ context: k * 1000, at: now - minutes * MIN });

  it("mayReuse: by the ceiling and the cache, today's numbers with no history", () => {
    expect(mayReuse({ usage: at(1, 150), now })).toEqual({
      reuse: true,
      why: "its context is 150k tokens, under the ceiling of 200k (no history yet: today's numbers)",
    });
    expect(mayReuse({ usage: at(1, 250), now }).why).toBe(
      "its context is 250k tokens, over the ceiling of 200k (no history yet: today's numbers)",
    );
    expect(mayReuse({ usage: at(1, 150), now, fallback: 100_000 }).reuse).toBe(false);
    expect(mayReuse({ usage: at(70, 200), now }).why).toContain(
      "its cache has gone cold after 70 minutes idle",
    );
    expect(mayReuse({ usage: at(70, 40), now })).toMatchObject({ reuse: true });
    expect(mayReuse({})).toEqual({ reuse: true, why: "no context known" });
  });

  it("sessionUsage reads the last assistant turn's context and time, and null without a file", () => {
    const dir = mkdtempSync(join(tmpdir(), "usage-"));
    const file = join(dir, "t.jsonl");
    const turn = (n: number, time: string) =>
      JSON.stringify({
        type: "assistant",
        timestamp: time,
        message: {
          usage: {
            input_tokens: n,
            cache_read_input_tokens: 1000 * n,
            cache_creation_input_tokens: 10,
          },
        },
      });
    writeFileSync(
      file,
      [
        turn(1, "2026-10-27T13:00:00Z"),
        JSON.stringify({ type: "user", message: { content: "hi" } }),
        turn(2, "2026-10-27T13:30:00Z"),
        turn(3, "2026-10-27T13:59:00Z"),
        "",
      ].join("\n"),
    );
    try {
      expect(sessionUsage(file)).toEqual({
        context: 3 + 3000 + 10,
        at: Date.parse("2026-10-27T13:59:00Z"),
      });
      // Its model, for the ceiling's prices, when the turn names one.
      writeFileSync(
        file,
        `${JSON.stringify({ type: "assistant", timestamp: "2026-10-27T13:59:00Z", message: { model: "claude-fable-5-1", usage: { input_tokens: 5 } } })}\n`,
      );
      expect(sessionUsage(file)).toMatchObject({ context: 5, model: "claude-fable-5-1" });
      // Whether its last turn ended, by how the entry stopped (decisions.md#kept-warm).
      const stopped = (stop_reason: string, after = "system") => {
        const message = { stop_reason, usage: { input_tokens: 5 } };
        const entries = [{ type: "assistant", message }, { type: after }];
        writeFileSync(file, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
        return sessionUsage(file);
      };
      expect(stopped("end_turn")).toMatchObject({ ended: true });
      expect(stopped("tool_use")).not.toHaveProperty("ended");
      // A prompt or a notice since: the next turn has begun, its first reply not written yet.
      expect(stopped("end_turn", "user")).not.toHaveProperty("ended");
      expect(sessionUsage(join(dir, "none.jsonl"))).toBeNull();
      expect(transcriptOf({ sessionId: "s1", cwd: "/home/v/.claude/x" }, "/p")).toBe(
        "/p/-home-v--claude-x/s1.jsonl",
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("decideStop and decidePlannerStop retire with the ceiling's reason", () => {
    const waiting = [{ path: "plans/a.md", shared: 0, asks: false }];
    expect(decideStop({ waiting, usage: at(1, 300), now })).toMatchObject({
      retire: true,
      why: expect.stringContaining("over the ceiling of 200k"),
    });
    expect(decidePlannerStop({ waiting, usage: at(1, 500), now })).toMatchObject({
      retire: true,
      why: expect.stringContaining("over the ceiling of 160k"),
    });
    expect(decideStop({ waiting, usage: at(1, 100), now })).toMatchObject({ refuse: true });
  });

  const one = (status: string, k: number, kind = "executor", minutes = 1) => ({
    kind,
    sessionId: `${kind}-${status}-${k}`,
    id: "",
    name: `Test ${kind === "planner" ? "Planner" : "Executor"} 1`,
    status,
    usage: at(minutes, k),
    fallback: 200_000,
    where: "checkout",
    branch: "",
    holdsLock: false,
    retired: false,
    on: "",
  });

  it("canStart replaces a stale idle session, and refuses a busy or a reusable one", () => {
    const usage = {
      at: now / 1000,
      five_hour: { used_percentage: 10, resets_at: now / 1000 + 3600 },
    };
    const replaced = canStart({ now, usage, name: "Test", sessions: [one("idle", 300)] as never });
    expect(replaced).toMatchObject({ start: true, replace: [{ sessionId: "executor-idle-300" }] });
    expect(canStart({ now, usage, sessions: [one("busy", 300)] as never })).toMatchObject({
      refuse: true,
    });
    expect(canStart({ now, usage, sessions: [one("idle", 100)] as never }).why).toContain(
      "An executor is alive",
    );
    // One with room that was started without a connector the plan names is
    // replaced (Codex C2).
    const lacking = { ...one("idle", 100), needs: ["claude.ai Example"], needsFor: "plans/x.md" };
    expect(canStart({ now, usage, name: "Test", sessions: [lacking] as never })).toMatchObject({
      start: true,
      replace: [
        {
          sessionId: "executor-idle-100",
          why: "it was started without the connector claude.ai Example, which plans/x.md needs. The queue starts a new executor on that plan by itself, with the connector on; there is nothing for you to do",
        },
      ],
    });
    // A lock the replaced session holds does not refuse the start.
    expect(
      canStart({
        now,
        usage,
        alive: () => true,
        lock: { sessionId: "executor-idle-300", released: false } as never,
        sessions: [one("idle", 300)] as never,
      }),
    ).toMatchObject({ start: true });
  });

  it("canStart, unwatched, replaces an idle executor whatever its warmth, and never a busy one", () => {
    const usage = {
      at: now / 1000,
      five_hour: { used_percentage: 10, resets_at: now / 1000 + 3600 },
    };
    const warm = one("idle", 100);
    expect(
      canStart({ now, usage, name: "Test", sessions: [warm] as never, unwatched: true }),
    ).toMatchObject({
      start: true,
      replace: [
        {
          sessionId: "executor-idle-100",
          why: "idle while a plan's thirty minutes ran out, and the queue cannot message it",
        },
      ],
    });
    expect(
      canStart({ now, usage, sessions: [one("busy", 100)] as never, unwatched: true }),
    ).toMatchObject({ refuse: true });
    expect(
      canStart({ now, usage, sessions: [one("waiting for input", 300)] as never, unwatched: true }),
    ).toMatchObject({ refuse: true });
    // Watched, the warm idle one refuses as before.
    expect(canStart({ now, usage, sessions: [warm] as never }).why).toContain(
      "An executor is alive",
    );
  });

  it("canStart never replaces a session with a plan under way, and skips a synthetic turn", () => {
    const usage = {
      at: now / 1000,
      five_hour: { used_percentage: 10, resets_at: now / 1000 + 3600 },
    };
    const building = { ...one("idle", 300), on: "plans/a.md" };
    expect(canStart({ now, usage, sessions: [building] as never })).toMatchObject({ refuse: true });
    const dir = mkdtempSync(join(tmpdir(), "synthetic-"));
    try {
      const file = join(dir, "t.jsonl");
      writeFileSync(
        file,
        [
          JSON.stringify({
            type: "assistant",
            timestamp: "2026-10-27T13:00:00Z",
            message: { usage: { input_tokens: 5, cache_read_input_tokens: 500_000 } },
          }),
          JSON.stringify({
            type: "assistant",
            timestamp: "2026-10-27T13:05:00Z",
            message: { model: "<synthetic>", usage: { input_tokens: 0 } },
          }),
          "",
        ].join("\n"),
      );
      expect(sessionUsage(file)?.context).toBe(500_005);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("canStart starts a planner beside a busy stale one, and waits for a busy one under the ceiling", () => {
    const usage = {
      at: now / 1000,
      five_hour: { used_percentage: 10, resets_at: now / 1000 + 3600 },
    };
    const beside = canStart({
      kind: "planner",
      now,
      usage,
      sessions: [one("busy", 300, "planner")] as never,
    });
    expect(beside).toMatchObject({ start: true });
    expect(beside.note).toContain("Started beside Test Planner 1");
    expect(beside.note).toContain("busy with a context of 300k (its context is 300k tokens");
    const waited = canStart({
      kind: "planner",
      now,
      usage,
      sessions: [one("busy", 100, "planner")] as never,
    });
    expect(waited).toMatchObject({ wait: true });
    expect(waited.why).toContain("its Stop hook names the next brief waiting, so nothing is sent");
  });

  it("describeSession shows the context and its warmth", () => {
    const warm = {
      ...one("busy", 618),
      fallback: 700_000,
      usage: { context: 618_000, at: Date.now() - 2 * MIN },
    };
    expect(describeSession(warm as never)).toContain("618k context, warm");
    const cold = { ...one("idle", 200), usage: { context: 200_000, at: Date.now() - 130 * MIN } };
    expect(describeSession(cold as never)).toContain("200k context, cold 130 min");
    expect(describeSession(one("idle", 300) as never)).toContain(", over its ceiling,");
  });

  // Each agent's ceiling worked out from measured inputs and raised by what the
  // work shares with the chat.
  const inputs = {
    planner: { sessions: 21, start: 35_000, turns: 70, model: "claude-fable-5-1" },
    executor: { sessions: 39, start: 49_000, turns: 79, model: "claude-opus-5-5" },
  };
  const plannerUnder =
    "its context is 200k tokens, under the ceiling of 289k worked out here (fresh start 35k, 70 turns, 100k shared, Fable 5.1 prices)";
  const plannerOver =
    "its context is 200k tokens, over the ceiling of 75k worked out here (fresh start 35k, 70 turns, 0k shared, Fable 5.1 prices)";

  it("mayReuse with a context of 200k keeps a planner that shares 100k and retires one that shares nothing, and says why either way", () => {
    const usage = at(1, 200);
    expect(mayReuse({ usage, shared: 100_000, inputs, kind: "planner", now })).toEqual({
      reuse: true,
      why: plannerUnder,
    });
    expect(mayReuse({ usage, inputs, kind: "planner", now })).toEqual({
      reuse: false,
      why: plannerOver,
    });
    // Cold, the shared reading is written again: 135k cold, so 200k retires
    // with the cold words, and 100k is kept.
    expect(mayReuse({ usage: at(70, 200), shared: 100_000, inputs, kind: "planner", now })).toEqual(
      {
        reuse: false,
        why: "its cache has gone cold after 70 minutes idle, and rewriting 200k tokens costs more than a fresh start",
      },
    );
    expect(
      mayReuse({ usage: at(70, 100), shared: 100_000, inputs, kind: "planner", now }).reuse,
    ).toBe(true);
    // The session's own model sets the prices: Opus's for a planner gives a lower ceiling.
    expect(
      mayReuse({
        usage: { ...usage, model: "claude-opus-5-5" },
        shared: 100_000,
        inputs,
        kind: "planner",
        now,
      }).why,
    ).toContain("Opus 5.5 prices");
  });

  it("decidePlannerStop names the oldest brief it has room for with what it shares, and says why", () => {
    const older = { path: "plans/older.md", shared: 0 };
    const newer = { path: "plans/newer.md", shared: 100_000 };
    const kept = decidePlannerStop({ waiting: [older, newer], usage: at(1, 200), now, inputs });
    expect(kept).toMatchObject({
      refuse: true,
      told: ["plans/newer.md"],
      kept: { paths: ["plans/newer.md"], why: plannerUnder },
    });
    expect((kept as { reason: string }).reason).toContain(
      `A brief is waiting and this session can take it: plans/newer.md (${plannerUnder}).`,
    );
    expect(
      decidePlannerStop({ waiting: [older, newer], usage: at(1, 50), now, inputs }),
    ).toMatchObject({ refuse: true, told: ["plans/older.md"] });
    expect(decidePlannerStop({ waiting: [older], usage: at(1, 200), now, inputs })).toEqual({
      retire: true,
      why: plannerOver,
    });
  });

  it("decideStop takes the plans an executor has room for with what they share, and leaves the rest to a fresh executor", () => {
    const waiting = [
      { path: "plans/a.md", shared: 0, asks: false },
      { path: "plans/b.md", shared: 100_000, asks: false },
    ];
    const kept = decideStop({ waiting, usage: at(1, 200), now, inputs });
    expect(kept).toMatchObject({
      refuse: true,
      told: ["plans/b.md"],
      kept: { paths: ["plans/b.md"] },
    });
    expect((kept as { reason: string }).reason).toContain(
      "can take it: plans/b.md (its context is 200k tokens, under the ceiling of 224k worked out here (fresh start 49k, 79 turns, 100k shared, Opus 5.5 prices)).",
    );
    // At the next stop, b built, a goes to a fresh executor.
    expect(
      decideStop({ waiting: [waiting[0]], told: ["plans/b.md"], usage: at(1, 210), now, inputs }),
    ).toMatchObject({ retire: true, paths: ["plans/a.md"] });
    // b declined and still waiting: a is not held for it; both go to a fresh
    // executor (Javi, 5 November).
    expect(
      decideStop({ waiting, told: ["plans/b.md"], usage: at(1, 210), now, inputs }),
    ).toMatchObject({ retire: true, paths: ["plans/a.md", "plans/b.md"] });
    // Every plan named and b with room, still waiting: declined, a fresh
    // executor takes it.
    expect(
      decideStop({ waiting: [waiting[1]], told: ["plans/b.md"], usage: at(1, 210), now, inputs }),
    ).toMatchObject({ retire: true, declined: true, paths: ["plans/b.md"] });
    // Under both, every plan, as before.
    expect(decideStop({ waiting, usage: at(1, 50), now, inputs })).toMatchObject({
      told: ["plans/a.md", "plans/b.md"],
    });
  });

  it("canStart waits for a busy planner at 250k for a brief that shares 100k, starts beside it for one that shares nothing, and replaces it idle", () => {
    const usage = {
      at: now / 1000,
      five_hour: { used_percentage: 10, resets_at: now / 1000 + 3600 },
    };
    const held = (status: string, shared: number) => ({
      ...one(status, 250, "planner"),
      holds: ["plans/own.md"],
      shared,
    });
    const messaged = canStart({
      kind: "planner",
      now,
      usage,
      name: "Test",
      brief: "plans/next.md",
      inputs,
      sessions: [held("busy", 100_000)] as never,
    });
    // Busy: nothing is sent; its Stop hook names the brief.
    expect(messaged).toMatchObject({ wait: true });
    expect(messaged.why).toContain(
      "Test Planner 1 [planner-] is busy, with room for plans/next.md (its context is 250k tokens, under the ceiling of 289k worked out here (fresh start 35k, 70 turns, 100k shared, Fable 5.1 prices)): its Stop hook names the next brief waiting, so nothing is sent.",
    );
    expect(messaged.why).not.toContain("SendMessage");
    const beside = canStart({
      kind: "planner",
      now,
      usage,
      name: "Test",
      inputs,
      sessions: [held("busy", 0)] as never,
    });
    expect(beside).toMatchObject({ start: true });
    expect(beside.note).toContain("Started beside Test Planner 1");
    expect(
      canStart({
        kind: "planner",
        now,
        usage,
        name: "Test",
        inputs,
        sessions: [held("idle", 0)] as never,
      }),
    ).toMatchObject({
      start: true,
      replace: [
        {
          sessionId: "planner-idle-250",
          why: "its context is 250k tokens, over the ceiling of 75k worked out here (fresh start 35k, 70 turns, 0k shared, Fable 5.1 prices)",
        },
      ],
    });
  });

  it("canStart keeps an executor for plans that share enough with its batch (Codex C1)", () => {
    const usage = {
      at: now / 1000,
      five_hour: { used_percentage: 10, resets_at: now / 1000 + 3600 },
    };
    const idle = (shared: number) => ({ ...one("idle", 200), shared });
    expect(
      canStart({ now, usage, name: "Test", inputs, sessions: [idle(100_000)] as never }).why,
    ).toContain("An executor is alive");
    expect(
      canStart({ now, usage, name: "Test", inputs, sessions: [idle(0)] as never }),
    ).toMatchObject({ start: true, replace: [{ sessionId: "executor-idle-200" }] });
  });

  it("usageWords says over its ceiling, worked out with what the row shares, and never for an assistant", () => {
    const row = (k: number, shared = 0) => ({
      kind: "planner",
      inputs,
      shared,
      usage: { context: k * 1000, at: Date.now() - MIN },
    });
    expect(usageWords(row(300) as never)).toBe("300k context, warm, over its ceiling");
    expect(usageWords(row(200, 100_000) as never)).toBe("200k context, warm");
    expect(usageWords(row(50) as never)).toBe("50k context, warm");
    // No history: today's 160k for a planner.
    expect(usageWords({ ...row(150), inputs: {} } as never)).toBe("150k context, warm");
    expect(usageWords({ ...row(500), kind: "assistant" } as never)).toBe("500k context, warm");
    // The share, with the work it is judged against, after the warmth.
    const shares = (k: number, shared: number) => ({ ...row(k, shared), sharedWith: "plans/x.md" });
    expect(usageWords(shares(300, 13_000) as never)).toBe(
      "300k context, warm, shares 13k with plans/x.md, over its ceiling",
    );
    expect(usageWords(shares(200, 100_000) as never)).toBe(
      "200k context, warm, shares 100k with plans/x.md",
    );
    expect(usageWords(shares(50, 0) as never)).toBe("50k context, warm");
  });

  it("sweepTemp removes a dead session's temp files older than a day, and keeps a live one's, a fresh one and a folder", () => {
    const dir = mkdtempSync(join(tmpdir(), "sweep-"));
    try {
      const now = Date.now();
      const old = (now - 2 * 24 * 60 * MIN) / 1000;
      const file = (name: string, aged = true) => {
        writeFileSync(join(dir, name), "x");
        if (aged) utimesSync(join(dir, name), old, old);
      };
      file("workflow-queue-dead.json");
      file("workflow-seen-dead.jsonl");
      file("workflow-turn-dead.tools");
      file("workflow-plain-words-live.json");
      file("workflow-queue-live.json");
      file("workflow-seen-fresh.jsonl", false);
      file("other-dead.json");
      // Another tool's file of the same prefix is not the plugin's (/code-review).
      file("workflow-run-dead.log");
      mkdirSync(join(dir, "workflow-hooks-dead.d"));
      utimesSync(join(dir, "workflow-hooks-dead.d"), old, old);
      expect(sweepTemp({ dir, live: ["live"], now })).toBe(3);
      expect(readdirSync(dir).sort()).toEqual([
        "other-dead.json",
        "workflow-hooks-dead.d",
        "workflow-plain-words-live.json",
        "workflow-queue-live.json",
        "workflow-run-dead.log",
        "workflow-seen-fresh.jsonl",
      ]);
      expect(sweepTemp({ dir: join(dir, "missing") })).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("withShare measures an executor against a handed plan before an older ready one", () => {
    const checkout = mkdtempSync(join(tmpdir(), "share-next-"));
    try {
      mkdirSync(join(checkout, "src"));
      writeFileSync(join(checkout, "src", "a.mjs"), "x".repeat(400_000));
      writeFileSync(join(checkout, "src", "b.mjs"), "x".repeat(400_000));
      const rows = [
        {
          sessionId: "e",
          kind: "executor",
          inputs,
          seen: { "src/a.mjs": 13_000, "src/b.mjs": 2_000 },
        },
      ];
      const ready = { path: "plans/old.md", state: "ready", text: "Changes `src/b.mjs`." };
      const handed = { path: "plans/handed.md", state: "handed", text: "Changes `src/a.mjs`." };
      // readPlans's order, handed first; the handed plan is what the queue starts next.
      const [row] = withShare(rows, "executor", [handed, ready], [], { checkout });
      expect(row).toMatchObject({ shared: 13_000, sharedWith: "plans/handed.md" });
      expect(
        usageWords({ ...row, usage: { context: 50_000, at: Date.now() - MIN } } as never),
      ).toBe("50k context, warm, shares 13k with plans/handed.md");
      // A handed plan asking the owner is not started, so not measured (/code-review).
      expect(
        withShare(rows, "executor", [{ ...handed, askingIn: 1 }, ready], [], { checkout })[0],
      ).toMatchObject({ sharedWith: "plans/old.md" });
      // With none handed, the oldest ready plan.
      expect(withShare(rows, "executor", [ready], [], { checkout })[0]).toMatchObject({
        shared: 2_000,
        sharedWith: "plans/old.md",
      });
    } finally {
      rmSync(checkout, { recursive: true, force: true });
    }
  });

  it("describeSession shows why a kept session was kept, and not once it is retired", () => {
    const kept = {
      ...one("busy", 180, "planner"),
      inputs,
      shared: 100_000,
      on: "plans/x.md",
      kept: { paths: ["plans/x.md"], why: plannerUnder },
    };
    expect(describeSession(kept as never)).toContain(
      `planning plans/x.md, kept for plans/x.md: ${plannerUnder}`,
    );
    expect(describeSession({ ...kept, retired: true } as never)).not.toContain("kept for");
    // Once the work it was kept for is done, the reason is stale.
    expect(describeSession({ ...kept, on: "" } as never)).not.toContain("kept for");
    const executor = {
      ...one("busy", 150),
      on: "plans/b.md",
      kept: {
        paths: ["plans/a.md", "plans/b.md"],
        why: "its context is 150k tokens, under the ceiling of 200k (no history yet: today's numbers)",
      },
    };
    expect(describeSession(executor as never)).toContain(
      "kept for plans/a.md and plans/b.md: its context is 150k tokens, under the ceiling of 200k (no history yet: today's numbers)",
    );
  });

  it("plans says the ceilings worked out here, or today's numbers with no history, and the last fresh start of each kind with why", () => {
    const reuse = { executor: 200_000, planner: 160_000 };
    expect(ceilingsLine(reuse)).toBe(
      "Ceilings: an executor retires past 200k and a planner past 160k (no history yet: today's numbers).",
    );
    const measured = { at: new Date(2026, 10, 6, 19, 0).getTime(), transcripts: 65 };
    expect(ceilingsLine(reuse, { ...inputs, measured })).toBe(
      "Ceilings: an executor retires past 74k (fresh start 49k, 79 turns, Opus 5.5 prices), a planner past 75k (fresh start 35k, 70 turns, Fable 5.1 prices), plus what a plan or brief shares with the chat; measured from 65 transcripts on 6 November.",
    );
    // A planner with too few sessions keeps today's number beside an executor worked out.
    expect(
      ceilingsLine(reuse, {
        executor: inputs.executor,
        planner: { ...inputs.planner, sessions: 4 },
      }),
    ).toBe(
      "Ceilings: an executor retires past 74k (fresh start 49k, 79 turns, Opus 5.5 prices), a planner past 160k (no history yet: today's numbers), plus what a plan or brief shares with the chat.",
    );
    const log = [
      { at: Date.UTC(2026, 10, 5, 9, 0), name: "Reuse Planner 1 (wp)", paths: ["plans/a.md"] },
      {
        at: new Date(2026, 10, 5, 12, 40).getTime(),
        name: "Reuse Planner 2 (wp)",
        paths: ["plans/x.md"],
        why: "Reuse Planner 1 (wp) [17515cb3] was retired: its context is 250k tokens, over the ceiling of 160k (no history yet: today's numbers).",
      },
      { at: now, name: "Other Executor 3 (wp)", paths: ["plans/b.md"], why: "Other." },
    ];
    expect(lastFreshLines(log, "Reuse")).toEqual([
      "Last fresh planner: Reuse Planner 2 (wp) at 12:40 on 5 November, on plans/x.md; Reuse Planner 1 (wp) [17515cb3] was retired: its context is 250k tokens, over the ceiling of 160k (no history yet: today's numbers).",
    ]);
    const repo = mkdtempSync(join(tmpdir(), "ceilings-"));
    try {
      execFileSync("git", ["init", "-q"], { cwd: repo });
      mkdirSync(join(repo, ".claude"));
      writeFileSync(join(repo, ".claude", "workflow.md"), "---\nname: Reuse\nbranch: test\n---\n");
      writeFileSync(
        join(repo, ".claude", "starts.log"),
        log.map((line) => JSON.stringify(line)).join("\n") + "\n",
      );
      const out = execFileSync(
        "node",
        [
          "--input-type=module",
          "-e",
          `import { list } from ${JSON.stringify(join(here, "plan-queue.mjs"))};
           console.log(list({ live: [] }));`,
        ],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            CLAUDE_PROJECT_DIR: repo,
            WORKFLOW_STARTS_LOG: join(repo, ".claude", "starts.log"),
          },
        },
      );
      expect(out).toContain(
        "The planner: none alive.\nCeilings: an executor retires past 200k and a planner past 160k (no history yet: today's numbers).\nLast fresh planner: Reuse Planner 2 (wp) at 12:40 on 5 November, on plans/x.md; Reuse Planner 1 (wp) [17515cb3] was retired:",
      );
      expect(out).not.toContain("Last fresh executor");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it("tiredFor and the planner's prompt hook call a planner over its worked-out ceiling tired for a brief that shares too little, and say why", () => {
    const repo = mkdtempSync(join(tmpdir(), "tired-"));
    const id = `tired-${process.pid}`;
    try {
      execFileSync("git", ["init", "-q"], { cwd: repo });
      mkdirSync(join(repo, ".claude"));
      mkdirSync(join(repo, "plans"));
      writeFileSync(join(repo, ".claude", "workflow.md"), "---\nname: Tired\nbranch: test\n---\n");
      writeFileSync(
        join(repo, "plans", "own.md"),
        "# Own\n\nPlan only, 5 November 2026.\n\nChanges `src/a.mjs`.\n",
      );
      writeFileSync(
        join(repo, "plans", "other.md"),
        "# Other\n\nBrief for the planner, 5 November 2026, by the assistant with Javi.\n\nChanges `src/b.mjs`.\n",
      );
      writeFileSync(
        join(repo, "plans", "near.md"),
        "# Near\n\nBrief for the planner, 5 November 2026, by the assistant with Javi.\n\nChanges `src/a.mjs` again.\n",
      );
      // src/a.mjs, which near.md names and the planner read whole: 100k tokens.
      mkdirSync(join(repo, "src"));
      writeFileSync(join(repo, "src", "a.mjs"), "x".repeat(400_000));
      const textOf = (path: string) => readFileSync(join(repo, path), "utf8");
      const state = { agent: "planner", plans: ["plans/own.md"], seen: { "src/a.mjs": 100_000 } };
      const usage = { context: 250_000, at: Date.now() - MIN };
      const options = { usage, textOf, inputs, checkout: repo };
      expect(tiredFor(state, "plans/other.md", options)).toBe(
        "its context is 250k tokens, over the ceiling of 75k worked out here (fresh start 35k, 70 turns, 0k shared, Fable 5.1 prices)",
      );
      expect(tiredFor(state, "plans/near.md", options)).toBe("");
      const transcript = join(repo, "t.jsonl");
      writeFileSync(
        transcript,
        `${JSON.stringify({
          type: "assistant",
          timestamp: new Date().toISOString(),
          message: { usage: { input_tokens: 10, cache_read_input_tokens: 250_000 } },
        })}\n`,
      );
      // The prompt hook reads the count from the log the tool hooks append to.
      const { seen, ...kept } = state;
      writeFileSync(stateFile(id), JSON.stringify(kept));
      noteSeen(id, seen);
      const out = execFileSync("node", [join(here, "plan-queue.mjs"), "prompt"], {
        input: JSON.stringify({
          session_id: id,
          agent_type: "planner",
          transcript_path: transcript,
          prompt: "Plan plans/other.md: it is a brief for the planner.",
        }),
        encoding: "utf8",
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: repo,
          WORKFLOW_LIVE: "[]",
          WORKFLOW_STARTS_LOG: join(repo, ".claude", "starts.log"),
        },
      });
      expect(out).toContain(
        "This session is too full for plans/other.md (its context is 250k tokens, over the ceiling of 160k (no history yet: today's numbers)): do not plan it; say so and stop.",
      );
    } finally {
      rmSync(repo, { recursive: true, force: true });
      rmSync(stateFile(id), { force: true });
      rmSync(seenFile(id), { force: true });
    }
  });

  it("a Stop hook's start deferred by usage keeps the retired session's why for the timer's start", () => {
    const repo = mkdtempSync(join(tmpdir(), "deferred-why-"));
    try {
      execFileSync("git", ["init", "-q"], { cwd: repo });
      mkdirSync(join(repo, ".claude"));
      mkdirSync(join(repo, "plans"));
      writeFileSync(join(repo, ".claude", "workflow.md"), "---\nname: Later\nbranch: test\n---\n");
      // Paused, so the deferral is written and no timer runs.
      writeFileSync(join(repo, ".claude", "executor.pause"), JSON.stringify({ at: "12:00" }));
      execFileSync(
        "node",
        [
          "--input-type=module",
          "-e",
          `import { start } from ${JSON.stringify(join(here, "plan-queue.mjs"))};
           console.log(start(["plans/x.md"], { replace: "old-session", at: Date.now() + 3_600_000, why: "its context is 250k tokens, over the reuse ceiling of 200k: every turn would re-read it" }));`,
        ],
        {
          encoding: "utf8",
          env: { ...process.env, CLAUDE_PROJECT_DIR: repo, WORKFLOW_LIVE: "[]" },
        },
      );
      expect(
        JSON.parse(readFileSync(join(repo, ".claude", "executor.deferred"), "utf8")),
      ).toMatchObject({
        replace: "old-session",
        retired:
          "its context is 250k tokens, over the reuse ceiling of 200k: every turn would re-read it",
      });
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it("plans start --dry retires an idle executor whose transcript is over the ceiling", () => {
    const repo = mkdtempSync(join(tmpdir(), "reuse-"));
    const projects = mkdtempSync(join(tmpdir(), "reuse-projects-"));
    try {
      execFileSync("git", ["init", "-q"], { cwd: repo });
      mkdirSync(join(repo, ".claude"));
      mkdirSync(join(repo, "plans"));
      writeFileSync(join(repo, ".claude", "workflow.md"), "---\nname: Reuse\nbranch: test\n---\n");
      const id = "old-executor";
      const slug = join(projects, repo.replace(/[^a-zA-Z0-9]/g, "-"));
      mkdirSync(slug, { recursive: true });
      writeFileSync(
        join(slug, `${id}.jsonl`),
        `${JSON.stringify({
          type: "assistant",
          timestamp: new Date().toISOString(),
          message: { usage: { input_tokens: 10, cache_read_input_tokens: 400_000 } },
        })}\n`,
      );
      const out = execFileSync(
        "node",
        [join(here, "plan-queue.mjs"), "start", "--dry", "plans/x.md"],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            CLAUDE_PROJECT_DIR: repo,
            WORKFLOW_PROJECTS: projects,
            WORKFLOW_LIVE: JSON.stringify([
              {
                sessionId: id,
                name: "Reuse Executor 1",
                status: "idle",
                kind: "background",
                cwd: join(repo, ".claude", "worktrees", "executor-1"),
              },
            ]),
            WORKFLOW_STARTS_LOG: join(repo, ".claude", "starts.log"),
            WORKFLOW_USAGE_FILE: join(repo, ".claude", "usage.json"),
          },
        },
      );
      expect(out).toContain("Would run: claude");
      expect(out).toContain("Would retire Reuse Executor 1 [old-exec]: its context is 400k tokens");
    } finally {
      rmSync(repo, { recursive: true, force: true });
      rmSync(projects, { recursive: true, force: true });
    }
  });
});
