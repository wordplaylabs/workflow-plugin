import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { here, fixture, made, run, stateFile } from "./helpers";

/** A worker's report sent to a chat that is not the open one is refused, with the open one's address. */
describe("a report reaches the open chat", () => {
  const ids = {
    open: "0be00000-aaaa-4000-8000-000000000001",
    older: "01d00000-aaaa-4000-8000-000000000002",
    planner: "91a00000-aaaa-4000-8000-000000000003",
    executor: "e8e00000-aaaa-4000-8000-000000000004",
  };
  const dir = fixture("Test");
  const socks = join(dir, "socks");
  mkdirSync(socks);
  for (const pid of [1001, 1002, 1003]) writeFileSync(join(socks, `${pid}.sock`), "");
  const uds = (pid: number) => `uds:${join(socks, `${pid}.sock`)}`;
  // The open chat is the record's, though the older one started after it.
  writeFileSync(
    join(dir, ".claude", "assistant.json"),
    JSON.stringify({ sessionId: ids.open, at: Date.now() }),
  );
  // A plan that asks, so a question about it opens its window.
  writeFileSync(
    join(dir, "plans", "asks.md"),
    "# Asks\n\nPlan only, 25 December 2026, for Javi; the executor builds it.\n\n## Decisions for Javi\n\n1. Which one? Recommended: the first.\n",
  );
  made.push(...Object.values(ids).map(stateFile));

  const row = (sessionId: string, pid: number, more: object = {}) => ({
    sessionId,
    name: "Test Assistant",
    kind: "background",
    status: "idle",
    pid,
    cwd: dir,
    startedAt: pid,
    ...more,
  });
  const open = row(ids.open, 1001);
  const older = row(ids.older, 1002);
  const planner = row(ids.planner, 1003, { name: "Test Planner 3" });
  const both = [older, open, planner];

  type Sent = {
    to: string;
    message: string;
    from?: "executor" | "planner" | "assistant";
    live?: object[];
    state?: object;
    env?: Record<string, string>;
  };
  /** What the tool hook answers a `SendMessage`, as the refusal's words or "". */
  const send = ({ to, message, from = "executor", live = both, state = {}, env = {} }: Sent) => {
    const id = from === "assistant" ? ids.older : ids[from];
    writeFileSync(stateFile(id), JSON.stringify({ agent: from, plans: [], ...state }));
    const out = run(
      join(here, "hook.mjs"),
      ["tool"],
      {
        session_id: id,
        agent_type: `workflow:${from}`,
        cwd: dir,
        tool_name: "SendMessage",
        tool_input: { to, message },
      },
      {
        WORKFLOW_ROOT: dir,
        CLAUDE_PROJECT_DIR: dir,
        WORKFLOW_SOCKS: socks,
        WORKFLOW_LIVE: JSON.stringify(live),
        ...env,
      },
    );
    if (!out) return "";
    const said = JSON.parse(out).hookSpecificOutput;
    expect(said.permissionDecision).toBe("deny");
    return said.permissionDecisionReason;
  };
  const stateOf = (id: string) => JSON.parse(readFileSync(stateFile(id), "utf8"));
  const refused = (name = "Test Assistant", address = uds(1001)) =>
    `Not sent: ${name} [0be00000] is the open assistant chat. Send this message to ${address}.`;

  const deferred = join(dir, ".claude", "asking.deferred");
  afterEach(() => {
    try {
      process.kill(JSON.parse(readFileSync(deferred, "utf8")).pid);
    } catch {
      // No window was opened, or its timer is gone.
    }
    rmSync(deferred, { force: true });
  });

  const built = "Built: plans/x.md.\nPushed to test.";
  const reports = [
    built,
    "Planned: plans/x.md.\nWhen you look, then it is there.",
    "Question for Javi: plans/x.md.\nThe header; the question.",
    "From Javi: said in Test Executor 1 (lab), 25 December.\nMake it blue.",
  ];
  const check = "Decision to check: plans/x.md.\nTwo ways. Taking: the first.";

  it("a report to the assistant's name is refused when the open chat has another", () => {
    // Paseo names its chats itself, so its chat is known by what its hook wrote.
    const file = join(dir, ".claude", "workflow.local.md");
    writeFileSync(file, "---\nassistant: paseo\n---\n");
    writeFileSync(
      stateFile(ids.open),
      JSON.stringify({ agent: "assistant", paseo: { agentId: "a1", root: dir } }),
    );
    const named = { ...open, name: "Fix the login page", kind: "interactive" };
    for (const from of ["executor", "planner"] as const)
      for (const message of [...reports, check])
        expect(send({ to: "Test Assistant", message, from, live: [named, older] })).toBe(
          refused("Fix the login page"),
        );
    // The older chat gone, its name reaches nobody, and is refused too.
    expect(send({ to: "Test Assistant", message: built, live: [named] })).toBe(
      refused("Fix the login page"),
    );
    // A retired worker still sends its last report.
    expect(
      send({ to: "Test Assistant", message: built, live: [named], state: { retired: true } }),
    ).toBe(refused("Fix the login page"));
    // Its own name reaches it, and a hand-off sent there is noted.
    const state = { brief: "plans/asks.md", plans: ["plans/asks.md"], open: ["plans/asks.md"] };
    const message = "Planned: plans/asks.md.\nIt is there.";
    expect(
      send({ to: "Fix the login page", message, from: "planner", live: [named, older], state }),
    ).toBe("");
    expect(stateOf(ids.planner).handed).toEqual(["plans/asks.md"]);
    rmSync(file);
    rmSync(stateFile(ids.open));
  });

  it("a report to a name two running chats share is refused, with a ref or without", () => {
    for (const to of ["Test Assistant", "Test Assistant [01d00000]", "Test Assistant [0be00000]"])
      for (const message of [...reports, check]) expect(send({ to, message })).toBe(refused());
    // Another project's chat of the name counts: the machine shares one list.
    const elsewhere = { ...older, cwd: "/elsewhere" };
    expect(send({ to: "Test Assistant", message: built, live: [open, elsewhere] })).toBe(refused());
  });

  it("a report to an older chat's socket, or to a planner, is refused", () => {
    for (const message of reports)
      for (const to of [uds(1002), uds(1003), "Test Planner 3"])
        expect(send({ to, message })).toBe(refused());
  });

  it("a report to the open chat's address, or to its name when no other chat has it, is sent", () => {
    for (const from of ["executor", "planner"] as const)
      for (const message of [...reports, check]) {
        expect(send({ to: uds(1001), message, from })).toBe("");
        for (const to of ["Test Assistant", "Test Assistant [0be00000]"])
          expect(send({ to, message, from, live: [open, planner] })).toBe("");
      }
    // A stopped chat stays listed and takes no message, so it shares no name.
    const stopped = { ...older, pid: undefined, status: undefined };
    expect(send({ to: "Test Assistant", message: built, live: [open, stopped] })).toBe("");
    // With no socket, the name is the address the refusal gives.
    const none = { WORKFLOW_SOCKS: join(dir, "none") };
    expect(send({ to: uds(1002), message: built, live: [open], env: none })).toBe(
      refused("Test Assistant", "Test Assistant"),
    );
  });

  it("nothing is noted for a refused hand-off or question, and all of it once sent to the address", () => {
    const state = { brief: "plans/asks.md", plans: ["plans/asks.md"], open: ["plans/asks.md"] };
    const planned = { message: "Planned: plans/asks.md.\nIt is there.", from: "planner", state };
    const question = {
      message: "Question for Javi: plans/asks.md.\nWhich?",
      from: "planner",
      state,
    };
    for (const message of [planned, question]) {
      expect(send({ ...(message as Omit<Sent, "to">), to: "Test Assistant" })).toBe(refused());
      expect(stateOf(ids.planner)).toEqual({ agent: "planner", ...state });
      expect(() => readFileSync(deferred)).toThrow();
    }
    // Sent again where the refusal says, each is noted, though the address names no assistant.
    expect(send({ ...(planned as Omit<Sent, "to">), to: uds(1001) })).toBe("");
    expect(stateOf(ids.planner).handed).toEqual(["plans/asks.md"]);
    expect(send({ ...(question as Omit<Sent, "to">), to: uds(1001) })).toBe("");
    expect(stateOf(ids.planner).asked["plans/asks.md"]).toBeGreaterThan(0);
    expect(JSON.parse(readFileSync(deferred, "utf8")).paths).toEqual(["plans/asks.md"]);
  });

  it("a report is sent as before with no open chat, no address for it, or no list", () => {
    const to = "Test Assistant";
    const idle = { ...open, pid: undefined, status: undefined };
    for (const message of reports) {
      expect(send({ to, message, live: [] })).toBe("");
      expect(send({ to, message, live: [idle, planner] })).toBe("");
      // No socket, and two chats of the name.
      expect(send({ to, message, env: { WORKFLOW_SOCKS: join(dir, "none") } })).toBe("");
      expect(send({ to, message, env: { WORKFLOW_LIVE: "", WORKFLOW_CLAUDE: "/bin/false" } })).toBe(
        "",
      );
      expect(send({ to, message, env: { WORKFLOW_LIVE: "no list" } })).toBe("");
    }
  });

  it("a hand-off or a question sent to an address is noted though the list cannot be read", () => {
    const state = { brief: "plans/asks.md", plans: ["plans/asks.md"], open: ["plans/asks.md"] };
    const unread = { WORKFLOW_LIVE: "", WORKFLOW_CLAUDE: "/bin/false" };
    const more = { from: "planner", state, env: unread } as const;
    const planned = "Planned: plans/asks.md.\nIt is there.";
    expect(send({ to: uds(1001), message: planned, ...more })).toBe("");
    expect(stateOf(ids.planner).handed).toEqual(["plans/asks.md"]);
    const question = "Question for Javi: plans/asks.md.\nWhich?";
    expect(send({ to: uds(1001), message: question, ...more })).toBe("");
    expect(stateOf(ids.planner).asked["plans/asks.md"]).toBeGreaterThan(0);
    // A worker's name is no assistant chat's.
    expect(send({ to: "Test Planner 3", message: planned, ...more })).toBe("");
    expect(stateOf(ids.planner).handed).toBeUndefined();
  });

  it("what another hook writes to the planner's state while the list is read is kept", () => {
    const slow = join(dir, "slow-claude");
    // The list's own read is when the other call's hook writes.
    writeFileSync(
      slow,
      `#!/usr/bin/env node
require("node:fs").writeFileSync(${JSON.stringify(stateFile(ids.planner))}, JSON.stringify({ agent: "planner", plans: ["plans/asks.md", "plans/new.md"], brief: "plans/asks.md" }));
console.log(${JSON.stringify(JSON.stringify([open]))});
`,
      { mode: 0o755 },
    );
    const message = "Planned: plans/asks.md.\nIt is there.";
    const env = { WORKFLOW_LIVE: "", WORKFLOW_CLAUDE: slow };
    const state = { brief: "plans/asks.md", plans: ["plans/asks.md"] };
    expect(send({ to: uds(1001), message, from: "planner", state, env })).toBe("");
    expect(stateOf(ids.planner).plans).toEqual(["plans/asks.md", "plans/new.md"]);
    expect(stateOf(ids.planner).handed).toEqual(["plans/asks.md"]);
  });

  it("a message that is no report, or an assistant chat's own, is sent as before", () => {
    // A decision goes to the planner that holds the plan.
    expect(send({ to: "Test Planner 3", message: check })).toBe("");
    expect(send({ to: uds(1003), message: check })).toBe("");
    // So does one of a project whose own name holds the word (Codex C3).
    for (const to of ["Assistant Tools Planner 3", "Assistant Tools Planner 3 (lab) [91a000]"])
      expect(send({ to, message: check })).toBe("");
    for (const message of ["Checked: plans/x.md.\nThe first.", "Hello.", `About it.\n${built}`])
      expect(send({ to: "Test Assistant", message })).toBe("");
    for (const message of [...reports, check])
      expect(send({ to: "Test Assistant", message, from: "assistant" })).toBe("");
  });
});
