import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ceilingFor,
  ceilingsLine,
  REUSE_CAP,
  sharedTokens,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import "./helpers";

/**
 * **The ceiling is worked out from measured inputs** (plans/adaptive-reuse.md,
 * part 2): the wash of decisions.md#context-cost from the agent's fresh start
 * and turns here, raised by what the work shares, capped at 480k, and today's
 * numbers while the agent has under five sessions.
 */
describe("the ceiling is worked out from measured inputs", () => {
  const fable = { sessions: 21, start: 35_000, turns: 70, model: "claude-fable-5-1" };
  const inputs = { planner: fable };

  it("gives a planner's wash, warm and cold, and says what it rests on", () => {
    const warm = ceilingFor({ kind: "planner", inputs });
    expect(warm.wash).toBeCloseTo(75_000);
    expect(warm.ceiling).toBeCloseTo(75_000);
    expect(warm.why).toBe(
      "the ceiling of 75k worked out here (fresh start 35k, 70 turns, 0k shared, Fable 5.1 prices)",
    );
    const cold = ceilingFor({ kind: "planner", inputs, warm: false });
    expect(cold.wash).toBe(35_000);
    expect(cold.ceiling).toBe(35_000);
  });

  it("a planner on Fable 5.2 has its ceiling worked out at Fable 5.2's prices", () => {
    // 3 December: 37k x (1 + 16 / (27 x 0.20)) = 147k, where Opus 5.5's write of 8 gave 92k.
    const planner = { sessions: 30, start: 37_000, turns: 27, model: "claude-fable-5-2" };
    const one = ceilingFor({ kind: "planner", inputs: { planner } });
    expect(Math.round(one.ceiling / 1000)).toBe(147);
    expect(one.why).toBe(
      "the ceiling of 147k worked out here (fresh start 37k, 27 turns, 0k shared, Fable 5.2 prices)",
    );
    expect(ceilingsLine({ executor: 200_000, planner: 160_000 }, { planner })).toContain(
      "a planner past 147k (fresh start 37k, 27 turns, Fable 5.2 prices)",
    );
  });

  it("raises the ceiling by what is shared, times the warm factor, and caps it at 480k", () => {
    const shared = ceilingFor({ kind: "planner", inputs, shared: 100_000 });
    expect(Math.round(shared.ceiling / 1000)).toBe(289);
    expect(shared.why).toContain("the ceiling of 289k worked out here");
    expect(shared.why).toContain("100k shared");
    const capped = ceilingFor({ kind: "planner", inputs, shared: 600_000 });
    expect(capped.ceiling).toBe(480_000);
    expect(REUSE_CAP).toBe(480_000);
    expect(capped.why).toBe("the cap of 480k");
    // Cold, the shared reading is written again at the write price.
    expect(ceilingFor({ kind: "planner", inputs, shared: 100_000, warm: false }).ceiling).toBe(
      135_000,
    );
  });

  it("gives a larger project's fresh start a larger ceiling: twice the start, twice the wash", () => {
    const small = ceilingFor({ kind: "planner", inputs });
    const large = ceilingFor({ kind: "planner", inputs: { planner: { ...fable, start: 70_000 } } });
    expect(large.wash).toBeCloseTo(2 * small.wash);
  });

  it("gives today's number with under five sessions of the agent, and says so", () => {
    const few = ceilingFor({
      kind: "planner",
      inputs: { planner: { ...fable, sessions: 4 } },
      fallback: 160_000,
    });
    expect(few.ceiling).toBe(160_000);
    expect(few.why).toBe("the ceiling of 160k (no history yet: today's numbers)");
    expect(ceilingFor({ kind: "executor", inputs }).why).toBe(
      "the ceiling of 200k (no history yet: today's numbers)",
    );
    // Cold, today's 60k.
    expect(ceilingFor({ kind: "executor", warm: false }).ceiling).toBe(60_000);
  });

  it("sharedTokens counts what the chat holds of each file the text names, at most the file's size", () => {
    const checkout = mkdtempSync(join(tmpdir(), "shared-"));
    try {
      mkdirSync(join(checkout, "src"));
      writeFileSync(join(checkout, "src", "a.mjs"), "x".repeat(4000));
      writeFileSync(join(checkout, "src", "b.mjs"), "x".repeat(800));
      writeFileSync(join(checkout, "src", "c.mjs"), "x".repeat(4000));
      writeFileSync(join(checkout, "src", "d.mjs"), "x".repeat(4000));
      const seen = { "src/a.mjs": 300, "src/b.mjs": 5000, "src/gone.mjs": 100, "src/d.mjs": 900 };
      const text = "Change `src/a.mjs` and src/b.mjs, and src/gone.mjs; read src/c.mjs.";
      // a: 300 of its 1000 held; b: read whole, its 200; gone: missing; c: not
      // read; d: read, not named.
      expect(sharedTokens(text, seen, { checkout })).toBe(500);
      expect(sharedTokens(text, {}, { checkout })).toBe(0);
      expect(sharedTokens("Nothing named.", seen, { checkout })).toBe(0);
      // A root file by its bare name: 300 seen of its 200; a bare name with no file, nothing.
      writeFileSync(join(checkout, "NOTES.md"), "x".repeat(800));
      const root = { "NOTES.md": 300, "gone.md": 100 };
      expect(sharedTokens("Read NOTES.md.", root, { checkout })).toBe(200);
      expect(sharedTokens("Read gone.md.", root, { checkout })).toBe(0);
    } finally {
      rmSync(checkout, { recursive: true, force: true });
    }
  });
});
