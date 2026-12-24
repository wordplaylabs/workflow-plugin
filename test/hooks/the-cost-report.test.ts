import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { costWords, measure } from "../../plugins/workflow/scripts/cost.mjs";
import { ceilingFor } from "../../plugins/workflow/scripts/plan-queue.mjs";
import { fixture, here, run, temp } from "./helpers";

const queue = join(here, "plan-queue.mjs");

/** **The cost report**: `plans cost`'s numbers. */
describe("the cost report", () => {
  const turn = (id: string, at: string, u: object, extra: object = {}) =>
    JSON.stringify({
      type: "assistant",
      timestamp: at,
      message: { id, model: "claude-fable-5-1-20261001", usage: u },
      ...extra,
    });

  it("measures each transcript's main thread and prices it by agent", () => {
    const dir = mkdtempSync(join(tmpdir(), "cost-"));
    try {
      // A planner: two turns, the second written twice (one message id), a
      // sidechain turn to skip, a synthetic one to skip, one compaction.
      writeFileSync(
        join(dir, "planner-1.jsonl"),
        [
          JSON.stringify({ type: "agent-setting", agentSetting: "workflow:planner" }),
          turn("m1", "2026-11-01T10:00:00Z", {
            input_tokens: 0,
            cache_creation_input_tokens: 50_000,
            cache_read_input_tokens: 0,
            output_tokens: 1000,
          }),
          // The turn's first entry, its output still streaming: the last entry counts.
          turn("m2", "2026-11-01T10:05:00Z", {
            input_tokens: 0,
            cache_creation_input_tokens: 150_000,
            cache_read_input_tokens: 50_000,
            output_tokens: 7,
          }),
          turn("m2", "2026-11-01T10:05:00Z", {
            input_tokens: 0,
            cache_creation_input_tokens: 150_000,
            cache_read_input_tokens: 50_000,
            output_tokens: 2000,
          }),
          turn(
            "side",
            "2026-11-01T10:06:00Z",
            { input_tokens: 0, cache_creation_input_tokens: 999_999, output_tokens: 1 },
            { isSidechain: true },
          ),
          JSON.stringify({
            type: "assistant",
            timestamp: "2026-11-01T10:07:00Z",
            message: { id: "syn", model: "<synthetic>", usage: { input_tokens: 0 } },
          }),
          JSON.stringify({ type: "system", subtype: "compact_boundary" }),
          "",
        ].join("\n"),
      );
      // An executor on Opus: one turn.
      writeFileSync(
        join(dir, "executor-1.jsonl"),
        [
          JSON.stringify({ type: "agent-setting", agentSetting: "workflow:executor" }),
          JSON.stringify({
            type: "assistant",
            timestamp: "2026-11-02T10:00:00Z",
            message: {
              id: "e1",
              model: "claude-opus-5-5",
              usage: {
                input_tokens: 0,
                cache_creation_input_tokens: 100_000,
                cache_read_input_tokens: 150_000,
                output_tokens: 5000,
              },
            },
          }),
          "",
        ].join("\n"),
      );
      // An older chat with no agent, and an unknown model.
      writeFileSync(
        join(dir, "chat-1.jsonl"),
        `${JSON.stringify({
          type: "assistant",
          timestamp: "2026-10-20T10:00:00Z",
          message: { id: "c1", model: "claude-other-1", usage: { input_tokens: 1_000_000 } },
        })}\n`,
      );
      const rows = measure(dir);
      expect(rows.map((row: { id: string }) => row.id)).toEqual([
        "chat-1",
        "planner-1",
        "executor-1",
      ]);
      expect(rows[1]).toMatchObject({
        agent: "workflow:planner",
        turns: 2,
        maxContext: 200_000,
        endContext: 200_000,
        write: 200_000,
        read: 50_000,
        output: 3000,
        compactions: 1,
      });
      const told = {
        reuse: {
          executor: { warm: { ceiling: 200_000 } },
          planner: { warm: { ceiling: 160_000 } },
        },
        machine: "wp",
        dir: "~/.claude/projects/x",
      };
      const lines = costWords(rows, told);
      expect(lines[0]).toBe(
        "Cost of this queue's sessions on wp since 20 October 2026 (3 transcripts in ~/.claude/projects/x), at the prices read on 3 December 2026 from platform.claude.com/docs/en/about-claude/pricing: Fable 5.2 $8 input, $16 one-hour cache write, $0.20 cache read, $40 output a million tokens; Fable 5.1 $10, $20, $0.25, $50; Opus 5.5 $4, $8, $0.20, $20; Sonnet 5.5 $2, $4, $0.10, $10; Haiku 5.5 $0.50, $1, $0.05, $2.50.",
      );
      // The day is the earliest chat's, in whatever order the rows come.
      expect(costWords([...rows].reverse(), told)[0]).toBe(lines[0]);
      // Planner: writes 200k x $20 = $4, reads 50k x $0.25 = $0.0125, output 3k x $50 = $0.15.
      expect(lines[1]).toBe(
        "Planners: 1 session, median 2 turns, median context at the end 200k, 1 ended over 160k, 1 compacted; $4.16, cache writes 96%, output 4%, cache reads 0%.",
      );
      // Executor: writes 100k x $8 = $0.80, reads 150k x $0.20 = $0.03, output 5k x $20 = $0.10.
      expect(lines[2]).toBe(
        "Executors: 1 session, median 1 turns, median context at the end 250k, 1 ended over 200k, none compacted; $0.93, cache writes 86%, output 11%, cache reads 3%.",
      );
      expect(lines[3]).toBe(
        "Other: 1 session (no agent setting); $4.00 (claude-other-1 priced as Opus 5.5).",
      );
      // Each turn at its own model's prices (Codex C2): $10 on Fable, then $4 on Opus.
      writeFileSync(
        join(dir, "switched-1.jsonl"),
        [
          JSON.stringify({ type: "agent-setting", agentSetting: "workflow:assistant" }),
          turn("s1", "2026-11-03T10:00:00Z", { input_tokens: 1_000_000 }),
          JSON.stringify({
            type: "assistant",
            timestamp: "2026-11-03T10:05:00Z",
            message: { id: "s2", model: "claude-opus-5-5", usage: { input_tokens: 1_000_000 } },
          }),
          "",
        ].join("\n"),
      );
      expect(costWords(measure(dir, { since: "2026-11-03" }))[1]).toBe(
        "Assistants: 1 session, median 2 turns, median context at the end 1000k, none compacted; $14, input 100%, cache writes 0%, output 0%.",
      );
      // With history, the inputs the ceiling is worked out from, after the agent's line.
      const worked = costWords(rows, {
        reuse: {
          planner: {
            sessions: 21,
            start: 35_000,
            turns: 70,
            warm: ceilingFor({
              kind: "planner",
              inputs: {
                planner: { sessions: 21, start: 35_000, turns: 70, model: "claude-fable-5-1" },
              },
            }),
            cold: ceilingFor({
              kind: "planner",
              warm: false,
              inputs: {
                planner: { sessions: 21, start: 35_000, turns: 70, model: "claude-fable-5-1" },
              },
            }),
          },
        },
      });
      expect(worked[1]).toContain("1 ended over 75k");
      expect(worked[2]).toBe(
        "Reuse inputs: fresh start 35k (median first turn of 21 sessions), 70 turns; the ceiling is 75k warm and 35k cold at Fable 5.1 prices, capped at 480k.",
      );
      // Without history, no inputs line.
      expect(lines.some((line: string) => line.startsWith("Reuse inputs"))).toBe(false);
      // Since a day: the older chat is left out.
      expect(measure(dir, { since: "2026-11-01" })).toHaveLength(3);
      expect(
        costWords(measure(dir, { since: "2026-11-02" }), { since: "2026-11-02" })[0],
      ).toContain("since 2 November 2026 (2 transcripts)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("plans cost --since starts the day at the machine's midnight", () => {
    const project = fixture("Midnight");
    const logs = temp("cost-midnight-");
    for (const at of ["2026-12-20T03:00:00Z", "2026-12-20T04:59:00Z", "2026-12-20T05:00:00Z"])
      writeFileSync(
        join(logs, `${at.replaceAll(":", "-")}.jsonl`),
        `${turn("m1", at, { input_tokens: 1000 })}\n`,
      );
    const said = (TZ: string) =>
      run(
        queue,
        ["cost", "--since", "2026-12-20", logs],
        {},
        { CLAUDE_PROJECT_DIR: project, TZ },
      ).split("\n")[0];
    expect(said("America/New_York")).toContain("since 20 December 2026 (1 transcript ");
    expect(said("UTC")).toContain("since 20 December 2026 (3 transcripts ");
  });

  it("plans cost --since refuses a day the calendar does not have", () => {
    const project = fixture("Calendar");
    const said = spawnSync("node", [queue, "cost", "--since", "2026-02-31"], {
      encoding: "utf8",
      env: { ...process.env, CLAUDE_PROJECT_DIR: project },
    });
    expect(said.stdout).toBe("plans cost --since takes a day as yyyy-mm-dd.\n");
    expect(said.status).toBe(1);
  });
});
