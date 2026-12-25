// A chat nobody watches never waits on a permission prompt
// (decisions.md#prompt-never-waits): the look, the end, and the held file.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  promptEdit,
  promptIn,
  serversNamed,
  stateOf,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import { queueStub, stateFile } from "./helpers";

const MINUTE = 60_000;
const COMMAND = 'f="a b"; for x in ${(f)f}; do\n  echo $x\ndone';
const clock = (at: number) => new Date(at).toTimeString().slice(0, 5);

describe("a chat on a permission prompt is ended", { timeout: 90_000 }, () => {
  const stub = queueStub("prompt-stub-");
  const { queue, sent, launchesOf, stopsOf } = stub;

  const entry = (type: string, part: object, ago = MINUTE) => ({
    type,
    timestamp: new Date(Date.now() - ago).toISOString(),
    message: { role: type, content: [part] },
  });
  const call = (name: string, input: object, id = "t1", ago = MINUTE) =>
    entry("assistant", { type: "tool_use", id, name, input }, ago);
  const done = (id: string, ago = MINUTE) =>
    entry("user", { type: "tool_result", tool_use_id: id, content: "ok" }, ago);

  /** A project whose one chat, of `kind`, stands on a permission prompt over `file`. */
  const standing = (
    kind: "executor" | "planner",
    {
      minutes = 6,
      sections = "",
      row: more = {},
      logged = true,
      entries = [call("Bash", { command: COMMAND })],
      subagent = [] as object[],
      assistant = false,
    } = {} as {
      minutes?: number;
      sections?: string;
      row?: object;
      logged?: boolean;
      entries?: object[];
      subagent?: object[];
      assistant?: boolean;
    },
  ) => {
    const dir = stub.project("", []);
    const id = `9e0f1a2b-${basename(dir)}`;
    const cwd = kind === "executor" ? join(dir, ".claude", "worktrees", "executor-1") : dir;
    const name = kind === "executor" ? "Runs Executor 1 (lab)" : "Runs Planner 1 (lab)";
    const row = {
      sessionId: id,
      name,
      kind: "background",
      status: "waiting",
      waitingFor: "permission prompt",
      pid: 222,
      cwd,
      ...more,
    };
    writeFileSync(
      join(dir, "rows.json"),
      JSON.stringify(assistant ? [row, stub.chat(dir)] : [row]),
    );
    const path = "plans/x.md";
    writeFileSync(
      join(dir, path),
      kind === "executor"
        ? `# X\n\nPlan only, 25 December 2026, for Javi.\n\n## Building, 25 December 2026, session ${id}\n\n${sections}## The change\n\nChange src/a.js.\n`
        : `# X\n\n## Planning, 25 December 2026, session ${id}\n\n${sections}Brief for the planner, 25 December 2026.\n\n## What\n\nA change.\n`,
    );
    if (logged)
      writeFileSync(
        join(dir, "starts.log"),
        `${JSON.stringify({ at: Date.now() - 60 * MINUTE, name, paths: [path] })}\n`,
      );
    const since = Date.now() - minutes * MINUTE;
    writeFileSync(
      stateFile(id),
      JSON.stringify({ agent: kind, ...(minutes ? { prompt: { since } } : {}) }),
    );
    const folder = join(process.env.WORKFLOW_PROJECTS as string, cwd.replace(/[^a-zA-Z0-9]/g, "-"));
    const write = (file: string, all: object[]) =>
      writeFileSync(file, all.map((one) => JSON.stringify(one)).join("\n"));
    mkdirSync(folder, { recursive: true });
    write(join(folder, `${id}.jsonl`), entries);
    if (subagent.length) {
      const agents = join(folder, id, "subagents");
      mkdirSync(agents, { recursive: true });
      write(join(agents, "agent-a1.jsonl"), subagent);
      writeFileSync(
        join(agents, "agent-a1.meta.json"),
        JSON.stringify({ agentType: "workflow:reviewer" }),
      );
    }
    return {
      dir,
      id,
      row,
      path,
      since,
      text: () => readFileSync(join(dir, path), "utf8"),
      state: () => JSON.parse(readFileSync(stateFile(id), "utf8")),
      look: (extra: Record<string, string> = {}) => queue(dir, ["prompts"], Date.now(), extra),
    };
  };
  const ENDED = "## Ended on a permission prompt, 25 December 2026, session before\n\nWhy.\n\n";
  const HELD = "## Held on a permission prompt, 25 December 2026, session before\n\nWhy.\n\n";
  /** `text` with its session's taking line out, as a file nobody works on. */
  const nobody = (one: { dir: string; path: string; text: () => string }) =>
    writeFileSync(
      join(one.dir, one.path),
      one.text().replace(/^## (?:Building|Planning), [^\n]*\n\n/m, ""),
    );

  it("ends an executor's chat after five minutes, and starts one on its plan", () => {
    const one = standing("executor");
    const said = one.look();
    expect(said).toContain(
      `Ended Runs Executor 1 (lab) [9e0f1a2b]: on a permission prompt since ${clock(one.since)}. plans/x.md is handed over.`,
    );
    expect(stopsOf(one.dir)).toContain(one.id);
    const text = one.text();
    expect(text).not.toContain("## Building, ");
    expect(text).toMatch(
      /## Ended on a permission prompt, [^\n]+, session 9e0f1a2b-[^\n]+\n\nClaude Code asked a person to allow a command and nobody was there: the chat stood on it from \d\d:\d\d to \d\d:\d\d, and the queue ended it\. The command, from the chat itself:\n\n {4}f="a b"; for x in \$\{\(f\)f\}; do\n {6}echo \$x\n {4}done\n\nGet the same result another way: plain sh, one simple command a call, no zsh parameter flags such as \$\{\(f\)x\}\.\n\n## Handing over, [^\n]+, ended on a permission prompt\n/,
    );
    expect(stateOf(text)).toMatchObject({ state: "handed", tree: "executor-1", prompted: null });
    expect(launchesOf(one.dir)).toHaveLength(1);
    expect(launchesOf(one.dir)[0].at(-1)).toContain("plans/x.md");
  });

  it("ends a planner's chat, and starts one on its brief", () => {
    const one = standing("planner");
    expect(one.look()).toContain("plans/x.md is handed over.");
    const text = one.text();
    expect(text).not.toContain("## Planning, ");
    expect(text).not.toContain("## Handing over");
    expect(text).toContain("## Ended on a permission prompt, ");
    expect(stateOf(text)).toMatchObject({ state: "brief", prompted: null });
    const [launch] = launchesOf(one.dir);
    expect(launch).toContain("workflow:planner");
    expect(launch.at(-1)).toContain("plans/x.md");
  });

  it("only marks a chat seen for the first time, or under five minutes", () => {
    const fresh = standing("executor", { minutes: 0 });
    const before = Date.now();
    expect(fresh.look()).toContain(
      "Not ended: Runs Executor 1 (lab) [9e0f1a2b], on a permission prompt since ",
    );
    expect(fresh.state().prompt.since).toBeGreaterThanOrEqual(before);
    const young = standing("executor", { minutes: 3 });
    expect(young.look()).toContain(`since ${clock(young.since)}, under five minutes.`);
    expect(young.state().prompt.since).toBe(young.since);
    for (const one of [fresh, young]) {
      expect(stopsOf(one.dir)).not.toContain(one.id);
      expect(one.text()).toContain("## Building, ");
    }
    // Off its prompt, the chat loses the mark.
    const { waitingFor: _, ...row } = young.row;
    writeFileSync(join(young.dir, "rows.json"), JSON.stringify([{ ...row, status: "busy" }]));
    expect(young.look()).toBe("No chat of this queue stands on a permission prompt.\n");
    expect(young.state().prompt).toBeUndefined();
  });

  it("holds a file the second time, and tells the open assistant chat", () => {
    for (const [kind, start] of [
      ["executor", "plans start plans/x.md"],
      ["planner", "plans start --agent planner plans/x.md"],
    ] as const) {
      const one = standing(kind, { sections: ENDED, assistant: true });
      expect(one.look(), kind).toContain("plans/x.md is held, and the assistant is told.");
      expect(stopsOf(one.dir), kind).toContain(one.id);
      const text = one.text();
      expect(text, kind).toContain("## Held on a permission prompt, ");
      expect(text, kind).toContain(`takes the section out and runs ${start}.\n`);
      expect(text.includes("## Handing over"), kind).toBe(kind === "executor");
      expect(stateOf(text)?.prompted, kind).toBeTruthy();
      expect(launchesOf(one.dir), kind).toHaveLength(0);
      const [message, ...rest] = sent(one.dir);
      expect(rest, kind).toHaveLength(0);
      expect(message, kind).toContain(
        `\nPrompt: plans/x.md.\n${one.row.name} [9e0f1a2b] stood on a permission prompt a second time while it worked on this file, and the queue ended it.`,
      );
      expect(message, kind).toContain('    f="a b"; for x in ${(f)f}; do\n');
      expect(message, kind).toContain(`run ${start}; tell Javi only if the file is held again.`);
    }
  });

  it("opens an assistant chat on the message with none open, and tries one not sent again", () => {
    const opened = standing("executor", { sections: ENDED });
    opened.look();
    const [launch] = launchesOf(opened.dir);
    expect(launch).toContain("workflow:assistant");
    expect(launch.at(-1)).toMatch(/^Prompt: plans\/x\.md\.\n/);
    const failed = standing("executor", { sections: ENDED, assistant: true });
    failed.look({ STUB_FAIL: "1" });
    const record = join(failed.dir, ".claude", "prompts.look.json");
    expect(JSON.parse(readFileSync(record, "utf8")).untold).toHaveLength(1);
    // Past five tries it waits half an hour, and is never dropped.
    const { untold } = JSON.parse(readFileSync(record, "utf8"));
    const spent = (at: number) =>
      writeFileSync(record, JSON.stringify({ untold: [{ ...untold[0], tries: 5, at }] }));
    spent(Date.now() - 20 * MINUTE);
    failed.look();
    expect(sent(failed.dir)).toHaveLength(1);
    spent(Date.now() - 31 * MINUTE);
    failed.look();
    expect(JSON.parse(readFileSync(record, "utf8")).untold).toBeUndefined();
    expect(sent(failed.dir)).toHaveLength(2);
  });

  it("names a held file to no chat, starts none on it, and says why when asked", () => {
    const plan = standing("executor", { sections: HELD });
    const brief = standing("planner", { sections: HELD });
    for (const one of [plan, brief]) {
      nobody(one);
      writeFileSync(join(one.dir, "rows.json"), "[]");
    }
    const words = `plans/x.md is held on a permission prompt since 25 December 2026: write into it how the next chat avoids the command, take its "Held on a permission prompt" section out, then run this again.\n`;
    const past = String(Date.now() - 1);
    const planner = ["--agent", "planner"];
    // By path, by the default pick, by a timer.
    expect(queue(plan.dir, ["start", plan.path], Date.now())).toContain(words);
    expect(queue(brief.dir, ["start", ...planner, brief.path], Date.now())).toContain(words);
    expect(queue(plan.dir, ["start"], Date.now())).toContain("Nothing is waiting in the queue.\n");
    expect(queue(brief.dir, ["start", ...planner], Date.now())).toContain(
      "Nothing is waiting in the queue.\n",
    );
    queue(plan.dir, ["start", "--timer", past, plan.path], Date.now());
    queue(brief.dir, ["start", "--timer", past, ...planner, brief.path], Date.now());
    // By a lease's timer.
    writeFileSync(
      join(brief.dir, ".claude", "handed.deferred"),
      JSON.stringify({
        until: Date.now() - 1,
        leases: { [brief.path]: { until: Date.now() - 1 } },
      }),
    );
    queue(
      brief.dir,
      ["start", "--timer", past, ...planner, "--deferral", "handed", brief.path],
      Date.now(),
    );
    // Copied for two planners.
    expect(queue(brief.dir, ["start", "--twice", ...planner, brief.path], Date.now())).toBe("");
    expect(existsSync(join(brief.dir, "plans", "x-a.md"))).toBe(false);
    // By the end timer's net.
    queue(plan.dir, ["end", "--timer", past], Date.now());
    for (const one of [plan, brief]) {
      expect(launchesOf(one.dir)).toHaveLength(0);
      expect(queue(one.dir, ["list"], Date.now())).toMatch(
        / {2}plans\/x\.md [^\n]*held on a permission prompt, the assistant takes it/,
      );
    }
    // With the section out, each is taken.
    for (const [one, args] of [
      [plan, []],
      [brief, planner],
    ] as const) {
      writeFileSync(join(one.dir, one.path), one.text().replace(HELD, ""));
      expect(queue(one.dir, ["start", ...args], Date.now())).toContain(
        "was started on: plans/x.md",
      );
    }
  });

  it("is passed over by the Stop hook of an executor and of a planner", () => {
    for (const kind of ["executor", "planner"] as const) {
      const one = standing(kind, {
        sections: HELD,
        row: { status: "idle", waitingFor: undefined },
      });
      nobody(one);
      writeFileSync(
        stateFile(one.id),
        JSON.stringify({ agent: kind, brief: "plans/old.md", plans: [], told: [] }),
      );
      const stop = () =>
        queue(one.dir, ["stop"], Date.now(), {
          CLAUDE_PROJECT_DIR: one.dir,
          INPUT: JSON.stringify({
            session_id: one.id,
            agent_type: `workflow:${kind}`,
            cwd: one.row.cwd,
          }),
        });
      expect(stop(), kind).not.toContain("plans/x.md");
      writeFileSync(join(one.dir, one.path), one.text().replace(HELD, ""));
      expect(stop() + JSON.stringify(launchesOf(one.dir)), kind).toContain("plans/x.md");
    }
  });

  it("refuses a Building or a Resumed line on a held plan, by an edit or a command", () => {
    const one = standing("executor", {
      sections: `${HELD}## Handing over, 25 December 2026\n\nStep in hand: 2.\n\n`,
    });
    nobody(one);
    const before = one.text();
    const hook = (mode: string, tool_name: string, tool_input: object) =>
      queue(one.dir, [mode], Date.now(), {
        INPUT: JSON.stringify({
          session_id: one.id,
          agent_type: "workflow:executor",
          cwd: one.row.cwd,
          tool_name,
          tool_input,
        }),
      });
    const building = `# X\n\n## Building, 25 December 2026, session ${one.id}\n`;
    for (const [old_string, new_string] of [
      ["# X\n", building],
      [
        "## Handing over, 25 December 2026\n",
        `## Resumed, 25 December 2026, session ${one.id}, at step 2\n`,
      ],
    ])
      expect(
        hook("tool", "Edit", { file_path: join(one.dir, one.path), old_string, new_string }),
        new_string,
      ).toContain("is held on a permission prompt since 25 December 2026");
    // A command's line is taken out after it.
    writeFileSync(join(one.dir, one.path), before.replace("# X\n", building));
    expect(hook("wrote", "Bash", { command: `sed -i 1a plans/x.md` })).toContain(
      "is held on a permission prompt since 25 December 2026",
    );
    expect(one.text()).not.toContain("## Building, ");
  });

  it("leaves alone a question, a chat of a person's, and one the starts' log does not hold", () => {
    for (const [why, options] of Object.entries({
      question: { row: { waitingFor: "input needed" } },
      person: { row: { kind: "interactive" } },
      unlogged: { logged: false },
    })) {
      const one = standing("executor", { minutes: 0, ...options });
      const before = [one.text(), one.state()];
      expect(one.look(), why).toBe("No chat of this queue stands on a permission prompt.\n");
      expect([one.text(), one.state()], why).toEqual(before);
      expect(stopsOf(one.dir), why).not.toContain(one.id);
    }
  });

  it("ends a chat whose command cannot be read, and says so", () => {
    const one = standing("executor", { entries: [] });
    one.look();
    expect(stopsOf(one.dir)).toContain(one.id);
    expect(one.text()).toContain(
      "and the queue ended it. The command could not be read from the chat's transcript.\n\nGet the same",
    );
  });

  it("names a subagent's call, not the chat's own Agent call", () => {
    const one = standing("executor", {
      entries: [
        call("Bash", { command: "npm test" }, "t0", 9 * MINUTE),
        done("t0", 8 * MINUTE),
        call("Agent", { prompt: "Review it." }, "t1", 0),
      ],
      subagent: [
        call("Bash", { command: "git diff" }, "s0", 3 * MINUTE),
        done("s0", 3 * MINUTE),
        call("Bash", { command: COMMAND }, "s1", 2 * MINUTE),
      ],
    });
    one.look();
    expect(one.text()).toContain(
      'The command, from its subagent workflow:reviewer:\n\n    f="a b"; for x in ${(f)f}; do\n',
    );
    expect(one.text()).not.toContain("Review it.");
    // A subagent whose own file names no type.
    const bare = standing("executor", {
      entries: [],
      subagent: [call("Bash", { command: COMMAND })],
    });
    writeFileSync(
      join(
        process.env.WORKFLOW_PROJECTS as string,
        bare.row.cwd.replace(/[^a-zA-Z0-9]/g, "-"),
        bare.id,
        "subagents",
        "agent-a1.meta.json",
      ),
      "{}",
    );
    expect(promptIn(bare.row).by).toBe("of unknown type");
  });

  it("writes a secret of the environment by its name, in the file and in the message", () => {
    const secret = 'tok"en-$&-12345678';
    const one = standing("executor", {
      sections: ENDED,
      assistant: true,
      entries: [call("Bash", { command: `curl -H ${secret} x.test; echo short1` })],
    });
    one.look({ REVIEW_TOKEN: secret, SMALL_KEY: "short1" });
    // One known by its form alone.
    const form = standing("executor", {
      entries: [
        call("Bash", {
          command:
            'curl -H "Authorization: Bearer abc.def-12345" -H "Authorization: Bearer $GH_PAT_NOW" https://me:hunter22@x.test ' +
            ["ghp", "abcdefghij0123456789"].join("_"),
        }),
      ],
    });
    expect(promptIn(form.row).command).toBe(
      'curl -H "Authorization: Bearer <secret>" -H "Authorization: Bearer $GH_PAT_NOW" https://me:<secret>@x.test <secret>',
    );
    for (const said of [one.text(), sent(one.dir)[0]]) {
      expect(said).toContain("    curl -H <REVIEW_TOKEN> x.test; echo short1\n");
      expect(said).not.toContain(secret);
    }
  });

  it("gives another tool's input as JSON after its name, cut at 700 characters", () => {
    const one = standing("executor", {
      entries: [call("WebFetch", { url: `https://x.test/${"a".repeat(900)}` })],
    });
    const { command, tool, by } = promptIn(one.row);
    expect([tool, by, command.length]).toEqual(["WebFetch", "", 700]);
    const { text } = promptEdit(one.text(), {
      sessionId: one.id,
      since: one.since,
      command,
      tool,
      by,
      path: one.path,
    });
    expect(text).toContain('    WebFetch {"url":"https://x.test/aaa');
  });

  it("a stop that fails writes nothing, and the next look tries again", () => {
    const one = standing("executor");
    const before = one.text();
    writeFileSync(
      join(one.dir, "claude"),
      `#!/bin/sh\n[ "$1" = stop ] && exit 1\n[ "$1" = agents ] && cat "$STUB_ROWS"\nexit 0\n`,
      { mode: 0o755 },
    );
    const said = one.look({ WORKFLOW_CLAUDE: join(one.dir, "claude"), WORKFLOW_STOP_LOG: "" });
    expect(said).toContain("claude stop failed.");
    expect(one.text()).toBe(before);
    expect(one.state().prompt.since).toBe(one.since);
    expect(one.look()).toContain("plans/x.md is handed over.");
    expect(stopsOf(one.dir)).toContain(one.id);
    expect(one.text().match(/^## Handing over/gm)).toHaveLength(1);
  });

  it("starts the five minutes again when another call's prompt stands", () => {
    const one = standing("executor");
    writeFileSync(
      stateFile(one.id),
      JSON.stringify({ agent: "executor", prompt: { since: one.since, call: "t0" } }),
    );
    expect(one.look()).toContain("under five minutes.");
    expect(one.state().prompt.call).toBe("t1");
    expect(one.state().prompt.since).toBeGreaterThan(one.since);
    expect(stopsOf(one.dir)).not.toContain(one.id);
  });

  it("names the first call with no result of the turn that stands", () => {
    const turn = (id: string, command: string) => {
      const one = call("Bash", { command }, id);
      return { ...one, message: { ...one.message, id: "m1" } };
    };
    const one = standing("executor", {
      entries: [turn("a", "git log"), turn("b", COMMAND), turn("c", "git status"), done("a")],
    });
    expect(promptIn(one.row)).toMatchObject({ id: "b", command: COMMAND });
  });

  it("plans end --now writes the command down too, and counts it", () => {
    const first = standing("executor", { minutes: 1 });
    const second = standing("executor", { minutes: 1, sections: ENDED, assistant: true });
    for (const one of [first, second])
      queue(one.dir, ["end", one.id.slice(0, 8), "--now"], Date.now());
    expect(first.text()).toContain("## Ended on a permission prompt, ");
    expect(launchesOf(first.dir)).toHaveLength(1);
    expect(second.text()).toContain("## Held on a permission prompt, ");
    expect(launchesOf(second.dir)).toHaveLength(0);
    expect(sent(second.dir)[0]).toContain("\nPrompt: plans/x.md.\n");
  });

  it("a connector named only in the command is not lifted", () => {
    const one = standing("executor", {
      sections: ENDED.replace("Why.", "    mcp__claude_ai_Example__search {}"),
    });
    const servers = ["claude.ai Example"];
    expect(serversNamed(one.text(), servers)).toEqual([]);
    expect(serversNamed(`${one.text()}\nCall mcp__claude_ai_Example__search.`, servers)).toEqual(
      servers,
    );
  });

  it("does nothing while another look is under way", () => {
    const one = standing("executor");
    writeFileSync(join(one.dir, ".claude", "prompts.look.json.looking"), String(process.pid));
    expect(one.look()).toBe(
      "Another run is looking for chats on a permission prompt at this moment, so this one did nothing.\n",
    );
    expect(stopsOf(one.dir)).not.toContain(one.id);
  });

  it("keeps its timer while an executor's or a planner's chat has a process", () => {
    const one = standing("executor", { minutes: 3 });
    const record = join(one.dir, ".claude", "prompts.look.json");
    const log = join(one.dir, "prompts.log");
    const env = { WORKFLOW_PROMPTS_LOG: log };
    const fire = (at: number, due = at) => {
      writeFileSync(record, JSON.stringify({ pid: null, at: due }));
      queue(one.dir, ["prompts", "--timer", String(at)], Date.now(), env);
    };
    const armed = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);
    // Another timer's record: nothing is done.
    fire(Date.now() - 5, Date.now() + MINUTE);
    expect(armed()).toHaveLength(0);
    fire(Date.now() - 1);
    expect(armed()).toHaveLength(1);
    expect(Number(/^prompts at (\d+)$/.exec(armed()[0])![1]) - Date.now()).toBeGreaterThan(MINUTE);
    // With no such chat running it ends.
    writeFileSync(join(one.dir, "rows.json"), JSON.stringify([stub.chat(one.dir)]));
    fire(Date.now() - 1);
    expect(armed()).toHaveLength(1);
    // A launch arms it.
    writeFileSync(join(one.dir, "rows.json"), "[]");
    nobody(one);
    queue(one.dir, ["start"], Date.now(), env);
    expect(armed()).toHaveLength(2);
  });

  it("the queue check names a chat on a permission prompt, never one on a question", () => {
    for (const [kind, waitingFor] of [
      ["executor", "permission prompt"],
      ["planner", "permission prompt"],
      ["executor", "input needed"],
    ] as const) {
      const one = standing(kind, { minutes: 1, row: { waitingFor }, assistant: true });
      const at = Date.now() - 1;
      writeFileSync(
        join(one.dir, ".claude", "assistant.check.json"),
        JSON.stringify({ pid: null, at }),
      );
      queue(one.dir, ["check", "--timer", String(at)], Date.now(), {
        WORKFLOW_CHECK_LOG: join(one.dir, "check.log"),
      });
      const fault = `${one.row.name} [9e0f1a2b] has stood on a permission prompt since ${clock(one.since)}: end it with plans end 9e0f1a2b --now`;
      if (waitingFor === "input needed") expect(sent(one.dir)).toHaveLength(0);
      else expect(sent(one.dir)[0], kind).toContain(fault);
    }
  });
});
