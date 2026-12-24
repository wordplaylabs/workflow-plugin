import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  transcriptsDir,
  tiredFor,
  withShare,
  plannerMayRun,
  inHand,
  sharedWith,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import { noteSeen, seenFile } from "../../plugins/workflow/scripts/seen.mjs";
import { here, made, stateFile, fixture, fakeClaude, run } from "./helpers";

/** plans/planner-finishes-its-hand-off.md: a planner's work in hand, its hand-off and its drafts. */
describe("a planner finishes its hand-off", () => {
  const id = "a1b2c3d4-aaaa-4000-8000-000000000000";
  const brief = (more = "") =>
    `# A topic\n\nBrief for the planner, 23 December 2026, by the assistant with Javi.\n\n## What was asked\n\nSomething.\n${more}`;
  const plan = "# A plan\n\nPlan only, 23 December 2026, for Javi; the executor builds it.\n";
  /** A project with one brief waiting, and a planner in it at `context` tokens; starts are recorded, none is made. */
  const project = (name: string, context = 400_000) => {
    const dir = fixture(name);
    const rows = [
      {
        sessionId: id,
        name: `${name} Planner 4`,
        kind: "background",
        status: "busy",
        pid: 1,
        cwd: dir,
      },
    ];
    const calls = join(dir, "calls.log");
    const starts = join(dir, ".claude", "starts.log");
    // An executor holds the lock, so no stop starts one.
    writeFileSync(
      join(dir, ".claude", "executor.1.lock"),
      JSON.stringify({ sessionId: "held", pid: process.pid, released: false }),
    );
    const transcript = join(dir, "t.jsonl");
    writeFileSync(
      transcript,
      `${JSON.stringify({
        type: "assistant",
        timestamp: new Date().toISOString(),
        message: { usage: { input_tokens: 10, cache_read_input_tokens: context } },
      })}\n`,
    );
    const env: Record<string, string> = {
      WORKFLOW_ROOT: dir,
      CLAUDE_PROJECT_DIR: dir,
      WORKFLOW_CLAUDE: fakeClaude(dir, { prefix: "hand", calls }),
      WORKFLOW_LIVE: "",
      WORKFLOW_STARTS_LOG: starts,
      WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
    };
    writeFileSync(join(dir, "rows.json"), JSON.stringify(rows));
    made.push(stateFile(id), seenFile(id));
    for (const file of [stateFile(id), seenFile(id)]) rmSync(file, { force: true });
    const hook = (mode: string, more: object = {}) =>
      run(
        join(here, "plan-queue.mjs"),
        [mode],
        { session_id: id, agent_type: "planner", transcript_path: transcript, cwd: dir, ...more },
        env,
      );
    return {
      dir,
      env,
      rows,
      hook,
      put: (path: string, text: string) => {
        mkdirSync(dirname(join(dir, "plans", path)), { recursive: true });
        writeFileSync(join(dir, "plans", path), text);
      },
      drop: (path: string) => rmSync(join(dir, "plans", path), { recursive: true }),
      stop: () => hook("stop"),
      /** A tool call: its hook before, what it does, its hook after. */
      call: (tool_name: string, tool_input: object, act: () => void = () => {}) => {
        const said = hook("tool", { tool_name, tool_input });
        act();
        if (tool_name !== "SendMessage") hook("wrote", { tool_name, tool_input });
        return said;
      },
      state: () => JSON.parse(readFileSync(stateFile(id), "utf8")),
      give: (state: object) =>
        writeFileSync(stateFile(id), JSON.stringify({ agent: "planner", plans: [], ...state })),
      planners: () =>
        (existsSync(starts) ? readFileSync(starts, "utf8") : "").match(/Planner \d+/g) || [],
    };
  };
  const planned = (path: string, to = "Docs Assistant") => ({
    to,
    message: `Planned: ${path}.\nWhen you look, then it is there.`,
  });

  it("a planner that stops with work in hand is neither retired nor named a brief", () => {
    const one = project("Hand");
    one.put("waiting.md", brief());
    one.put("own.md", plan);
    one.give({ brief: "plans/own.md", plans: ["plans/own.md"], open: ["plans/own.md"] });
    const said = one.stop();
    expect(said).not.toContain("Retired:");
    expect(said).not.toContain("can take it");
    expect(one.state().retired).toBeFalsy();
    expect(one.planners()).toEqual([]);
  });

  it("a planner's work in hand opens by its Planning line, its draft and its plan, and survives a stop at each", () => {
    const one = project("Split");
    one.put("waiting.md", brief());
    one.put("asked.md", brief());
    one.give({ brief: "plans/asked.md" });
    const file = (path: string) => join(one.dir, "plans", path);
    // The Planning line.
    const taken = brief().replace("\n\n", `\n\n## Planning, 23 December 2026, session ${id}\n\n`);
    one.call("Edit", { file_path: file("asked.md") }, () => one.put("asked.md", taken));
    expect(one.state().open).toEqual(["plans/asked.md"]);
    // The brief moved into a draft's folder by a shell command, by its whole path.
    one.call(
      "Bash",
      { command: `mkdir -p plans/first && mv plans/asked.md ${file("first/draft.md")}` },
      () => {
        one.drop("asked.md");
        one.put("first/draft.md", plan);
      },
    );
    expect(one.stop()).not.toContain("Retired:");
    // The first of two plans written and handed on, the second still a draft.
    one.call("Write", { file_path: file("first.md"), content: plan }, () =>
      one.put("first.md", plan),
    );
    one.drop("first/draft.md");
    one.call("Write", { file_path: file("second/draft.md"), content: plan }, () =>
      one.put("second/draft.md", plan),
    );
    one.call("SendMessage", planned("plans/first.md"));
    expect(inHand(one.state(), { checkout: one.dir })).toEqual(["plans/second.md"]);
    expect(one.stop()).not.toContain("Retired:");
    expect(one.state().retired).toBeFalsy();
    // The second written in its place and handed on: the next stop retires the session.
    one.call("Write", { file_path: file("second.md"), content: plan }, () =>
      one.put("second.md", plan),
    );
    one.drop("second/draft.md");
    expect(one.stop()).not.toContain("Retired:");
    one.call("SendMessage", planned("plans/second.md"));
    expect(one.stop()).toContain("Retired:");
    expect(one.state().plans).toEqual(["plans/first.md", "plans/second.md"]);
  });

  it("a draft another planner left is not this one's by reading it", () => {
    const one = project("Reads");
    one.put("theirs/draft.md", plan);
    one.give({});
    const calls = [
      "cat plans/theirs/draft.md",
      "cat plans/theirs/draft.md 2>/dev/null",
      "cat plans/theirs/draft.md > notes.txt",
    ];
    for (const command of calls) one.call("Bash", { command });
    expect(one.state().open).toBeUndefined();
    // Changed by the command, it is.
    one.call("Bash", { command: "echo more >> ./plans/theirs/draft.md" }, () => {
      const later = new Date(Date.now() + 60_000);
      utimesSync(join(one.dir, "plans", "theirs", "draft.md"), later, later);
    });
    expect(one.state().open).toEqual(["plans/theirs.md"]);
  });

  it("a plan a shell command puts in place is the planner's own, and a path taken up again is in hand again", () => {
    const one = project("Moved");
    one.give({});
    one.call("Bash", { command: "cp notes.md ./plans/second.md" }, () =>
      one.put("second.md", plan),
    );
    expect(one.state()).toMatchObject({ plans: ["plans/second.md"], open: ["plans/second.md"] });
    one.call("SendMessage", planned("plans/second.md"));
    expect(inHand(one.state(), { checkout: one.dir })).toEqual([]);
    // The plan comes back as a brief at its path, and is taken again.
    one.drop("second.md");
    one.call("Write", { file_path: join(one.dir, "plans", "second", "draft.md") }, () =>
      one.put("second/draft.md", plan),
    );
    expect(inHand(one.state(), { checkout: one.dir })).toEqual(["plans/second.md"]);
  });

  it("a planner's Planned message ends its work in hand", () => {
    const one = project("Ends");
    one.put("waiting.md", brief());
    one.put("own.md", plan);
    one.give({ brief: "plans/own.md", plans: ["plans/own.md"], open: ["plans/own.md"] });
    // To another chat it ends nothing.
    expect(one.call("SendMessage", planned("plans/own.md", "Docs Planner 5"))).toBe("");
    expect(one.stop()).not.toContain("Retired:");
    expect(one.call("SendMessage", planned("plans/own.md"))).toBe("");
    expect(one.state().handed).toEqual(["plans/own.md"]);
    expect(one.stop()).toContain("Retired:");
    expect(one.state().retired).toBe(true);
    expect(one.planners()).not.toEqual([]);
  });

  it("a brief named at a stop and never taken still goes to a fresh planner", () => {
    const one = project("Declined", 1_000);
    one.put("waiting.md", brief());
    one.put("own.md", plan);
    one.give({ brief: "plans/own.md", plans: ["plans/own.md"], handed: ["plans/own.md"] });
    expect(one.stop()).toContain("can take it: plans/waiting.md");
    expect(one.state().open).toBeUndefined();
    expect(one.stop()).toContain(
      "Retired: the brief named at the last stop is still waiting, untaken.",
    );
  });

  it("a brief named while work is in hand does not replace it", () => {
    const one = project("Midway", 1_000);
    one.put("waiting.md", brief());
    one.put("own/draft.md", plan);
    one.give({ brief: "plans/own.md", open: ["plans/own.md"] });
    one.hook("prompt", { prompt: "Plan plans/waiting.md: it is a brief for the planner." });
    expect(one.state().brief).toBe("plans/own.md");
  });

  it("an open path whose file is gone stays in hand only while its draft is there", () => {
    const one = project("Gone");
    const state = { open: ["plans/own.md"] };
    const held = (more: object = {}) => inHand({ ...state, ...more }, { checkout: one.dir });
    expect(held()).toEqual([]);
    one.put("own/draft.md", plan);
    expect(held()).toEqual(["plans/own.md"]);
    expect(held({ handed: ["plans/own.md"] })).toEqual([]);
    expect(held({ retired: true })).toEqual([]);
    one.put("own.md", plan);
    expect(held()).toEqual(["plans/own.md"]);
    // A brief given back, its Planning line and its draft gone, is nobody's.
    one.put("own.md", brief());
    expect(held()).toEqual(["plans/own.md"]);
    one.drop("own/draft.md");
    expect(held()).toEqual([]);
    one.put("own.md", `${plan}\n## Dropped, 23 December 2026\n\nDropped on Javi's word: no.\n`);
    expect(held()).toEqual([]);
    one.put(
      "own.md",
      plan.replace("\n\n", "\n\n## Building, 23 December 2026, session abcdef12\n\n"),
    );
    expect(held()).toEqual([]);
  });

  it("a retired planner runs plans start on its own plan and plans gh, and nothing joined to them", () => {
    const one = project("Retired");
    one.put("own.md", plan);
    one.put("other.md", plan);
    one.give({ retired: true, plans: ["plans/own.md"] });
    const may = (command: string) => plannerMayRun({ plans: ["plans/own.md"], command });
    const comments = `plans gh api "repos/{owner}/{repo}/issues/12/comments" --paginate --jq '.[] | select(.user.type == "Bot") | select(.body | startswith("<!-- workflow: plan -->") or startswith("<details><summary>The whole plan")) | .id'`;
    const allowed = [
      "plans start plans/own.md",
      "plans gh issue comment 12 --body-file plans/own/plan-comment.md",
      comments,
      "cd plans && plans start plans/own.md 2>&1 | tail -3",
      "plans gh issue view 12 >/dev/null; plans",
      "plans gh issue comment 12 --body-file - <<'EOF'\nRun `x` > y; $(z).\nEOF",
      'plans gh issue comment 12 --body "a > b; rm it"',
    ];
    const refused = [
      "plans start plans/other.md",
      "plans start",
      "plans start plans/own.md plans/other.md",
      "plans gh issue view 12 && rm -rf plans",
      "plans gh issue view 12 | tee plans/other.md",
      "plans gh issue view 12 > plans/other.md",
      'plans gh issue comment 12 --body "$(rm -rf plans)"',
      "plans gh issue comment 12 --body $(rm -rf plans)",
      "plans gh issue comment 12 --body-file - <<EOF\n`rm -rf plans`\nEOF",
      "plans gh issue view 12\nrm -rf plans",
      "plans gh issue comment 12 --body-file - <<\\EOF\nx\nEOF\nrm -rf plans",
      "plans gh issue comment 12 --body-file - <<E'O'F\nx\nEOF\nrm -rf plans",
      "plans gh issue comment 12 --body-file - <<EOF\nx\n$(rm -rf plans)",
      "plans gh issue comment 12 --body $'a\\'; rm -rf plans; echo '",
      "plans gh issue view 12 & rm -rf plans",
      "PATH=/tmp plans gh issue view 12",
      "/tmp/plans gh issue view 12",
      "plans pause",
    ];
    for (const command of allowed) expect(may(command), command).toBe(true);
    for (const command of refused) expect(may(command), command).toBe(false);
    // Through the hook, which still refuses marking a pull request ready.
    const tool = (command: string) =>
      one.hook("tool", { tool_name: "Bash", tool_input: { command } });
    expect(tool(allowed[0])).toBe("");
    expect(tool(comments)).toBe("");
    expect(tool(refused[0])).toContain("This session is retired");
    expect(tool(refused[3])).toContain("This session is retired");
    expect(tool("plans gh pr ready 12")).toContain("Marking a pull request ready");
  });

  it("plans lists a draft with no plan beside it", () => {
    const one = project("Drafts");
    const list = (live: object[] = one.rows) =>
      run(
        join(here, "plan-queue.mjs"),
        ["list"],
        {},
        { ...one.env, WORKFLOW_LIVE: JSON.stringify(live) },
      );
    const heading = "Draft files not yet made into a plan";
    expect(list()).not.toContain(heading);
    one.put("a/draft.md", plan);
    one.put("b/draft.md", plan);
    const at = new Date();
    const past = new Date(2026, 9, 22, 21, 10);
    utimesSync(join(one.dir, "plans", "b", "draft.md"), past, past);
    utimesSync(join(one.dir, "plans", "a", "draft.md"), at, at);
    one.give({ open: ["plans/a.md"] });
    const nobody = (x: string, when: string) =>
      `last written ${when}, nobody is working on it: the assistant either deletes this draft, or makes it the plan plans/${x}.md and runs "plans start" on that plan`;
    const now = at.toTimeString().slice(0, 5);
    const rows = (said: string) =>
      said
        .slice(said.indexOf(heading))
        .split("\n")
        .slice(1, 3)
        .map((line) => line.trim().replace(/ {2,}/, " "));
    expect(rows(list())).toEqual([
      `plans/b/draft.md ${nobody("b", "21:10 on 22 October")}`,
      `plans/a/draft.md last written ${now}, Drafts Planner 4 [a1b2c3d4] is working on it`,
    ]);
    // Retired, or with no process, nobody is at work on it.
    one.give({ open: ["plans/a.md"], retired: true });
    expect(rows(list())[1]).toBe(`plans/a/draft.md ${nobody("a", now)}`);
    one.give({ open: ["plans/a.md"] });
    const ended = one.rows.map(({ pid: _, status: __, ...row }) => row);
    expect(rows(list(ended))[1]).toBe(`plans/a/draft.md ${nobody("a", now)}`);
    one.put("a.md", plan);
    one.put("b.md", plan);
    expect(list()).not.toContain(heading);
  });

  it("a brief the chat wrote shares nothing with it", () => {
    // 201k tokens: over the ceiling of 75k, under the 289k one with the 100k the brief shares.
    const one = project("Wrote", 201_000);
    const inputs = {
      planner: { sessions: 21, start: 35_000, turns: 70, model: "claude-fable-5-1" },
    };
    one.env.WORKFLOW_DATA = join(one.dir, "data");
    mkdirSync(join(one.dir, "data", "reuse"), { recursive: true });
    writeFileSync(
      join(one.dir, "data", "reuse", `${basename(transcriptsDir(one.dir))}.json`),
      JSON.stringify({ measuredAt: Date.now(), inputs }),
    );
    mkdirSync(join(one.dir, "src"));
    writeFileSync(join(one.dir, "src", "a.mjs"), "x".repeat(400_000));
    const seen = { "src/a.mjs": 100_000 };
    const text = brief("\nWhere to look: `src/a.mjs`.\n");
    const own = { agent: "planner", plans: [], authored: ["plans/next.md"], seen };
    const other = { agent: "planner", plans: [], seen };
    const checkout = one.dir;
    expect(sharedWith("plans/next.md", text, own, seen, { checkout })).toBe(0);
    expect(sharedWith("plans/next.md", text, other, seen, { checkout })).toBe(100_000);
    const waiting = [{ path: "plans/next.md", state: "brief", text }];
    const row = (state: object) =>
      withShare([{ sessionId: id, kind: "planner", ...state }], "planner", waiting, [], {
        checkout,
      })[0];
    expect(row(own)).toMatchObject({ shared: 0, sharedWith: "plans/next.md" });
    expect(row(other)).toMatchObject({ shared: 100_000 });
    const options = {
      usage: { context: 201_000, at: Date.now() - 60_000 },
      textOf: () => text,
      inputs,
      checkout,
    };
    expect(tiredFor(own, "plans/next.md", options)).toContain("over the ceiling of 75k");
    expect(tiredFor(other, "plans/next.md", options)).toBe("");
    // The stop: the brief written by the session's own Write retires it for a fresh planner.
    const stopped = (state: object, write: () => void) => {
      one.give(state);
      noteSeen(id, seen);
      write();
      const said = one.stop();
      rmSync(seenFile(id), { force: true });
      return said;
    };
    const handed = { brief: "plans/own.md", plans: ["plans/own.md"], handed: ["plans/own.md"] };
    one.put("own.md", plan);
    const file_path = join(one.dir, "plans", "next.md");
    const wrote = stopped(handed, () => {
      one.call("Write", { file_path, content: text }, () => one.put("next.md", text));
      expect(one.state().authored).toEqual(["plans/next.md"]);
    });
    expect(wrote).toContain("Retired:");
    expect(one.planners()).not.toEqual([]);
    // Another chat's brief is shared as before: the session has room for it.
    rmSync(join(one.dir, ".claude", "handed.deferred"), { force: true });
    expect(stopped(handed, () => {})).toContain("can take it: plans/next.md");
    // A shell command's new brief is its own too.
    one.drop("next.md");
    one.give({});
    one.call("Bash", { command: "cat > plans/next.md <<'EOF'\n# Next\nEOF" }, () =>
      one.put("next.md", "# Next\n"),
    );
    expect(one.state().authored).toEqual(["plans/next.md"]);
  });
});
