import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { KEEP_WARM } from "../../plugins/workflow/scripts/cost.mjs";
import {
  lastFreshLines,
  decideCold,
  lastSaid,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import "./helpers";

/** plans/assistant-cold-takes-fresh.md: the check, what the fresh chat is told and what plans says. */
describe("a cold assistant chat is replaced", () => {
  const MIN = 60_000;
  it("an assistant chat is cold when idle and quiet past the cache's hour", () => {
    const now = Date.now();
    const row = { kind: "background", pid: 1, state: "done", status: "idle" };
    const usage = (minutes: number) => ({ context: 100_000, at: now - minutes * MIN });
    expect(decideCold({ row, usage: usage(56), now })).toEqual({
      cold: true,
      since: now - 56 * MIN,
    });
    expect(decideCold({ row, usage: usage(54), now })).toEqual({
      cold: false,
      why: "its cache is warm",
    });
    expect(decideCold({ row: { ...row, status: "busy" }, usage: usage(56), now })).toEqual({
      cold: false,
      why: "it is busy",
    });
    expect(decideCold({ row: { ...row, status: "waiting" }, usage: usage(56), now }).cold).toBe(
      false,
    );
    expect(decideCold({ row, usage: null, now })).toEqual({
      cold: false,
      why: "its last turn could not be read",
    });
    expect(decideCold({ row: { kind: "background" }, usage: usage(56), now })).toEqual({
      cold: false,
      why: "it has no process",
    });
  });

  it("the end of what was said leaves out tool calls", () => {
    const dir = mkdtempSync(join(tmpdir(), "said-"));
    const file = join(dir, "t.jsonl");
    const entry = (type: string, content: unknown, more: object = {}) =>
      JSON.stringify({ type, message: { role: type, content }, ...more });
    try {
      writeFileSync(
        file,
        [
          entry("user", "First words, dropped past the eighth."),
          entry("assistant", [{ type: "text", text: "Read." }]),
          entry("assistant", [{ type: "tool_use", id: "t1", name: "Read", input: {} }]),
          entry("user", [{ type: "tool_result", tool_use_id: "t1", content: "the file" }]),
          entry("user", "A subagent's prompt.", { isSidechain: true }),
          entry("user", "Caveat: Claude Code's own.", { isMeta: true }),
          entry("user", `Another Claude session sent a message:\n${KEEP_WARM.join("\n")}`),
          entry(
            "user",
            '<cross-session-message from="uds:/tmp/x.sock" from-name="Runs Executor 1">\nBuilt: plans/q.md.\n</cross-session-message>',
          ),
          entry("user", "x".repeat(600)),
          entry("assistant", [{ type: "text", text: "Two." }]),
          entry("user", "Three."),
          entry("assistant", [{ type: "text", text: "Four." }]),
          entry("user", "Five."),
          entry("assistant", [
            { type: "text", text: "Six," },
            { type: "tool_use", id: "t2", name: "Bash", input: {} },
            { type: "text", text: "and more." },
          ]),
          "{ not json",
        ].join("\n"),
      );
      expect(lastSaid(file, { chat: "Runs Assistant", who: "Javi" }).split("\n")).toEqual([
        "Runs Assistant: Read.",
        "Runs Executor 1: Built: plans/q.md.",
        `Javi: ${"x".repeat(500)}…`,
        "Runs Assistant: Two.",
        "Javi: Three.",
        "Runs Assistant: Four.",
        "Javi: Five.",
        "Runs Assistant: Six, and more.",
      ]);
      expect(lastSaid(join(dir, "none.jsonl"))).toBe("");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("plans says why the last fresh assistant chat started", () => {
    const at = new Date(2026, 11, 12, 9, 2).getTime();
    const why =
      "Runs Assistant [c0bea7ab] was stopped: quiet since 07:40 on 12 December, so its cache has gone cold, and writing its context again costs more than a fresh chat.";
    const log = [
      { at: at - MIN, name: "Runs Assistant", paths: [], for: "Javi" },
      { at, name: "Runs Assistant", id: "f7e5a0001234", paths: [], for: "the daily prompt", why },
      { at, name: "Other Assistant", id: "aaaaaaaa", paths: [], for: "Javi", why },
    ];
    expect(lastFreshLines(log, "Runs")).toEqual([
      `Last fresh assistant: Runs Assistant [f7e5a000] at 09:02 on 12 December, opened for the daily prompt; ${why}`,
    ]);
  });
});
