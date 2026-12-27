import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  contextOf,
  dayOf,
  daysBefore,
  dayStart,
  dayWords,
  dayYear,
  dollars,
  groupTold,
  isDay,
  kTokens,
  logEntries,
  logsIn,
  median,
  planLines,
  stretchesOf,
  subagentsOf,
  turnPrice,
} from "../plugins/workflow/scripts/chat-logs.mjs";

/** **What the reports that read the chat logs share** (decisions.md#reports-one-reader). */
describe("the chat logs' reader", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "chat-logs-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("a day starts and ends by the machine's clock", () => {
    expect(dayOf(dayStart("2026-12-20"))).toBe("2026-12-20");
    expect(daysBefore(dayStart("2026-03-01"), 1)).toBe("2026-02-28");
    expect(daysBefore(dayStart("2026-03-01"), -1)).toBe("2026-03-02");
    expect(isDay("2026-02-28")).toBe(true);
    expect(isDay("2026-02-31")).toBe(false);
    expect(isDay("2026-2-3")).toBe(false);
    expect(dayWords("2026-12-01")).toBe("1 December");
    expect(dayYear("2027-04-15")).toBe("15 April 2027");
  });

  it("the median leaves out what is no number", () => {
    expect(median([3, 1, null, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
    expect(median([], 0)).toBe(0);
  });

  it("a turn is priced by its four parts", () => {
    const usage = {
      input_tokens: 1_000_000,
      cache_creation_input_tokens: 1_000_000,
      cache_read_input_tokens: 1_000_000,
      output_tokens: 1_000_000,
    };
    const { all, ...parts } = turnPrice(usage, { input: 8, write: 16, read: 0.2, output: 40 });
    expect(parts).toEqual({ input: 8, write: 16, read: 0.2, output: 40 });
    expect(all).toBeCloseTo(64.2, 9);
    expect(contextOf(usage)).toBe(3_000_000);
    expect(kTokens(200_400)).toBe("200k");
    expect(dollars(1234.5)).toBe("$1,235");
    expect(dollars(9.5)).toBe("$9.50");
  });

  it("a log's entries come one by one", () => {
    const path = join(dir, "a.jsonl");
    const setting = { type: "agent-setting", agentSetting: "workflow:planner" };
    const turn = { type: "assistant", timestamp: "2026-12-20T03:00:00Z" };
    writeFileSync(
      path,
      [
        JSON.stringify(setting),
        JSON.stringify({ type: "api-request-blob", message: '"timestamp"' }),
        '{"timestamp": cut',
        "",
        JSON.stringify(turn),
      ].join("\n"),
    );
    expect([...logEntries(path)!]).toEqual([setting, turn]);
    expect([...logEntries(path, '"timestamp"')!]).toEqual([turn]);
    expect(logEntries(join(dir, "none.jsonl"))).toBeNull();
  });

  it("a folder's logs are listed, the old ones left out", () => {
    const [a, b] = [join(dir, "a.jsonl"), join(dir, "b.jsonl")];
    for (const path of [a, b, join(dir, "c.txt")]) writeFileSync(path, "");
    expect(logsIn(dir).sort()).toEqual([a, b]);
    const now = Date.now();
    utimesSync(a, now / 1000 - 86_400, now / 1000 - 86_400);
    expect(logsIn(dir, now - 3_600_000)).toEqual([b]);
    expect(logsIn(join(dir, "none"))).toEqual([]);
  });

  it("the plans of a group are one stretch, until a push", () => {
    const told = { told: ["a.md", "b.md", "c.md"] };
    const line = (plan: string, at: number) => ({ plan, at });
    const read = (events: object[]) =>
      stretchesOf(events).map(({ plans, start, push }) => ({ plans, start, push }));
    expect(
      read([
        told,
        line("a.md", 1),
        line("b.md", 1),
        line("c.md", 2),
        { push: 9 },
        line("d.md", 12),
      ]),
    ).toEqual([
      { plans: ["a.md", "b.md", "c.md"], start: 1, push: 9 },
      { plans: ["d.md"], start: 12, push: null },
    ]);
    // Taken out before the push, a plan has no part in it, and is built alone after.
    expect(
      read([
        told,
        line("a.md", 1),
        line("c.md", 1),
        { out: "c.md" },
        { push: 9 },
        line("a.md", 10),
        line("c.md", 12),
        { push: 15 },
      ]),
    ).toEqual([
      { plans: ["a.md"], start: 1, push: 9 },
      { plans: ["c.md"], start: 12, push: 15 },
    ]);
    // The command that takes a plan's line out holds the line too.
    expect(
      read([told, line("a.md", 1), line("c.md", 1), { out: "c.md" }, line("c.md", 3), { push: 9 }]),
    ).toEqual([{ plans: ["a.md"], start: 1, push: 9 }]);
    // With every plan taken out the group is over, and each is built alone.
    expect(
      read([
        told,
        line("a.md", 1),
        line("b.md", 1),
        { out: "a.md" },
        { out: "b.md" },
        line("a.md", 5),
        line("b.md", 6),
        { push: 9 },
      ]),
    ).toEqual([
      { plans: [], start: 1, push: null },
      { plans: ["a.md"], start: 5, push: null },
      { plans: ["b.md"], start: 6, push: 9 },
    ]);
    // A push whose result comes after the next plan's line is the first plan's.
    expect(read([line("a.md", 1), line("b.md", 6), { push: 5 }])).toEqual([
      { plans: ["a.md"], start: 1, push: 5 },
      { plans: ["b.md"], start: 6, push: null },
    ]);
    // A plan the group does not hold, and two plans with no word of a group.
    expect(read([told, line("a.md", 1), line("x.md", 3)])).toHaveLength(2);
    expect(read([line("a.md", 1), line("b.md", 3), { push: 9 }])).toEqual([
      { plans: ["a.md"], start: 1, push: null },
      { plans: ["b.md"], start: 3, push: 9 },
    ]);
  });

  it("one command writes the line of every plan of a group", () => {
    const told = [["a.md", "b-two.md"]];
    const loop = {
      command:
        "for p in a b-two; do sed -i '1a ## Building, 1 December 2026, session x' plans/$p.md; done",
    };
    expect(planLines("Bash", loop, told).plans).toEqual(["a.md", "b-two.md"]);
    expect(planLines("Bash", loop).plans).toEqual([]);
    // Alone, a second plan a command names is one it reads.
    const reads = {
      command: "sed -i '1a ## Building, 1 December 2026, session x' plans/a.md; cat plans/b-two.md",
    };
    expect(planLines("Bash", reads).plans).toEqual(["a.md"]);
    expect(groupTold("Build plans/a.md.")).toEqual([]);
    // A section goes in the plans of a loop, or in the first one named.
    const section = "## Taken out of a group, 1 December 2026";
    const outs = { command: `for p in a b-two; do echo '${section}' >> plans/$p.md; done` };
    expect(planLines("Bash", outs, told).out).toEqual(["a.md", "b-two.md"]);
    const one = { command: `echo '${section}' >> plans/a.md; cat plans/b-two.md` };
    expect(planLines("Bash", one, told).out).toEqual(["a.md"]);
  });

  it("a chat's subagents come with their meta", () => {
    const folder = join(dir, "x", "subagents");
    mkdirSync(folder, { recursive: true });
    for (const name of ["agent-1.jsonl", "agent-2.jsonl", "notes.jsonl"])
      writeFileSync(join(folder, name), "");
    writeFileSync(join(folder, "agent-1.meta.json"), '{"agentType": "workflow:reviewer"}');
    expect(subagentsOf(join(dir, "x.jsonl")).sort((a, b) => (a.path < b.path ? -1 : 1))).toEqual([
      { path: join(folder, "agent-1.jsonl"), meta: { agentType: "workflow:reviewer" } },
      { path: join(folder, "agent-2.jsonl"), meta: {} },
    ]);
    expect(subagentsOf(join(dir, "y.jsonl"))).toEqual([]);
  });
});
