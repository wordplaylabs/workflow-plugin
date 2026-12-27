import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { KEEP_WARM } from "../../plugins/workflow/scripts/cost.mjs";
import { decideWarm, warmCap } from "../../plugins/workflow/scripts/plan-queue.mjs";
import { here, temp, stateFile, withOrigin } from "./helpers";

/** A chat waiting in the middle of its work is kept warm. */
describe("a chat waiting in the middle of its work is kept warm", () => {
  const MIN = 60_000;
  const stub = temp("warm-claude-");
  const socks = join(stub, "socks");
  let dir: string;
  let projects: string;
  const id = (n: number) => `c7a${n}0000-0000-0000-0000-000000000000`;
  const [building, finished, planner, busy, asking, assistant, waiting] = [1, 2, 3, 4, 5, 6, 7].map(
    id,
  );
  const row = (sessionId: string, pid: number, name: string, extra: object = {}) => ({
    sessionId,
    id: `bg-${pid}`,
    pid,
    name,
    kind: "background",
    state: "done",
    status: "idle",
    ...extra,
  });
  const rows = () =>
    [
      row(building, 201, "Warm Executor 1"),
      row(finished, 202, "Warm Executor 2"),
      row(planner, 203, "Warm Planner 1"),
      row(busy, 204, "Warm Executor 3", { state: "working", status: "busy" }),
      row(asking, 205, "Warm Executor 4", {
        state: "blocked",
        status: "waiting",
        waitingFor: "input needed",
      }),
      row(assistant, 206, "Warm Assistant"),
      // Its turn over and a background run going: what Claude Code lists.
      row(waiting, 207, "Warm Executor 5", { state: "working", status: "busy" }),
    ].map((one) => ({ ...one, cwd: dir }));
  const env = () => ({
    CLAUDE_PROJECT_DIR: dir,
    WORKFLOW_ROOT: dir,
    WORKFLOW_STOP_LOG: join(dir, "stops.log"),
    WORKFLOW_WARM_LOG: join(dir, "warm.log"),
    WORKFLOW_PROJECTS: projects,
    WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
    WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
    WORKFLOW_LIVE: JSON.stringify(rows()),
    WORKFLOW_CLAUDE: join(stub, "claude"),
    WORKFLOW_SOCKS: socks,
    WORKFLOW_GH: "/bin/false",
    STUB_SENT: join(dir, "sent.log"),
  });
  const queue = (args: string[], input: object = {}) =>
    execFileSync("node", [join(here, "plan-queue.mjs"), ...args], {
      input: JSON.stringify(input),
      encoding: "utf8",
      env: { ...process.env, ...env() },
    });
  const linesOf = (file: string) =>
    existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
  const armed = () => linesOf(join(dir, "warm.log"));
  const sent = () => linesOf(join(dir, "sent.log")).map((line) => JSON.parse(line).args.at(-1));
  /** The timer due by now, as its stop registered it, or one a later stop replaced (`stale`). */
  const fire = (sessionId: string, { stale = false } = {}) => {
    const at = Date.now() - 1;
    const file = stateFile(sessionId);
    const now = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
    writeFileSync(file, JSON.stringify({ ...now, warm: { pid: null, at } }));
    return queue(["warm", "--timer", String(stale ? at - 1000 : at), sessionId]);
  };
  const state = (sessionId: string) => JSON.parse(readFileSync(stateFile(sessionId), "utf8"));
  const message = (pid: number) =>
    `Recipient: uds:${join(socks, `${pid}.sock`)}\nText:\n${KEEP_WARM.join("\n")}`;
  /** Its last turn `minutes` ago, on Opus 5.5, its last entry ended by `stop`. */
  const lastTurn = (sessionId: string, minutes: number, stop = "") => {
    const folder = join(projects, dir.replace(/[^a-zA-Z0-9]/g, "-"));
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, `${sessionId}.jsonl`),
      `${JSON.stringify({
        type: "assistant",
        timestamp: new Date(Date.now() - minutes * MIN).toISOString(),
        message: {
          id: "m1",
          model: "claude-opus-5-5",
          ...(stop ? { stop_reason: stop } : {}),
          usage: { cache_read_input_tokens: 100_000, output_tokens: 10 },
        },
      })}\n`,
    );
  };
  const clean = () => {
    for (const file of ["warm.log", "sent.log", "stops.log"])
      rmSync(join(dir, file), { force: true });
    rmSync(join(dir, ".claude", "executor.1.lock"), { force: true });
    for (const [sessionId, agent] of [
      [building, "executor"],
      [finished, "executor"],
      [planner, "planner"],
      [busy, "executor"],
      [asking, "executor"],
      [assistant, "assistant"],
      [waiting, "executor"],
    ]) {
      writeFileSync(stateFile(sessionId), JSON.stringify({ agent, plans: [] }));
      lastTurn(sessionId, 55);
    }
    lastTurn(busy, 55, "tool_use");
    lastTurn(waiting, 55, "end_turn");
  };

  beforeAll(() => {
    mkdirSync(socks);
    for (const pid of [201, 202, 203, 204, 205, 206, 207])
      writeFileSync(join(socks, `${pid}.sock`), "");
    writeFileSync(
      join(stub, "claude"),
      `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "-p") {
  fs.appendFileSync(process.env.STUB_SENT, JSON.stringify({ args }) + "\\n");
  console.log(JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: '{"success":true}' }] }] } }));
}
process.exit(0);
`,
    );
    chmodSync(join(stub, "claude"), 0o755);
    dir = mkdtempSync(join(tmpdir(), "warm-"));
    projects = mkdtempSync(join(tmpdir(), "warm-projects-"));
    execFileSync("git", ["init", "-q"], { cwd: dir });
    withOrigin(dir);
    mkdirSync(join(dir, ".claude"));
    mkdirSync(join(dir, "plans"));
    writeFileSync(join(dir, ".claude", "workflow.md"), "---\nname: Warm\nbranch: test\n---\n");
    writeFileSync(join(dir, ".claude", "assistant.json"), JSON.stringify({ sessionId: assistant }));
    for (const [name, sessionId] of [
      ["a", building],
      ["b", busy],
      ["c", asking],
      ["e", waiting],
    ])
      writeFileSync(
        join(dir, "plans", `${name}.md`),
        `# ${name}\n\n## Building, 3 December 2026, session ${sessionId}\n\nPlan only, 3 December 2026, for Javi.\n`,
      );
  });
  beforeEach(clean);
  afterAll(() => {
    for (const sessionId of [building, finished, planner, busy, asking, assistant, waiting])
      rmSync(stateFile(sessionId), { force: true });
    rmSync(dir, { recursive: true, force: true });
    rmSync(projects, { recursive: true, force: true });
  });

  it("an executor quiet fifty minutes with its build under way is sent the keep-warm message, and a finished one is not", () => {
    const before = Date.now();
    queue(["stop"], { session_id: building, agent_type: "executor" });
    expect(armed()).toEqual([expect.stringMatching(new RegExp(`^warm ${building} at \\d+$`))]);
    const at = Number(/ at (\d+)$/.exec(armed()[0])![1]);
    expect(Math.abs(at - (before + 50 * MIN))).toBeLessThan(MIN);
    expect(state(building).warm.at).toBe(at);
    // A timer a later stop replaced sends nothing (Codex C4).
    fire(building, { stale: true });
    expect(sent()).toEqual([]);
    fire(building);
    expect(sent()).toEqual([message(201)]);
    expect(state(building).warmed).toBe(1);
    expect(state(building).warm).toBeUndefined();
    expect(queue([])).toContain(
      "Warm Executor 1 [c7a10000], idle, 100k context, cold 55 min, kept warm by the queue once since it last worked",
    );
    // Its turn since: nothing more until it has been quiet fifty minutes again.
    lastTurn(building, 10);
    fire(building);
    expect(sent()).toHaveLength(1);
    // A finished executor: no timer at its stop, and nothing sent were one to fire.
    queue(["stop"], { session_id: finished, agent_type: "executor" });
    expect(armed()).toHaveLength(1);
    fire(finished);
    expect(sent()).toHaveLength(1);
  });

  it("an executor whose turn is over while its background run goes on is sent the keep-warm message", () => {
    queue(["stop"], { session_id: waiting, agent_type: "executor" });
    expect(armed()).toEqual([expect.stringMatching(new RegExp(`^warm ${waiting} at \\d+$`))]);
    fire(waiting);
    expect(sent()).toEqual([message(207)]);
    expect(state(waiting).warmed).toBe(1);
    // It answered, and has been quiet fifty minutes again.
    lastTurn(waiting, 10, "end_turn");
    fire(waiting);
    expect(sent()).toHaveLength(1);
    lastTurn(waiting, 55, "end_turn");
    fire(waiting);
    expect(sent()).toEqual([message(207), message(207)]);
    writeFileSync(stateFile(waiting), JSON.stringify({ agent: "executor", warmed: 20 }));
    fire(waiting);
    expect(sent()).toHaveLength(2);
  });

  it("a planner, a chat in the middle of a turn and a chat with a question open are sent no keep-warm message", () => {
    for (const sessionId of [planner, busy, asking]) fire(sessionId);
    expect(sent()).toEqual([]);
    const now = Date.now();
    const quiet = { context: 100_000, at: now - 55 * MIN, model: "claude-opus-5-5" };
    const idle = { kind: "background", pid: 1, state: "done", status: "idle" };
    expect(decideWarm({ row: idle, kind: "planner", on: "plans/a.md", usage: quiet, now })).toEqual(
      { send: false, why: "only an executor and the assistant are kept warm" },
    );
    expect(
      decideWarm({
        row: { ...idle, state: "working", status: "busy" },
        kind: "executor",
        on: "plans/a.md",
        usage: quiet,
        now,
      }),
    ).toEqual({ send: false, why: "it is busy" });
    expect(
      decideWarm({
        row: { ...idle, state: "working", status: "busy" },
        kind: "executor",
        on: "plans/a.md",
        usage: { ...quiet, ended: true },
        now,
      }),
    ).toEqual({ send: true });
    expect(
      decideWarm({
        row: { ...idle, status: "waiting", waitingFor: "input needed" },
        kind: "executor",
        on: "plans/a.md",
        usage: quiet,
        now,
      }),
    ).toEqual({ send: false, why: "it is waiting for input" });
    expect(
      decideWarm({
        row: { ...idle, kind: "interactive" },
        kind: "executor",
        on: "plans/a.md",
        now,
      }),
    ).toEqual({ send: false, why: "it is not a background chat of the queue with a process" });
    expect(
      decideWarm({ row: idle, kind: "executor", on: "plans/a.md", usage: quiet, now }),
    ).toEqual({ send: true });
    // A timer that fired after the cache's hour, or with no last turn read, sends nothing (Codex C1).
    expect(
      decideWarm({
        row: idle,
        kind: "executor",
        on: "plans/a.md",
        usage: { ...quiet, at: now - 75 * MIN },
        now,
      }),
    ).toEqual({ send: false, why: "its cache has expired already" });
    expect(decideWarm({ row: idle, kind: "executor", on: "plans/a.md", now })).toEqual({
      send: false,
      why: "its last turn could not be read",
    });
  });

  it("the open assistant chat is kept warm while work is under way", () => {
    queue(["stop"], { session_id: assistant, agent_type: "assistant" });
    expect(armed()).toEqual([expect.stringMatching(new RegExp(`^warm ${assistant} at \\d+$`))]);
    fire(assistant);
    expect(sent()).toEqual([message(206)]);
    // Not the open one: closing, it is sent nothing and its stop arms nothing.
    writeFileSync(
      stateFile(assistant),
      JSON.stringify({ agent: "assistant", closing: { at: Date.now() } }),
    );
    fire(assistant);
    expect(sent()).toHaveLength(1);
    rmSync(join(dir, "warm.log"));
    writeFileSync(join(dir, ".claude", "assistant.json"), JSON.stringify({ sessionId: finished }));
    try {
      writeFileSync(stateFile(assistant), JSON.stringify({ agent: "assistant" }));
      queue(["stop"], { session_id: assistant, agent_type: "assistant" });
      expect(armed()).toEqual([]);
      fire(assistant);
      expect(sent()).toHaveLength(1);
    } finally {
      writeFileSync(
        join(dir, ".claude", "assistant.json"),
        JSON.stringify({ sessionId: assistant }),
      );
    }
  });

  it("the open assistant chat is sent no keep-warm message with nothing under way", () => {
    // The fixture's building plans set aside.
    const aside = mkdtempSync(join(tmpdir(), "warm-aside-"));
    const brief = join(dir, "plans", "d.md");
    for (const name of ["a", "b", "c", "e"])
      renameSync(join(dir, "plans", `${name}.md`), join(aside, `${name}.md`));
    try {
      // Its stop still arms the timer; fired with nothing under way, it sends nothing.
      queue(["stop"], { session_id: assistant, agent_type: "assistant" });
      expect(armed()).toEqual([expect.stringMatching(new RegExp(`^warm ${assistant} at \\d+$`))]);
      fire(assistant);
      expect(sent()).toEqual([]);
      expect(state(assistant).warmed).toBeUndefined();
      // Work that starts inside the fifty minutes is found when they end.
      writeFileSync(brief, "# d\n\nBrief for the planner, 10 December 2026.\n");
      fire(assistant);
      expect(sent()).toEqual([message(206)]);
      // A chat past its hour is sent nothing, work or not, until it takes a turn.
      lastTurn(assistant, 75);
      fire(assistant);
      expect(sent()).toHaveLength(1);
      queue(["stop"], { session_id: assistant, agent_type: "assistant" });
      expect(armed()).toHaveLength(2);
      lastTurn(assistant, 55);
      fire(assistant);
      expect(sent()).toEqual([message(206), message(206)]);
    } finally {
      rmSync(brief, { force: true });
      for (const name of ["a", "b", "c", "e"])
        renameSync(join(aside, `${name}.md`), join(dir, "plans", `${name}.md`));
      rmSync(aside, { recursive: true, force: true });
    }
    const quiet = { context: 100_000, at: Date.now() - 55 * MIN, model: "claude-opus-5-5" };
    const idle = { kind: "background", pid: 1, state: "done", status: "idle" };
    expect(
      decideWarm({ row: idle, kind: "assistant", open: true, under: false, usage: quiet }),
    ).toEqual({ send: false, why: "nothing is under way" });
    expect(
      decideWarm({ row: idle, kind: "assistant", open: true, under: true, usage: quiet }),
    ).toEqual({ send: true });
    expect(
      decideWarm({ row: idle, kind: "executor", on: "plans/a.md", under: false, usage: quiet }),
    ).toEqual({ send: true });
  });

  it("the keep-warm message stops once its turns have cost half of the rewrite", () => {
    // Opus 5.5 writes at $8 and reads at $0.20 a million: 40 times, halved, 20.
    expect(warmCap("claude-opus-5-5")).toBe(20);
    expect(warmCap("claude-fable-5-2")).toBe(40);
    writeFileSync(stateFile(building), JSON.stringify({ agent: "executor", warmed: 19 }));
    fire(building);
    expect(sent()).toEqual([message(201)]);
    expect(state(building).warmed).toBe(20);
    fire(building);
    expect(sent()).toHaveLength(1);
    const quiet = { context: 100_000, at: Date.now() - 55 * MIN, model: "claude-opus-5-5" };
    const idle = { kind: "background", pid: 1, state: "done", status: "idle" };
    expect(
      decideWarm({ row: idle, kind: "executor", on: "plans/a.md", usage: quiet, warmed: 20 }),
    ).toEqual({
      send: false,
      why: "the 20 keep-warm turns in a row have cost half of writing its context again",
    });
    expect(
      decideWarm({
        row: idle,
        kind: "executor",
        on: "plans/a.md",
        usage: { ...quiet, model: "claude-fable-5-2" },
        warmed: 39,
      }),
    ).toEqual({ send: true });
  });

  it("a prompt that is not the keep-warm message starts the count again", () => {
    const warm = `Another Claude session sent a message:\n<cross-session-message from="uds:/tmp/q.sock">\n${KEEP_WARM.join("\n")}\n</cross-session-message>`;
    writeFileSync(stateFile(building), JSON.stringify({ agent: "executor", warmed: 20 }));
    queue(["prompt"], { session_id: building, agent_type: "executor", prompt: warm });
    expect(state(building).warmed).toBe(20);
    queue(["prompt"], { session_id: building, agent_type: "executor", prompt: "Go on." });
    expect(state(building).warmed).toBeUndefined();
    fire(building);
    expect(sent()).toEqual([message(201)]);
    // The assistant's chat the same, at any prompt but the message.
    writeFileSync(stateFile(assistant), JSON.stringify({ agent: "assistant", warmed: 20 }));
    queue(["prompt"], { session_id: assistant, agent_type: "assistant", prompt: warm });
    expect(state(assistant).warmed).toBe(20);
    queue(["prompt"], { session_id: assistant, agent_type: "assistant", prompt: "Anything new?" });
    expect(state(assistant).warmed).toBeUndefined();
  });
});
