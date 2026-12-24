import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  canStart,
  freeBriefs,
  decidePlannerStop,
  plannerPrompt,
  sessionsOf,
  describeSession,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import { temp } from "./helpers";

/**
 * **A brief reaches a planner that can plan it now** (plans/briefs-reach-a-
 * free-planner.md): a planner is judged at `plans start` by what it can do
 * now, a busy one is never messaged, and a brief left with a live planner is
 * leased to it for thirty minutes.
 */
describe("a brief reaches a free planner", () => {
  const MIN = 60_000;
  const now = Date.UTC(2026, 10, 6, 4, 25);
  const hhmm = (at: number) => new Date(at).toTimeString().slice(0, 5);
  const until = hhmm(now + 30 * MIN);
  const usage = {
    at: now / 1000,
    five_hour: { used_percentage: 10, resets_at: now / 1000 + 3600 },
  };
  const fallback = 160_000;
  const planner = (
    n: number,
    status: string,
    k: number | null,
    { on = "", shared = 0, id = "" } = {},
  ) => ({
    kind: "planner",
    sessionId: id || `planner-${n}-0000`,
    id: "",
    name: `Docs Planner ${n}`,
    status,
    usage: k === null ? null : { context: k * 1000, at: now - MIN },
    fallback,
    where: "checkout",
    branch: "",
    holdsLock: false,
    retired: false,
    on,
    holds: [],
    shared,
  });
  const facts = (sessions: object[], brief: string, more: object = {}) => ({
    kind: "planner" as const,
    now,
    usage,
    name: "Docs",
    fallback,
    brief,
    sessions: sessions as never,
    taken: sessions.map((one) => (one as { name: string }).name),
    ...more,
  });
  const over230 =
    "its context is 230k tokens, over the ceiling of 160k (no history yet: today's numbers)";
  const blockedWhy =
    "a question or a prompt is open in its chat, and it takes nothing until Javi answers it";

  it("canStart starts beside a busy planner at 230k with a brief under way and a brief that shares nothing, saying why", () => {
    const busy = planner(34, "busy", 230, { on: "plans/own.md" });
    const decision = canStart(facts([busy], "plans/a.md"));
    expect(decision).toMatchObject({ start: true, name: "Docs Planner 35" });
    expect(decision.note).toBe(
      `Started beside Docs Planner 34 [planner-], which is busy with a context of 230k (${over230}).`,
    );
    expect(decision.replace).toBeUndefined();
  });

  // plans/planner-finishes-its-hand-off.md, part 1.
  it("a planner with work in hand is started beside, not replaced", () => {
    const checkout = temp("beside-");
    mkdirSync(join(checkout, "plans", "own"), { recursive: true });
    writeFileSync(join(checkout, "plans", "own", "draft.md"), "# Own\n");
    const id = "beside00-aaaa-0000-0000-000000000000";
    const rows = (state: object) =>
      sessionsOf(
        "planner",
        [{ sessionId: id, name: "Docs Planner 34", kind: "background", status: "idle", pid: 1 }],
        [],
        {
          trees: [],
          plans: [],
          stateFor: () => ({ agent: "planner", plans: [], ...state }) as never,
          seenFor: () => ({}),
          usageFor: () => ({ context: 230_000, at: now - MIN }) as never,
          fallback,
          checkout,
        },
      );
    const [holding] = rows({ open: ["plans/own.md"] });
    expect(holding.on).toBe("plans/own.md");
    const beside = canStart(facts([holding], "plans/a.md"));
    expect(beside).toMatchObject({ start: true });
    expect(beside.note).toContain("Started beside Docs Planner 34");
    expect(beside.replace).toBeUndefined();
    const [handed] = rows({ open: ["plans/own.md"], handed: ["plans/own.md"] });
    expect(handed.on).toBe("");
    expect(canStart(facts([handed], "plans/a.md")).replace).toMatchObject([{ sessionId: id }]);
  });

  it("canStart starts beside a planner waiting for input whatever its context, saying it waits for Javi's answer", () => {
    for (const k of [10, 230, null]) {
      for (const on of ["", "plans/own.md"]) {
        const blocked = planner(34, "waiting for input", k, { on, shared: 100_000 });
        const decision = canStart(facts([blocked], "plans/a.md"));
        expect(decision).toMatchObject({ start: true });
        expect(decision.note).toContain(
          `Started beside Docs Planner 34 [planner-], which is waiting for input with a context of ${k ?? 0}k (${blockedWhy}).`,
        );
        expect(decision.replace).toBeUndefined();
      }
    }
  });

  it("canStart waits for an idle planner with room: the message to send, and the time it has", () => {
    const idle = planner(35, "idle", 50);
    const decision = canStart(facts([idle], "plans/b.md"));
    expect(decision).toEqual({
      wait: true,
      why: `Docs Planner 35 [planner-] is idle with room for plans/b.md (its context is 50k tokens, under the ceiling of 160k (no history yet: today's numbers)): send it the brief with SendMessage, one message per brief: ${plannerPrompt("plans/b.md")} It has until ${until} to take it; then a fresh planner is started on it.`,
      lease: `handed to Docs Planner 35 [planner-] at ${hhmm(now)} by message`,
      holder: "planner-35-0000",
      until: now + 30 * MIN,
      held: true,
    });
  });

  it("canStart waits for a busy planner with room, and nothing is sent", () => {
    const busy = planner(35, "busy", null, { on: "plans/y.md" });
    const decision = canStart(facts([busy], "plans/b.md"));
    expect(decision).toEqual({
      wait: true,
      why: `Docs Planner 35 [planner-] is busy, planning plans/y.md, with room for plans/b.md (no context known): its Stop hook names the next brief waiting, so nothing is sent. It has until ${until} to take it; then a fresh planner is started on it.`,
      lease: `waiting for Docs Planner 35 [planner-] since ${hhmm(now)}, planning plans/y.md`,
      holder: "planner-35-0000",
      until: now + 30 * MIN,
      held: false,
    });
    expect(decision.why).not.toContain("SendMessage");
  });

  it("canStart, unwatched, replaces an idle planner under its ceiling and starts beside a blocked one", () => {
    const idle = planner(35, "idle", 50, { id: "planner-35-idle" });
    const blocked = planner(34, "waiting for input", 230, { id: "planner-34-blocked" });
    const decision = canStart(facts([blocked, idle], "plans/b.md", { unwatched: true }));
    expect(decision).toMatchObject({
      start: true,
      name: "Docs Planner 36",
      replace: [
        {
          sessionId: "planner-35-idle",
          why: "idle while a brief's thirty minutes ran out, and the queue cannot message it",
        },
      ],
    });
    expect(decision.note).toContain(
      `Started beside Docs Planner 34 [planner-], which is waiting for input with a context of 230k (${blockedWhy}).`,
    );
    // plans/brief-lease-per-brief.md (Decided): a busy planner with room keeps
    // the brief at the lease's end, and the lease renews.
    const busy = planner(37, "busy", 50, { id: "planner-37-busy", on: "plans/y.md" });
    expect(canStart(facts([blocked, idle, busy], "plans/b.md", { unwatched: true }))).toMatchObject(
      {
        wait: true,
        holder: "planner-37-busy",
        held: false,
        lease: `waiting for Docs Planner 37 [planner-] since ${hhmm(now)}, planning plans/y.md`,
      },
    );
  });

  // plans/brief-lease-per-brief.md, part 3: a brief sent by message is its
  // holder's for the lease; one waiting for a busy planner is anyone's.
  it("freeBriefs leaves out a brief held by message by another live planner, and keeps the rest", () => {
    const plans = ["a", "b", "c", "d", "e", "f"]
      .map((x) => ({ path: `plans/${x}.md`, state: "brief" }))
      .concat({ path: "plans/r.md", state: "ready" });
    const later = now + 30 * MIN;
    const table = {
      "plans/a.md": { until: later, why: "", holder: "other", held: true },
      "plans/b.md": { until: later, why: "", holder: "other", held: false },
      "plans/c.md": { until: later, why: "", holder: "self", held: true },
      "plans/d.md": { until: later, why: "", holder: "old", held: true },
      "plans/e.md": { until: later, why: "", holder: "gone", held: true },
      "plans/f.md": { until: now - MIN, why: "", holder: "other", held: true },
    };
    const live = ["other", "self", "old"].map((sessionId, n) => ({
      sessionId,
      name: `Docs Planner ${n + 1}`,
      kind: "background",
    }));
    const free = (stateFor: (id: string) => object) =>
      freeBriefs(plans, { live, self: "self", replace: "old", table, stateFor, now } as never).map(
        (p) => p.path,
      );
    expect(free(() => ({ agent: "planner" }))).toEqual([
      "plans/b.md",
      "plans/c.md",
      "plans/d.md",
      "plans/e.md",
      "plans/f.md",
    ]);
    // A retired holder holds nothing.
    expect(free((id) => ({ agent: "planner", retired: id === "other" }))).toContain("plans/a.md");
    // With the sessions unread, a held lease is kept until its timer settles it.
    expect(
      freeBriefs(plans, { live: null, self: "self", table, now } as never).map((p) => p.path),
    ).not.toContain("plans/e.md");
  });

  // plans/planner-start-holds-its-brief.md, part 2.
  it("freeBriefs leaves out a brief a fresh planner was started on: for the start's span while no row lists it, while its row lives after, and no longer once it is gone or retired", () => {
    const plans = ["a", "b", "c", "d"].map((x) => ({ path: `plans/${x}.md`, state: "brief" }));
    const later = now + 30 * MIN;
    const started = (holder: string, ago: number, name = "Docs Planner 12") => ({
      until: later,
      why: "",
      holder,
      held: true,
      by: "start",
      name,
      started: now - ago,
    });
    // a: a minute old, by the id the launch read; b: by its name alone, a
    // minute old; c: five minutes old, by id; d: five minutes old, by name.
    const table = {
      "plans/a.md": started("3fa9c1d2-0000-0000-0000-000000000000", MIN),
      "plans/b.md": started("", MIN),
      "plans/c.md": started("3fa9c1d2", 5 * MIN),
      "plans/d.md": started("", 5 * MIN, "Docs Planner 13"),
    };
    const free = (live: object[] | null, more: object = {}, stateFor = () => ({})) =>
      freeBriefs(plans, { live, table, stateFor, now, ...more } as never).map((p) => p.path);
    // Within the start's span, held whatever the rows say, and with them unread.
    expect(free([])).toEqual(["plans/c.md", "plans/d.md"]);
    expect(free(null)).toEqual([]);
    // After it, held while a row with a process is the holder's, by id (a
    // short one by its start) or by name, whatever its state says it runs.
    const row = (sessionId: string, name: string, status = "busy") => ({
      sessionId,
      name,
      kind: "background",
      ...(status ? { status } : {}),
    });
    const listed = [
      row("3fa9c1d2-0000-0000-0000-000000000000", "Docs Planner 12"),
      row("9b9b9b9b-0000-0000-0000-000000000000", "Docs Planner 13"),
    ];
    expect(free(listed)).toEqual([]);
    // A row with no process holds nothing, nor one retired.
    expect(free(listed.map((one) => ({ ...one, status: undefined })))).toEqual([
      "plans/c.md",
      "plans/d.md",
    ]);
    expect(free(listed, {}, () => ({ retired: true }))).toEqual(["plans/c.md", "plans/d.md"]);
    // Gone from the rows: free.
    expect(free([listed[0]])).toEqual(["plans/d.md"]);
    // Never kept from the holder itself, nor from the session a start
    // replaces; a lease known by its name alone is its row's session's,
    // within the span too (/code-review): b is Docs Planner 12's by name, as
    // a and c are by id.
    for (const asking of ["self", "replace"])
      expect(free(listed, { [asking]: "3fa9c1d2-0000-0000-0000-000000000000" })).toEqual([
        "plans/a.md",
        "plans/b.md",
        "plans/c.md",
      ]);
    // Past its until, free.
    expect(
      freeBriefs(plans, { live: listed, table, now: later + 1 } as never).map((p) => p.path),
    ).toEqual(["plans/a.md", "plans/b.md", "plans/c.md", "plans/d.md"]);
  });

  // plans/briefs-reach-a-free-planner-follow-up.md: "A chat holds every plan
  // it wrote until a Building line takes it", at the timer too.
  it("canStart, unwatched, starts beside an idle planner that holds a plan not yet building", () => {
    // plans/planner-holds-unread-plan.md: a plan the queue cannot read is held too.
    for (const stands of ["ready, for the executor", "not read by the queue"]) {
      const holding = {
        ...planner(35, "idle", 50, { id: "planner-35-holds" }),
        holds: ["plans/p.md"],
        standing: { "plans/p.md": stands },
      };
      const decision = canStart(facts([holding], "plans/b.md", { unwatched: true }));
      expect(decision).toMatchObject({ start: true, name: "Docs Planner 36" });
      expect(decision.replace).toBeUndefined();
      expect(decision.note).toBe(
        "Started beside Docs Planner 35 [planner-], which is idle with a context of 50k (idle while a brief's thirty minutes ran out, and the queue cannot message it).",
      );
    }
  });

  // plans/planner-holds-unread-plan.md: a held plan the queue cannot read is
  // told from one whose file is gone.
  it("says a held plan with no header is not read by the queue, and gone once deleted", () => {
    const dir = mkdtempSync(join(tmpdir(), "workflow-unread-held-"));
    mkdirSync(join(dir, "plans"));
    writeFileSync(join(dir, "plans", "h.md"), "# H\n\nNotes, the header misplaced.\n");
    const held = () =>
      describeSession(
        sessionsOf(
          "planner",
          [
            {
              sessionId: "p1000000-0000",
              name: "Docs Planner 1",
              kind: "background",
              status: "idle",
            },
          ],
          [],
          {
            trees: [],
            plans: [],
            checkout: dir,
            stateFor: () => ({ agent: "planner", plans: ["plans/h.md"] }),
            usageFor: () => null,
          } as never,
        )[0],
      );
    try {
      expect(held()).toContain("holds plans/h.md (not read by the queue)");
      // Built or dropped all the same, it is not held (/code-review).
      writeFileSync(join(dir, "plans", "h.md"), "# H\n\n## Built, 6 November 2026\n\nDone.\n");
      expect(held()).toContain("holds plans/h.md (built)");
      rmSync(join(dir, "plans", "h.md"));
      expect(held()).toContain("holds plans/h.md (gone)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("canStart, unwatched, replaces an idle planner whose only plan is built, building or gone", () => {
    for (const stands of ["built", "building, Docs Executor 3 (lab)", "gone", "dropped", "old"]) {
      const done = {
        ...planner(35, "idle", 50, { id: "planner-35-done" }),
        holds: ["plans/p.md"],
        standing: { "plans/p.md": stands },
      };
      const decision = canStart(facts([done], "plans/b.md", { unwatched: true }));
      expect(decision).toMatchObject({
        start: true,
        replace: [
          {
            sessionId: "planner-35-done",
            why: "idle while a brief's thirty minutes ran out, and the queue cannot message it",
          },
        ],
      });
    }
  });

  it("canStart starts beside an idle planner over its ceiling with a brief under way, and never retires it", () => {
    const idle = planner(34, "idle", 230, { on: "plans/own.md" });
    const decision = canStart(facts([idle], "plans/a.md"));
    expect(decision).toMatchObject({ start: true });
    expect(decision.replace).toBeUndefined();
    expect(decision.note).toContain("Started beside Docs Planner 34 [planner-], which is idle");
  });

  // The six steps of 6 November, replayed in order (part 6).
  it("replays 6 November: five briefs reach a planner that can plan them, none waits behind a question", () => {
    const p34 = planner(34, "busy", 230, {
      on: "plans/headless-ui-popovers.md",
      id: "8f8eb02c-0000",
    });
    // 1. Planner 34 mid-brief at 230k: a fresh planner beside it for brief a.
    const first = canStart(facts([p34], "plans/a.md"));
    expect(first).toMatchObject({ start: true, name: "Docs Planner 35" });
    expect(first.note).toBe(
      `Started beside Docs Planner 34 [8f8eb02c], which is busy with a context of 230k (${over230}).`,
    );
    // 2. Planner 35 alive and busy, no usage yet: brief b waits for it, nothing sent.
    const p35 = planner(35, "busy", null, { id: "35350000-0000" });
    const second = canStart(facts([p34, p35], "plans/b.md"));
    expect(second).toMatchObject({
      wait: true,
      lease: `waiting for Docs Planner 35 [35350000] since ${hhmm(now)}`,
    });
    expect(second.why).toBe(
      `Docs Planner 35 [35350000] is busy, with room for plans/b.md (no context known): its Stop hook names the next brief waiting, so nothing is sent. It has until ${until} to take it; then a fresh planner is started on it.`,
    );
    // 3. Planner 34 asks Javi: brief c still waits for Planner 35, which has room;
    // with Planner 35 gone, a fresh planner starts beside the blocked one.
    const asking = { ...p34, status: "waiting for input" };
    expect(canStart(facts([asking, p35], "plans/c.md"))).toMatchObject({
      wait: true,
      why: expect.stringContaining("Docs Planner 35 [35350000] is busy"),
    });
    const alone = canStart(facts([asking], "plans/c.md"));
    expect(alone).toMatchObject({ start: true, name: "Docs Planner 35" });
    expect(alone.note).toContain(
      `which is waiting for input with a context of 230k (${blockedWhy})`,
    );
    // 4. The lease's timer, unwatched: Planner 34 blocked, Planner 35 idle under
    // its ceiling: a fresh planner, Planner 35 replaced.
    const idle35 = { ...p35, status: "idle", usage: { context: 90_000, at: now - 2 * MIN } };
    const timer = canStart(facts([asking, idle35], "plans/b.md", { unwatched: true }));
    expect(timer).toMatchObject({
      start: true,
      name: "Docs Planner 36",
      replace: [
        {
          name: "Docs Planner 35",
          why: "idle while a brief's thirty minutes ran out, and the queue cannot message it",
        },
      ],
    });
    // 5. The fresh planner, after its first plan, with four briefs waiting
    // and none told: names the oldest.
    const waiting = ["b", "c", "d", "e"].map((x) => ({ path: `plans/${x}.md`, shared: 0 }));
    expect(
      decidePlannerStop({ waiting, usage: { context: 80_000, at: now - MIN }, now }),
    ).toMatchObject({ refuse: true, told: ["plans/b.md"] });
    // 6. Planner 34, its question answered, with the briefs all under way or planned.
    expect(
      decidePlannerStop({ waiting: [], usage: { context: 240_000, at: now - MIN }, now }),
    ).toBeNull();
  });
});
