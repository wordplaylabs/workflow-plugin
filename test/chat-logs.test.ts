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
  isDay,
  kTokens,
  logEntries,
  logsIn,
  median,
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
