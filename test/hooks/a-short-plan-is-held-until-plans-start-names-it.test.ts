import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { here, made, stateFile, fakeClaude, withOrigin } from "./helpers";

// A short plan the assistant writes is given to no executor until plans start
// names it, so its cold reading can go into it first.
describe("a short plan is held until plans start names it", () => {
  const assistant = "a1000000-0000-0000-0000-000000000000";
  const exec = "e1000000-0000-0000-0000-000000000000";
  const short = (title: string, rest = "") =>
    `# ${title}\n\nShort plan, 19 December 2026, by the assistant with Javi; the executor builds it.\n\n## Steps\n\n1. Do it.\n${rest}`;
  /** A project with no plan, a `claude` that starts sessions, and the hold table's reader. */
  const project = (name: string) => {
    const dir = mkdtempSync(join(tmpdir(), `queue-held-${name.toLowerCase()}-`));
    made.push(dir);
    execFileSync("git", ["init", "-q"], { cwd: dir });
    withOrigin(dir);
    mkdirSync(join(dir, ".claude"));
    mkdirSync(join(dir, "plans"));
    writeFileSync(join(dir, ".claude", "workflow.md"), `---\nname: ${name}\nbranch: test\n---\n`);
    const rows = join(dir, "rows.json");
    const script = fakeClaude(dir, { prefix: "held" });
    const starts = join(dir, ".claude", "starts.log");
    const { WORKFLOW_LIVE: _, ...rest } = process.env;
    const env = {
      ...rest,
      CLAUDE_PROJECT_DIR: dir,
      WORKFLOW_ROOT: dir,
      WORKFLOW_CLAUDE: script,
      WORKFLOW_STARTS_LOG: starts,
      WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
    };
    const queue = (args: string[], input: object = {}) =>
      execFileSync("node", [join(here, "plan-queue.mjs"), ...args], {
        input: JSON.stringify(input),
        encoding: "utf8",
        env,
      });
    const table = join(dir, ".claude", "executor.held.json");
    return {
      dir,
      rows,
      table,
      queue,
      held: () => (existsSync(table) ? JSON.parse(readFileSync(table, "utf8")) : null),
      plan: (file: string, text: string) => writeFileSync(join(dir, "plans", file), text),
      started: () =>
        (existsSync(starts) ? readFileSync(starts, "utf8") : "")
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line)),
      /** A chat's Write or Edit of `plans/<file>`, through the tool hook. */
      tool: (
        file: string,
        toolInput: object,
        { tool = "Write", session = assistant, agent = "workflow:assistant" } = {},
      ) =>
        queue(["tool"], {
          session_id: session,
          agent_type: agent,
          tool_name: tool,
          tool_input: { file_path: join(dir, "plans", file), ...toolInput },
        }),
      /** A chat's shell command, through the tool hook; the command itself is not run. */
      bash: (
        command: string,
        {
          session = assistant,
          agent = "workflow:assistant",
          mode = "tool",
          run_in_background = false,
        } = {},
      ) =>
        queue([mode], {
          session_id: session,
          agent_type: agent,
          tool_name: "Bash",
          tool_input: { command, run_in_background },
        }),
    };
  };
  const planOnly = (title: string) =>
    `# ${title}\n\nPlan only, 19 December 2026, for Javi; the executor builds it.\n`;
  const heredoc = (file: string, text: string) => `cat > plans/${file} <<'E'\n${text}E`;
  const ownerStop = { session_id: assistant, agent_type: "assistant" };
  const hhmm = (at: number) => new Date(at).toTimeString().slice(0, 5);

  it("the assistant's write of a short plan holds it, and plans lists it not handed on", () => {
    const net = project("Writes");
    const before = Date.now();
    expect(net.tool("x.md", { content: short("X") })).toBe("");
    // Made before the file exists, since the hook runs before the write.
    expect(existsSync(join(net.dir, "plans", "x.md"))).toBe(false);
    const held = net.held();
    expect(Object.keys(held)).toEqual(["plans/x.md"]);
    expect(held["plans/x.md"].holder).toBe(assistant);
    expect(held["plans/x.md"].at).toBeGreaterThanOrEqual(before);
    net.plan("x.md", short("X"));
    expect(net.queue(["list"])).toMatch(
      new RegExp(
        `Ready, oldest first\\n {2}plans/x\\.md +Short plan, 19 December, not handed on since ${hhmm(held["plans/x.md"].at)}\\n`,
      ),
    );
  });

  it("the assistant's stop starts no executor on a held plan", { timeout: 30_000 }, () => {
    const net = project("Stops");
    net.tool("x.md", { content: short("X") });
    net.plan("x.md", short("X"));
    expect(net.queue(["stop"], ownerStop)).toBe("");
    expect(net.started()).toEqual([]);
    // The same plan with no hold is started at the same stop.
    rmSync(net.table);
    expect(net.queue(["stop"], ownerStop)).toContain(
      "Stops Executor 1 (lab) was started on: plans/x.md, in executor-1.",
    );
    expect(net.started()).toEqual([expect.objectContaining({ paths: ["plans/x.md"] })]);
  });

  it("an executor is not named a held plan, and may not write its Building line", () => {
    const net = project("Names");
    net.tool("x.md", { content: short("X") });
    net.plan("x.md", short("X"));
    net.plan("y.md", short("Y"));
    writeFileSync(stateFile(exec), JSON.stringify({ agent: "executor" }));
    try {
      const said = net.queue(["stop"], { session_id: exec, agent_type: "executor" });
      expect(said).toContain("plans/y.md");
      expect(said).not.toContain("plans/x.md");
      const line = `## Building, 19 December 2026, session ${exec}`;
      const refused = net.tool(
        "x.md",
        { old_string: "# X\n", new_string: `# X\n\n${line}\n` },
        { tool: "Edit", session: exec, agent: "workflow:executor" },
      );
      expect(JSON.parse(refused).hookSpecificOutput.permissionDecisionReason).toBe(
        "plans/x.md is not handed on yet: build the other plans first, and come back to it once the queue names it.",
      );
    } finally {
      rmSync(stateFile(exec), { force: true });
    }
  });

  it(
    "plans start names the plan and lifts the hold; with no path it leaves it",
    { timeout: 30_000 },
    () => {
      const net = project("Lifts");
      net.tool("x.md", { content: short("X") });
      net.plan("x.md", short("X"));
      expect(net.queue(["start"])).toMatch(/Nothing is waiting in the queue\.\n$/);
      expect(Object.keys(net.held())).toEqual(["plans/x.md"]);
      expect(net.queue(["start", "plans/x.md"])).toContain(
        "Lifts Executor 1 (lab) was started on: plans/x.md, in executor-1.",
      );
      expect(net.held()).toBeNull();
      expect(net.started()).toEqual([expect.objectContaining({ paths: ["plans/x.md"] })]);
    },
  );

  it("a dry start names the hold and leaves it", () => {
    const net = project("Dry");
    net.tool("x.md", { content: short("X") });
    net.plan("x.md", short("X"));
    const at = net.held()["plans/x.md"].at;
    expect(net.queue(["start", "--dry", "plans/x.md"])).toContain(
      `plans/x.md is not handed on, since ${hhmm(at)}: it is built once plans start plans/x.md is run.`,
    );
    expect(Object.keys(net.held())).toEqual(["plans/x.md"]);
  });

  it("a planner's plan, and a short plan no hook saw written, are ready at once", () => {
    const net = project("Planner");
    const planner = "p1000000-0000-0000-0000-000000000000";
    writeFileSync(stateFile(planner), JSON.stringify({ agent: "planner", plans: [] }));
    try {
      net.tool("p.md", { content: planOnly("P") }, { session: planner, agent: "workflow:planner" });
      expect(net.held()).toBeNull();
    } finally {
      rmSync(stateFile(planner), { force: true });
    }
    net.plan("z.md", short("Z"));
    expect(net.queue(["list"])).toMatch(
      /Ready, oldest first\n {2}plans\/z\.md +Short plan, 19 December\n/,
    );
    expect(net.queue(["start", "--dry", "plans/z.md"])).toContain("Build plans/z.md.");
  });

  it("the assistant's edit of a short plan already handed on holds nothing", () => {
    const net = project("Edits");
    net.plan("x.md", short("X"));
    expect(
      net.tool("x.md", { old_string: "1. Do it.", new_string: "1. Do it well." }, { tool: "Edit" }),
    ).toBe("");
    expect(net.held()).toBeNull();
  });

  it.each([
    ["a heredoc", heredoc("x.md", short("X"))],
    [
      "a script inside the command",
      `python3 - <<'E'\nwith open('plans/x.md', 'w') as f:\n    f.write(${JSON.stringify(short("X"))})\nE`,
    ],
  ])(
    "a short plan the assistant's shell command writes by %s is held",
    { timeout: 30_000 },
    (_, command) => {
      const net = project("Shell");
      expect(net.bash(command)).toBe("");
      expect(net.held()["plans/x.md"].holder).toBe(assistant);
      execFileSync("sh", ["-c", command], { cwd: net.dir });
      net.bash(command, { mode: "wrote" });
      expect(net.queue(["list"])).toMatch(
        /Ready, oldest first\n {2}plans\/x\.md +Short plan, 19 December, not handed on since /,
      );
      expect(net.queue(["stop"], ownerStop)).toBe("");
      expect(net.started()).toEqual([]);
    },
  );

  it("a shell command's short plan over a brief or a built plan is held", () => {
    const net = project("Over");
    net.plan("brief.md", "# B\n\nBrief for the planner, 19 December 2026, by the assistant.\n");
    net.plan("built.md", short("X", "\n## Built, 19 December 2026\n\nCommit 1234abcd.\n"));
    // Both in one command: the second hold leaves the first, on a brief still there (Codex C1).
    net.bash(["brief.md", "built.md"].map((file) => heredoc(file, short("New"))).join("\n"));
    net.plan("brief.md", short("New"));
    net.plan("built.md", short("New"));
    expect(Object.keys(net.held()).sort()).toEqual(["plans/brief.md", "plans/built.md"]);
    expect(net.queue(["list"]).match(/not handed on since/g)).toHaveLength(2);
  });

  it("a shell command that reads, or changes a short plan already there, holds nothing", () => {
    const net = project("Reads");
    net.bash("cat plans/x.md");
    net.bash("cat plans/x.md 2>/dev/null");
    expect(net.held()).toBeNull();
    net.plan("x.md", short("X"));
    net.bash("cat plans/x.md");
    net.bash("sed -i 's/Do it/Do it well/' plans/x.md");
    expect(net.held()).toBeNull();
    // Held already: the hold stays as it was made.
    const hold = { "plans/x.md": { holder: assistant, at: 1 } };
    writeFileSync(net.table, JSON.stringify(hold));
    net.bash("sed -i 's/Do it/Do it well/' plans/x.md");
    expect(net.held()).toEqual(hold);
  });

  it("a hold made for a shell command that wrote no short plan has no effect", () => {
    const net = project("Names");
    net.bash("grep -c x notes.txt > count.txt; echo plans/p.md");
    expect(Object.keys(net.held())).toEqual(["plans/p.md"]);
    net.plan("p.md", planOnly("P"));
    expect(net.queue(["list"])).not.toContain("not handed on");
    expect(net.queue(["start", "--dry", "plans/p.md"])).toContain("Build plans/p.md.");
  });

  // Codex C5 and /code-review: a hold left on a brief would hold a later short plan there.
  it("a shell command's hold that got no short plan goes once the command has run", () => {
    const net = project("Drops");
    net.plan("b.md", "# B\n\nBrief for the planner, 19 December 2026, by the assistant.\n");
    const command = "grep -c x plans/b.md > count.txt";
    net.bash(command);
    expect(Object.keys(net.held())).toEqual(["plans/b.md"]);
    // In the background the command may still write it.
    net.bash(command, { mode: "wrote", run_in_background: true });
    expect(Object.keys(net.held())).toEqual(["plans/b.md"]);
    net.bash(command, { mode: "wrote" });
    expect(net.held()).toBeNull();
    net.plan("b.md", short("B"));
    expect(net.queue(["list"])).not.toContain("not handed on");
  });

  it.each(["planner", "executor"])("a %s's shell command holds nothing", (agent) => {
    const net = project("Others");
    const session = `${agent === "planner" ? "p" : "e"}2000000-0000-0000-0000-000000000000`;
    writeFileSync(stateFile(session), JSON.stringify({ agent, plans: [] }));
    try {
      net.bash(heredoc("x.md", short("X")), { session, agent: `workflow:${agent}` });
      expect(net.held()).toBeNull();
    } finally {
      rmSync(stateFile(session), { force: true });
    }
  });

  it("the queue check tells a hold left standing past thirty minutes", () => {
    const net = project("Checks");
    const socks = join(net.dir, "socks");
    mkdirSync(socks);
    writeFileSync(join(socks, "2600.sock"), "");
    writeFileSync(
      join(net.dir, ".claude", "assistant.json"),
      JSON.stringify({ sessionId: assistant, at: Date.now() }),
    );
    writeFileSync(
      join(net.dir, "claude"),
      `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "-p") {
  fs.appendFileSync(process.env.STUB_SENT, JSON.stringify({ args }) + "\\n");
  console.log(JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: '{"success":true}' }] }] } }));
}
`,
    );
    chmodSync(join(net.dir, "claude"), 0o755);
    const env = {
      ...process.env,
      CLAUDE_PROJECT_DIR: net.dir,
      WORKFLOW_ROOT: net.dir,
      CLAUDE_PLUGIN_OPTION_OWNER: "Javi",
      WORKFLOW_LIVE: JSON.stringify([
        {
          sessionId: assistant,
          name: "Checks Assistant",
          kind: "background",
          pid: 2600,
          state: "done",
          status: "idle",
          cwd: net.dir,
        },
      ]),
      WORKFLOW_SOCKS: socks,
      WORKFLOW_CLAUDE: join(net.dir, "claude"),
      WORKFLOW_CHECK_LOG: join(net.dir, "check.log"),
      WORKFLOW_STOP_LOG: join(net.dir, "stops.log"),
      WORKFLOW_GH: "/bin/false",
      STUB_SENT: join(net.dir, "sent.log"),
    };
    const lines = (file: string) =>
      existsSync(join(net.dir, file))
        ? readFileSync(join(net.dir, file), "utf8").split("\n").filter(Boolean)
        : [];
    const check = () => {
      const at = Date.now() - 1;
      writeFileSync(
        join(net.dir, ".claude", "assistant.check.json"),
        JSON.stringify({ pid: null, at }),
      );
      return execFileSync("node", [join(here, "plan-queue.mjs"), "check", "--timer", String(at)], {
        encoding: "utf8",
        env,
      });
    };
    net.plan("x.md", short("X"));
    // Under thirty minutes: work under way, the next check armed, nothing sent.
    writeFileSync(
      net.table,
      JSON.stringify({ "plans/x.md": { holder: assistant, at: Date.now() - 29 * 60_000 } }),
    );
    expect(check()).toBe("");
    expect(lines("check.log")).toHaveLength(1);
    expect(lines("sent.log")).toEqual([]);
    // Over thirty: a fault, told again at each check while it stands.
    const at = Date.now() - 31 * 60_000;
    writeFileSync(net.table, JSON.stringify({ "plans/x.md": { holder: assistant, at } }));
    check();
    expect(lines("sent.log").map((line) => JSON.parse(line).args.at(-1))).toEqual([
      `Recipient: uds:${join(socks, "2600.sock")}\nText:\nQueue check, for the assistant: plans/x.md was written at ${hhmm(at)} and is not handed on: have it read cold if it has no "Read cold" section, then run plans start plans/x.md. For each fault, follow "Hiccups" in your agent file, then tell Javi only of a fault you could not clear.`,
    ]);
    expect(lines("check.log")).toHaveLength(2);
  });

  // Codex C1, C4 and /code-review: holds made before their files exist, a plan written over a
  // built one, and a planner's plan at a path a refused write held.
  it("holds two writes at once, a plan written over a built one, and never a planner's plan", () => {
    const net = project("Pending");
    net.tool("a.md", { content: short("A") });
    net.tool("b.md", { content: short("B") });
    expect(Object.keys(net.held()).sort()).toEqual(["plans/a.md", "plans/b.md"]);
    // A built plan, its stale hold days old: the plan written over it is held from now.
    net.plan("x.md", short("X", "\n## Built, 19 December 2026\n\nCommit 1234abcd.\n"));
    writeFileSync(
      net.table,
      JSON.stringify({ ...net.held(), "plans/x.md": { holder: assistant, at: 1 } }),
    );
    const before = Date.now();
    net.tool("x.md", { content: short("X") });
    expect(net.held()["plans/x.md"].at).toBeGreaterThanOrEqual(before);
    // A planner's plan where the assistant's write was refused a moment ago is ready.
    writeFileSync(
      net.table,
      JSON.stringify({ "plans/p.md": { holder: assistant, at: Date.now() } }),
    );
    net.plan("p.md", planOnly("P"));
    expect(net.queue(["list"])).not.toContain("not handed on");
    expect(net.queue(["start", "--dry", "plans/p.md"])).toContain("Build plans/p.md.");
  });

  // Codex C3: /workflow:change writes a short plan into the plugin's own checkout.
  it("holds a short plan the assistant writes into another checkout's plans", () => {
    const here = project("Here");
    const there = project("There");
    here.queue(["tool"], {
      session_id: assistant,
      agent_type: "workflow:assistant",
      tool_name: "Write",
      tool_input: { file_path: join(there.dir, "plans", "c.md"), content: short("C") },
    });
    expect(here.held()).toBeNull();
    expect(Object.keys(there.held())).toEqual(["plans/c.md"]);
  });

  // Codex C5: a topic's pull request waits for a short plan of the topic not handed on yet.
  it("keeps a topic's pull request waiting for a held plan of the topic", () => {
    const net = project("Topic");
    writeFileSync(
      join(net.dir, ".claude", "workflow.md"),
      "---\nname: Topic\nbranch: test\nland: pull-request\n---\n",
    );
    const lands = "\nLands: topic t.\n";
    net.plan("e.md", short("E").replace("\n\n## Steps", `\n${lands}\n## Steps`));
    const x = short("X").replace("\n\n## Steps", `\n${lands}\n## Steps`);
    net.tool("x.md", { content: x });
    net.plan("x.md", x);
    expect(net.queue(["topic", "plans/e.md"])).toBe(
      "plans/x.md is still queued for topic t: its pull request waits for it.\n",
    );
  });

  it("a hold whose plan is built, dropped, building or gone holds nothing, and goes at the next write", () => {
    const net = project("Stale");
    const live = "b1000000-0000-0000-0000-000000000000";
    writeFileSync(
      net.rows,
      JSON.stringify([
        {
          sessionId: live,
          name: "Stale Executor 1 (lab)",
          kind: "background",
          status: "busy",
          cwd: net.dir,
        },
      ]),
    );
    net.plan("built.md", short("B", "\n## Built, 19 December 2026\n\nCommit 1234abcd.\n"));
    net.plan("dropped.md", short("D", "\n## Dropped, 19 December 2026\n\nNot wanted.\n"));
    net.plan(
      "building.md",
      short("G").replace("# G\n", `# G\n\n## Building, 19 December 2026, session ${live}\n`),
    );
    const at = Date.now() - 5 * 60_000;
    const entry = { holder: assistant, at };
    writeFileSync(
      net.table,
      JSON.stringify({
        "plans/built.md": entry,
        "plans/dropped.md": entry,
        "plans/building.md": entry,
        "plans/gone.md": entry,
      }),
    );
    expect(net.queue(["list", "--all"])).not.toContain("not handed on");
    net.tool("fresh.md", { content: short("F") });
    expect(Object.keys(net.held())).toEqual(["plans/fresh.md"]);
  });
});
