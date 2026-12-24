import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { runAll } from "../../plugins/workflow/scripts/hook.mjs";
import { fakeClaude, fixture, here, made, repo, run, stateFile, temp, withOrigin } from "./helpers";

/**
 * **One process answers each hook event, and only the listing reads a saved
 * list of the chats** (`hook.mjs`, decisions.md#one-process-an-event).
 */
const script = (name: string) => join(here, `${name}.mjs`);

let n = 0;
/** A session id of this file's own, its temp files removed after the tests. */
const session = () => {
  const id = `entry-${process.pid}-${++n}`;
  for (const kind of ["agent", "plain-words", "queue", "catalogue"])
    made.push(join(tmpdir(), `workflow-${kind}-${id}.json`));
  return id;
};

const refusal = (reason: string) =>
  JSON.stringify({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", reason },
  });
const advice = (additionalContext: string) =>
  JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext } });

describe("one process answers each hook event", () => {
  it("When one check of an event throws an error, then the others still give their answer", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    try {
      const said = await runAll(
        [
          {
            name: "broken",
            run: () => {
              throw new Error("no such file");
            },
          },
          { name: "whole", run: () => "the answer" },
        ],
        {},
        "prompt",
      );
      expect(said).toBe("the answer");
      expect(stderr.mock.calls.map(([line]) => line)).toEqual([
        "hook prompt, broken: no such file\n",
      ]);
    } finally {
      stderr.mockRestore();
    }
  });

  it("runs no check after a refusal, and gives the advice of two checks in one object", async () => {
    const later = vi.fn(() => advice("later"));
    const checks = (first: string) => [
      { name: "first", run: () => first },
      { name: "later", run: later },
    ];
    expect(await runAll(checks(refusal("no")), {}, "tool")).toBe(refusal("no"));
    expect(later).not.toHaveBeenCalled();
    expect(await runAll(checks(advice("first")), {}, "tool")).toBe(advice("first\n\nlater"));
  });

  it("prints for each refused call what the script alone prints", () => {
    const dir = fixture("Entry", 'deny:\n  assistant:\n    - "mcp__lab__.*"\n');
    const calls: [string, string, object][] = [
      ["plan-queue", "tool", { tool_name: "Bash", tool_input: { command: "gh pr ready 5" } }],
      [
        "tool-denials",
        "tool",
        { tool_name: "mcp__lab__delete", tool_input: {}, agent_type: "workflow:assistant" },
      ],
      [
        "plain-words",
        "question",
        {
          tool_name: "AskUserQuestion",
          tool_input: { questions: [{ question: "Which one?", header: "One", options: [] }] },
        },
      ],
    ];
    for (const [name, mode, call] of calls) {
      const env = { CLAUDE_PROJECT_DIR: dir, WORKFLOW_LIVE: "[]" };
      const alone = run(script(name), [mode], { ...call, session_id: session() }, env);
      expect(alone).toContain('"permissionDecision":"deny"');
      expect(run(script("hook"), ["tool"], { ...call, session_id: session() }, env)).toBe(alone);
    }
  });

  it("a refused edit prints the refusal alone, and an allowed edit prints the edit-time hook's advice", () => {
    const edit = {
      hook_event_name: "PreToolUse",
      tool_name: "Edit",
      tool_input: {
        file_path: join(repo, "packages/player/src/components/ChatBox.tsx"),
        old_string: "a",
        new_string: "b",
      },
      cwd: repo,
    };
    const env = { WORKFLOW_LIVE: "[]" };
    const alone = run(script("catalogue-context"), [], { ...edit, session_id: session() }, env);
    expect(alone).toContain("additionalContext");
    expect(run(script("hook"), ["tool"], { ...edit, session_id: session() }, env)).toBe(alone);

    const retired = { ...edit, agent_type: "workflow:executor", session_id: session() };
    writeFileSync(stateFile(retired.session_id), JSON.stringify({ retired: true }));
    expect(run(script("catalogue-context"), [], retired, env)).toContain("additionalContext");
    rmSync(join(tmpdir(), `workflow-catalogue-${retired.session_id}.json`), { force: true });
    const refused = run(script("plan-queue"), ["tool"], retired, env);
    expect(refused).toContain("This session is retired");
    expect(run(script("hook"), ["tool"], retired, env)).toBe(refused);
  });

  it("a prompt records the chat's agent, sets the count back and gives the queue's context", () => {
    const dir = fixture("Prompted", 'deny:\n  planner:\n    - "mcp__lab__.*"\n');
    writeFileSync(join(dir, "plans", "x.md"), "# X\n\nBrief, 1 October 2026.\n");
    const env = { CLAUDE_PROJECT_DIR: dir, WORKFLOW_LIVE: "[]", WORKFLOW_NOW: String(Date.now()) };
    const input = (id: string) => ({
      hook_event_name: "UserPromptSubmit",
      session_id: id,
      agent_type: "workflow:planner",
      prompt: "Go on.",
      cwd: dir,
    });
    const files = (id: string) =>
      ["agent", "plain-words"].map((kind) => {
        const path = join(tmpdir(), `workflow-${kind}-${id}.json`);
        return existsSync(path) ? readFileSync(path, "utf8") : null;
      });
    const [apart, entry] = [session(), session()];
    for (const id of [apart, entry])
      writeFileSync(join(tmpdir(), `workflow-plain-words-${id}.json`), '{"refused":2}');
    run(script("tool-denials"), ["prompt"], input(apart), env);
    run(script("plain-words"), ["prompt"], input(apart), env);
    const context = run(script("plan-queue"), ["prompt"], input(apart), env);
    expect(context).toContain("plans/x.md");
    // The heading's clock and the chat's own id are each run's.
    const same = (text: string) =>
      text
        .replaceAll(apart, "<id>")
        .replaceAll(entry, "<id>")
        .replace(/\d\d:\d\d/g, "<time>");
    expect(same(run(script("hook"), ["prompt"], input(entry), env))).toBe(same(context));
    expect(files(apart)).toEqual(['{"agent":"planner"}', '{"refused":0}']);
    expect(files(entry)).toEqual(files(apart));
  });
});

describe("only the listing reads a saved list of the chats", () => {
  /** A project, a data folder and a fake `claude` of its own, which logs its calls. */
  const listed = (rows: object[] = []) => {
    const dir = fixture("Listed");
    withOrigin(dir);
    const own = temp("entry-claude-");
    const calls = join(own, "calls.log");
    const claude = fakeClaude(own, { calls });
    const list = (now: object[]) => writeFileSync(join(own, "rows.json"), JSON.stringify(now));
    list(rows);
    const data = join(own, "data");
    const plans = (args: string[] = [], env: Record<string, string> = {}) => {
      const { WORKFLOW_LIVE: _, ...rest } = process.env;
      return spawnSync("node", [join(here, "..", "bin", "plans"), ...args], {
        cwd: dir,
        encoding: "utf8",
        env: {
          ...rest,
          CLAUDE_CODE_SESSION_ID: "",
          WORKFLOW_CLAUDE: claude,
          WORKFLOW_DATA: data,
          WORKFLOW_LIVE_KEEP: "3000",
          WORKFLOW_GH: "/bin/false",
          ...env,
        },
      }).stdout;
    };
    const asked = () =>
      existsSync(calls)
        ? readFileSync(calls, "utf8")
            .split("\n")
            .filter((line) => line.startsWith("agents")).length
        : 0;
    return { dir, data, claude, plans, asked, list };
  };

  it("When `plans` is run twice within 3 seconds, then `claude agents` is asked once", () => {
    const { plans, asked } = listed();
    const first = plans();
    expect(first).toContain("Plans on lab");
    expect(asked()).toBe(1);
    expect(plans().replace(/\d\d:\d\d/, "")).toBe(first.replace(/\d\d:\d\d/, ""));
    expect(asked()).toBe(1);
    plans([], { WORKFLOW_LIVE_KEEP: "1" });
    expect(asked()).toBe(2);
  });

  it("When a chat ends and the queue a second later has to choose a chat for a plan, then it does not choose the one that ended", () => {
    const one = listed();
    writeFileSync(
      join(one.dir, "plans", "x.md"),
      "# X\n\nPlan only, 24 December 2026, for Javi; the executor builds it.\n",
    );
    const chat = {
      sessionId: `e0d10000-${process.pid}`,
      name: "Listed Executor 7",
      kind: "background",
      status: "idle",
      pid: process.pid,
      cwd: join(one.dir, ".claude", "worktrees", "executor-1"),
    };
    one.list([chat]);
    expect(one.plans()).toContain("Listed Executor 7");
    // While it is there, it is the one the plan is for.
    expect(one.plans(["start", "plans/x.md", "--dry"])).toContain("Listed Executor 7 [e0d10000]");
    one.plans();
    const before = one.asked();
    one.list([]);
    const ended = one.plans(["start", "plans/x.md", "--dry"]);
    expect(one.asked()).toBeGreaterThan(before);
    expect(ended).toContain("Would run");
    expect(ended).not.toContain("Executor 7");
  });

  it("a listing on a saved list removes no temp file", () => {
    const { data, plans, asked } = listed();
    mkdirSync(data, { recursive: true });
    const old = stateFile(session());
    writeFileSync(old, "{}");
    const at = Date.now() / 1000 - 2 * 24 * 60 * 60;
    utimesSync(old, at, at);
    // Kept a minute, so a start slowed by the machine's load still finds it.
    const env = { WORKFLOW_LIVE_KEEP: "60000" };
    writeFileSync(join(data, "agents.json"), JSON.stringify({ at: Date.now(), rows: [] }));
    expect(plans([], env)).toContain("Plans on lab");
    expect(asked()).toBe(0);
    expect(existsSync(old)).toBe(true);
    plans([], { WORKFLOW_LIVE_KEEP: "0" });
    expect(asked()).toBe(1);
    expect(existsSync(old)).toBe(false);
  });

  it("When a chat is stopped, then the next listing asks again and does not show it", () => {
    const one = listed();
    const chat = {
      sessionId: "57000000-1111-4111-8111-111111111111",
      name: "Listed Executor 7",
      kind: "background",
      status: "idle",
      cwd: one.dir,
    };
    one.list([chat]);
    // The stop reaches the fake `claude`: the tests' log of stops is off.
    const said = one.plans(["end", chat.sessionId, "--now"], { WORKFLOW_STOP_LOG: "" });
    expect(said).toMatch(/^Ended/);
    one.list([]);
    const before = one.asked();
    expect(one.plans([], { WORKFLOW_LIVE_KEEP: "60000" })).not.toContain("Listed Executor 7");
    expect(one.asked()).toBe(before + 1);
  });

  it("a start whose own read fails goes by the rows its process read, never by the saved list", () => {
    const one = listed();
    one.list([{ sessionId: "a", name: "Listed Executor 7", status: "busy", cwd: one.dir }]);
    // Answers the first `agents` alone; every later one fails.
    const once = join(one.dir, "once");
    writeFileSync(
      once,
      `#!/bin/sh\n[ -e "${once}.asked" ] && exit 1\ntouch "${once}.asked"\nexec "${one.claude}" "$@"\n`,
    );
    chmodSync(once, 0o755);
    const rows = (reuse: boolean) => {
      const { WORKFLOW_LIVE: _, ...rest } = process.env;
      const out = execFileSync(
        "node",
        [
          "--input-type=module",
          "-e",
          `import { liveSessions, startRows } from ${JSON.stringify(script("plan-queue"))};
           const before = liveSessions({ reuse: ${reuse} });
           console.log(JSON.stringify([before?.length ?? null, startRows()?.length ?? null]));`,
        ],
        {
          cwd: one.dir,
          encoding: "utf8",
          env: {
            ...rest,
            CLAUDE_PROJECT_DIR: one.dir,
            WORKFLOW_CLAUDE: once,
            WORKFLOW_DATA: one.data,
            WORKFLOW_LIVE_KEEP: "60000",
          },
        },
      );
      return JSON.parse(out);
    };
    expect(rows(false)).toEqual([1, 1]);
    // The first run saved the list, and `claude agents` answers no more.
    expect(rows(true)).toEqual([1, null]);
  });

  it("a failed read saves nothing", () => {
    const { data, plans } = listed();
    plans([], { WORKFLOW_CLAUDE: "/bin/false" });
    expect(existsSync(join(data, "agents.json"))).toBe(false);
    plans();
    expect(JSON.parse(readFileSync(join(data, "agents.json"), "utf8")).rows).toEqual([]);
  });
});
