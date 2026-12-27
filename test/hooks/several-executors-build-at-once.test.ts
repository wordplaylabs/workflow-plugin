import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism } from "node:os";
import { basename, dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { executorsOf } from "../../plugins/workflow/scripts/project.mjs";
import { reasonFor as questionRefusal } from "../../plugins/workflow/scripts/plain-words.mjs";
import {
  inTrial,
  recordBuilds,
  sureOf,
  trialScore,
  worthWords,
} from "../../plugins/workflow/scripts/worth.mjs";
import {
  keepPool,
  numbersWords,
  poolFile,
  poolOf,
  readPool,
  weeksAdded,
} from "../../plugins/workflow/scripts/pool.mjs";
import { KEEP_WARM, priceOf } from "../../plugins/workflow/scripts/cost.mjs";
import {
  SIGNALS,
  commandsIn,
  lastRunLine,
  nextReview,
  priced,
  readTranscript,
  tokensOf,
  tokensWords,
} from "../../plugins/workflow/scripts/tokens.mjs";
import { timesOf, timesWords } from "../../plugins/workflow/scripts/times.mjs";
import {
  canStart,
  loadLine,
  settledLoad,
  freePlans,
  takerFor,
  endedEdit,
  today,
  nextName,
  pathsIn,
  tokensMessage,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import { here, temp, g, stateFile, fakeClaude } from "./helpers";

describe("several executors build at once", () => {
  const plan = (title: string, body = "", head = "") =>
    `# ${title}\n\nPlan only, 24 November 2026, for Javi.${head}\n\n## The change, part by part\n\n${body}\n`;
  /** A checkout with `executors: 3`, origin/test, the plans given, and a `claude` whose started chats are `status`, busy by default. */
  const pool = (
    name: string,
    plans: Record<string, string>,
    front = "executors: 3\n",
    status = "busy",
  ) => {
    const dir = temp(`pool-${name.toLowerCase()}-`);
    g(dir, "init", "-q");
    mkdirSync(join(dir, ".claude"));
    writeFileSync(
      join(dir, ".claude", "workflow.md"),
      `---\nname: ${name}\nbranch: test\n${front}---\n`,
    );
    writeFileSync(join(dir, ".gitignore"), "plans/\n.claude/worktrees/\n");
    // The files its plans name, the repository's.
    for (const file of pathsIn(Object.values(plans).join("\n"))) {
      mkdirSync(join(dir, dirname(file)), { recursive: true });
      writeFileSync(join(dir, file), "");
    }
    g(dir, "add", ".");
    g(dir, "commit", "-q", "-m", "one");
    g(dir, "update-ref", "refs/remotes/origin/test", "HEAD");
    mkdirSync(join(dir, "plans"));
    Object.entries(plans).forEach(([file, text], i) => {
      writeFileSync(join(dir, "plans", file), text);
      const at = new Date(Date.now() - (10 - i) * 60_000);
      utimesSync(join(dir, "plans", file), at, at);
    });
    const rows = join(dir, ".claude", "rows.json");
    const script = fakeClaude(temp("pool-claude-"), {
      prefix: "pool",
      numbered: true,
      status,
      rows,
    });
    const { WORKFLOW_LIVE: _, ...rest } = process.env;
    const env = {
      ...rest,
      CLAUDE_PROJECT_DIR: dir,
      WORKFLOW_ROOT: dir,
      WORKFLOW_CLAUDE: script,
      WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
      WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
      WORKFLOW_STOP_LOG: join(dir, ".claude", "stops.log"),
    };
    const queue = (args: string[], input: object = {}, extra: Record<string, string> = {}) =>
      execFileSync("node", [join(here, "plan-queue.mjs"), ...args], {
        input: JSON.stringify(input),
        encoding: "utf8",
        env: { ...env, ...extra },
      });
    const read = () => JSON.parse(readFileSync(rows, "utf8"));
    const write = (all: object[]) => writeFileSync(rows, JSON.stringify(all));
    const tree = (n: number) => join(dir, ".claude", "worktrees", `executor-${n}`);
    const building = (file: string, id: string) =>
      writeFileSync(
        join(dir, "plans", file),
        readFileSync(join(dir, "plans", file), "utf8").replace(
          "\n\nPlan only",
          `\n\n## Building, 24 November 2026, session ${id}\n\nPlan only`,
        ),
      );
    /**
     * Sets the `started` of the claim on `path` three minutes back: past the
     * start's span, so its session is read by its row, as one with no process.
     */
    const lapse = (path: string) => {
      const file = join(dir, ".claude", "executor.claims.json");
      const table = JSON.parse(readFileSync(file, "utf8"));
      table[path] = { ...table[path], started: Date.now() - 3 * 60_000 };
      writeFileSync(file, JSON.stringify(table));
    };
    return { dir, queue, read, write, tree, building, env, lapse };
  };

  it(
    "starts two executors on two plans with no file in common, each in its own worktree on its own branch",
    { timeout: 60_000 },
    () => {
      const one = pool("Two", {
        "a.md": plan("A", "Change src/a.js."),
        "b.md": plan("B", "Change src/b.js."),
      });
      expect(one.queue(["start"])).toContain(
        "Two Executor 1 (lab) was started on: plans/a.md, in executor-1.",
      );
      expect(one.queue(["start"])).toContain(
        "Two Executor 2 (lab) was started on: plans/b.md, in executor-2.",
      );
      const [first, second] = one.read();
      one.building("a.md", first.sessionId);
      one.building("b.md", second.sessionId);
      g(one.tree(1), "switch", "-q", "-c", "topic-a");
      g(one.tree(2), "switch", "-q", "-c", "topic-b");
      const listed = one.queue(["list"]);
      expect(listed).toContain("The executors, 2 of 3 at work:");
      expect(listed).toMatch(
        /\n  1  Two Executor 1 \(lab\) \[pool-0-\d*\], busy, [^\n]*in executor-1 on topic-a, building plans\/a\.md/,
      );
      expect(listed).toMatch(
        /\n  2  Two Executor 2 \(lab\) \[pool-1-\d*\], busy, [^\n]*in executor-2 on topic-b, building plans\/b\.md/,
      );
      expect(listed).toContain("\n  3  free");
    },
  );

  // When this machine's `executors` option is 1 and the project file says 2,
  // then the queue starts one executor and `plans` says why on its executors
  // line; when the option is unset, two.
  it(
    "starts one executor where the machine's executors option is 1 and the project file says 2, and says why",
    { timeout: 60_000 },
    () => {
      const plans = {
        "a.md": plan("A", "Change src/a.js."),
        "b.md": plan("B", "Change src/b.js."),
      };
      const one = pool("Capped", plans, "executors: 2\n");
      const capped = { CLAUDE_PLUGIN_OPTION_EXECUTORS: "1" };
      expect(one.queue(["start"], {}, capped)).toContain(
        "Capped Executor 1 (lab) was started on: plans/a.md, in executor-1.",
      );
      expect(one.queue(["start"], {}, capped)).toContain(
        "The executor is at work (Capped Executor 1 (lab)): the first to finish takes plans/b.md.",
      );
      expect(one.read()).toHaveLength(1);
      one.building("a.md", one.read()[0].sessionId);
      const listed = one.queue(["list"], {}, capped);
      expect(listed).toContain(
        "The executors, 1 of 1 at work (capped from the project file's 2 by this machine's executors option):",
      );
      expect(listed).not.toContain("\n  2  ");

      // Unset, here and in the settings of a home with none, the file's two.
      const two = pool("Uncapped", plans, "executors: 2\n");
      const unset = { CLAUDE_PLUGIN_OPTION_EXECUTORS: "", HOME: temp("home-") };
      expect(two.queue(["start"], {}, unset)).toContain(
        "Uncapped Executor 1 (lab) was started on: plans/a.md, in executor-1.",
      );
      expect(two.queue(["start"], {}, unset)).toContain(
        "Uncapped Executor 2 (lab) was started on: plans/b.md, in executor-2.",
      );
      expect(two.queue(["list"], {}, unset)).toContain("The executors, 2 of 2 at work:");
    },
  );

  // When the option is lowered to 1 while executor 2 runs, then executor 2's
  // stop names it no next plan; uncapped, the same stop names it one.
  it(
    "an executor numbered above the machine's cap takes no next plan at its stop",
    { timeout: 60_000 },
    () => {
      const one = pool(
        "Over",
        {
          "a.md": plan("A", "Change src/a.js."),
          "b.md": plan("B", "Change src/b.js."),
          "c.md": plan("C", "Change src/c.js."),
        },
        "executors: 2\n",
      );
      one.queue(["start"]);
      one.queue(["start"]);
      const [first, second] = one.read();
      one.building("a.md", first.sessionId);
      const b = join(one.dir, "plans", "b.md");
      writeFileSync(b, `${readFileSync(b, "utf8")}\n## Dropped, 3 December 2026\n\nNot wanted.\n`);
      const stop = (extra: Record<string, string>) => {
        writeFileSync(stateFile(second.sessionId), JSON.stringify({ agent: "executor" }));
        try {
          return JSON.parse(
            one.queue(
              ["stop"],
              { session_id: second.sessionId, agent_type: "executor", cwd: one.tree(2) },
              extra,
            ) || "{}",
          );
        } finally {
          rmSync(stateFile(second.sessionId), { force: true });
        }
      };
      expect(stop({ CLAUDE_PLUGIN_OPTION_EXECUTORS: "1" }).reason || "").not.toContain(
        "A plan is waiting",
      );
      expect(stop({}).reason).toContain(
        "A plan is waiting and this session can take it: plans/c.md",
      );
    },
  );

  // When two ready plans share only a doc and two executors are free, then a
  // start gives one plan to each and `plans` lists neither as waiting.
  it("starts two executors on two plans that share only a doc", { timeout: 60_000 }, () => {
    const one = pool("Docs", {
      "a.md": plan("A", "Change docs/labs.md and src/a.js."),
      "b.md": plan("B", "Change docs/labs.md and src/b.js."),
    });
    expect(one.queue(["start"])).toContain(
      "Docs Executor 1 (lab) was started on: plans/a.md, in executor-1.",
    );
    expect(one.queue(["start"])).toContain(
      "Docs Executor 2 (lab) was started on: plans/b.md, in executor-2.",
    );
    const [first, second] = one.read();
    one.building("a.md", first.sessionId);
    one.building("b.md", second.sessionId);
    const listed = one.queue(["list"]);
    expect(listed).not.toContain("waits on");
    expect(listed).toMatch(/in executor-1[^\n]*, building plans\/a\.md/);
    expect(listed).toMatch(/in executor-2[^\n]*, building plans\/b\.md/);
  });

  // When two of the day's fixes are ready and two executors are free, then a
  // start gives one fix to each. The project file has no `land` key: the queue
  // reads a plan's `Lands: fix.` line whatever it says, so no project is left
  // with the wait.
  it("starts two executors on two of the day's fixes", { timeout: 60_000 }, () => {
    const fix = "\n\nLands: fix.";
    const one = pool("Fixes", {
      "a.md": plan("A", "Change src/a.js.", fix),
      "b.md": plan("B", "Change src/b.js.", fix),
    });
    expect(one.queue(["start"])).toContain(
      "Fixes Executor 1 (lab) was started on: plans/a.md, in executor-1.",
    );
    expect(one.queue(["start"])).toContain(
      "Fixes Executor 2 (lab) was started on: plans/b.md, in executor-2.",
    );
    const [first, second] = one.read();
    one.building("a.md", first.sessionId);
    one.building("b.md", second.sessionId);
    const listed = one.queue(["list"]);
    expect(listed).not.toContain("waits on");
    expect(listed).toMatch(/in executor-1[^\n]*, building plans\/a\.md/);
    expect(listed).toMatch(/in executor-2[^\n]*, building plans\/b\.md/);
  });

  // When a planner or the assistant writes a plan that changes a code file a
  // ready plan changes, then the hook's answer names both and the file, once a
  // chat; a shared doc gets none.
  it("tells the author of a plan which unbuilt plans change a code file it changes, once a chat", () => {
    const one = pool("Beside", {
      "a.md": plan("A", "Change src/x.js and docs/labs.md."),
      "c.md": plan("C", "Change docs/labs.md."),
    });
    const ids = { planner: "beside-planner-1", assistant: "beside-assistant-1" };
    const wrote = (id: string, agent: string, file: string, body: string, tool = "Write") => {
      if (body) {
        mkdirSync(dirname(join(one.dir, file)), { recursive: true });
        writeFileSync(join(one.dir, file), body);
      }
      const out = one.queue(["wrote"], {
        session_id: id,
        agent_type: `workflow:${agent}`,
        tool_name: tool,
        tool_input:
          tool === "Bash" ? { command: `cat > ${file}` } : { file_path: join(one.dir, file) },
      });
      return out ? JSON.parse(out).hookSpecificOutput : null;
    };
    const note = (mine: string, other: string, file: string) =>
      `${mine} and ${other} both change ${file}, and neither waits for the other: they are built at the same time and the second to land merges the file. Read what ${other} does there. If ${mine} changes what ${other} changes (the same function, rule or string, or something ${other} moves, renames or deletes), name ${other} in ${mine}'s header paragraph as a plan it rests on, so it waits and is built on top of it; if not, change nothing.`;
    try {
      const b = plan("B", "Change src/x.js and docs/labs.md.");
      expect(wrote(ids.planner, "planner", "plans/b.md", b)).toEqual({
        hookEventName: "PostToolUse",
        additionalContext: note("plans/b.md", "plans/a.md", "src/x.js"),
      });
      // A later write of it in that chat: no note about plans/a.md.
      expect(wrote(ids.planner, "planner", "plans/b.md", `${b}\nMore.\n`)).toBeNull();
      // The assistant's chat is told once too.
      expect(wrote(ids.assistant, "assistant", "plans/b.md", "")).toEqual({
        hookEventName: "PostToolUse",
        additionalContext: note("plans/b.md", "plans/a.md", "src/x.js"),
      });
      expect(wrote(ids.assistant, "assistant", "plans/b.md", "")).toBeNull();
      // Two plans that share only a doc get none.
      expect(
        wrote(ids.planner, "planner", "plans/d.md", plan("D", "Change docs/labs.md.")),
      ).toBeNull();
      // A name in backticks that is no file of the repository is no shared code
      // (/code-review); one that is, is.
      const named = plan("G", "Change `input.tool_input` and `package.json`.");
      expect(wrote(ids.planner, "planner", "plans/g.md", named)).toBeNull();
      writeFileSync(join(one.dir, "package.json"), "{}\n");
      g(one.dir, "add", "package.json");
      expect(wrote(ids.planner, "planner", "plans/h.md", named.replace("# G", "# H"))).toEqual({
        hookEventName: "PostToolUse",
        additionalContext: note("plans/h.md", "plans/g.md", "package.json"),
      });
      // A draft is no plan's file, and a shell command names none.
      expect(
        wrote(ids.planner, "planner", "plans/e/draft.md", plan("E", "Change src/x.js.")),
      ).toBeNull();
      expect(
        wrote(ids.planner, "planner", "plans/f.md", plan("F", "Change src/x.js."), "Bash"),
      ).toBeNull();
    } finally {
      rmSync(stateFile(ids.planner), { force: true });
      rmSync(stateFile(ids.assistant), { force: true });
    }
  });

  // When six plans of a new topic are queued and built in turn, then plans
  // topic says the pull request waits until the sixth, and no plan waits on a
  // stacked topic.
  it("six plans queued on a new topic end in one pull request", { timeout: 90_000 }, () => {
    const head = (built = "") =>
      `\n\nLands: topic t.${built ? `\n\n## Built, 24 November 2026\n\n${built}` : ""}`;
    const waiting = "On topic t, commit 1234abcd, branch pushed; its pull request waits.";
    const one = pool(
      "Six",
      Object.fromEntries(
        ["a", "b", "c", "d", "e", "f"].map((name) => [
          `${name}.md`,
          plan(name, `Change src/${name}.js.`, head("abcd".includes(name) ? waiting : "")),
        ]),
      ),
      "executors: 2\nland: pull-request\n",
    );
    const file = (name: string) => join(one.dir, "plans", name);
    expect(one.queue(["topic", "plans/e.md"])).toBe(
      "plans/f.md is still queued for topic t: its pull request waits for it.\n",
    );
    writeFileSync(file("e.md"), plan("e", "Change src/e.js.", head(waiting)));
    expect(one.queue(["start", "plans/f.md"])).toContain(
      "Six Executor 1 (lab) was started on: plans/f.md, in executor-1.",
    );
    one.building("f.md", one.read()[0].sessionId);
    expect(one.queue(["topic", "plans/f.md"])).toBe(
      "Nothing else is queued for topic t: its pull request opens with plans/f.md.\n",
    );
    expect(one.read()).toHaveLength(1);
  });

  /** Fires a usage reset's timer on `paths`, as `defer` arms it; it prints nothing. */
  const reset = (one: ReturnType<typeof pool>, paths: string[]) =>
    one.queue(["start", "--timer", String(Date.now()), ...paths]);
  /** What the reset started, from the starts log and the chats listed: "<name>: <plan> in <worktree>". */
  const startedBy = (one: ReturnType<typeof pool>) => {
    const log = readFileSync(join(one.dir, ".claude", "starts.log"), "utf8")
      .trim()
      .split("\n");
    const rows: { name: string; cwd: string }[] = one.read();
    return log.map((line) => {
      const { name, paths } = JSON.parse(line);
      const row = rows.find((r) => r.name === name);
      return `${name}: ${paths.join(", ")} in ${row ? basename(row.cwd) : "none"}`;
    });
  };
  const three = {
    "a.md": plan("A", "Change src/a.js."),
    "b.md": plan("B", "Change src/b.js."),
    "c.md": plan("C", "Change src/c.js."),
  };

  it(
    "starts three executors at a usage reset on three plans deferred together, one each, in the queue's order",
    { timeout: 60_000 },
    () => {
      const one = pool("Reset", three);
      expect(reset(one, ["plans/a.md", "plans/b.md", "plans/c.md"])).toBe("");
      expect(startedBy(one)).toEqual([
        "Reset Executor 1 (lab): plans/a.md in executor-1",
        "Reset Executor 2 (lab): plans/b.md in executor-2",
        "Reset Executor 3 (lab): plans/c.md in executor-3",
      ]);
    },
  );

  it(
    "starts two at a usage reset with executors: 2 and leaves the third ready for a free executor, with no new deferral",
    { timeout: 60_000 },
    () => {
      const one = pool("Twice", three, "executors: 2\n");
      reset(one, ["plans/a.md", "plans/b.md", "plans/c.md"]);
      expect(startedBy(one)).toEqual([
        "Twice Executor 1 (lab): plans/a.md in executor-1",
        "Twice Executor 2 (lab): plans/b.md in executor-2",
      ]);
      expect(existsSync(join(one.dir, ".claude", "executor.deferred"))).toBe(false);
      const listed = one.queue(["list"]);
      expect(listed).toContain("1 plan free, but none starts: every executor is at work.");
      expect(listed).toMatch(/\n  plans\/c\.md +Plan only, 24 November\n/);
    },
  );

  it(
    "starts one executor at a usage reset on two plans of one topic, the other waiting on it",
    { timeout: 60_000 },
    () => {
      const one = pool(
        "Topic",
        {
          "a.md": plan("A", "Change src/a.js.", "\n\nLands: topic chat."),
          "b.md": plan("B", "Change src/b.js.", "\n\nLands: topic chat."),
        },
        "executors: 2\n",
        // Listed with no status, as a session is for a moment before its
        // process starts: the first start's claim, its session's for the
        // start's span, holds the other plan.
        "",
      );
      reset(one, ["plans/a.md", "plans/b.md"]);
      expect(startedBy(one)).toEqual(["Topic Executor 1 (lab): plans/a.md in executor-1"]);
      one.write(one.read().map((row: object) => ({ ...row, status: "busy" })));
      expect(one.queue(["list"])).toMatch(
        /plans\/b\.md +Plan only, 24 November, waits on plans\/a\.md \(the same topic, chat\)/,
      );
    },
  );

  const topicPair = {
    "a.md": plan("A", "Change src/a.js.", "\n\nLands: topic chat."),
    "b.md": plan("B", "Change src/b.js.", "\n\nLands: topic chat."),
  };
  const claimsIn = (one: ReturnType<typeof pool>) =>
    JSON.parse(readFileSync(join(one.dir, ".claude", "executor.claims.json"), "utf8"));
  const bWaits =
    "plans/b.md waits on plans/a.md (the same topic, chat): it is taken once that one is built.";

  it(
    "a second start sees the first's claim while its session has no process yet",
    { timeout: 90_000 },
    () => {
      // Listed with no process, as every session is for a moment.
      const one = pool(
        "Fresh",
        { ...topicPair, "c.md": plan("C", "Change src/c.js.") },
        "executors: 2\n",
        "",
      );
      expect(one.queue(["start"])).toContain(
        "Fresh Executor 1 (lab) was started on: plans/a.md, in executor-1.",
      );
      expect(one.queue(["start"])).toContain(
        "Fresh Executor 2 (lab) was started on: plans/c.md, in executor-2.",
      );
      const log = readFileSync(join(one.dir, ".claude", "starts.log"), "utf8")
        .trim()
        .split("\n");
      expect(log).toHaveLength(2);
      expect(log.filter((line) => line.includes("was retired"))).toEqual([]);
      const held = claimsIn(one)["plans/a.md"];
      expect(held).toMatchObject({ holder: one.read()[0].sessionId, number: 1 });
      expect(held.started).toEqual(expect.any(Number));
      expect(one.queue(["start", "plans/b.md"]).trim()).toContain(bWaits);
      // Not listed at all: the claim's holder is the id claude --bg printed.
      const two = pool(
        "Unlisted",
        { ...topicPair, "c.md": plan("C", "Change src/c.js.") },
        "executors: 2\n",
        "",
      );
      two.queue(["start"], {}, { STUB: "backgrounded" });
      expect(claimsIn(two)["plans/a.md"]).toMatchObject({ holder: "1234abcd", number: 1 });
      expect(two.queue(["start"])).toContain(
        "Unlisted Executor 2 (lab) was started on: plans/c.md, in executor-2.",
      );
    },
  );

  it(
    "a start gives its plan back when a claim written since its read makes it wait",
    { timeout: 60_000 },
    () => {
      const one = pool("Back", topicPair, "executors: 2\n");
      const busy = "pool-busy-0000";
      one.write([
        {
          sessionId: busy,
          name: "Back Executor 9 (lab)",
          kind: "background",
          status: "busy",
          cwd: one.tree(2),
        },
      ]);
      // Another start's claim on plans/b.md, written after this start read the
      // claims and before its own: by git's post-checkout hook, which
      // `git worktree add` runs as the start makes executor-1.
      const claimsFile = join(one.dir, ".claude", "executor.claims.json");
      const prepared = join(one.dir, ".claude", "prepared.claims.json");
      writeFileSync(
        prepared,
        JSON.stringify({
          "plans/b.md": {
            holder: busy,
            name: "Back Executor 9 (lab)",
            at: Date.now() - 60_000,
            until: Date.now() + 20 * 60_000,
          },
        }),
      );
      const hook = join(one.dir, ".git", "hooks", "post-checkout");
      writeFileSync(
        hook,
        `#!/bin/sh\ncase "$(pwd)" in */.claude/worktrees/*) cp "${prepared}" "${claimsFile}" ;; esac\n`,
      );
      chmodSync(hook, 0o755);
      expect(one.queue(["start"]).trim()).toContain(
        "plans/a.md waits on plans/b.md (the same topic, chat): it is taken once that one is built.",
      );
      const left = claimsIn(one);
      expect(left["plans/a.md"]).toBeUndefined();
      expect(left["slot:1"]).toBeUndefined();
      expect(left["plans/b.md"]).toMatchObject({ holder: busy });
      expect(existsSync(join(one.dir, ".claude", "starts.log"))).toBe(false);
      expect(one.read()).toHaveLength(1);
    },
  );

  /** Runs `script` in git's post-checkout hook when a worktree is made: after a start's read, before its claim. */
  const onTreeMade = (one: ReturnType<typeof pool>, script: string) => {
    const hook = join(one.dir, ".git", "hooks", "post-checkout");
    writeFileSync(hook, `#!/bin/sh\ncase "$(pwd)" in */.claude/worktrees/*) ${script} ;; esac\n`);
    chmodSync(hook, 0o755);
  };

  it(
    "a start gives back a plan another session's Building line took since its read, and launches nothing",
    { timeout: 60_000 },
    () => {
      const one = pool("Taken", { "a.md": plan("A", "Change src/a.js.") }, "executors: 2\n");
      // Another executor's Building line, with no claim, by a session this
      // start's rows do not list yet.
      const file = join(one.dir, "plans", "a.md");
      const taken = join(one.dir, ".claude", "taken.md");
      writeFileSync(
        taken,
        readFileSync(file, "utf8").replace(
          "\n\nPlan only",
          "\n\n## Building, 27 November 2026, session other-exec-5678\n\nPlan only",
        ),
      );
      onTreeMade(one, `cp "${taken}" "${file}"`);
      expect(one.queue(["start"]).trim()).toContain(
        "plans/a.md or executor-1 was taken by another start at this moment; plans shows the queue.",
      );
      const left = claimsIn(one);
      expect(left["plans/a.md"]).toBeUndefined();
      expect(left["slot:1"]).toBeUndefined();
      expect(existsSync(join(one.dir, ".claude", "starts.log"))).toBe(false);
      expect(one.read()).toHaveLength(0);
    },
  );

  it(
    "goes on at a usage reset past a plan it gave back to a free plan of another topic",
    { timeout: 90_000 },
    () => {
      const busy = "pool-busy-0000";
      // Each case runs `script` once the first start read the queue, so it
      // gives plans/a.md back, and the reset starts plans/c.md, not plans/b.md.
      const onward = (name: string, script: (one: ReturnType<typeof pool>) => string) => {
        const one = pool(
          name,
          { ...topicPair, "c.md": plan("C", "Change src/c.js.") },
          "executors: 3\n",
        );
        one.write([
          {
            sessionId: busy,
            name: `${name} Executor 3 (lab)`,
            kind: "background",
            status: "busy",
            cwd: one.tree(3),
          },
        ]);
        onTreeMade(one, script(one));
        reset(one, ["plans/a.md", "plans/b.md", "plans/c.md"]);
        expect(startedBy(one)).toEqual([`${name} Executor 4 (lab): plans/c.md in executor-1`]);
        expect(String(claimsIn(one)["plans/a.md"]?.holder ?? "")).not.toMatch(/^start:/);
        return one;
      };
      /** A claim by the busy session on `path`, copied over the claims. */
      const claimOn = (path: string) => (one: ReturnType<typeof pool>) => {
        const prepared = join(one.dir, ".claude", "prepared.claims.json");
        writeFileSync(
          prepared,
          JSON.stringify({
            [path]: {
              holder: busy,
              name: "Executor 3",
              at: Date.now() - 60_000,
              until: Date.now() + 20 * 60_000,
            },
          }),
        );
        return `cp "${prepared}" "${join(one.dir, ".claude", "executor.claims.json")}"`;
      };
      // A newer claim on plans/b.md makes plans/a.md wait.
      onward("Onward", claimOn("plans/b.md"));
      // Another start's claim on plans/a.md itself (Codex C6).
      onward("Claimed", claimOn("plans/a.md"));
      // Another executor's Building line on plans/a.md, by a session the
      // reset's rows never list: plans/b.md still waits on it (Codex C2).
      const built = onward("Built", (one) => {
        const file = join(one.dir, "plans", "a.md");
        const taken = join(one.dir, ".claude", "taken.md");
        writeFileSync(
          taken,
          readFileSync(file, "utf8").replace(
            "\n\nPlan only",
            "\n\n## Building, 27 November 2026, session other-exec-5678\n\nPlan only",
          ),
        );
        return `cp "${taken}" "${file}"`;
      });
      expect(existsSync(join(built.tree(2)))).toBe(false);
    },
  );

  /**
   * `claude agents` read with no rows, and a `--bg` start prints claude --bg's
   * line. An unread list now starts no executor.
   */
  const noRows = (one: ReturnType<typeof pool>) => {
    writeFileSync(join(one.dir, ".claude", "rows.json"), "[]");
    return { STUB: "backgrounded" };
  };
  /** A claim by a session no row lists, its start's span past, naming `number`. */
  const lapsedClaim = (number: number, name: string, more: object = {}) => ({
    "plans/gone.md": {
      holder: "gone-exec-0001",
      name,
      at: Date.now() - 10 * 60_000,
      until: Date.now() + 20 * 60_000,
      started: Date.now() - 3 * 60_000,
      number,
    },
    ...more,
  });
  /** A `claude` that runs `onBg` at a `--bg` start, then the pool's own. */
  const wrapClaude = (one: ReturnType<typeof pool>, onBg: string) => {
    const file = join(temp("wrapped-claude-"), "claude");
    writeFileSync(
      file,
      `#!/bin/sh\ncase " $* " in *" --bg "*) ${onBg} ;; esac\nexec "${one.env.WORKFLOW_CLAUDE}" "$@"\n`,
    );
    chmodSync(file, 0o755);
    return { WORKFLOW_CLAUDE: file };
  };

  it(
    "a start takes the number a claim past its span names, its session listed nowhere, and launches",
    { timeout: 60_000 },
    () => {
      const one = pool("Lapse", { "a.md": plan("A", "Change src/a.js.") }, "executors: 2\n");
      writeFileSync(
        join(one.dir, ".claude", "executor.claims.json"),
        JSON.stringify(lapsedClaim(1, "Lapse Executor 7 (lab)")),
      );
      expect(one.queue(["start"], {}, noRows(one))).toContain(
        "Lapse Executor 1 (lab) was started on: plans/a.md, in executor-1.",
      );
      expect(claimsIn(one)["plans/a.md"]).toMatchObject({ holder: "1234abcd", number: 1 });
    },
  );

  it(
    "a start whose hand-over claim cannot take the guard stops its session, leaves its claims to lapse with it and says the launch failed",
    { timeout: 90_000 },
    () => {
      const one = pool("Guard", { "a.md": plan("A", "Change src/a.js.") }, "executors: 2\n");
      // The claims' guard, a folder no writer removes, made as the session launches.
      const guard = join(one.dir, ".claude", "executor.claims.json.guard");
      const said = one.queue(["start"], {}, wrapClaude(one, `mkdir -p "${guard}"`));
      rmSync(guard, { recursive: true, force: true });
      const [row] = one.read();
      expect(said.trim()).toContain(
        "Guard Executor 1 (lab) was not started: plans/a.md could not be handed to it, .claude/executor.claims.json.guard being held past twelve seconds; it was stopped, and plans shows the queue.",
      );
      expect(readFileSync(join(one.dir, ".claude", "stops.log"), "utf8")).toContain(row.sessionId);
      expect(existsSync(join(one.dir, ".claude", "starts.log"))).toBe(false);
      // Not written without the guard: the start's claims lapse with its process,
      // so the slot is free after the start and the next start takes executor-1.
      expect(claimsIn(one)["slot:1"].holder).toMatch(/^start:/);
      one.write([]);
      expect(one.queue(["start"])).toContain(
        "Guard Executor 1 (lab) was started on: plans/a.md, in executor-1.",
      );
    },
  );

  it(
    "a lapsed claim's session is not counted at work: its quick death refuses, and the full line does not name it",
    { timeout: 60_000 },
    () => {
      const one = pool("Count", { "a.md": plan("A", "Change src/a.js.") }, "executors: 2\n");
      const claimsFile = join(one.dir, ".claude", "executor.claims.json");
      writeFileSync(claimsFile, JSON.stringify(lapsedClaim(2, "Count Executor 7 (lab)")));
      writeFileSync(
        join(one.dir, ".claude", "starts.log"),
        `${JSON.stringify({ at: Date.now() - 2 * 60_000, name: "Count Executor 7 (lab)", paths: ["plans/gone.md"] })}\n`,
      );
      expect(one.queue(["start"], {}, noRows(one))).toContain(
        "The last executor (Count Executor 7 (lab)) ended within ten minutes with nothing built",
      );
      // One executor, its slot held by a live start: the line names nobody read.
      const two = pool("Full", { "a.md": plan("A", "Change src/a.js.") }, "executors: 1\n");
      writeFileSync(
        join(two.dir, ".claude", "executor.claims.json"),
        JSON.stringify(
          lapsedClaim(1, "Full Executor 7 (lab)", {
            "slot:1": {
              holder: `start:${process.pid}`,
              name: "Full Executor 8 (lab)",
              at: Date.now(),
              until: Date.now() + 20 * 60_000,
            },
          }),
        ),
      );
      const full = two.queue(["start"], {}, noRows(two));
      expect(full).toContain("The executor is at work (none read)");
      expect(full).not.toContain("Full Executor 7");
    },
  );

  it(
    "keeps an edit made to a plan between a takeover's read and its claim, on the hand-over write and on the give-back",
    { timeout: 90_000 },
    () => {
      /** A pool whose executor-1 session building plans/a.md has no process. */
      const goneIn = (name: string) => {
        const one = pool(name, { "a.md": plan("A", "Change src/a.js.") }, "executors: 2\n");
        one.queue(["start"]);
        const [row] = one.read();
        one.building("a.md", row.sessionId);
        one.write([{ ...row, status: undefined, pid: 0 }]);
        one.lapse("plans/a.md");
        return one;
      };
      const edit = (one: ReturnType<typeof pool>) =>
        `printf '\\nEdited meanwhile.\\n' >> "${join(one.dir, "plans", "a.md")}"`;
      const text = (one: ReturnType<typeof pool>) =>
        readFileSync(join(one.dir, "plans", "a.md"), "utf8");
      // Edited before the hand-over is written: its worktree, gone from the
      // disk, is made again, and git's hook edits the plan.
      const before = goneIn("Before");
      rmSync(before.tree(1), { recursive: true, force: true });
      onTreeMade(before, edit(before));
      // The gone session's Building line still first, the hand-over is written onto the edit.
      expect(before.queue(["start"])).toContain("was started on: plans/a.md, in executor-1.");
      expect(text(before)).toContain("Edited meanwhile.");
      expect(text(before)).toContain("## Handing over");
      // Its Building line another's by then: left as found, and given back.
      const taken = goneIn("Taken");
      rmSync(taken.tree(1), { recursive: true, force: true });
      const file = join(taken.dir, "plans", "a.md");
      const other = join(taken.dir, ".claude", "other.md");
      writeFileSync(
        other,
        readFileSync(file, "utf8").replace(/session [^\s,]+/, "session other-exec-5678"),
      );
      onTreeMade(taken, `cp "${other}" "${file}"`);
      expect(taken.queue(["start"])).toContain(
        "plans/a.md or executor-1 was taken by another start at this moment",
      );
      expect(text(taken)).toContain("session other-exec-5678");
      expect(text(taken)).not.toContain("## Handing over");
      // Edited after it, as the launch fails: the give-back leaves it.
      const after = goneIn("After");
      const said = after.queue(
        ["start"],
        {},
        wrapClaude(after, `${edit(after)}; echo "Workspace not trusted." >&2; exit 1`),
      );
      expect(said).toContain("was not started: Workspace not trusted");
      expect(text(after)).toContain("## Handing over");
      expect(text(after)).toContain("Edited meanwhile.");
    },
  );

  it(
    "starts a plan deferred with another that changes its file beside it at the reset",
    { timeout: 60_000 },
    () => {
      const one = pool("Shared", {
        "a.md": plan("A", "Change src/x.js."),
        "b.md": plan("B", "Change src/x.js and src/y.js."),
        "c.md": plan("C", "Change src/c.js."),
      });
      reset(one, ["plans/a.md", "plans/b.md", "plans/c.md"]);
      expect(startedBy(one)).toEqual([
        "Shared Executor 1 (lab): plans/a.md in executor-1",
        "Shared Executor 2 (lab): plans/b.md in executor-2",
        "Shared Executor 3 (lab): plans/c.md in executor-3",
      ]);
      expect(one.queue(["list"])).not.toContain("waits on");
    },
  );

  it(
    "goes on at a usage reset past a plan whose file name has a space, and past a number whose idle session refuses",
    { timeout: 60_000 },
    () => {
      const one = pool("Past", {
        "api cleanup.md": plan("A", "Change src/a.js."),
        "b.md": plan("B", "Change src/b.js."),
      });
      one.write([
        {
          sessionId: "past-idle-1",
          name: "Past Executor 9 (lab)",
          kind: "background",
          status: "idle",
          cwd: one.tree(1),
        },
      ]);
      reset(one, ["plans/api cleanup.md", "plans/b.md"]);
      expect(startedBy(one)).toEqual([
        "Past Executor 10 (lab): plans/api cleanup.md in executor-2",
        "Past Executor 11 (lab): plans/b.md in executor-3",
      ]);
    },
  );

  it(
    "starts a plan that changes a file the one in hand changes, and lets another executor's Building line on it through",
    { timeout: 60_000 },
    () => {
      const one = pool("Waits", {
        "a.md": plan("A", "Change src/x.js."),
        "b.md": plan("B", "Change src/x.js and src/y.js."),
        "c.md": plan("C", "Change src/x.js."),
      });
      expect(one.queue(["start", "plans/a.md"])).toContain(
        "was started on: plans/a.md, in executor-1.",
      );
      const [first] = one.read();
      one.building("a.md", first.sessionId);
      expect(one.queue(["start", "plans/b.md"])).toContain(
        "Waits Executor 2 (lab) was started on: plans/b.md, in executor-2.",
      );
      expect(one.read()).toHaveLength(2);
      expect(one.queue(["list"])).not.toContain("waits on");
      // Another executor's Building line on a third plan of that file is let through.
      const other = "pool-other-0000";
      one.write([
        ...one.read(),
        {
          sessionId: other,
          name: "Waits Executor 9",
          kind: "background",
          status: "idle",
          cwd: one.tree(3),
        },
      ]);
      try {
        const edit = one.queue(["tool"], {
          session_id: other,
          agent_type: "workflow:executor",
          cwd: one.tree(3),
          tool_name: "Edit",
          tool_input: {
            file_path: join(one.dir, "plans", "c.md"),
            old_string: "\n\nPlan only",
            new_string: `\n\n## Building, 24 November 2026, session ${other}\n\nPlan only`,
          },
        });
        expect(edit).not.toContain("permissionDecision");
      } finally {
        rmSync(stateFile(other), { force: true });
      }
    },
  );

  it("holds a plan on the plan its header names, and one landing on the topic in hand", () => {
    const at = (path: string, text: string, state = "ready") => ({ path, text, state });
    const a = at(
      "plans/a.md",
      plan("A", "Change src/a.js.", "\n\nLands: topic queue."),
      "building",
    );
    const b = at("plans/b.md", plan("B", "Change src/b.js.", "\n\nLands: topic queue."));
    expect(freePlans([a, b])[0].waitsOn).toEqual({
      path: "plans/a.md",
      why: "the same topic, queue",
    });
    const c = at("plans/c.md", plan("C", "Change src/c.js.", " It rests on plans/d.md."));
    const d = at("plans/d.md", plan("D", "Change src/d.js."));
    const free = freePlans([c, d]);
    expect(free[0].waitsOn).toEqual({ path: "plans/d.md", why: "it rests on it" });
    expect(free[1].waitsOn).toBeNull();
    // Two that name each other hold neither.
    const e = at("plans/e.md", plan("E", "", " With plans/f.md."));
    const f = at("plans/f.md", plan("F", "", " With plans/e.md."));
    expect(freePlans([e, f]).map((p) => p.waitsOn)).toEqual([null, null]);
    // Two of the day's fixes: neither waits on the other, each landing from a
    // branch of its own, but on one it rests on.
    const x = at("plans/x.md", plan("X", "Change src/x.js.", "\n\nLands: fix."), "building");
    const y = at("plans/y.md", plan("Y", "Change src/y.js.", "\n\nLands: fix."));
    expect(freePlans([x, y])[0].waitsOn).toBeNull();
    const z = at(
      "plans/z.md",
      plan("Z", "Change src/z.js.", " It rests on plans/x.md.\n\nLands: fix."),
    );
    expect(freePlans([x, z])[0].waitsOn).toEqual({ path: "plans/x.md", why: "it rests on it" });
    // A file at the repository's root both change holds neither, and a plan
    // resting on a brief waits (Codex C9, C10).
    const r = at("plans/r.md", plan("R", "Change `package.json`."), "building");
    const q = at("plans/q.md", plan("Q", "Change `package.json` too."));
    expect(freePlans([r, q])[0].waitsOn).toBeNull();
    const brief = at("plans/d.md", "# D\n\nBrief for the planner, 24 November 2026.\n", "brief");
    expect(freePlans([c, brief])[0].waitsOn).toEqual({ path: "plans/d.md", why: "it rests on it" });
  });

  it("lets one of two handed plans of a topic go, the one put first, else the earlier", () => {
    const at = (path: string, text: string, state: string, extra: object = {}) => ({
      path,
      text,
      state,
      ...extra,
    });
    const lands = "\n\nLands: topic chat.";
    const one = at("plans/one.md", plan("One", "Change src/one.js.", lands), "handed");
    const two = at("plans/two.md", plan("Two", "Change src/two.js.", lands), "handed");
    const why = "the same topic, chat";
    // Neither put first: the earlier goes, the other waits on it.
    expect(freePlans([one, two]).map((p) => p.waitsOn)).toEqual([
      null,
      { path: "plans/one.md", why },
    ]);
    // The second put first goes, and the first waits on it.
    const put = {
      ...two,
      first: { day: "27 November 2026", time: "00:44", at: 1_795_740_240_000 },
    };
    expect(freePlans([one, put]).map((p) => p.waitsOn)).toEqual([
      { path: "plans/two.md", why },
      null,
    ]);
    // Two of the day's fixes, handed both: both go.
    const x = at("plans/x.md", plan("X", "Change src/x.js.", "\n\nLands: fix."), "handed");
    const y = at("plans/y.md", plan("Y", "Change src/y.js.", "\n\nLands: fix."), "handed");
    expect(freePlans([x, y]).map((p) => p.waitsOn)).toEqual([null, null]);
    // Two handed plans that change one file: both go.
    const f = at("plans/f.md", plan("F", "Change src/x.js."), "handed");
    const g2 = at("plans/g.md", plan("G", "Change src/x.js."), "handed");
    expect(freePlans([f, g2]).map((p) => p.waitsOn)).toEqual([null, null]);
    // A handed plan claimed goes first, and is waited on by the one ahead of it too.
    const claims = { "plans/two.md": { holder: "someone", until: Infinity } };
    expect(freePlans([one, two], { claims }).map((p) => p.waitsOn)).toEqual([
      { path: "plans/two.md", why },
      null,
    ]);
    // The one the other rests on goes first, ahead in the queue or not (Codex C1).
    const rests = at(
      "plans/one.md",
      plan("One", "Change src/one.js.", ` It rests on plans/two.md.${lands}`),
      "handed",
    );
    expect(freePlans([rests, two]).map((p) => p.waitsOn)).toEqual([
      { path: "plans/two.md", why: "it rests on it" },
      null,
    ]);
    // A handed plan and one building of its topic: the handed one still waits.
    const live = at("plans/live.md", plan("Live", "Change src/live.js.", lands), "building");
    expect(freePlans([one, live]).map((p) => p.waitsOn)).toEqual([{ path: "plans/live.md", why }]);
  });

  it("lets one of two claimed plans of a topic go, and a claimed one still waits on one building", () => {
    const at = (path: string, text: string, state: string) => ({ path, text, state });
    const lands = "\n\nLands: topic chat.";
    const why = "the same topic, chat";
    const one = at("plans/one.md", plan("One", "Change src/one.js.", lands), "ready");
    const two = at("plans/two.md", plan("Two", "Change src/two.js.", lands), "ready");
    const hold = { holder: "someone", until: Infinity };
    const both = { "plans/one.md": hold, "plans/two.md": hold };
    // Both claimed: the earlier goes, the later waits on it.
    expect(freePlans([one, two], { claims: both }).map((p) => p.waitsOn)).toEqual([
      null,
      { path: "plans/one.md", why },
    ]);
    // The later put first goes, and the earlier waits on it.
    const put = {
      ...two,
      first: { day: "27 November 2026", time: "12:20", at: 1_795_781_000_000 },
    };
    expect(freePlans([one, put], { claims: both }).map((p) => p.waitsOn)).toEqual([
      { path: "plans/two.md", why },
      null,
    ]);
    // Two of the day's fixes, claimed both: both go.
    const x = at("plans/x.md", plan("X", "Change src/x.js.", "\n\nLands: fix."), "ready");
    const y = at("plans/y.md", plan("Y", "Change src/y.js.", "\n\nLands: fix."), "ready");
    const fixes = { "plans/x.md": hold, "plans/y.md": hold };
    expect(freePlans([x, y], { claims: fixes }).map((p) => p.waitsOn)).toEqual([null, null]);
    // One claimed by this session, one by another: the same order; the
    // other's is not waited on here, since this session's own claim holds nothing.
    expect(
      freePlans([one, two], {
        claims: { "plans/two.md": hold },
        own: { "plans/one.md": hold },
      }).map((p) => p.waitsOn),
    ).toEqual([null, null]);
    // Both claimed at known times: the one claimed first goes, ahead in the
    // queue or not, so a stop judging again the plan it claimed second gives it back.
    const early = { holder: "someone", at: 1000, until: Infinity };
    const late = { holder: "me", at: 2000, until: Infinity };
    expect(
      freePlans([one, two], { claims: { "plans/two.md": early }, own: { "plans/one.md": late } })[0]
        .waitsOn,
    ).toEqual({ path: "plans/two.md", why });
    expect(
      freePlans([one, put], {
        claims: { "plans/one.md": early, "plans/two.md": late },
      }).map((p) => p.waitsOn),
    ).toEqual([null, { path: "plans/one.md", why }]);
    // A claimed plan and one building of its topic: the claimed one waits.
    const live = at("plans/live.md", plan("Live", "Change src/live.js.", lands), "building");
    expect(
      freePlans([one, live], { claims: { "plans/one.md": hold } }).map((p) => p.waitsOn),
    ).toEqual([{ path: "plans/live.md", why }]);
  });

  it("between two handed plans, one held by what it rests on never goes first, and two both claimed fall to the queue's order", () => {
    const at = (path: string, text: string, state: string) => ({ path, text, state });
    const lands = "\n\nLands: topic chat.";
    const why = "the same topic, chat";
    const one = at(
      "plans/one.md",
      plan("One", "Change src/one.js.", ` It rests on plans/c.md.${lands}`),
      "handed",
    );
    const two = at("plans/two.md", plan("Two", "Change src/two.js.", lands), "handed");
    const c = at(
      "plans/c.md",
      plan("C", "Change src/c.js.", " It rests on plans/two.md."),
      "ready",
    );
    expect(freePlans([one, two, c]).map((p) => p.waitsOn)).toEqual([
      { path: "plans/c.md", why: "it rests on it" },
      null,
      { path: "plans/two.md", why: "it rests on it" },
    ]);
    // Both claimed: the earlier goes, the other waits on it.
    const a = at("plans/one.md", plan("One", "Change src/one.js.", lands), "handed");
    const hold = { holder: "someone", until: Infinity };
    const both = { "plans/one.md": hold, "plans/two.md": hold };
    expect(freePlans([a, two], { claims: both }).map((p) => p.waitsOn)).toEqual([
      null,
      { path: "plans/one.md", why },
    ]);
    // A claim counts for the order whoever holds it, own or another's.
    expect(
      freePlans([a, two], {
        claims: { "plans/one.md": hold },
        own: { "plans/two.md": hold },
      }).map((p) => p.waitsOn),
    ).toEqual([null, { path: "plans/one.md", why }]);
    expect(freePlans([a, two], { own: { "plans/two.md": hold } }).map((p) => p.waitsOn)).toEqual([
      { path: "plans/two.md", why },
      null,
    ]);
    // A claimed plan that rests on the other waits on it, and the other goes.
    const rests = at(
      "plans/one.md",
      plan("One", "Change src/one.js.", ` It rests on plans/two.md.${lands}`),
      "handed",
    );
    expect(
      freePlans([rests, two], { claims: { "plans/one.md": hold } }).map((p) => p.waitsOn),
    ).toEqual([{ path: "plans/two.md", why: "it rests on it" }, null]);
  });

  it(
    "starts the first of two handed plans of a topic and lets its Building line through",
    { timeout: 60_000 },
    () => {
      const handed = (title: string) =>
        plan(title, `Change src/${title}.js.`, "\n\nLands: topic chat.").replace(
          "\n\nPlan only",
          "\n\n## Handing over, 27 November 2026\n\nStep in hand: 2.\n\nPlan only",
        );
      const one = pool("Handed", { "one.md": handed("one"), "two.md": handed("two") });
      expect(one.queue(["start", "--dry"])).not.toContain("waits on");
      expect(one.queue(["start"])).toContain("was started on: plans/one.md");
      const [first] = one.read();
      const building = (file: string, id = first.sessionId) =>
        one.queue(["tool"], {
          session_id: id,
          agent_type: "workflow:executor",
          cwd: one.tree(1),
          tool_name: "Edit",
          tool_input: {
            file_path: join(one.dir, "plans", file),
            old_string: "\n\n## Handing over",
            new_string: `\n\n## Building, 27 November 2026, session ${id}\n\n## Handing over`,
          },
        });
      expect(building("two.md")).toContain(
        "plans/two.md waits on plans/one.md (the same topic, chat): leave it, and build what the queue names.",
      );
      expect(building("one.md")).toBe("");
      // Put first after the start claimed one.md: the claim goes first (Codex C2).
      const two = join(one.dir, "plans", "two.md");
      writeFileSync(
        two,
        readFileSync(two, "utf8").replace("# two\n", "# two\n\nFirst: 27 November 2026 06:30.\n"),
      );
      expect(building("one.md")).toBe("");
      expect(building("two.md", "pool-other-0000")).toContain("plans/two.md waits on plans/one.md");
      // Its own claim on one.md orders the two for it too.
      expect(building("two.md")).toContain(
        "plans/two.md waits on plans/one.md (the same topic, chat)",
      );
    },
  );

  it(
    "keeps a Building line a shell command wrote on the first of two handed plans",
    { timeout: 60_000 },
    () => {
      const handed = (title: string) =>
        plan(title, `Change src/${title}.js.`, "\n\nLands: topic chat.").replace(
          "\n\nPlan only",
          "\n\n## Handing over, 27 November 2026\n\nStep in hand: 2.\n\nPlan only",
        );
      const one = pool("Shell", { "one.md": handed("one"), "two.md": handed("two") });
      expect(one.queue(["start"])).toContain("was started on: plans/one.md");
      const [first] = one.read();
      // With no claim, the queue's order alone decides (Codex C3).
      rmSync(join(one.dir, ".claude", "executor.claims.json"), { force: true });
      const file = join(one.dir, "plans", "one.md");
      const line = `## Building, 27 November 2026, session ${first.sessionId}`;
      // The tool hook records the plans' times before the command, as in use.
      one.queue(["tool"], {
        session_id: first.sessionId,
        agent_type: "workflow:executor",
        cwd: one.tree(1),
        tool_name: "Bash",
        tool_input: { command: "cat >> plans/one.md" },
      });
      writeFileSync(
        file,
        readFileSync(file, "utf8").replace("\n\n## Handing over", `\n\n${line}\n\n## Handing over`),
      );
      try {
        one.queue(["wrote"], {
          session_id: first.sessionId,
          agent_type: "workflow:executor",
          cwd: one.tree(1),
          tool_name: "Bash",
          tool_input: { command: "cat >> plans/one.md" },
        });
        expect(readFileSync(file, "utf8")).toContain(line);
      } finally {
        rmSync(stateFile(first.sessionId), { force: true });
      }
    },
  );

  // Two handed plans of the topic chat, one.md before two.md, the first started
  // on one.md and holding its claim.
  const handedPair = (name: string) => {
    const handed = (title: string) =>
      plan(title, `Change src/${title}.js.`, "\n\nLands: topic chat.").replace(
        "\n\nPlan only",
        "\n\n## Handing over, 27 November 2026\n\nStep in hand: 2.\n\nPlan only",
      );
    const one = pool(name, { "one.md": handed("one"), "two.md": handed("two") });
    expect(one.queue(["start"])).toContain("was started on: plans/one.md");
    const [first] = one.read();
    const id: string = first.sessionId;
    const hook = (mode: string, input: object, extra: Record<string, string> = {}) =>
      one.queue(
        [mode],
        { session_id: id, agent_type: "workflow:executor", cwd: one.tree(1), ...input },
        extra,
      );
    // A shell command writing this session's Building line into `file`, with
    // the tool hook before it (`tool` false leaves it out) and the wrote hook after.
    const line = `## Building, 27 November 2026, session ${id}`;
    const shell = (
      file: string,
      { tool = true, extra = {} as Record<string, string>, touch = "" } = {},
    ) => {
      const bash = { tool_name: "Bash", tool_input: { command: `cat >> plans/${file}` } };
      if (tool) hook("tool", bash, extra);
      // The command touches another plan's file too.
      if (touch) utimesSync(join(one.dir, "plans", touch), new Date(), new Date());
      const path = join(one.dir, "plans", file);
      writeFileSync(
        path,
        readFileSync(path, "utf8").replace("\n\n## Handing over", `\n\n${line}\n\n## Handing over`),
      );
      const out = hook("wrote", bash, extra);
      return {
        kept: readFileSync(path, "utf8").includes(line),
        reason: out && JSON.parse(out).reason,
      };
    };
    const putFirst = (file: string, title: string) => {
      const path = join(one.dir, "plans", file);
      writeFileSync(
        path,
        readFileSync(path, "utf8").replace(
          `# ${title}\n`,
          `# ${title}\n\nFirst: 27 November 2026 06:30.\n`,
        ),
      );
    };
    return { one, id, hook, shell, putFirst };
  };
  const twoWaits =
    "plans/two.md waits on plans/one.md (the same topic, chat): leave it, and build what the queue names.";

  it(
    "starts the handed plan that waits on nothing when the earlier one rests on a ready plan resting on it",
    { timeout: 60_000 },
    () => {
      const handed = (title: string, rests = "") =>
        plan(title, `Change src/${title}.js.`, `${rests}\n\nLands: topic chat.`).replace(
          "\n\nPlan only",
          "\n\n## Handing over, 27 November 2026\n\nStep in hand: 2.\n\nPlan only",
        );
      const one = pool("Rests", {
        "one.md": handed("one", " It rests on plans/c.md."),
        "two.md": handed("two"),
        "c.md": plan("c", "Change src/c.js.", " It rests on plans/two.md."),
      });
      expect(one.queue(["start"])).toContain("was started on: plans/two.md");
    },
  );

  it(
    "takes out its own session's line a shell command wrote on the other of two handed plans, and its stop starts the one it claimed",
    { timeout: 60_000 },
    () => {
      const { one, id, shell, putFirst, hook } = handedPair("Own");
      putFirst("two.md", "two");
      try {
        expect(shell("two.md")).toEqual({
          kept: false,
          reason: `${twoWaits} Its Building line was taken out.`,
        });
        writeFileSync(stateFile(id), JSON.stringify({ agent: "executor" }));
        expect(hook("stop", { agent_type: "executor" })).toContain("was started on: plans/one.md");
      } finally {
        rmSync(stateFile(id), { force: true });
      }
    },
  );

  it(
    "a timer's start replacing the session that claimed one of two handed plans starts that one",
    { timeout: 60_000 },
    () => {
      const { one, id, putFirst } = handedPair("Timer");
      putFirst("two.md", "two");
      const log = () =>
        readFileSync(join(one.dir, ".claude", "starts.log"), "utf8")
          .trim()
          .split("\n");
      const claims = () =>
        JSON.parse(readFileSync(join(one.dir, ".claude", "executor.claims.json"), "utf8"));
      const timer = (extra: Record<string, string> = {}) =>
        one.queue(
          ["start", "--timer", String(Date.now()), "--replace", id, "plans/one.md", "plans/two.md"],
          {},
          extra,
        );
      // A launch that fails gives the replaced session its claim back (Codex C1).
      const held = claims()["plans/one.md"];
      expect(held).toBeTruthy();
      const before = log().length;
      timer({ STUB: "untrusted" });
      expect(log()).toHaveLength(before);
      expect(claims()["plans/one.md"]).toEqual(held);
      // Then the timer's start takes the plan it claimed (Codex C3: a new row).
      timer();
      expect(log()).toHaveLength(before + 1);
      expect(JSON.parse(log().at(-1) || "{}").paths).toEqual(["plans/one.md"]);
      // The claim taken over keeps its time.
      expect(claims()["plans/one.md"].at).toBe(held.at);
    },
  );

  it(
    "judges a Building line a shell command wrote with no sessions read as the queue's order gives it",
    { timeout: 60_000 },
    () => {
      const { one, id, shell } = handedPair("Unread");
      rmSync(join(one.dir, ".claude", "executor.claims.json"), { force: true });
      const unread = { WORKFLOW_LIVE: "", WORKFLOW_CLAUDE: "/bin/false" };
      try {
        expect(shell("two.md", { extra: unread })).toEqual({
          kept: false,
          reason: `${twoWaits} Its Building line was taken out.`,
        });
        expect(shell("one.md", { extra: unread }).kept).toBe(true);
      } finally {
        rmSync(stateFile(id), { force: true });
      }
    },
  );

  it(
    "orders a plan whose time before the command is not recorded by its file's time",
    { timeout: 60_000 },
    () => {
      const { one, id, shell } = handedPair("Untimed");
      rmSync(join(one.dir, ".claude", "executor.claims.json"), { force: true });
      try {
        expect(shell("two.md", { tool: false })).toEqual({
          kept: false,
          reason: `${twoWaits} Its Building line was taken out.`,
        });
        // A plan file the command touched keeps its time before it (Codex C2).
        expect(shell("two.md", { touch: "one.md" })).toEqual({
          kept: false,
          reason: `${twoWaits} Its Building line was taken out.`,
        });
      } finally {
        rmSync(stateFile(id), { force: true });
      }
    },
  );

  it(
    "starts no executor when every plan waits, and says what waits on what",
    { timeout: 60_000 },
    () => {
      const one = pool("Only", {
        "live.md": plan("Live", "Change src/live.js.", "\n\nLands: topic chat."),
        "handed.md": plan("Handed", "Change src/handed.js.", "\n\nLands: topic chat.").replace(
          "\n\nPlan only",
          "\n\n## Handing over, 27 November 2026\n\nStep in hand: 2.\n\nPlan only",
        ),
      });
      const id = "pool-live-0000";
      one.write([
        {
          sessionId: id,
          name: "Only Executor 1",
          kind: "background",
          status: "busy",
          cwd: one.tree(1),
        },
      ]);
      one.building("live.md", id);
      expect(one.queue(["start"])).toContain(
        "plans/handed.md waits on plans/live.md (the same topic, chat): it is taken once that one is built.",
      );
      expect(one.read()).toHaveLength(1);
      expect(existsSync(join(one.dir, ".claude", "starts.log"))).toBe(false);
    },
  );

  it("starts number 1 and no other with three free and one plan", () => {
    const one = pool("One", { "a.md": plan("A", "Change src/a.js.") });
    const dry = one.queue(["start", "--dry"]);
    expect(dry).toContain("Would run it in .claude/worktrees/executor-1.");
    expect(dry).not.toContain("executor-2");
    expect(
      takerFor({ path: "plans/a.md", state: "ready" }, { executors: 3, sessions: [] }),
    ).toEqual({ number: 1, session: null });
    // A number a claim names is not free.
    expect(
      takerFor(
        { path: "plans/a.md", state: "ready" },
        {
          executors: 2,
          sessions: [],
          claims: { "plans/x.md": { holder: "abcd1234", number: 1 } },
        },
      ),
    ).toEqual({ number: 2, session: null });
  });

  it(
    "names one plan to one of two executors stopping at one moment",
    { timeout: 60_000 },
    async () => {
      const one = pool("Race", { "a.md": plan("A", "Change src/a.js.") });
      const ids = ["race-exec-1", "race-exec-2"];
      one.write(
        ids.map((sessionId, i) => ({
          sessionId,
          name: `Race Executor ${i + 1} (lab)`,
          kind: "background",
          status: "idle",
          cwd: one.tree(i + 1),
        })),
      );
      for (const id of ids) writeFileSync(stateFile(id), JSON.stringify({ agent: "executor" }));
      const stop = (id: string, n: number) =>
        new Promise<string>((done, fail) => {
          const child = spawn("node", [join(here, "plan-queue.mjs"), "stop"], { env: one.env });
          let out = "";
          child.stdout.on("data", (chunk) => (out += chunk));
          child.on("error", fail);
          child.on("close", () => done(out));
          child.stdin.end(
            JSON.stringify({ session_id: id, agent_type: "executor", cwd: one.tree(n) }),
          );
        });
      try {
        const outs = await Promise.all(ids.map((id, i) => stop(id, i + 1)));
        expect(outs.filter((out) => out.includes("can take it: plans/a.md"))).toHaveLength(1);
        const claims = JSON.parse(
          readFileSync(join(one.dir, ".claude", "executor.claims.json"), "utf8"),
        );
        expect(Object.keys(claims)).toEqual(["plans/a.md"]);
      } finally {
        for (const id of ids) rmSync(stateFile(id), { force: true });
      }
    },
  );

  it(
    "hands over a plan whose executor has no process, names its worktree, and resumes it there",
    { timeout: 60_000 },
    () => {
      const one = pool("Gone", {
        "a.md": plan("A", "Change src/a.js."),
        "b.md": plan("B", "Change src/b.js."),
      });
      one.queue(["start"]);
      one.queue(["start"]);
      const [, second] = one.read();
      one.building("b.md", second.sessionId);
      one.write(
        one
          .read()
          .map((row: { sessionId: string }) =>
            row.sessionId === second.sessionId ? { ...row, status: undefined, pid: 0 } : row,
          ),
      );
      one.lapse("plans/b.md");
      // The fresh executor is prompted to resume it.
      expect(one.queue(["start", "--dry"])).toContain(
        'Resume plans/b.md from its \\"Handing over\\" section.',
      );
      const said = one.queue(["start"]);
      const text = readFileSync(join(one.dir, "plans", "b.md"), "utf8");
      expect(text).toMatch(
        /## Handing over, [^\n]+, by the queue\n\nStep in hand: unknown, [^\n]* in worktree `executor-2`\./,
      );
      expect(said).toContain("was started on: plans/b.md, in executor-2.");
      const started = readFileSync(join(one.dir, ".claude", "starts.log"), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
        .at(-1);
      expect(started.paths).toEqual(["plans/b.md"]);
      // Ended with plans end --now, a fresh executor starts in the ended one's number.
      const [first] = one.read();
      one.building("a.md", first.sessionId);
      const ended = one.queue(["end", first.sessionId, "--now"]);
      expect(ended).toContain("plans/a.md is handed over.");
      expect(ended).toContain("was started on: plans/a.md, in executor-1.");
      expect(readFileSync(join(one.dir, "plans", "a.md"), "utf8")).toContain(
        "in worktree `executor-1` in the middle of its work",
      );
      // A handed plan whose own worktree's executor is at work waits for it.
      const busy = [{ sessionId: "s2", number: 2, status: "busy", on: "plans/c.md" }];
      expect(
        takerFor(
          { path: "plans/b.md", state: "handed", tree: "executor-2" },
          { executors: 3, sessions: busy },
        ),
      ).toBeNull();
      expect(
        endedEdit(
          `# P\n\n## Building, 24 November 2026, session s1\n\nPlan only, 24 November 2026.\n`,
          { sessionId: "s1", branch: "x", tree: "executor-2" },
        ),
      ).toContain("on branch `x` in worktree `executor-2` in the middle of its work");
    },
  );

  // When two executors would take one plan, the live one keeps it.
  it("a second executor's Building line is refused on a plan a live session holds by a short id", () => {
    const one = pool("Short", { "a.md": plan("A", "Change src/a.js.") });
    const holder = "abcd1234-0000-4000-8000-000000000001";
    const other = "ef015678-0000-4000-8000-000000000002";
    one.write(
      [
        [holder, "Short Executor 1 (lab)"],
        [other, "Short Executor 2 (lab)"],
      ].map(([sessionId, name]) => ({
        sessionId,
        name,
        kind: "background",
        status: "busy",
        cwd: one.dir,
      })),
    );
    one.building("a.md", holder.slice(0, 8));
    const file = join(one.dir, "plans", "a.md");
    const at = new Date(statSync(file).mtimeMs).toTimeString().slice(0, 5);
    const edit = (session: string, old_string: string, new_string: string) =>
      JSON.parse(
        one.queue(["tool"], {
          session_id: session,
          agent_type: "workflow:executor",
          cwd: one.dir,
          tool_name: "Edit",
          tool_input: { file_path: file, old_string, new_string },
        }) || "{}",
      );
    const theirs = edit(
      other,
      "\n\nPlan only",
      `\n\n## Building, 25 November 2026, session ${other}\n\nPlan only`,
    );
    expect(theirs.hookSpecificOutput?.permissionDecisionReason).toBe(
      `plans/a.md is Short Executor 1 (lab)'s [abcd1234], taken at ${at}: leave it.`,
    );
    const dry = one.queue(["start", "--dry"]);
    expect(dry.trim()).toBe("Nothing is waiting in the queue.");
    // The short line is read as the holder's: its Building line on a second
    // plan is refused as one too many, not let through as on a plan nobody holds.
    writeFileSync(join(one.dir, "plans", "b.md"), plan("B", "Change src/b.js."));
    const second = JSON.parse(
      one.queue(["tool"], {
        session_id: holder,
        agent_type: "workflow:executor",
        cwd: one.dir,
        tool_name: "Edit",
        tool_input: {
          file_path: join(one.dir, "plans", "b.md"),
          old_string: "\n\nPlan only",
          new_string: `\n\n## Building, 25 November 2026, session ${holder}\n\nPlan only`,
        },
      }) || "{}",
    );
    expect(second.hookSpecificOutput?.permissionDecisionReason).toBe(
      "plans/b.md is not taken: this session is building plans/a.md, and an executor builds one plan or one group at a time.",
    );
    // The session the line shortens corrects its own line, and nothing is refused.
    const own = edit(holder, `session ${holder.slice(0, 8)}\n`, `session ${holder}\n`);
    expect(own.hookSpecificOutput?.permissionDecision).not.toBe("deny");
  });

  // A start that saw no row yet claims the plan for the session's name, and
  // that session's line is its own.
  it("a session started under a name claim writes its own Building line", () => {
    const one = pool("Named", { "a.md": plan("A", "Change src/a.js.") });
    const started = "abcd1234-0000-4000-8000-000000000001";
    const other = "ef015678-0000-4000-8000-000000000002";
    const name = "Workflow Executor 9 (host)";
    one.write(
      [
        [started, name],
        [other, "Workflow Executor 10 (host)"],
      ].map(([sessionId, n]) => ({
        sessionId,
        name: n,
        kind: "background",
        status: "busy",
        cwd: one.dir,
      })),
    );
    const at = Date.now();
    writeFileSync(
      join(one.dir, ".claude", "executor.claims.json"),
      JSON.stringify({
        "plans/a.md": { holder: `name:${name}`, name, at, until: at + 30 * 60_000 },
      }),
    );
    const file = join(one.dir, "plans", "a.md");
    const edit = (session: string) =>
      JSON.parse(
        one.queue(["tool"], {
          session_id: session,
          agent_type: "workflow:executor",
          cwd: one.dir,
          tool_name: "Edit",
          tool_input: {
            file_path: file,
            old_string: "\n\nPlan only",
            new_string: `\n\n## Building, 26 November 2026, session ${session}\n\nPlan only`,
          },
        }) || "{}",
      );
    expect(edit(other).hookSpecificOutput?.permissionDecisionReason).toBe(
      `plans/a.md is ${name}'s [abcd1234], taken at ${new Date(at).toTimeString().slice(0, 5)}: leave it.`,
    );
    expect(edit(started).hookSpecificOutput?.permissionDecision).not.toBe("deny");
    // Stopped before its line, it is named the plan it was started on, now
    // claimed under its id, and not a plan that changes what that one changes (Codex C1, C2).
    writeFileSync(join(one.dir, "plans", "b.md"), plan("B", "Change src/a.js."));
    writeFileSync(stateFile(started), JSON.stringify({ agent: "executor" }));
    try {
      const stopped = JSON.parse(
        one.queue(["stop"], { session_id: started, agent_type: "executor", cwd: one.dir }) || "{}",
      );
      expect(stopped.reason).toContain(
        "A plan is waiting and this session can take it: plans/a.md",
      );
      expect(
        JSON.parse(readFileSync(join(one.dir, ".claude", "executor.claims.json"), "utf8"))[
          "plans/a.md"
        ].holder,
      ).toBe(started);
    } finally {
      rmSync(stateFile(started), { force: true });
      rmSync(stateFile(other), { force: true });
    }
  });

  // When the Stop hook retires a session whose Building line still holds a plan
  // (here one the listing no longer shows, so the hook reads no plan of its),
  // then the plan's Handing over section is written, with the branch, the
  // worktree, the unpushed commits and the uncommitted files, before the
  // executor started next in that worktree is given it to resume; and when the
  // section cannot be written, the session is not retired and nothing is
  // started.
  it(
    "a session retired at a stop with its Building line standing hands its plan over before the next executor starts in its worktree",
    { timeout: 60_000 },
    () => {
      const one = pool(
        "Retire",
        {
          "held.md": plan("Held", "Change src/held.js."),
          "next.md": plan("Next", "Change src/next.js."),
        },
        "executors: 1\n",
      );
      expect(one.queue(["start", "plans/held.md"])).toContain(
        "Retire Executor 1 (lab) was started on: plans/held.md, in executor-1.",
      );
      const [row] = one.read();
      const id = row.sessionId;
      one.building("held.md", id);
      const file = join(one.dir, "plans", "held.md");
      writeFileSync(
        file,
        `${readFileSync(file, "utf8")}\n## Built, 3 December 2026\n\nPushed to test as commit @@SHA@@.\n`,
      );
      g(one.tree(1), "switch", "-q", "-c", "held-work");
      writeFileSync(join(one.tree(1), "held.js"), "1\n");
      g(one.tree(1), "add", "held.js");
      g(one.tree(1), "commit", "-q", "-m", "WIP: the held work");
      writeFileSync(join(one.tree(1), "fix.js"), "2\n");
      const transcript = join(one.dir, "held.jsonl");
      writeFileSync(
        transcript,
        `${JSON.stringify({
          type: "assistant",
          timestamp: new Date().toISOString(),
          message: { usage: { input_tokens: 10, cache_read_input_tokens: 470_000 } },
        })}\n`,
      );
      writeFileSync(stateFile(id), JSON.stringify({ agent: "executor" }));
      // The listing no longer shows it, so its Building line reads stale.
      one.write([]);
      const stop = () =>
        one.queue(["stop"], {
          session_id: id,
          agent_type: "executor",
          cwd: one.tree(1),
          transcript_path: transcript,
        });
      try {
        // The plan cannot be written: not retired, nothing started, and the
        // stop held for the session to write the section (/code-review).
        if (process.getuid?.() !== 0) {
          chmodSync(join(one.dir, "plans"), 0o555);
          let refused = "";
          try {
            refused = stop();
          } finally {
            chmodSync(join(one.dir, "plans"), 0o755);
          }
          expect(JSON.parse(refused)).toMatchObject({ decision: "block" });
          expect(JSON.parse(refused).reason).toContain(
            "Not retired yet: the hand-over of plans/held.md could not be written",
          );
          expect(one.read()).toEqual([]);
          expect(JSON.parse(readFileSync(stateFile(id), "utf8")).retired).not.toBe(true);
          expect(readFileSync(file, "utf8")).not.toContain("## Handing over");
        }
        const said = stop();
        const text = readFileSync(file, "utf8");
        expect(text).not.toContain("## Building,");
        expect(text).toContain(
          `## Handing over, ${today()}, retired by the Stop hook\n\nStep in hand: unknown, session ${id} was retired at a stop (its context is 470k tokens`,
        );
        expect(text).toContain("on branch `held-work` in worktree `executor-1`");
        expect(text).toMatch(/Commits not pushed:\n\n- [0-9a-f]{7,} WIP: the held work\n/);
        expect(text).toContain("- `?? fix.js`");
        // After the header paragraph, as every hand-over goes, and the draft renamed.
        expect(text.indexOf("## Handing over")).toBeLessThan(text.indexOf('## Draft of "Built"'));
        expect(text).not.toMatch(/^## Built/m);
        // Started next in executor-1, on the handed plan, to resume it there.
        expect(said).toContain("Retired: its context is 470k tokens");
        expect(said).toContain("was started on: plans/held.md");
        const [next] = one.read();
        expect(realpathSync(next.cwd)).toBe(realpathSync(one.tree(1)));
        expect(one.queue(["list"])).toMatch(/plans\/held\.md[^\n]*(?:handed|Retire Executor)/);
        // The uncommitted file is still there for it.
        expect(existsSync(join(one.tree(1), "fix.js"))).toBe(true);
      } finally {
        rmSync(stateFile(id), { force: true });
      }
    },
  );

  // A start reads its own output, never another's.
  it("two overlapping starts each read their own output", { timeout: 60_000 }, async () => {
    const one = pool("Overlap", {
      "a.md": plan("A", "Change src/a.js."),
      "b.md": plan("B", "Change src/b.js."),
    });
    const env = {
      ...one.env,
      STUB: "backgrounded",
      // Each start's session by its worktree.
      STUB_BG_IDS: JSON.stringify({ "executor-1": "1111aaaa", "executor-2": "2222bbbb" }),
    };
    const children: ReturnType<typeof spawn>[] = [];
    const begin = (path: string) => {
      const child = spawn("node", [join(here, "plan-queue.mjs"), "start", path], { env });
      children.push(child);
      let said = "";
      child.stdout.on("data", (chunk) => (said += chunk));
      child.stdin.end();
      return new Promise<string>((done) => child.on("close", () => done(said)));
    };
    const claims = () => {
      try {
        return JSON.parse(readFileSync(join(one.dir, ".claude", "executor.claims.json"), "utf8"));
      } catch {
        return {};
      }
    };
    let saidA = "";
    let saidB = "";
    try {
      const first = begin("plans/a.md");
      // The second starts while the first still waits on its session's row.
      const by = Date.now() + 20_000;
      while (!claims()["slot:1"] && Date.now() < by) await new Promise((r) => setTimeout(r, 100));
      expect(claims()["slot:1"]).toBeTruthy();
      const second = begin("plans/b.md");
      [saidA, saidB] = await Promise.all([first, second]);
    } finally {
      // A failed wait leaves no start running beside the rest of the suite.
      for (const child of children) if (child.exitCode === null) child.kill();
    }
    expect(saidA).not.toContain("was not started");
    expect(saidB).not.toContain("was not started");
    expect(saidA).toContain("Overlap Executor 1 (lab) was started on: plans/a.md, in executor-1.");
    expect(saidB).toContain("Overlap Executor 2 (lab) was started on: plans/b.md, in executor-2.");
    expect(claims()["plans/a.md"].holder).toBe("1111aaaa");
    expect(claims()["plans/b.md"].holder).toBe("2222bbbb");
  });

  // A start holds its name until it is logged, so a second start at the same
  // moment numbers past it.
  it(
    "two overlapping starts get two names, and each claims its plan for its own session",
    { timeout: 60_000 },
    async () => {
      const one = pool("Overlap", {
        "a.md": plan("A", "Change src/a.js."),
        "b.md": plan("B", "Change src/b.js."),
      });
      const ids = {
        "executor-1": "1111aaaa-0000-4000-8000-000000000001",
        "executor-2": "2222bbbb-0000-4000-8000-000000000002",
      };
      // Each session's row is listed six seconds after its launch, inside
      // launch's ten, so the second numbers while the first is unlisted.
      const env = { ...one.env, STUB_ROW_AFTER: "6000", STUB_BG_IDS: JSON.stringify(ids) };
      const children: ReturnType<typeof spawn>[] = [];
      const begin = (path: string) => {
        const child = spawn("node", [join(here, "plan-queue.mjs"), "start", path], { env });
        children.push(child);
        let said = "";
        child.stdout.on("data", (chunk) => (said += chunk));
        child.stdin.end();
        return new Promise<string>((done) => child.on("close", () => done(said)));
      };
      const claims = () => {
        try {
          return JSON.parse(readFileSync(join(one.dir, ".claude", "executor.claims.json"), "utf8"));
        } catch {
          return {};
        }
      };
      let saidA = "";
      let saidB = "";
      try {
        const first = begin("plans/a.md");
        const by = Date.now() + 20_000;
        while (!claims()["slot:1"] && Date.now() < by) await new Promise((r) => setTimeout(r, 100));
        expect(claims()["slot:1"]).toBeTruthy();
        const second = begin("plans/b.md");
        [saidA, saidB] = await Promise.all([first, second]);
      } finally {
        for (const child of children) if (child.exitCode === null) child.kill();
      }
      expect(saidA).toContain(
        "Overlap Executor 1 (lab) was started on: plans/a.md, in executor-1.",
      );
      expect(saidB).toContain(
        "Overlap Executor 2 (lab) was started on: plans/b.md, in executor-2.",
      );
      expect(claims()["plans/a.md"].holder).toBe(ids["executor-1"]);
      expect(claims()["plans/b.md"].holder).toBe(ids["executor-2"]);
      const logged = readFileSync(join(one.dir, ".claude", "starts.log"), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line).name);
      expect(logged.sort()).toEqual(["Overlap Executor 1 (lab)", "Overlap Executor 2 (lab)"]);
      expect(existsSync(join(one.dir, ".claude", "starts.log.names.json"))).toBe(false);
    },
  );

  it("a planner start beside an executor start keeps its own number", { timeout: 30_000 }, () => {
    const one = pool("Overlap", { "a.md": plan("A", "Change src/a.js.") });
    writeFileSync(
      join(one.dir, "plans", "q.md"),
      "# Q\n\nBrief for the planner, 26 November 2026.\n\n## What was asked\n\nA question.\n",
    );
    const names = join(one.dir, ".claude", "starts.log.names.json");
    // Another start, at work this moment, holds the first executor's name.
    writeFileSync(
      names,
      JSON.stringify({ "Overlap Executor 1 (lab)": { pid: 999999, at: Date.now() } }),
    );
    const planner = one.queue(["start", "--agent", "planner", "plans/q.md"]);
    expect(planner).toContain("Overlap Planner 1 (lab) was started on: plans/q.md.");
    const executor = one.queue(["start", "plans/a.md"]);
    expect(executor).toContain(
      "Overlap Executor 2 (lab) was started on: plans/a.md, in executor-1.",
    );
    // Each start let its own name go; the other start's is left to it.
    expect(Object.keys(JSON.parse(readFileSync(names, "utf8")))).toEqual([
      "Overlap Executor 1 (lab)",
    ]);
  });

  it("a held name lapses after two minutes", { timeout: 30_000 }, () => {
    const one = pool("Overlap", { "a.md": plan("A", "Change src/a.js.") });
    const names = join(one.dir, ".claude", "starts.log.names.json");
    writeFileSync(
      names,
      JSON.stringify({
        "Overlap Executor 1 (lab)": { pid: 999999, at: Date.now() - 3 * 60_000 },
      }),
    );
    expect(one.queue(["start", "plans/a.md"])).toContain(
      "Overlap Executor 1 (lab) was started on: plans/a.md, in executor-1.",
    );
    expect(existsSync(names)).toBe(false);
  });

  // A crashed holder's guard is removed at ten seconds, and a start waits
  // twelve for it, so it never goes on unheld.
  it("a start waits out a crashed holder's guard and holds its name", { timeout: 60_000 }, () => {
    const one = pool("Guard", { "a.md": plan("A", "Change src/a.js.") });
    const names = join(one.dir, ".claude", "starts.log.names.json");
    const guard = `${names}.guard`;
    // Written now, it is removed ten seconds on: a start that gave up at three
    // went on unheld, however long it took to reach the guard.
    writeFileSync(guard, "999999");
    writeFileSync(
      names,
      JSON.stringify({ "Guard Executor 1 (lab)": { pid: 999999, at: Date.now() } }),
    );
    expect(one.queue(["start", "plans/a.md"])).toContain(
      "Guard Executor 2 (lab) was started on: plans/a.md, in executor-1.",
    );
    expect(existsSync(guard)).toBe(false);
    expect(Object.keys(JSON.parse(readFileSync(names, "utf8")))).toEqual([
      "Guard Executor 1 (lab)",
    ]);
  });

  // A failed launch may still bring its session up under the name, so the name
  // lapses with its span.
  it("a start whose launch fails keeps its name for two minutes", { timeout: 60_000 }, () => {
    const one = pool("Overlap", { "a.md": plan("A", "Change src/a.js.") });
    const names = join(one.dir, ".claude", "starts.log.names.json");
    const held = () => Object.keys(JSON.parse(readFileSync(names, "utf8")));
    const refused = one.queue(["start", "plans/a.md"], {}, { STUB: "untrusted" });
    expect(refused).toContain("Overlap Executor 1 (lab) was not started: Workspace not trusted");
    expect(held()).toEqual(["Overlap Executor 1 (lab)"]);
    expect(one.queue(["start", "plans/a.md"])).toContain(
      "Overlap Executor 2 (lab) was started on: plans/a.md, in executor-1.",
    );
    expect(held()).toEqual(["Overlap Executor 1 (lab)"]);
  });

  it("a session that comes up late shares no name", { timeout: 90_000 }, async () => {
    const one = pool("Late", { "a.md": plan("A", "Change src/a.js.") });
    const names = join(one.dir, ".claude", "starts.log.names.json");
    // The launcher says nothing, and its session is listed twenty seconds on.
    const late = one.queue(
      ["start", "plans/a.md"],
      {},
      { STUB_SILENT: "1", STUB_ROW_AFTER: "20000" },
    );
    expect(late).toContain(
      "Late Executor 1 (lab) was started, but has not appeared in claude agents after ten seconds",
    );
    expect(Object.keys(JSON.parse(readFileSync(names, "utf8")))).toEqual(["Late Executor 1 (lab)"]);
    expect(one.queue(["start", "plans/a.md"])).toContain(
      "Late Executor 2 (lab) was started on: plans/a.md, in executor-1.",
    );
    const by = Date.now() + 30_000;
    while (one.read().length < 2 && Date.now() < by) await new Promise((r) => setTimeout(r, 500));
    expect(
      one
        .read()
        .map((row: { name: string }) => row.name)
        .sort(),
    ).toEqual(["Late Executor 1 (lab)", "Late Executor 2 (lab)"]);
  });

  // A start that finds its name on another session, one a start that holds no
  // name launched, stops its own.
  const pair = (extra: Record<string, string> = {}) => {
    const one = pool("Pair", { "a.md": plan("A", "Change src/a.js.") });
    const said = one.queue(
      ["start", "plans/a.md"],
      {},
      { STUB: "backgrounded", STUB_OTHER: "c9937a5b-0000", ...extra },
    );
    const claude = join(one.dir, ".claude");
    const claims = existsSync(join(claude, "executor.claims.json"))
      ? JSON.parse(readFileSync(join(claude, "executor.claims.json"), "utf8"))
      : {};
    expect(claims["plans/a.md"]).toBeUndefined();
    expect(existsSync(join(claude, "starts.log"))).toBe(false);
    expect(
      Object.keys(JSON.parse(readFileSync(join(claude, "starts.log.names.json"), "utf8"))),
    ).toEqual(["Pair Executor 1 (lab)"]);
    expect(
      one
        .read()
        .filter((row: { name: string }) => row.name === "Pair Executor 1 (lab)")
        .map((row: { sessionId: string }) => row.sessionId),
    ).toEqual(["c9937a5b-0000"]);
    expect(readdirSync(claude).filter((f) => /^executor\..*\.started$/.test(f))).toEqual([]);
    return { one, said, claude };
  };
  const taken =
    "Pair Executor 1 (lab) was taken by another start at this moment, whose session is [c9937a5b]; ";

  it("a start whose name another session took stops its own", { timeout: 30_000 }, () => {
    const { said, claude } = pair();
    expect(said).toContain(
      `${taken}this start's own [1234abcd] was stopped, and plans shows the queue.`,
    );
    expect(readFileSync(join(claude, "stops.log"), "utf8")).toBe("1234abcd\n");
  });

  // The clash is read in every checkout, and the claim goes to the row of the
  // start's own id.
  it("a start sees a clash with another checkout's session", { timeout: 30_000 }, () => {
    const { said, claude } = pair({ STUB_OTHER_CWD: temp("pair-other-checkout-") });
    expect(said).toContain(
      `${taken}this start's own [1234abcd] was stopped, and plans shows the queue.`,
    );
    expect(readFileSync(join(claude, "stops.log"), "utf8")).toBe("1234abcd\n");
  });

  it(
    "a confirmed start claims for its own row, not one listed after it",
    { timeout: 30_000 },
    () => {
      const one = pool("Pair", { "a.md": plan("A", "Change src/a.js.") });
      const row = (sessionId: string) => ({
        sessionId,
        name: "Pair Executor 1 (lab)",
        kind: "background",
        status: "busy",
        cwd: one.dir,
      });
      const own = "1234abcd-0000-4000-8000-000000000001";
      const said = one.queue(
        ["start", "plans/a.md"],
        {},
        {
          STUB: "backgrounded",
          STUB_LATER: JSON.stringify([row("9999ffff-0000-4000-8000-000000000002"), row(own)]),
        },
      );
      expect(said).toContain("Pair Executor 1 (lab) was started on: plans/a.md, in executor-1.");
      const claims = JSON.parse(
        readFileSync(join(one.dir, ".claude", "executor.claims.json"), "utf8"),
      );
      expect(claims["plans/a.md"].holder).toBe(own);
    },
  );

  it(
    "a row listed before the launcher speaks is not taken as the start's own",
    { timeout: 30_000 },
    () => {
      const { said, claude } = pair({ STUB_BG_AFTER: "3000" });
      expect(said).toContain(
        `${taken}this start's own [1234abcd] was stopped, and plans shows the queue.`,
      );
      expect(readFileSync(join(claude, "stops.log"), "utf8")).toBe("1234abcd\n");
    },
  );

  it("a warning before the launcher's line is not taken as its word", { timeout: 30_000 }, () => {
    const { said } = pair({ STUB_BG_AFTER: "3000", STUB_WARNING: "A newer version is available." });
    expect(said).toContain(
      `${taken}this start's own [1234abcd] was stopped, and plans shows the queue.`,
    );
  });

  it("a stopped row of the name is not another start's", { timeout: 60_000 }, () => {
    const one = pool("Pair", { "a.md": plan("A", "Change src/a.js.") });
    const said = one.queue(
      ["start", "plans/a.md"],
      {},
      { STUB: "backgrounded", STUB_OTHER: "c9937a5b-0000", STUB_OTHER_STOPPED: "1" },
    );
    expect(said).toContain("Pair Executor 1 (lab) was started on: plans/a.md, in executor-1.");
    expect(existsSync(join(one.dir, ".claude", "stops.log"))).toBe(false);
  });

  it(
    "a session that cannot be stopped is named with the command that ends it",
    { timeout: 60_000 },
    () => {
      const { said } = pair({ WORKFLOW_STOP_LOG: "", STUB_STOP_FAILS: "1" });
      expect(said).toContain(
        `${taken}this start's own [1234abcd] could not be stopped: end it with plans end 1234abcd --now.`,
      );
    },
  );

  it("nextName numbers one above the highest of its kind and project", () => {
    const at = { project: "Docs", machine: "lab" };
    expect(nextName("executor", { ...at, names: [] })).toBe("Docs Executor 1 (lab)");
    expect(
      nextName("executor", { ...at, names: ["Docs Executor 1 (lab)", "Docs Executor 3 (lab)"] }),
    ).toBe("Docs Executor 4 (lab)");
    // Another project's and another kind's names are not counted.
    expect(
      nextName("executor", {
        ...at,
        names: ["Web Executor 7 (lab)", "Docs Planner 5 (lab)", "Docs Assistant", ""],
      }),
    ).toBe("Docs Executor 1 (lab)");
    expect(nextName("planner", { ...at, names: ["Docs Planner 5 (lab)"] })).toBe(
      "Docs Planner 6 (lab)",
    );
    // A name with no machine, as the old log has, is counted.
    expect(nextName("executor", { ...at, names: ["Docs Executor 2"] })).toBe(
      "Docs Executor 3 (lab)",
    );
  });

  // A start's claim holds the launched session's id, and a name claim reads as
  // its session's everywhere.
  it(
    "a start confirmed only by claude --bg's line claims the plan for the printed id",
    { timeout: 30_000 },
    () => {
      const one = pool("Printed", { "a.md": plan("A", "Change src/a.js.") });
      const said = one.queue(["start"], {}, { STUB: "backgrounded" });
      expect(said).toContain("Printed Executor 1 (lab) was started on: plans/a.md, in executor-1.");
      const claims = () =>
        JSON.parse(readFileSync(join(one.dir, ".claude", "executor.claims.json"), "utf8"));
      expect(claims()["plans/a.md"].holder).toBe("1234abcd");
      const at = new Date(claims()["plans/a.md"].at).toTimeString().slice(0, 5);
      // Not listed yet, the claim holds: no other start takes the plan.
      expect(one.queue(["start", "--dry"]).trim()).toBe(
        `plans/a.md is Printed Executor 1 (lab)'s [1234abcd], taken at ${at}: leave it.`,
      );
      const started = "1234abcd-0000-4000-8000-000000000001";
      const other = "ef015678-0000-4000-8000-000000000002";
      one.write(
        [
          [started, "Printed Executor 1 (lab)"],
          [other, "Printed Executor 2 (lab)"],
        ].map(([sessionId, name]) => ({
          sessionId,
          name,
          kind: "background",
          status: "busy",
          cwd: one.dir,
        })),
      );
      const file = join(one.dir, "plans", "a.md");
      const edit = (session: string) =>
        JSON.parse(
          one.queue(["tool"], {
            session_id: session,
            agent_type: "workflow:executor",
            cwd: one.dir,
            tool_name: "Edit",
            tool_input: {
              file_path: file,
              old_string: "\n\nPlan only",
              new_string: `\n\n## Building, 26 November 2026, session ${session}\n\nPlan only`,
            },
          }) || "{}",
        );
      expect(edit(other).hookSpecificOutput?.permissionDecisionReason).toBe(
        `plans/a.md is Printed Executor 1 (lab)'s [1234abcd], taken at ${at}: leave it.`,
      );
      expect(edit(started).hookSpecificOutput?.permissionDecision).not.toBe("deny");
      // A row whose agent id is the printed one holds it too, whatever its session id (Codex C1).
      const agent = "c41d0000-0000-4000-8000-000000000003";
      one.write([
        {
          sessionId: agent,
          id: "1234abcd",
          name: "Printed Executor 1 (lab)",
          kind: "background",
          status: "busy",
          cwd: one.dir,
        },
        {
          sessionId: other,
          name: "Printed Executor 2 (lab)",
          kind: "background",
          status: "busy",
          cwd: one.dir,
        },
      ]);
      expect(edit(agent).hookSpecificOutput?.permissionDecision).not.toBe("deny");
      expect(edit(other).hookSpecificOutput?.permissionDecision).toBe("deny");
      // A claim under a whole id no row lists ends at once: only a printed id waits for its row (Codex C6).
      const now = Date.now();
      writeFileSync(
        join(one.dir, ".claude", "executor.claims.json"),
        JSON.stringify({
          "plans/a.md": {
            holder: "dead0000-0000-4000-8000-000000000009",
            name: "Gone",
            at: now,
            until: now + 30 * 60_000,
          },
        }),
      );
      expect(edit(other).hookSpecificOutput?.permissionDecision).not.toBe("deny");
    },
  );

  it("takerFor reads an idle executor holding a name claim as holding it", () => {
    const sessions = [
      {
        sessionId: "abcd1234-0000-4000-8000-000000000001",
        name: "Taker Executor 1 (lab)",
        number: 1,
        status: "idle",
      },
    ];
    const claims = {
      "plans/a.md": { holder: "name:Taker Executor 1 (lab)", name: "Taker Executor 1 (lab)" },
    };
    const b = { path: "plans/b.md", state: "ready" };
    expect(takerFor(b, { executors: 1, sessions, claims })).toBeNull();
    expect(takerFor(b, { executors: 2, sessions, claims })).toEqual({ number: 2, session: null });
    // Held by a start of its id, as claude --bg prints it, it is held as well.
    expect(
      takerFor(b, { executors: 1, sessions, claims: { "plans/a.md": { holder: "abcd1234" } } }),
    ).toBeNull();
    // Another session's name claim leaves it free.
    expect(
      takerFor(b, {
        executors: 1,
        sessions,
        claims: { "plans/a.md": { holder: "name:Taker Executor 2 (lab)" } },
      }),
    ).toEqual({ number: 1, session: sessions[0] });
  });

  it("replacing a session releases its name claim", { timeout: 30_000 }, () => {
    const one = pool("Replace", { "a.md": plan("A", "Change src/a.js.") });
    const old = "abcd1234-0000-4000-8000-000000000001";
    const name = "Replace Executor 1 (lab)";
    one.write([{ sessionId: old, name, kind: "background", status: "idle", cwd: one.tree(1) }]);
    const at = Date.now();
    writeFileSync(
      join(one.dir, ".claude", "executor.claims.json"),
      JSON.stringify({
        "plans/a.md": { holder: `name:${name}`, name, at, until: at + 30 * 60_000 },
      }),
    );
    const said = one.queue(["start", "plans/a.md", "--replace", old]);
    expect(said).toContain("was started on: plans/a.md, in executor-1.");
    const fresh = one.read().find((row: { sessionId: string }) => row.sessionId !== old);
    expect(
      JSON.parse(readFileSync(join(one.dir, ".claude", "executor.claims.json"), "utf8"))[
        "plans/a.md"
      ].holder,
    ).toBe(fresh.sessionId);
  });

  describe("a claim ends with its holder retired", () => {
    const old = "abcd1234-0000-4000-8000-000000000003";
    /** Two ready plans, plans/a.md first in the queue, and an idle executor 1; `retired`, its state, with plans/a.md claimed for it. */
    const retiring = (name: string, retired: boolean) => {
      const one = pool(
        name,
        { "a.md": plan("A", "Change src/a.js."), "b.md": plan("B", "Change src/b.js.") },
        "executors: 2\n",
      );
      const chat = `${name} Executor 1 (lab)`;
      one.write([
        { sessionId: old, name: chat, kind: "background", status: "idle", cwd: one.tree(1) },
      ]);
      const at = Date.now() - 5 * 60_000;
      if (retired)
        writeFileSync(
          join(one.dir, ".claude", "executor.claims.json"),
          JSON.stringify({
            "plans/a.md": { holder: old, name: chat, at, until: at + 30 * 60_000 },
          }),
        );
      writeFileSync(stateFile(old), JSON.stringify({ agent: "executor", retired }));
      return { ...one, at };
    };

    it(
      "a stop that retires its session and starts nothing leaves it no claim",
      { timeout: 60_000 },
      () => {
        const one = retiring("Leaves", false);
        // Another start takes number 1 between this stop's start's read and its claim.
        const file = join(one.dir, ".claude", "executor.claims.json");
        const take = join(one.dir, ".claude", "take.cjs");
        const slot = { holder: `start:${process.pid}`, name: "Leaves Executor 9 (lab)" };
        writeFileSync(
          take,
          `const fs = require("node:fs");
const claims = JSON.parse(fs.readFileSync(${JSON.stringify(file)}, "utf8"));
const now = Date.now();
claims["slot:1"] = { ...${JSON.stringify(slot)}, at: now, until: now + 1_800_000 };
fs.writeFileSync(${JSON.stringify(file)}, JSON.stringify(claims));
`,
        );
        onTreeMade(one, `node "${take}"`);
        const transcript = join(one.dir, "old.jsonl");
        writeFileSync(
          transcript,
          `${JSON.stringify({
            type: "assistant",
            timestamp: new Date().toISOString(),
            message: { usage: { input_tokens: 10, cache_read_input_tokens: 470_000 } },
          })}\n`,
        );
        try {
          const said = one.queue(["stop"], {
            session_id: old,
            agent_type: "executor",
            cwd: one.tree(1),
            transcript_path: transcript,
          });
          expect(said).toContain("Retired: its context is 470k tokens");
          expect(said).toContain("but no executor was started: ");
          expect(said).toContain(
            "plans/a.md or executor-1 was taken by another start at this moment",
          );
          expect(JSON.parse(readFileSync(stateFile(old), "utf8")).retired).toBe(true);
          const holders = Object.values(claimsIn(one)).map(
            (held) => (held as { holder: string }).holder,
          );
          expect(holders).toEqual([slot.holder]);
          expect(one.queue(["start"])).toContain("was started on: plans/a.md, in executor-2.");
        } finally {
          rmSync(stateFile(old), { force: true });
        }
      },
    );

    it(
      "a plan claimed for a retired chat is listed as free and started on",
      { timeout: 60_000 },
      () => {
        const one = retiring("Free", true);
        try {
          const listed = one.queue(["list"]);
          expect(listed).toMatch(/plans\/a\.md +Plan only/);
          expect(listed).not.toContain("takes it, since");
          expect(one.queue(["start"])).toContain("was started on: plans/a.md, in executor-");
        } finally {
          rmSync(stateFile(old), { force: true });
        }
      },
    );

    it(
      "the start that replaces a retired session takes its claim over with its time",
      { timeout: 60_000 },
      () => {
        const one = retiring("Over", true);
        try {
          expect(one.queue(["start", "--replace", old, "plans/a.md"])).toContain(
            "was started on: plans/a.md, in executor-1.",
          );
          const fresh = one.read().find((row: { sessionId: string }) => row.sessionId !== old);
          expect(claimsIn(one)["plans/a.md"]).toMatchObject({
            holder: fresh.sessionId,
            at: one.at,
          });
        } finally {
          rmSync(stateFile(old), { force: true });
        }
      },
    );

    it(
      "a start that fails gives the plan back to the session it replaced only when that one is not retired",
      { timeout: 60_000 },
      () => {
        for (const retired of [false, true]) {
          const one = retiring(retired ? "Drops" : "Keeps", true);
          writeFileSync(stateFile(old), JSON.stringify({ agent: "executor", retired }));
          try {
            expect(
              one.queue(["start", "--replace", old, "plans/a.md"], {}, { STUB: "untrusted" }),
            ).toContain("was not started");
            expect(claimsIn(one)["plans/a.md"]?.holder).toBe(retired ? undefined : old);
          } finally {
            rmSync(stateFile(old), { force: true });
          }
        }
      },
    );
  });

  it("a name claim's refusal shows no name in the id's place", () => {
    const one = pool("Bracket", { "a.md": plan("A", "Change src/a.js.") });
    const other = "ef015678-0000-4000-8000-000000000002";
    const name = "Bracket Executor 9 (host)";
    const rows = [
      {
        sessionId: other,
        name: "Bracket Executor 10 (host)",
        kind: "background",
        status: "busy",
        cwd: one.dir,
      },
    ];
    one.write(rows);
    const at = Date.now();
    writeFileSync(
      join(one.dir, ".claude", "executor.claims.json"),
      JSON.stringify({
        "plans/a.md": { holder: `name:${name}`, name, at, until: at + 30 * 60_000 },
      }),
    );
    const hhmm = new Date(at).toTimeString().slice(0, 5);
    const edit = () =>
      JSON.parse(
        one.queue(["tool"], {
          session_id: other,
          agent_type: "workflow:executor",
          cwd: one.dir,
          tool_name: "Edit",
          tool_input: {
            file_path: join(one.dir, "plans", "a.md"),
            old_string: "\n\nPlan only",
            new_string: `\n\n## Building, 26 November 2026, session ${other}\n\nPlan only`,
          },
        }) || "{}",
      );
    // No row has the name: no brackets.
    expect(edit().hookSpecificOutput?.permissionDecisionReason).toBe(
      `plans/a.md is ${name}'s, taken at ${hhmm}: leave it.`,
    );
    // A row has it: its id, at eight.
    one.write([
      ...rows,
      {
        sessionId: "abcd1234-0000-4000-8000-000000000001",
        name,
        kind: "background",
        status: "busy",
        cwd: one.dir,
      },
    ]);
    expect(edit().hookSpecificOutput?.permissionDecisionReason).toBe(
      `plans/a.md is ${name}'s [abcd1234], taken at ${hhmm}: leave it.`,
    );
  });

  it("refuses a Building line on a built plan and lists it once, under Built", () => {
    const one = pool("Built", {
      "a.md": `${plan("A", "Change src/a.js.")}\n## Built, ${today()}\n\nCommit \`0123abcd\` on test.\n`,
    });
    const id = "built-exec-0000";
    one.write([
      {
        sessionId: id,
        name: "Built Executor 1 (lab)",
        kind: "background",
        status: "busy",
        cwd: one.tree(1),
      },
    ]);
    const file = join(one.dir, "plans", "a.md");
    const out = JSON.parse(
      one.queue(["tool"], {
        session_id: id,
        agent_type: "workflow:executor",
        cwd: one.tree(1),
        tool_name: "Edit",
        tool_input: {
          file_path: file,
          old_string: "\n\nPlan only",
          new_string: `\n\n## Building, 24 November 2026, session ${id}\n\nPlan only`,
        },
      }),
    );
    expect(out.hookSpecificOutput.permissionDecisionReason).toBe(
      'plans/a.md is built already: its "Built" section stands.',
    );
    const listed = one.queue(["list"]);
    expect(listed.match(/plans\/a\.md/g)).toHaveLength(1);
    expect(listed).toMatch(/Built today\n  plans\/a\.md/);
    rmSync(stateFile(id), { force: true });
  });

  it("starts none while every executor is at work, and says the first to finish takes it", () => {
    const one = pool("Full", { "x.md": plan("X", "Change src/x.js.") });
    one.write(
      [1, 2, 3].map((n) => ({
        sessionId: `full-${n}`,
        name: `Full Executor ${n} (lab)`,
        kind: "background",
        status: "busy",
        cwd: one.tree(n),
      })),
    );
    expect(one.queue(["start", "plans/x.md"])).toContain(
      "All 3 executors are at work (Full Executor 1 (lab), Full Executor 2 (lab), Full Executor 3 (lab)): the first to finish takes plans/x.md.",
    );
  });

  it("reads one executor, number 1, with no executors line, and says a value that is no whole number", () => {
    expect(executorsOf(undefined)).toBe(1);
    expect(executorsOf(3)).toBe(3);
    const one = pool("Plain", { "a.md": plan("A", "Change src/a.js.") }, "");
    expect(one.queue(["start", "--dry"])).toContain(
      "Would run it in .claude/worktrees/executor-1.",
    );
    expect(one.queue(["list"])).toContain("The executor: none alive; 1 plan ready");
    const bad = pool("Bad", {}, "executors: 0\n");
    let said = "";
    try {
      bad.queue(["check"]);
    } catch (error) {
      said = String((error as { stdout?: string }).stdout || "");
    }
    expect(said).toContain("executors: 0 is no whole number of 1 or more.");
  });

  it("plans check lints the catalogue of the worktree it is run in, and the checkout's from the checkout", () => {
    // Inherited: one beside the checkout, and one in it that git does not
    // carry into a worktree; both are the checkout's from the worktree too.
    const shared = temp("lint-shared-");
    writeFileSync(join(shared, "a.md"), "- `s` **Shared.** (Javi, 2026-10-21)\n");
    const one = pool(
      "Lint",
      {},
      `catalogue: docs/decisions.md\ninherits:\n  - ../${basename(shared)}\n  - local\n`,
    );
    mkdirSync(join(one.dir, "local"));
    writeFileSync(join(one.dir, "local", "a.md"), "- `l` **Local.** (Javi, 2026-10-21)\n");
    mkdirSync(join(one.dir, "docs"));
    writeFileSync(join(one.dir, "docs", "decisions.md"), "- `x` **One.** (Javi, 2026-10-21)\n");
    g(one.dir, "add", "docs");
    g(one.dir, "commit", "-q", "-m", "two");
    g(one.dir, "worktree", "add", "-q", "--detach", one.tree(1));
    writeFileSync(
      join(one.tree(1), "docs", "decisions.md"),
      "- `x` **One.** (Javi, 2026-10-21)\n- **No tier.**\n",
    );
    const check = (cwd: string) => {
      try {
        const out = execFileSync("node", [join(here, "plan-queue.mjs"), "check"], {
          cwd,
          encoding: "utf8",
          env: one.env,
        });
        return { out, code: 0 };
      } catch (error) {
        const e = error as { stdout: string; status: number };
        return { out: e.stdout, code: e.status };
      }
    };
    const inTree = check(one.tree(1));
    expect(inTree.code).toBe(1);
    expect(inTree.out).toContain("docs/decisions.md: no tier and date: **No tier.**");
    expect(inTree.out).not.toContain("no such catalogue");
    expect(inTree.out).toContain("4 entries in 3 files, 1 fault.");
    const inCheckout = check(one.dir);
    expect(inCheckout.code).toBe(0);
    expect(inCheckout.out).not.toContain("no tier and date");
    expect(inCheckout.out).toContain("3 entries in 3 files, no faults.");
  });

  /**
   * **A heavy step takes a slot**: `plans hold` started in the background in a
   * pool, its command a shell line that appends its start and end to one log.
   */
  const holding = (front: string, name = "Hold", log = "") => {
    const one = pool(name, {}, `executors: 3\n${front}`);
    log ||= join(one.dir, "steps.log");
    const lines = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);
    const hold = (
      tag: string,
      args: string[],
      { seconds = 1, extra = {} as Record<string, string> } = {},
    ) => {
      const child = spawn(
        "node",
        [
          join(here, "plan-queue.mjs"),
          "hold",
          ...args,
          "--",
          "sh",
          "-c",
          `echo start ${tag} >> '${log}'; sleep ${seconds}; echo end ${tag} >> '${log}'`,
        ],
        { env: { ...one.env, WORKFLOW_HOLD_POLL: "200", ...extra }, detached: true },
      );
      let err = "";
      child.stderr.on("data", (chunk) => (err += chunk));
      const done = new Promise<{ code: number | null; err: string }>((resolve) =>
        child.on("exit", (code) => resolve({ code, err })),
      );
      return { child, done, said: () => err };
    };
    const until = async (ok: () => boolean, ms = 10_000) => {
      const end = Date.now() + ms;
      while (!ok()) {
        if (Date.now() > end) throw new Error(`timed out; log: ${lines().join(" | ")}`);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    const waiting = (pid: number | undefined) =>
      existsSync(join(one.dir, ".claude", `executor.wait.browser.${pid}.json`));
    /** Kills a `plans hold` and the command's own process group, as a machine's kill of both would. */
    const kill = (child: ReturnType<typeof spawn>) => {
      const slots = readdirSync(join(one.dir, ".claude")).filter((f) =>
        f.startsWith("executor.hold."),
      );
      for (const file of slots) {
        const held = JSON.parse(readFileSync(join(one.dir, ".claude", file), "utf8"));
        if (held.pid === child.pid && held.group) process.kill(-held.group, "SIGKILL");
      }
      process.kill(-(child.pid as number), "SIGKILL");
    };
    return { ...one, log, lines, hold, until, waiting, kill };
  };

  it("runs a second step on a resource of one slot only after the first has ended", async () => {
    const one = holding("resources:\n  browser: 1\n");
    const a = one.hold("a", ["browser"]);
    await one.until(() => one.lines().includes("start a"));
    const b = one.hold("b", ["browser"]);
    await Promise.all([a.done, b.done]);
    expect(one.lines()).toEqual(["start a", "end a", "start b", "end b"]);
    expect((await b.done).err).toMatch(
      /^Waiting for browser: 1 of 1 taken \(pid \d+, since \d\d:\d\d\), 0 ahead\.\nbrowser is free: running sh -c /,
    );
  });

  it("runs two steps at once on a resource of two slots, and the third waits", async () => {
    const one = holding("resources:\n  browser: 2\n");
    const a = one.hold("a", ["browser"], { seconds: 2 });
    const b = one.hold("b", ["browser"], { seconds: 2 });
    await one.until(() => one.lines().length >= 2);
    const c = one.hold("c", ["browser"]);
    await Promise.all([a.done, b.done, c.done]);
    const lines = one.lines();
    expect(lines.slice(0, 2).sort()).toEqual(["start a", "start b"]);
    expect(lines[2]).toMatch(/^end [ab]$/);
    expect(lines.indexOf("start c")).toBeGreaterThan(2);
  });

  it("runs the step that began waiting first first", async () => {
    const one = holding("resources:\n  browser: 1\n");
    const a = one.hold("a", ["browser"], { seconds: 2 });
    await one.until(() => one.lines().includes("start a"));
    const b = one.hold("b", ["browser"]);
    await one.until(() => one.waiting(b.child.pid));
    const c = one.hold("c", ["browser"]);
    await Promise.all([a.done, b.done, c.done]);
    expect(one.lines()).toEqual(["start a", "end a", "start b", "end b", "start c", "end c"]);
  });

  it(
    "starts the next waiting step within ten seconds of the holder being killed",
    { timeout: 40_000 },
    async () => {
      const one = holding("resources:\n  browser: 1\n");
      const a = one.hold("a", ["browser"], { seconds: 30 });
      await one.until(() => one.lines().includes("start a"));
      // The queue's own five seconds between looks, not the tests' faster one.
      const b = one.hold("b", ["browser"], { extra: { WORKFLOW_HOLD_POLL: "" } });
      await one.until(() => one.waiting(b.child.pid));
      one.kill(a.child);
      const killed = Date.now();
      await one.until(() => one.lines().includes("start b"), 10_000);
      expect(Date.now() - killed).toBeLessThan(10_000);
      expect((await b.done).code).toBe(0);
    },
  );

  it("keeps the slot taken while the command runs, its plans hold process killed alone", async () => {
    const one = holding("resources:\n  browser: 1\n");
    const a = one.hold("a", ["browser"], { seconds: 2 });
    await one.until(() => one.lines().includes("start a"));
    const b = one.hold("b", ["browser"]);
    await one.until(() => one.waiting(b.child.pid));
    process.kill(a.child.pid as number, "SIGKILL");
    await b.done;
    expect(one.lines()).toEqual(["start a", "end a", "start b", "end b"]);
  });

  it("exits with the command's code, the command's output its own", () => {
    const one = holding("resources:\n  browser: 1\n");
    const done = spawnSync(
      "node",
      [join(here, "plan-queue.mjs"), "hold", "browser", "--", "sh", "-c", "echo out; exit 3"],
      { env: one.env, encoding: "utf8" },
    );
    expect(done.status).toBe(3);
    expect(done.stdout).toBe("out\n");
    expect(done.stderr).toBe("");
    expect(readdirSync(join(one.dir, ".claude")).filter((f) => f.includes(".hold."))).toEqual([]);
  });

  it("holds a resource named as an object's own key, constructor, as any other", () => {
    const one = holding("resources:\n  browser: 1\n");
    const done = spawnSync(
      "node",
      [join(here, "plan-queue.mjs"), "hold", "constructor", "--", "sh", "-c", "echo ran"],
      { env: one.env, encoding: "utf8" },
    );
    expect(done.status).toBe(0);
    expect(done.stdout).toBe("ran\n");
  });

  it("gives a name the project file does not give one slot", async () => {
    const one = holding("resources:\n  browser: 2\n");
    const a = one.hold("a", ["gpu"], { seconds: 2 });
    await one.until(() => one.lines().includes("start a"));
    const b = one.hold("b", ["gpu"]);
    await Promise.all([a.done, b.done]);
    expect(one.lines()).toEqual(["start a", "end a", "start b", "end b"]);
    expect((await b.done).err).toContain(
      `Waiting for gpu: 1 of 1 taken (pid ${a.child.pid}, since`,
    );
  });

  it("exits 75 and runs nothing when no slot comes free in the wait", async () => {
    const one = holding("resources:\n  browser: 1\n");
    const a = one.hold("a", ["browser"], { seconds: 10 });
    await one.until(() => one.lines().includes("start a"));
    const b = one.hold("b", ["browser", "--wait", "0.05"]);
    const { code, err } = await b.done;
    expect(code).toBe(75);
    expect(err).toMatch(
      new RegExp(
        `\\nNo slot of browser came free in 0\\.05 minutes \\(pid ${a.child.pid}, since \\d\\d:\\d\\d\\): nothing was run\\.\\n$`,
      ),
    );
    expect(one.lines()).toEqual(["start a"]);
    expect(one.waiting(b.child.pid)).toBe(false);
    one.kill(a.child);
  });

  it("lists the resource's line under the executors and the executors' words on their rows", async () => {
    const one = holding("resources:\n  browser: 1\n");
    one.write(
      [2, 3].map((n) => ({
        sessionId: `hold-${n}`,
        name: `Hold Executor ${n} (lab)`,
        kind: "background",
        status: "busy",
        cwd: one.tree(n),
      })),
    );
    const a = one.hold("a", ["browser"], { seconds: 10, extra: { WORKFLOW_EXECUTOR: "2" } });
    await one.until(() => one.lines().includes("start a"));
    const b = one.hold("b", ["browser"], { extra: { WORKFLOW_EXECUTOR: "3" } });
    await one.until(() => one.waiting(b.child.pid));
    const listed = one.queue(["list"]);
    for (const child of [a.child, b.child]) one.kill(child);
    expect(listed).toMatch(
      /\n  2  Hold Executor 2 \(lab\) \[hold-2\], busy, [^\n]*, running browser\n/,
    );
    expect(listed).toMatch(
      /\n  3  Hold Executor 3 \(lab\) \[hold-3\], busy, [^\n]*, waiting for browser\n/,
    );
    expect(listed).toMatch(
      /\nbrowser: 1 of 1 taken \(executor 2, since \d\d:\d\d\), 1 waiting \(executor 3, since \d\d:\d\d\)\n/,
    );
  });

  // `machine` is every project's, one slot in the data folder.
  it("a step waits for the machine's slot while another project's step holds it", async () => {
    const shared = { WORKFLOW_DATA: temp("machine-data-") };
    const acme = holding("", "Acme");
    const workflow = holding("", "Workflow", acme.log);
    // Long enough for the list to be read under load while it holds.
    const a = acme.hold("a", ["machine"], {
      seconds: 10,
      extra: { ...shared, WORKFLOW_EXECUTOR: "2" },
    });
    await acme.until(() => acme.lines().includes("start a"));
    const b = workflow.hold("b", ["machine"], { extra: { ...shared, WORKFLOW_EXECUTOR: "1" } });
    await acme.until(() =>
      existsSync(join(shared.WORKFLOW_DATA, `executor.wait.machine.${b.child.pid}.json`)),
    );
    // This project's own executors 1 and 2: the other project's executor 2 is not this one's.
    workflow.write(
      [1, 2].map((n) => ({
        sessionId: `machine-${n}`,
        name: `Workflow Executor ${n} (lab)`,
        kind: "background",
        status: "busy",
        cwd: workflow.tree(n),
      })),
    );
    const listed = workflow.queue(["list"], {}, shared);
    await Promise.all([a.done, b.done]);
    expect(listed).toMatch(
      /\n  1  Workflow Executor 1 \(lab\) \[[^\]]+\], busy, [^\n]*, waiting for machine\n/,
    );
    expect(listed).toMatch(
      /\n  2  Workflow Executor 2 \(lab\) \[[^\]]+\], busy(?:(?!running machine)[^\n])*\n/,
    );
    expect(acme.lines()).toEqual(["start a", "end a", "start b", "end b"]);
    expect(listed).toMatch(
      /\nmachine: 1 of 1 taken \(executor 2 in Acme, since \d\d:\d\d\), 1 waiting \(executor 1 in Workflow, since \d\d:\d\d\)\n/,
    );
    expect(listed).not.toContain("running machine");
    expect((await b.done).err).toMatch(
      /^Waiting for machine: 1 of 1 taken \(executor 2 in Acme, since \d\d:\d\d\), 0 ahead\.\n/,
    );
    // Nothing of the machine's is in either checkout.
    for (const one of [acme, workflow])
      expect(readdirSync(join(one.dir, ".claude")).filter((f) => f.includes(".machine."))).toEqual(
        [],
      );
  });

  // The machine's option gives its slots, to every project's queue.
  it("runs three steps at once where the machine's machine_slots option is 3, and the fourth waits", async () => {
    const shared = {
      WORKFLOW_DATA: temp("machine-three-"),
      CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS: "3",
    };
    const acme = holding("", "Acme");
    const workflow = holding("", "Workflow", acme.log);
    // Long enough for the fourth to wait, and the list to be read, under load while all three hold.
    const held = { seconds: 10 };
    const a = acme.hold("a", ["machine"], {
      ...held,
      extra: { ...shared, WORKFLOW_EXECUTOR: "1" },
    });
    const b = acme.hold("b", ["machine"], {
      ...held,
      extra: { ...shared, WORKFLOW_EXECUTOR: "2" },
    });
    const c = workflow.hold("c", ["machine"], {
      ...held,
      extra: { ...shared, WORKFLOW_EXECUTOR: "1" },
    });
    await acme.until(() => ["a", "b", "c"].every((tag) => acme.lines().includes(`start ${tag}`)));
    const d = workflow.hold("d", ["machine"], { extra: { ...shared, WORKFLOW_EXECUTOR: "2" } });
    await acme.until(() =>
      existsSync(join(shared.WORKFLOW_DATA, `executor.wait.machine.${d.child.pid}.json`)),
    );
    const listed = workflow.queue(["list"], {}, shared);
    await Promise.all([a.done, b.done, c.done, d.done]);
    const lines = acme.lines();
    expect(lines.slice(0, 3).sort()).toEqual(["start a", "start b", "start c"]);
    // The fourth starts only once one of the three has ended.
    expect(lines.indexOf("start d")).toBeGreaterThan(
      Math.min(...["a", "b", "c"].map((tag) => lines.indexOf(`end ${tag}`))),
    );
    expect(listed).toMatch(
      /\nmachine: 3 of 3 taken \([^\n]*\), 1 waiting \(executor 2 in Workflow, /,
    );
    expect((await d.done).err).toMatch(/^Waiting for machine: 3 of 3 taken \(/);
    expect(readdirSync(shared.WORKFLOW_DATA).filter((f) => f.includes(".machine."))).toEqual([]);
  });

  /** A machine of three slots with a load a test sets as it goes. */
  const loaded = (name: string, load: string) => {
    const data = temp(`${name}-`);
    const file = join(data, "load");
    const set = (value: string) => writeFileSync(file, value);
    set(load);
    const extra = {
      WORKFLOW_DATA: data,
      WORKFLOW_LOAD: file,
      CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS: "3",
    };
    const waits = (pid: number | undefined) =>
      existsSync(join(data, `executor.wait.machine.${pid}.json`));
    return { extra, set, waits, data };
  };
  const cores = availableParallelism();

  it("a second heavy step waits while the machine is busy, and runs once the load falls", async () => {
    const one = holding("", "Acme");
    const { extra, set, waits } = loaded("load-falls", "10000");
    const a = one.hold("a", ["machine"], {
      seconds: 10,
      extra: { ...extra, WORKFLOW_EXECUTOR: "2" },
    });
    await one.until(() => one.lines().includes("start a"));
    const b = one.hold("b", ["machine"], { extra: { ...extra, WORKFLOW_EXECUTOR: "1" } });
    await one.until(() => waits(b.child.pid));
    const listed = one.queue(["list"], {}, extra);
    const late = await one.hold("late", ["machine", "--wait", "0"], { extra }).done;
    expect(late.code).toBe(75);
    expect(late.err).toMatch(
      /\nAfter 0 minutes a slot of machine is free, but the load average is \d+: this command starts once it is under \d+ \(this machine has \d+ cores\)\. Nothing was run\.\n$/,
    );
    expect(one.lines()).toEqual(["start a"]);
    const number = String.raw`1000\d|100[1-9]\d`;
    expect(listed).toMatch(
      new RegExp(
        String.raw`\nmachine: 1 of 3 taken \(executor 2 in Acme, since \d\d:\d\d\), 1 waiting \(executor 1 in Acme, since \d\d:\d\d\); a slot is free, but the load average is (${number}): the waiting command starts once it is under ${cores} \(this machine has ${cores} cores\)\n`,
      ),
    );
    set("0");
    await Promise.all([a.done, b.done]);
    // It ran beside the first, not after it.
    expect(one.lines().slice(0, 2)).toEqual(["start a", "start b"]);
    expect((await b.done).err).toMatch(
      new RegExp(
        String.raw`^Waiting for machine: 1 of 3 taken \(executor 2 in Acme, since \d\d:\d\d\), 0 ahead\. A slot is free, but the load average is (${number}): this command starts once it is under ${cores} \(this machine has ${cores} cores\)\.\nmachine is free: running `,
      ),
    );
  });

  it("a waiting heavy step follows plans option max_load with no restart", async () => {
    const one = holding("", "Acme");
    const { extra, waits } = loaded("option-load", "10000");
    const a = one.hold("a", ["machine"], { seconds: 15, extra });
    await one.until(() => one.lines().includes("start a"));
    const b = one.hold("b", ["machine"], { extra });
    // Its line said, so the limit it names is the one before the change.
    await one.until(() => b.said().includes("Waiting for machine: "));
    one.queue(["option", "max_load", "5000"], {}, extra);
    const listed = one.queue(["list"], {}, extra);
    expect(listed).toMatch(
      /\nmachine: 1 of 3 taken [^\n]*; a slot is free, but the load average is \d+: the waiting command starts once it is under 5000 \(this machine's max_load\)\n/,
    );
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(waits(b.child.pid)).toBe(true);
    const late = await one.hold("late", ["machine", "--wait", "0"], { extra }).done;
    expect(late.err).toMatch(
      /, but the load average is \d+: this command starts once it is under 5000 \(this machine's max_load\)\. Nothing was run\.\n$/,
    );
    one.queue(["option", "max_load", "20000"], {}, extra);
    await Promise.all([a.done, b.done]);
    // It ran beside the first, by its own next look.
    expect(one.lines().slice(0, 2)).toEqual(["start a", "start b"]);
    expect((await b.done).err).toMatch(
      new RegExp(
        String.raw`^Waiting for machine: [^\n]* once it is under ${cores} \(this machine has ${cores} cores\)\.\nmachine is free: running `,
      ),
    );
  });

  it("a waiting heavy step runs when the one before it ends, whatever the load", async () => {
    const one = holding("", "Acme");
    const { extra, waits, data } = loaded("load-stays", "10000");
    const a = one.hold("a", ["machine"], { seconds: 2, extra });
    await one.until(() => one.lines().includes("start a"));
    const b = one.hold("b", ["machine"], { extra });
    await one.until(() => waits(b.child.pid));
    // The oldest goes first: a later one never takes the place the load holds.
    const c = one.hold("c", ["machine"], { extra });
    await Promise.all([a.done, b.done, c.done]);
    expect(one.lines()).toEqual(["start a", "end a", "start b", "end b", "start c", "end c"]);
    // Each leaves its record; one over five minutes old goes at the next look.
    const records = () => readdirSync(data).filter((file) => file.startsWith("executor.done."));
    expect(records()).toHaveLength(3);
    const first = join(data, records()[0]);
    writeFileSync(first, JSON.stringify({ start: 0, end: Date.now() - 6 * 60_000 }));
    await one.hold("d", ["machine"], { seconds: 0, extra }).done;
    expect(existsSync(first)).toBe(false);
    expect(records()).toHaveLength(3);
  });

  it("the first heavy step runs whatever the load", async () => {
    const one = holding("", "Acme");
    const { extra } = loaded("load-first", "10000");
    const { code, err } = await one.hold("a", ["machine"], { seconds: 0, extra }).done;
    expect(code).toBe(0);
    expect(err).toBe("");
    expect(one.lines()).toEqual(["start a", "end a"]);
  });

  it("counts a heavy step just started or ended in the load", () => {
    const now = 1_766_600_000_000;
    const at = { cores: 16, most: 3, now };
    expect(settledLoad({ ...at, load: 2, running: [now, now] })).toBeCloseTo(12.67, 2);
    const ended = [{ start: now - 600_000, end: now }];
    expect(settledLoad({ ...at, load: 17, ended })).toBeCloseTo(11.67, 2);
    expect(settledLoad({ ...at, load: 0, running: [now - 60_000] })).toBeCloseTo(1.96, 2);
    expect(settledLoad({ ...at, load: 2, ended })).toBe(0);
  });

  it("plans option changes the machine's slots with no restart", async () => {
    const one = holding("", "Acme");
    const { extra, waits } = loaded("option-slots", "0");
    expect(one.queue(["option", "machine_slots", "2"], {}, extra)).toBe(
      "At most 2 heavy commands (test runs, builds) now run at once on this machine, all its projects counted together (machine_slots); before, 3. Nothing that is running is stopped.\n",
    );
    expect(one.queue(["list"], {}, extra)).toMatch(/\nmachine: 0 of 2 taken, 0 waiting\n/);
    const a = one.hold("a", ["machine"], { seconds: 10, extra });
    const b = one.hold("b", ["machine"], { seconds: 10, extra });
    await one.until(() => one.lines().length === 2);
    const c = one.hold("c", ["machine"], { extra });
    await one.until(() => waits(c.child.pid));
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(waits(c.child.pid)).toBe(true);
    expect(one.queue(["option", "machine_slots", "--unset"], {}, extra)).toBe(
      "machine_slots is no longer set by the plans option command on this machine. It is now 3, from the environment variable CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS.\n",
    );
    await Promise.all([a.done, b.done, c.done]);
    expect(one.lines()[2]).toBe("start c");
    expect((await c.done).err).toMatch(
      /^Waiting for machine: 2 of 2 taken \([^\n]*\), 0 ahead\.\n/,
    );
  });

  it("plans option reads, sets and refuses", () => {
    const one = pool("Option", {});
    const nothing = {
      WORKFLOW_DATA: temp("option-"),
      HOME: temp("option-home-"),
      CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS: "",
      CLAUDE_PLUGIN_OPTION_EXECUTORS: "",
      CLAUDE_PLUGIN_OPTION_MAX_LOAD: "",
    };
    const option = (args: string[], extra: Record<string, string> = {}) =>
      one.queue(["option", ...args], {}, { ...nothing, ...extra }).trimEnd();
    const given = { CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS: "3" };
    expect(option([])).toBe(
      `machine_slots: 1, since nothing sets it\nexecutors: not set, so each project's .claude/workflow.md decides\nmax_load: ${cores}, the number of cores, since nothing sets it\nsecond_machine: not set, so every heavy command runs here`,
    );
    expect(option(["machine_slots"])).toBe("1");
    expect(option(["executors"])).toBe("0");
    expect(option(["executors", "2"])).toBe(
      "At most 2 executors now run at once in each project's queue on this machine (executors); before, each project's .claude/workflow.md decided. Nothing that is running is stopped.",
    );
    expect(option(["machine_slots", "2"], given)).toContain("(machine_slots); before, 3. ");
    expect(option(["machine_slots"], given)).toBe("2");
    expect(option([], given)).toBe(
      `machine_slots: 2, set by the plans option command (otherwise 3, from the environment variable CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS)\nexecutors: 2, set by the plans option command (otherwise each project's .claude/workflow.md decides)\nmax_load: ${cores}, the number of cores, since nothing sets it\nsecond_machine: not set, so every heavy command runs here`,
    );
    expect(option(["machine_slots", "--unset"])).toBe(
      "machine_slots is no longer set by the plans option command on this machine. It is now 1, since nothing sets it.",
    );
    expect(option(["executors", "--unset"])).toBe(
      "executors is no longer set by the plans option command on this machine. Each project's .claude/workflow.md now decides how many executors its queue runs.",
    );
    expect(option([], given)).toContain(
      "machine_slots: 3, from the environment variable CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS\n",
    );
    const third = (extra: Record<string, string> = {}) => option([], extra).split("\n")[2];
    const load = { CLAUDE_PLUGIN_OPTION_MAX_LOAD: "24" };
    const goes = (n: number) =>
      `While one heavy command (a test run, a build) runs, the next starts only when the load average is under ${n}. In a project, the same goes for the next executor while one is at work. Nothing that is running is stopped.`;
    expect(option(["max_load"])).toBe(String(cores));
    expect(third(load)).toBe(
      "max_load: 24, from the environment variable CLAUDE_PLUGIN_OPTION_MAX_LOAD",
    );
    expect(option(["max_load", "20"], given)).toBe(
      `max_load is now 20; before, it was ${cores}, the number of cores. ${goes(20)}`,
    );
    // With one slot the limit moves the executors' starts alone.
    expect(option(["max_load", "24"])).toBe(
      "max_load is now 24; before, it was 20. This machine runs one heavy command (a test run, a build) at a time, whatever the load; plans option machine_slots changes that. In a project, while one executor is at work, the next starts only when the load average is under 24. Nothing that is running is stopped.",
    );
    expect(option(["max_load"])).toBe("24");
    expect(third()).toBe(
      `max_load: 24, set by the plans option command (otherwise ${cores}, the number of cores)`,
    );
    const gone = "max_load is no longer set by the plans option command on this machine. It is now";
    expect(option(["max_load", "--unset"])).toBe(
      `${gone} ${cores}, the number of cores, since nothing sets it.`,
    );
    expect(option(["max_load", "--unset"], load)).toBe(
      `${gone} 24, from the environment variable CLAUDE_PLUGIN_OPTION_MAX_LOAD.`,
    );
    for (const args of [
      ["max_load", "0"],
      ["max_load", "1.5"],
      ["slots", "2"],
      ["executors", "0"],
      ["executors", "two"],
      ["executors", "2", "3"],
    ]) {
      const done = spawnSync("node", [join(here, "plan-queue.mjs"), "option", ...args], {
        encoding: "utf8",
        env: { ...one.env, ...nothing },
      });
      expect(done.status).toBe(2);
      expect(done.stderr).toContain(
        "plans option takes machine_slots, executors or max_load and a whole number of 1 or more, second_machine and one word (an ssh destination), or any of them and --unset; given nothing, it prints all four.\n",
      );
    }
    expect(option(["executors"])).toBe("0");
  });

  /**
   * **A second machine**: a project that names how its commands run there, a
   * machine whose option names `lab`, and in place of `ssh` a script that logs
   * each call, drops the options and the destination and runs the rest in
   * `home`; the look's answer is the file `load`, and the file `ssh.sh` runs
   * before each other call. `busy` takes this machine's one slot until `end`.
   */
  const second = (
    name: string,
    key = "second_machine:\n  run: sh run.sh\n  back:\n    - out/\n",
  ) => {
    const one = holding(key, name);
    const home = temp("second-home-");
    const at = temp("second-");
    const log = join(at, "ssh.log");
    writeFileSync(join(at, "load"), "0.50 0.40 0.30 1/200 999\n4\n");
    writeFileSync(
      join(at, "ssh"),
      `#!/bin/sh
while [ "$1" = -o ]; do shift 2; done
shift
printf '%s\\n' "$*" | head -n 1 >> '${log}'
cd '${home}'
case "$*" in "cat /proc/loadavg"*) [ -f '${at}/load' ] || exit 255; cat '${at}/load'; exit ;; esac
[ -f '${at}/ssh.sh' ] && . '${at}/ssh.sh'
exec sh -c "$*"
`,
      { mode: 0o755 },
    );
    writeFileSync(join(one.dir, "run.sh"), 'mark=there "$@"\n');
    const extra = {
      WORKFLOW_DATA: temp("second-data-"),
      WORKFLOW_SSH: join(at, "ssh"),
      CLAUDE_PLUGIN_OPTION_SECOND_MACHINE: "lab",
    };
    const calls = () =>
      existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : ([] as string[]);
    /** `plans hold machine` run in the project's folder, the command a shell line. */
    const start = (line: string, flags: string[] = [], more: Record<string, string> = {}) => {
      const child = spawn(
        "node",
        [join(here, "plan-queue.mjs"), "hold", "machine", ...flags, "--", "sh", "-c", line],
        { cwd: one.dir, env: { ...one.env, WORKFLOW_HOLD_POLL: "200", ...extra, ...more } },
      );
      let out = "";
      let err = "";
      child.stdout.on("data", (chunk) => (out += chunk));
      child.stderr.on("data", (chunk) => (err += chunk));
      const done = new Promise<{ code: number | null; out: string; err: string }>((resolve) =>
        child.on("close", (code) => resolve({ code, out, err })),
      );
      return { child, done };
    };
    const busy = async () => {
      const free = join(at, "free");
      const holder = start(
        `echo held >> '${at}/held'; while [ ! -f '${free}' ]; do sleep 0.1; done`,
        ["--here"],
      );
      await one.until(() => existsSync(join(at, "held")));
      return async () => {
        writeFileSync(free, "");
        await holder.done;
      };
    };
    // The one worktree there, its name marked with a hash of its path.
    const runs = join(home, "workflow-runs", "lab", name);
    const there = () => {
      const [only, ...others] = existsSync(runs) ? readdirSync(runs) : [];
      expect(others).toEqual([]);
      return only ? join(runs, only) : "";
    };
    const slot = join(extra.WORKFLOW_DATA, "executor.hold.second-machine.1.json");
    return { ...one, at, home, there, extra, calls, start, busy, slot };
  };
  const going = (words: string) =>
    `Running sh -c ${words} on the second machine, on a copy of this folder. Its output is printed when it ends.\n`;

  it("a heavy step runs here while this machine is not busy", async () => {
    const one = second("Quiet");
    const { code, out, err } = await one.start('echo "mark $mark"').done;
    expect({ code, out, err }).toEqual({ code: 0, out: "mark \n", err: "" });
    expect(one.calls()).toEqual([]);
  });

  it(
    "a heavy step runs on the second machine while this one is busy",
    { timeout: 30_000 },
    async () => {
      const one = second("Away");
      const end = await one.busy();
      const line = `echo "mark $mark for $WORKFLOW_SECOND_MACHINE"; echo wrong >&2; while [ ! -f '${one.at}/go' ]; do sleep 0.1; done; exit 3`;
      const run = one.start(line, [], { WORKFLOW_EXECUTOR: "2" });
      await one.until(() => one.calls().some((call) => call.startsWith("sh -c")));
      const listed = one.queue(["list"], {}, one.extra);
      writeFileSync(join(one.at, "go"), "");
      const { code, out, err } = await run.done;
      expect(listed).toMatch(
        /\nmachine: 1 of 1 taken \([^\n]*\), 0 waiting\nsecond machine: executor 2 in Away, since \d\d:\d\d\n/,
      );
      expect(listed).not.toContain("second-machine");
      expect(code).toBe(3);
      expect(out).toBe("mark there for lab\n");
      expect(err).toBe(`${going(line)}wrong\n`);
      expect(one.queue(["list"], {}, one.extra)).not.toContain("second machine");
      // Its own 255 is no lost connection, and what it leaves running holds nothing up.
      const own = await one.start(`setsid sleep 20 & echo mine; exit 255`).done;
      expect({ code: own.code, out: own.out }).toEqual({ code: 255, out: "mine\n" });
      // A step run in a folder of the project runs in that folder's copy.
      mkdirSync(join(one.dir, "part"));
      writeFileSync(join(one.dir, "part", "a.txt"), "a");
      const inside = spawnSync(
        "node",
        [join(here, "plan-queue.mjs"), "hold", "machine", "--", "cat a.txt && pwd"],
        { cwd: join(one.dir, "part"), env: { ...one.env, ...one.extra }, encoding: "utf8" },
      );
      expect(inside.stdout).toBe(`a${join(realpathSync(one.there()), "part")}\n`);
      await end();
    },
  );

  it("the second machine reads the worktree as it stands", { timeout: 30_000 }, async () => {
    const one = second("Copy");
    writeFileSync(join(one.dir, ".gitignore"), "plans/\n.claude/worktrees/\nsecret\n");
    writeFileSync(join(one.dir, "changed.txt"), "old");
    writeFileSync(join(one.dir, "kept.txt"), "kept");
    writeFileSync(join(one.dir, "secret"), "secret");
    g(one.dir, "add", ".");
    g(one.dir, "commit", "-q", "-m", "files");
    writeFileSync(join(one.dir, "changed.txt"), "new");
    writeFileSync(join(one.dir, "#a new file"), "new too");
    const end = await one.busy();
    const read = "cat changed.txt '#a new file' kept.txt secret 2>/dev/null; echo";
    expect((await one.start(read).done).out).toBe("newnew tookept\n");
    // What git ignores there is that copy's own.
    writeFileSync(join(one.there(), "secret"), " its own");
    rmSync(join(one.dir, "#a new file"));
    // One committed file deleted and not staged, one turned into a folder.
    rmSync(join(one.dir, "kept.txt"));
    rmSync(join(one.dir, "changed.txt"));
    mkdirSync(join(one.dir, "changed.txt"));
    writeFileSync(join(one.dir, "changed.txt", "in"), "inside");
    expect((await one.start(read).done).out).toBe(" its own\n");
    expect(readdirSync(one.there()).filter((file) => /new|kept/.test(file))).toEqual([]);
    expect(readFileSync(join(one.there(), "changed.txt", "in"), "utf8")).toBe("inside");
    expect(basename(one.there())).toMatch(new RegExp(`^${basename(one.dir)}-[0-9a-f]{8}$`));
    // An edit that keeps the size and the time; a submodule's own files.
    const same = join(one.dir, "changed.txt", "in");
    const { atime, mtime } = statSync(same);
    writeFileSync(same, "INSIDE");
    utimesSync(same, atime, mtime);
    const library = temp("second-library-");
    g(library, "init", "-q");
    writeFileSync(join(library, "code"), " library");
    g(library, "add", ".");
    g(library, "commit", "-q", "-m", "one");
    g(one.dir, "-c", "protocol.file.allow=always", "submodule", "add", "-q", library, "sub");
    expect((await one.start("cat changed.txt/in sub/code").done).out).toBe("INSIDE library");
    // A file gone here is not removed through a link a run made there.
    const outside = temp("second-outside-");
    writeFileSync(join(outside, "in"), "theirs");
    await one.start(`rm -r changed.txt; ln -s '${outside}' changed.txt`).done;
    rmSync(join(one.dir, "changed.txt"), { recursive: true });
    expect((await one.start("echo ran").done).out).toBe("ran\n");
    expect(readFileSync(join(outside, "in"), "utf8")).toBe("theirs");
    await end();
  });

  it("what a run writes comes back", { timeout: 30_000 }, async () => {
    const one = second(
      "Back",
      'second_machine:\n  run: sh run.sh\n  back:\n    - "out/"\n    - "/a/*/b.log"\n',
    );
    const end = await one.busy();
    const { code } = await one.start(
      "mkdir -p out/in tmp a/c a/out; echo r > out/report.txt; echo d > out/in/deep.txt; echo x > tmp/x; echo b > a/c/b.log; echo n > a/c/n.log; echo l > a/b.log",
    ).done;
    expect(code).toBe(0);
    expect(readFileSync(join(one.dir, "out", "report.txt"), "utf8")).toBe("r\n");
    expect(readFileSync(join(one.dir, "out", "in", "deep.txt"), "utf8")).toBe("d\n");
    expect(readdirSync(join(one.dir, "a", "c"))).toEqual(["b.log"]);
    expect(existsSync(join(one.dir, "a", "b.log"))).toBe(false);
    expect(existsSync(join(one.dir, "tmp"))).toBe(false);
    // What an earlier run left there does not come back; what this one wrote
    // does, whatever the clock here says; what this one removed goes here too.
    const report = join(one.dir, "out", "report.txt");
    writeFileSync(report, "mine\n");
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await one.start("echo new > out/new.txt").done;
    expect(readFileSync(report, "utf8")).toBe("mine\n");
    const later = new Date(Date.now() + 60_000);
    utimesSync(report, later, later);
    await one.start("echo again > out/report.txt; rm -r out/in").done;
    expect(readFileSync(report, "utf8")).toBe("again\n");
    expect(existsSync(join(one.dir, "out", "in", "deep.txt"))).toBe(false);
    expect(readFileSync(join(one.dir, "out", "new.txt"), "utf8")).toBe("new\n");
    // A copy back cut short leaves nothing of it.
    writeFileSync(
      join(one.at, "ssh.sh"),
      `case "$*" in *"rsync --server --sender"*) sh -c "$*"; exit 1 ;; esac\n`,
    );
    const cut = one.start("echo late > out/late.txt");
    await one.until(() => existsSync(join(one.there(), "out", "late.txt")));
    await one.until(() => !existsSync(one.slot));
    expect(existsSync(join(one.dir, "out", "late.txt"))).toBe(false);
    expect(readdirSync(one.extra.WORKFLOW_DATA).filter((f) => /\.back\.[^.]+$/.test(f))).toEqual(
      [],
    );
    writeFileSync(join(one.at, "ssh.sh"), "");
    await end();
    await cut.done;
  });

  it("a run cut off on the second machine is run again here", { timeout: 60_000 }, async () => {
    const one = second("Lost");
    const again = async (line: string, why: string) => {
      const end = await one.busy();
      const run = one.start(line);
      await one.until(() => existsSync(join(one.at, "there")));
      await one.until(() => !existsSync(one.slot));
      await end();
      const { code, out, err } = await run.done;
      expect(out).toBe("first\nhere\n");
      expect(code).toBe(4);
      expect(err).toContain(`${going(line)}${why}: running sh -c ${line} here, from its start.\n`);
      rmSync(join(one.at, "there"));
      rmSync(join(one.at, "free"));
      rmSync(join(one.at, "held"));
    };
    const line = (code: number) =>
      `echo first; if [ "$mark" ]; then touch '${one.at}/there'; exit ${code}; fi; echo here; exit 4`;
    writeFileSync(
      join(one.at, "ssh.sh"),
      `case "$*" in "sh -c"*) echo first; touch '${one.at}/there'; exit 255 ;; esac\n`,
    );
    await again(line(0), "The second machine stopped answering");
    writeFileSync(join(one.at, "ssh.sh"), "");
    await again(line(75), "The second machine became busy");
    // A copy that fails, there and back: the word \`rsync\` in the call.
    writeFileSync(
      join(one.at, "ssh.sh"),
      `case "$*" in *"rsync --server"*) touch '${one.at}/there'; exit 1 ;; esac\n`,
    );
    await again(line(0), "The copy to the second machine failed");
    writeFileSync(
      join(one.at, "ssh.sh"),
      `case "$*" in *"rsync --server --sender"*) exit 1 ;; esac\n`,
    );
    await again(line(0), "The copy back from the second machine failed");
  });

  it("a busy second machine is left alone", { timeout: 30_000 }, async () => {
    const one = second("Full");
    const end = await one.busy();
    writeFileSync(join(one.at, "load"), "4.00 0.40 0.30 1/200 999\n4\n");
    const loadedThere = await one.start("true", ["--wait", "0.01"]).done;
    expect(loadedThere.code).toBe(75);
    expect(loadedThere.err).toMatch(/^Waiting for machine: 1 of 1 taken /);
    expect(one.calls()).toEqual(["cat /proc/loadavg; nproc"]);
    writeFileSync(join(one.at, "load"), "0.50 0.40 0.30 1/200 999\n4\n");
    writeFileSync(one.slot, JSON.stringify({ pid: process.pid, at: Date.now() }));
    expect((await one.start("true", ["--wait", "0.01"]).done).code).toBe(75);
    expect(one.calls()).toHaveLength(1);
    expect(one.there()).toBe("");
    await end();
  });

  it(
    "an unreachable second machine is asked again a minute later",
    { timeout: 30_000 },
    async () => {
      const one = second("Gone");
      const end = await one.busy();
      rmSync(join(one.at, "load"));
      const look = async () => {
        expect((await one.start("true", ["--wait", "0.01"]).done).code).toBe(75);
        return one.calls().length;
      };
      expect(await look()).toBe(1);
      expect(await look()).toBe(1);
      const before = new Date(Date.now() - 61_000);
      utimesSync(join(one.extra.WORKFLOW_DATA, "second-machine.unreachable"), before, before);
      expect(await look()).toBe(2);
      await end();
    },
  );

  it(
    "a heavy step stays here unless both the machine and the project say",
    { timeout: 30_000 },
    async () => {
      const one = second("Both");
      const end = await one.busy();
      const wait = ["--wait", "0.01"];
      expect((await one.start("true", [...wait, "--here"]).done).code).toBe(75);
      const unset = { CLAUDE_PLUGIN_OPTION_SECOND_MACHINE: "", HOME: temp("second-user-") };
      expect((await one.start("true", wait, unset).done).code).toBe(75);
      expect(one.calls()).toEqual([]);
      // Its slot is the plugin's: no command here takes it by name.
      const named = spawnSync(
        "node",
        [join(here, "plan-queue.mjs"), "hold", "second-machine", "--", "true"],
        { env: { ...one.env, ...one.extra }, encoding: "utf8" },
      );
      expect(named.status).toBe(2);
      expect(named.stderr).toContain("second-machine is the plugin's own name");
      await end();
      const none = second("Neither", "");
      const free = await none.busy();
      expect((await none.start("true", wait).done).code).toBe(75);
      expect(none.calls()).toEqual([]);
      await free();
    },
  );

  it("stopping a heavy step stops it on the second machine", { timeout: 30_000 }, async () => {
    const one = second("Stop");
    const end = await one.busy();
    const pids = join(one.at, "pids");
    const run = one.start(`echo began; sleep 60 & echo $$ $! > '${pids}'; wait`);
    await one.until(() => existsSync(pids) && readFileSync(pids, "utf8").endsWith("\n"));
    run.child.kill("SIGTERM");
    const { code, out } = await run.done;
    expect(code).toBe(143);
    expect(out).toBe("began\n");
    for (const pid of readFileSync(pids, "utf8").trim().split(" "))
      expect(() => process.kill(Number(pid), 0)).toThrow();
    expect(existsSync(one.slot)).toBe(false);
    await end();
  });

  const held = String.raw`the load average is 10000, over this machine's ${cores} cores\. At (\d\d:\d\d) the executor starts if the load average is under ${cores} by then, and is held again if not`;

  it(
    "a second executor waits while the machine is busy, and starts when it is quiet",
    { timeout: 60_000 },
    async () => {
      const one = pool(
        "Busy",
        { "a.md": plan("A", "Change src/a.js."), "b.md": plan("B", "Change src/b.js.") },
        "executors: 2\n",
      );
      const { extra, set } = loaded("start-held", "10000");
      one.queue(["start"], {}, extra);
      one.building("a.md", one.read()[0].sessionId);
      // A dry run arms nothing.
      const file = join(one.dir, ".claude", "executor.deferred");
      expect(one.queue(["start", "--dry", "plans/b.md"], {}, extra)).toMatch(
        new RegExp(`^Deferred until \\d\\d:\\d\\d: ${held}; plans/b\\.md\\.\\n$`),
      );
      expect(existsSync(file)).toBe(false);
      const said = one.queue(["start", "plans/b.md"], {}, extra);
      const times = new RegExp(
        `(?:^|\\n)Deferred until (\\d\\d:\\d\\d): ${held}; plans/b\\.md\\.`,
      ).exec(said);
      expect(times?.[1], said).toBeTruthy();
      expect(times?.[2]).toBe(times?.[1]);
      expect(one.read()).toHaveLength(1);
      const listed = one.queue(["list"], {}, extra);
      expect(listed).toMatch(
        new RegExp(`1 plan free, but none starts: until ${times?.[1]}, ${held}\\.`),
      );
      expect(listed).toMatch(
        new RegExp(`\\nDeferred until ${times?.[1]}: ${held}; plans/b\\.md\\n`),
      );
      // The timer two minutes on, run now in its place.
      const deferral = JSON.parse(readFileSync(file, "utf8"));
      expect(deferral.until - Date.now()).toBeGreaterThan(60_000);
      expect(deferral.until - Date.now()).toBeLessThanOrEqual(120_000);
      expect(deferral.why).toMatch(new RegExp(`^${held}$`));
      process.kill(deferral.pid);
      set("0");
      one.queue(["start", "--timer", String(Date.now()), "plans/b.md"], {}, extra);
      expect(one.read()).toHaveLength(2);
      expect(one.read()[1].name).toBe("Busy Executor 2 (lab)");
      expect(one.queue(["list"], {}, extra)).not.toContain("Deferred until");
    },
  );

  it("a second executor follows the machine's max_load", { timeout: 60_000 }, () => {
    const one = pool(
      "Limit",
      { "a.md": plan("A", "Change src/a.js."), "b.md": plan("B", "Change src/b.js.") },
      "executors: 2\n",
    );
    const { extra } = loaded("start-limit", "10000");
    one.queue(["start"], {}, extra);
    one.building("a.md", one.read()[0].sessionId);
    one.queue(["option", "max_load", "5000"], {}, extra);
    expect(one.queue(["start", "plans/b.md"], {}, extra)).toMatch(
      /(?:^|\n)Deferred until (\d\d:\d\d): the load average is \d+, over this machine's max_load of 5000\. At \1 the executor starts if the load average is under 5000 by then, and is held again if not; plans\/b\.md\./,
    );
    expect(one.read()).toHaveLength(1);
    one.queue(["option", "max_load", "20000"], {}, extra);
    one.queue(["start", "plans/b.md"], {}, extra);
    expect(one.read()).toHaveLength(2);
    // `canStart` alone.
    const now = new Date(2026, 11, 25, 11, 5).getTime();
    const start = (load: { settled: number; cores: number; limit?: number }) =>
      canStart({
        now,
        name: "Acme",
        machine: "lab",
        elsewhere: ["Acme Executor 1 (lab)"],
        load,
      });
    expect(start({ settled: 22, cores: 16, limit: 24 })).toMatchObject({ start: true });
    expect(start({ settled: 22, cores: 16, limit: 20 })).toMatchObject({
      defer: true,
      why: "the load average is 22, over this machine's max_load of 20. At 11:07 the executor starts if the load average is under 20 by then, and is held again if not",
    });
    expect(start({ settled: 15, cores: 16, limit: 8 })).toMatchObject({ defer: true });
    expect(start({ settled: 22, cores: 16 })).toMatchObject({
      defer: true,
      why: "the load average is 22, over this machine's 16 cores. At 11:07 the executor starts if the load average is under 16 by then, and is held again if not",
    });
  });

  it("a queue's first executor starts whatever the load", { timeout: 60_000 }, () => {
    const one = pool("Lone", { "a.md": plan("A", "Change src/a.js.") }, "executors: 2\n");
    const { extra } = loaded("start-first", "10000");
    // One listed with no process, and one idle with nothing in hand, are not at work.
    one.write(
      ["not running", "idle"].map((status, i) => ({
        sessionId: `lone-${i}`,
        name: `Lone Executor ${i + 7} (lab)`,
        kind: "background",
        status,
        cwd: one.tree(2),
      })),
    );
    expect(one.queue(["start", "plans/a.md"], {}, extra)).toContain(
      "was started on: plans/a.md, in executor-1.",
    );
    // `canStart` alone.
    const now = new Date(2026, 11, 25, 11, 5).getTime();
    const start = (elsewhere: string[], load: { settled: number; cores: number } | null) =>
      canStart({ now, name: "Acme", machine: "lab", elsewhere, load });
    const other = ["Acme Executor 1 (lab)"];
    expect(start(other, { settled: 22, cores: 16 })).toMatchObject({
      defer: true,
      until: now + 120_000,
      why: "the load average is 22, over this machine's 16 cores. At 11:07 the executor starts if the load average is under 16 by then, and is held again if not",
    });
    expect(start(other, { settled: 15.9, cores: 16 })).toMatchObject({ start: true });
    expect(start([], { settled: 22, cores: 16 })).toMatchObject({ start: true });
    expect(start(other, null)).toMatchObject({ start: true });
  });

  it(
    "an executor on a permission prompt is not at work for the load, and one on a question is",
    { timeout: 60_000 },
    () => {
      for (const waitingFor of ["permission prompt", "input needed"]) {
        const one = pool(
          `Standing${waitingFor.length}`,
          { "a.md": plan("A", "Change src/a.js."), "b.md": plan("B", "Change src/b.js.") },
          "executors: 2\n",
        );
        const { extra } = loaded(`start-standing-${waitingFor.length}`, "10000");
        one.queue(["start"], {}, extra);
        const [row] = one.read();
        one.building("a.md", row.sessionId);
        one.write([{ ...row, status: "waiting", waitingFor }]);
        expect(one.queue(["start", "plans/b.md"], {}, extra), waitingFor).toContain(
          waitingFor === "permission prompt"
            ? "was started on: plans/b.md, in executor-2."
            : "Deferred until ",
        );
      }
    },
  );

  it(
    "an executor that takes over a plan already being built is not held by the load",
    { timeout: 60_000 },
    () => {
      const one = pool(
        "Handed",
        { "a.md": plan("A", "Change src/a.js."), "b.md": plan("B", "Change src/b.js.") },
        "executors: 2\n",
      );
      const { extra } = loaded("start-handed", "10000");
      one.queue(["start"], {}, extra);
      one.building("a.md", one.read()[0].sessionId);
      const b = join(one.dir, "plans", "b.md");
      writeFileSync(
        b,
        readFileSync(b, "utf8").replace(
          "\n\nPlan only, 24 November 2026, for Javi.",
          "\n\nPlan only, 24 November 2026, for Javi.\n\n## Handing over, 24 November 2026\n\nStep in hand: 2, on branch `b`.",
        ),
      );
      expect(one.queue(["start", "plans/b.md"], {}, extra)).toContain(
        "was started on: plans/b.md, in executor-2.",
      );
    },
  );

  it(
    "a hook starts a hand-over while the load holds another plan's start",
    { timeout: 60_000 },
    () => {
      const one = pool(
        "Beside",
        {
          "a.md": plan("A", "Change src/a.js."),
          "b.md": plan("B", "Change src/b.js."),
          "c.md": plan("C", "Change src/c.js."),
        },
        "executors: 3\n",
      );
      const { extra } = loaded("start-beside", "10000");
      one.queue(["start"], {}, extra);
      one.building("a.md", one.read()[0].sessionId);
      expect(one.queue(["start", "plans/b.md"], {}, extra)).toContain("Deferred until ");
      const file = join(one.dir, ".claude", "executor.deferred");
      const { pid } = JSON.parse(readFileSync(file, "utf8"));
      const stop = () =>
        one.queue(
          ["stop"],
          { session_id: "a0000000-0000-0000-0000-000000000000", agent_type: "assistant" },
          extra,
        );
      stop();
      expect(one.read()).toHaveLength(1);
      const c = join(one.dir, "plans", "c.md");
      writeFileSync(
        c,
        readFileSync(c, "utf8").replace(
          "\n\n## The change",
          "\n\n## Handing over, 24 November 2026\n\nStep in hand: 2, on branch `c`.\n\n## The change",
        ),
      );
      expect(stop()).toContain("was started on: plans/c.md");
      expect(JSON.parse(readFileSync(file, "utf8")).paths).toEqual(["plans/b.md"]);
      process.kill(pid);
    },
  );

  it("starts none beside an executor above a most just lowered", { timeout: 60_000 }, () => {
    const one = pool(
      "Lowered",
      { "a.md": plan("A", "Change src/a.js."), "b.md": plan("B", "Change src/b.js.") },
      "executors: 2\n",
    );
    const { extra } = loaded("start-lowered", "0");
    one.write([
      {
        sessionId: "lowered-2",
        name: "Lowered Executor 2 (lab)",
        kind: "background",
        status: "busy",
        cwd: one.tree(2),
      },
    ]);
    one.building("a.md", "lowered-2");
    one.queue(["option", "executors", "1"], {}, extra);
    expect(one.queue(["start", "plans/b.md"], {}, extra)).toContain(
      "The executor is at work (Lowered Executor 2 (lab)): the first to finish takes plans/b.md.",
    );
    expect(one.read()).toHaveLength(1);
  });

  it(
    "counts a start whose chat is not listed yet as an executor at work",
    { timeout: 60_000 },
    () => {
      const one = pool(
        "Starting",
        { "a.md": plan("A", "Change src/a.js."), "b.md": plan("B", "Change src/b.js.") },
        "executors: 2\n",
      );
      const { extra } = loaded("start-starting", "10000");
      // Another start at this moment: it holds plan a and executor 1's slot.
      const holder = {
        holder: `start:${process.pid}`,
        name: "Starting Executor 1 (lab)",
        at: Date.now(),
        until: Date.now() + 10 * 60_000,
      };
      writeFileSync(
        join(one.dir, ".claude", "executor.claims.json"),
        JSON.stringify({ "plans/a.md": holder, "slot:1": holder }),
      );
      expect(one.queue(["start", "plans/b.md"], {}, extra)).toContain("Deferred until ");
      process.kill(
        JSON.parse(readFileSync(join(one.dir, ".claude", "executor.deferred"), "utf8")).pid,
      );
      expect(one.read()).toEqual([]);
    },
  );

  it("gives the machine one slot whatever the project file says", async () => {
    const one = holding("resources:\n  machine: 3\n");
    // A machine that sets nothing: no option in the environment, and a home folder with no settings.
    const extra = {
      WORKFLOW_DATA: temp("machine-one-"),
      CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS: "",
      HOME: temp("machine-home-"),
    };
    // Long enough that a second slot, were there one, would start b before a ends under load.
    const a = one.hold("a", ["machine"], { seconds: 8, extra });
    await one.until(() => one.lines().includes("start a"));
    const b = one.hold("b", ["machine"], { extra });
    await Promise.all([a.done, b.done]);
    expect(one.lines()).toEqual(["start a", "end a", "start b", "end b"]);
  });

  it("plans says the load when it is over twice the cores, and nothing at or under it", () => {
    expect(loadLine({ load: 101.4, cores: 4 })).toBe(
      "The load average is 101 on 4 cores over the last five minutes. Above twice the cores (8 here), tests time out. A heavy command (a test run, a browser run) waits its turn when it is run as: plans hold machine -- <command>",
    );
    expect(loadLine({ load: 8, cores: 4 })).toBe("");
    expect(loadLine({ load: 0.5, cores: 4 })).toBe("");
    expect(loadLine({ load: 8.2, cores: 4 })).toContain("The load average is 8 on 4 cores");
    const one = pool("Load", {});
    expect(one.queue(["list"], {}, { WORKFLOW_LOAD: "10000", WORKFLOW_LIVE: "[]" })).toContain(
      "\nThe load average is 10000 on ",
    );
    expect(one.queue(["list"], {}, { WORKFLOW_LIVE: "[]" })).not.toContain("The load average");
  });

  it("plans times reads past a call the model made wrong", () => {
    const folder = temp("malformed-");
    const at = (minute: number) => new Date(2026, 11, 1, 10, minute).toISOString();
    const call = (id: string, name: string, input: object, minute: number) => [
      {
        type: "assistant",
        timestamp: at(minute),
        message: {
          id: `m-${id}`,
          model: "claude-opus-5-5",
          usage: { input_tokens: 1 },
          content: [{ type: "tool_use", id, name, input }],
        },
      },
      {
        type: "user",
        timestamp: at(minute + 1),
        message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] },
      },
    ];
    const building = "## Building, 1 December 2026, session x\n";
    writeFileSync(
      join(folder, "x.jsonl"),
      [
        { type: "agent-setting", agentSetting: "workflow:executor" },
        ...call("wrong", "MultiEdit", { file_path: "plans/a.md", edits: building }, 0),
        { type: "user", timestamp: at(2), message: { content: [null] } },
        ...call("right", "Edit", { file_path: "plans/a.md", new_string: building }, 3),
        ...call("push", "Bash", { command: "git push origin a" }, 5),
      ]
        .map((line) => JSON.stringify(line))
        .join("\n"),
    );
    const days = { since: "2026-12-01", until: "2026-12-01" };
    expect(timesOf([folder], days).builds).toMatchObject([
      { plan: "a.md", push: Date.parse(at(6)) },
    ]);
  });

  it("plans times counts a build from its Building line to its first push", () => {
    const one = pool("Times", {});
    const folder = join(
      process.env.WORKFLOW_PROJECTS as string,
      one.dir.replace(/[^a-zA-Z0-9]/g, "-"),
    );
    mkdirSync(folder, { recursive: true });
    const at = (h: number, m: number, sec = 0) => new Date(2026, 11, 1, h, m, sec).toISOString();
    /** A transcript of tool calls: each `[name, input, from, to, output, failed?]`. */
    const transcript = (id: string, calls: [string, object, string, string, string, boolean?][]) =>
      writeFileSync(
        join(folder, `${id}.jsonl`),
        calls
          .flatMap(([name, input, from, to, output, failed = false], i) => [
            {
              timestamp: from,
              message: { content: [{ type: "tool_use", id: `${id}-${i}`, name, input }] },
            },
            {
              timestamp: to,
              message: {
                content: [
                  {
                    type: "tool_result",
                    tool_use_id: `${id}-${i}`,
                    content: output,
                    is_error: failed,
                  },
                ],
              },
            },
          ])
          .map((line) => JSON.stringify(line))
          .join("\n"),
      );
    const plan = (name: string) => join(one.dir, "plans", name);
    // Its Building line written with Edit; a grep and a dry run that name a push, two shell
    // commands at once, a Building line taken out and one refused, a refused push, then one that went.
    transcript("edit", [
      [
        "Edit",
        {
          file_path: plan("a.md"),
          old_string: "# A\n",
          new_string: "# A\n\n## Building, 1 December 2026, session edit\n",
        },
        at(10, 0),
        at(10, 0, 1),
        "ok",
      ],
      ["Read", { file_path: plan("a.md") }, at(10, 5), at(10, 5, 3), "# A"],
      ["Bash", { command: "npm test" }, at(10, 10), at(10, 30), "passed"],
      ["Bash", { command: "npm run lint" }, at(10, 15), at(10, 25), "passed"],
      [
        "Bash",
        { command: "grep -n 'git push' docs/push.md" },
        at(10, 31),
        at(10, 31),
        "12: git push",
      ],
      [
        "Bash",
        { command: "git push --dry-run origin a" },
        at(10, 32),
        at(10, 32),
        "To x\n   1..2  a -> a",
      ],
      [
        "Edit",
        {
          file_path: plan("c.md"),
          old_string: "## Building, 30 November 2026, session old\n",
          new_string: "## Handing over, 1 December 2026\n",
        },
        at(10, 33),
        at(10, 33),
        "ok",
      ],
      [
        "Edit",
        {
          file_path: plan("d.md"),
          old_string: "# D\n",
          new_string: "# D\n\n## Building, 1 December 2026, session edit\n",
        },
        at(10, 34),
        at(10, 34),
        "refused by a hook",
        true,
      ],
      [
        "Bash",
        { command: "git push origin a" },
        at(10, 40),
        at(10, 40),
        " ! [rejected]        a -> a (fetch first)",
      ],
      [
        "Bash",
        { command: "git push origin a" },
        at(10, 50),
        at(10, 50),
        "To example.com:x.git\n   1..2  a -> a",
      ],
      ["Bash", { command: "git push origin a" }, at(11, 50), at(11, 50), "Everything up-to-date"],
    ]);
    // Its Building line written by a shell command, and never pushed.
    transcript("shell", [
      [
        "Bash",
        { command: `printf '## Building, 1 December 2026, session shell\\n' >> ${plan("b.md")}` },
        at(12, 0),
        at(12, 0, 1),
        "",
      ],
      ["Bash", { command: "npm test" }, at(12, 1), at(12, 11), "passed"],
    ]);
    const times = (...args: string[]) =>
      spawnSync("node", [join(here, "plan-queue.mjs"), "times", ...args], {
        env: one.env,
        encoding: "utf8",
      });
    expect(times("--since", "2026-12-01", "--until", "2026-12-01").stdout.split("\n")).toEqual([
      "Plans whose build started from 1 December to 1 December, both days included: 2. 1 was pushed by the session that started them; 1 was not (passed to another session, or not pushed yet).",
      "For those 1, from the start of the build to its first push: median 50 minutes, shortest 50, longest 50.",
      "Of the time of those 1 builds added together, from start to push: 40% while the session waited on a shell command, 60% otherwise (the model's own turns, and waits for a command left running in the background or for an agent the session started).",
      "In those 1 builds, one file read took 3 seconds at the median, the time of the plugin's hooks (the scripts it runs at each tool call) included; nine reads in ten took under 4 seconds.",
      "",
    ]);
    expect(times("--since", "2026-11-01", "--until", "2026-11-02").stdout).toBe(
      "No plan's build started from 1 November to 2 November, both days included, in this project's sessions.\n",
    );
    const wrong = times("--from", "2026-12-01");
    expect(wrong.status).toBe(2);
    expect(wrong.stderr.split("\n")[0]).toBe('plans: unknown option "--from"');
    expect(times("--since", "1 December").status).toBe(2);
    expect(times("--since", "2026-02-30").status).toBe(2);
  });

  /** A transcript the token review reads: its entries, one a line. */
  const tokensLog = (path: string, entries: (object | string)[]) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(
      path,
      entries.map((one) => (typeof one === "string" ? one : JSON.stringify(one))).join("\n"),
    );
  };
  const turnAt = (
    id: string,
    at: string,
    usage: object,
    content: object[] = [],
    model = "claude-opus-5-5",
    sidechain = false,
  ) => ({
    type: "assistant",
    timestamp: at,
    isSidechain: sidechain,
    message: { id, model, usage, content },
  });
  const resultAt = (at: string, id: string, content: unknown, sidechain = false) => ({
    type: "user",
    timestamp: at,
    isSidechain: sidechain,
    message: { content: [{ type: "tool_result", tool_use_id: id, content }] },
  });

  /** A plan whose "Built" section is dated `day` and holds `lines`. */
  const builtPlan = (title: string, day: string, lines: string[] = [], head = "") =>
    `# ${title}\n\nPlan only, ${day}, for Javi; the executor builds it.\n${head}\n## Built, ${day}\n\nPushed abc1234 to \`test\`.\n\n${lines.join("\n")}\n\n## Building it\n\n1. Build it.\n`;

  it("plans worth records a build from its transcript and its plan's Built section", () => {
    const base = temp("worth-record-");
    const folder = join(base, "projects", "here");
    const plans = join(base, "plans");
    mkdirSync(plans, { recursive: true });
    const file = join(base, ".claude", "builds.json");
    const follows = join(base, ".claude", "follows.jsonl");
    tokensLog(join(folder, "ex.jsonl"), [
      { type: "agent-setting", agentSetting: "workflow:executor" },
      {
        type: "user",
        timestamp: "2026-12-01T10:00:00Z",
        message: { content: "Build plans/a.md." },
      },
      turnAt("e1", "2026-12-01T10:00:00Z", { cache_creation_input_tokens: 100_000 }),
      turnAt("e2", "2026-12-01T10:05:00Z", { cache_read_input_tokens: 100_000 }, [
        {
          type: "tool_use",
          id: "t1",
          name: "Edit",
          input: {
            file_path: "/x/plans/a.md",
            old_string: "# A\n",
            new_string: "# A\n\n## Building, 1 December 2026, session ex\n",
          },
        },
      ]),
      resultAt("2026-12-01T10:05:01Z", "t1", "ok"),
      turnAt("e3", "2026-12-01T10:10:00Z", { cache_read_input_tokens: 100_000 }),
    ]);
    // A subagent of each part, one turn each, and one of none.
    const subagent = (name: string, meta: object) => {
      tokensLog(join(folder, "ex", "subagents", `agent-${name}.jsonl`), [
        turnAt(
          name,
          "2026-12-01T10:06:00Z",
          { cache_creation_input_tokens: 10_000 },
          [],
          "claude-opus-5-5",
          true,
        ),
      ]);
      writeFileSync(
        join(folder, "ex", "subagents", `agent-${name}.meta.json`),
        JSON.stringify(meta),
      );
    };
    subagent("p1", { agentType: "workflow:reviewer" });
    subagent("c1", { agentType: "general-purpose", description: "code-review of the diff" });
    subagent("k1", { agentType: "workflow:cold-reader" });
    subagent("r1", { agentType: "workflow:result-reviewer" });
    subagent("x1", { agentType: "Explore" });
    writeFileSync(
      join(plans, "a.md"),
      builtPlan("A", "1 December 2026", [
        "Read cold: 2 rounds, 4 readers.",
        "Reviews: plan, codex. 120 lines added or deleted in 3 files. The code review is left out of this build. Until 15 April 2027 that review is left out, at random, of half of the builds.",
        "Codex review: 3 findings; fixed C1, C2; not a bug C3 (it reads the file).",
        "Plan review: 2 findings; fixed 1.",
        "Code review: not run (left out by lot; the Reviews line in this section says why).",
        "Result review: as asked.",
        "Run failed: 48594170285; fixed in abc1234.",
      ]),
    );
    const { price } = priceOf("claude-opus-5-5");
    const sub = (10_000 * price.write) / 1e6;
    const main = (100_000 * price.write + 200_000 * price.read) / 1e6;
    const record = recordBuilds({ dirs: [folder], plans, file, follows });
    const a = record.builds["plans/a.md"];
    expect(a.cost.all).toBeCloseTo(main + 5 * sub, 6);
    expect(a.cost.planReview).toBeCloseTo(sub, 6);
    expect(a.cost.codeReview).toBeCloseTo(sub, 6);
    expect(a.cost.coldReaders).toBeCloseTo(sub, 6);
    expect(a.cost.resultReview).toBeCloseTo(sub, 6);
    expect(a).toMatchObject({
      built: "2026-12-01",
      turns: 3,
      reviews: ["plan", "codex"],
      lines: 120,
      trial: { part: "code-review", arm: "without", until: "2027-04-15" },
      findings: {
        plan: { found: 2, fixed: 1 },
        codeReview: { ran: false },
        codex: { found: 3, fixed: 2 },
        result: { found: 0, fixed: 0 },
      },
      readCold: { rounds: 2, readers: 4 },
      runFailed: true,
    });
    expect(JSON.parse(readFileSync(file, "utf8")).builds["plans/a.md"].cost.all).toBeCloseTo(
      a.cost.all,
      6,
    );
    // A second chat on the same plan is summed; the first, unchanged, is not read again.
    tokensLog(join(folder, "ex2.jsonl"), [
      { type: "agent-setting", agentSetting: "workflow:executor" },
      {
        type: "user",
        timestamp: "2026-12-01T12:00:00Z",
        message: { content: "Resume plans/a.md at step 3." },
      },
      turnAt("f1", "2026-12-01T12:00:00Z", { cache_creation_input_tokens: 100_000 }),
    ]);
    const again = recordBuilds({ dirs: [folder], plans, file, follows }).builds["plans/a.md"];
    expect(again.cost.all).toBeCloseTo(a.cost.all + (100_000 * price.write) / 1e6, 6);
    expect(again.turns).toBe(4);
    // Its transcripts and its plan gone, the entry keeps what was recorded.
    rmSync(folder, { recursive: true, force: true });
    rmSync(join(plans, "a.md"));
    const kept = recordBuilds({ dirs: [folder], plans, file, follows }).builds["plans/a.md"];
    expect(kept).toEqual(again);
  });

  it("plans worth counts a build come back by a Follows line read at plans start and by a Run failed line", () => {
    const at = (day: number) => String(new Date(2026, 11, day, 12).getTime());
    const one = pool(
      "Worth",
      {
        // Pushed on 1 December: counted on 10 December.
        "a.md": builtPlan("A", "1 December 2026"),
        "c.md": builtPlan("C", "1 December 2026", ["Run failed: 48594170285; fixed in abc1234."]),
        "d.md": builtPlan("D", "1 December 2026"),
        "g.md": builtPlan("G", "1 December 2026"),
        // Pushed on 5 December: not counted yet, whatever follows it.
        "e.md": builtPlan("E", "5 December 2026"),
        "f.md": `# F\n\nPlan only, 2 December 2026, for Javi; the executor builds it.\nFollows: plans/a.md, owner.\n\n## Building it\n\n1. Build it.\n`,
        "h.md": `# H\n\nPlan only, 2 December 2026, for Javi; the executor builds it.\nFollows: plans/d.md, review.\n\n## Building it\n\n1. Build it.\n`,
        "i.md": `# I\n\nPlan only, 6 December 2026, for Javi; the executor builds it.\nFollows: plans/e.md, later.\n\n## Building it\n\n1. Build it.\n`,
        "j.md": `# J\n\nPlan only, 2 December 2026, for Javi; the executor builds it.\nFollows: plans/g.md because it broke.\n\n## Building it\n\n1. Build it.\n`,
      },
      "executors: 5\n",
    );
    one.queue(["start", "plans/f.md"], {}, { WORKFLOW_NOW: at(2) });
    one.queue(["start", "plans/h.md"], {}, { WORKFLOW_NOW: at(2) });
    one.queue(["start", "plans/i.md"], {}, { WORKFLOW_NOW: at(6) });
    // Started again, the pair is recorded once.
    one.queue(["start", "plans/f.md"], {}, { WORKFLOW_NOW: at(3) });
    expect(one.queue(["start", "plans/j.md"], {}, { WORKFLOW_NOW: at(2) })).toContain(
      'plans/j.md has a Follows line the queue cannot read, so the build it names is not counted as come back: write it as "Follows: plans/<the built plan>.md, review", with run, later or owner in place of review when that is the cause.',
    );
    const lines = readFileSync(join(one.dir, ".claude", "follows.jsonl"), "utf8")
      .trim()
      .split("\n");
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      { follows: "plans/a.md", by: "owner", plan: "plans/f.md", day: "2026-12-02" },
      { follows: "plans/d.md", by: "review", plan: "plans/h.md", day: "2026-12-02" },
      { follows: "plans/e.md", by: "later", plan: "plans/i.md", day: "2026-12-06" },
    ]);
    // A cause corrected since is recorded again, and the record reads the last.
    writeFileSync(
      join(one.dir, "plans", "h.md"),
      readFileSync(join(one.dir, "plans", "h.md"), "utf8").replace("d.md, review.", "d.md, run."),
    );
    one.queue(["start", "plans/h.md"], {}, { WORKFLOW_NOW: at(3) });
    expect(readFileSync(join(one.dir, ".claude", "follows.jsonl"), "utf8")).toContain(
      '{"follows":"plans/d.md","by":"run","plan":"plans/h.md","day":"2026-12-03"}',
    );
    const said = one.queue(["worth"], {}, { WORKFLOW_NOW: at(10) }).split("\n");
    expect(said[1]).toBe(
      "All builds: a whole build cost $0.00 at the median. Of the 4 pushed more than seven days ago, 3 came back: 2 by failed checks, 0 by a fault found later, 1 on Javi's word. 1 newer build is not among the 4 yet.",
    );
    expect(said.at(-2)).toBe("No trial is set here: no review is left out of any build at random.");
    const wrong = spawnSync("node", [join(here, "plan-queue.mjs"), "worth", "--all"], {
      env: one.env,
      encoding: "utf8",
    });
    expect(wrong.status).toBe(2);
    expect(wrong.stderr.split("\n")[0]).toBe('plans: unknown option "--all"');
  });

  it("plans worth says how sure a trial's difference is from the builds that came back in each half", () => {
    expect(sureOf(4, 4, 4, 4).words).toBe(
      "Too few builds to compare yet: each of the two halves needs five builds pushed more than seven days ago.",
    );
    expect(sureOf(4, 40, 14, 40).words).toBe(
      "Without the code review more builds came back: between 10 and 39 more in every 100 (nine chances in ten that the true difference is in that range).",
    );
    expect(sureOf(8, 40, 8, 40).words).toBe(
      "Leaving the code review out made little difference: at most 15 more builds in every 100 came back without it (nine chances in ten that the true difference is no more than that). Before the trial, a difference of up to 15 in every 100 was set as too small to matter.",
    );
    expect(sureOf(2, 16, 3, 16).words).toBe(
      "Not known yet: without the code review, the builds that come back may be anywhere from 16 fewer to 28 more in every 100 (nine chances in ten that the true difference is in that range). That is too wide to say whether leaving the review out matters.",
    );
    // The trial's line counts the builds of each half pushed over seven days ago.
    const half = (arm: string, n: number, back: number, built = "2026-12-01") =>
      Array.from({ length: n }, (_, i) => ({
        plan: `plans/${arm}-${built}-${i}.md`,
        built,
        cost: { all: arm === "with" ? 6 : 4, codeReview: arm === "with" ? 1 : 0 },
        trial: { part: "code-review", arm },
        runFailed: i < back,
        back: [],
      }));
    const builds = [
      ...half("with", 5, 1),
      ...half("without", 6, 2),
      ...half("without", 3, 3, "2026-12-08"),
    ];
    const record = { builds: Object.fromEntries(builds.map((b) => [b.plan, b])) };
    const lines = worthWords(record, {
      trial: { part: "code-review", until: "2027-04-15" },
      owner: "Javi",
      now: new Date(2026, 11, 10, 12).getTime(),
    });
    expect(lines.at(-2)).toBe(
      "Trial of the code review, left out at random of half of the builds of 31 to 300 changed lines that touch no sensitive path, until 15 April 2027: with the review 1 of 5 builds came back, without it 2 of 6; a whole build cost $6.00 with the review and $4.00 without, at the median.",
    );
    expect(lines.at(-1)).toMatch(/^Not known yet: without the code review/);
    expect(lines[2]).toBe(
      "The code review: ran in 5 builds, $1.00 a build; it reported 0 problems, 0 of them fixed; in 5 of those builds it led to no fix.",
    );
  });

  /** A week's numbers as the weekly review keeps them, with what `poolFile` adds. */
  const poolWeek = (
    until: string,
    signals: Record<string, unknown> = {},
    { total = 100, pushed = 2, planned = 1, counts = { commands: 30, withCalls: 10 } } = {},
  ) => ({
    since: until,
    until,
    numbers: {
      total,
      pushed,
      planned,
      agents: { executor: total / 2, planner: total / 4, assistant: total / 4 },
      counts,
      signals: {
        reviews: 5,
        start: 3,
        afterPush: 2,
        commands: 3,
        longAlone: 0.5,
        listing: 0.5,
        coldReaders: 2,
        unbuilt: 0.5,
        rewrites: 1,
        firstTurn: { executor: 30_000, planner: 30_000 },
        ...signals,
      },
    },
    flags: [],
    times: { started: 2, pushed: 2, minutes: [30, 40], shell: 600_000, total: 4_200_000 },
    chats: { executor: { sessions: 2, turns: 50 }, planner: { sessions: 1, turns: 20 } },
  });
  const poolNow = new Date(2026, 11, 10, 12).getTime();
  const poolFileOf = (project: string, machine: string, weeks: object[], extra: object = {}) => ({
    v: 1,
    project,
    machine,
    at: poolNow,
    weeks,
    builds: [],
    trial: null,
    ...extra,
  });
  const numbersOf = (files: object[], fetched: number | null = poolNow) =>
    numbersWords(poolOf(files, { now: poolNow, project: "Alpha" }), {
      fetched,
      owner: "Javi",
      now: poolNow,
    });
  const lineOf = (lines: string[], key: string) => {
    const name = SIGNALS.find((one) => one.key === key)?.name as string;
    return lines.find((line) => line.startsWith(`${name}:`)) as string;
  };

  it("plans numbers: the file a project sends holds its weeks, times, chats and builds, and no plan's path", () => {
    const base = temp("numbers-file-");
    const folder = join(base, "projects", "here");
    mkdirSync(join(base, ".claude"), { recursive: true });
    tokensLog(join(folder, "ex.jsonl"), [
      { type: "agent-setting", agentSetting: "workflow:executor" },
      turnAt("e1", "2026-12-01T10:00:00Z", { cache_creation_input_tokens: 100_000 }),
      turnAt("e2", "2026-12-01T10:05:00Z", { cache_read_input_tokens: 100_000 }, [
        {
          type: "tool_use",
          id: "t1",
          name: "Edit",
          input: {
            file_path: "/x/plans/secret-fixture-plan.md",
            old_string: "# A\n",
            new_string: "# A\n\n## Building, 1 December 2026, session ex\n",
          },
        },
      ]),
      resultAt("2026-12-01T10:05:01Z", "t1", "ok"),
      turnAt("e3", "2026-12-01T10:35:00Z", { cache_read_input_tokens: 100_000 }, [
        {
          type: "tool_use",
          id: "t2",
          name: "Bash",
          input: { command: "git push origin HEAD:test" },
        },
      ]),
      resultAt("2026-12-01T10:35:01Z", "t2", "abc..def  HEAD -> test"),
    ]);
    writeFileSync(
      join(base, ".claude", "tokens.json"),
      JSON.stringify({
        reviews: [{ at: poolNow, ...poolWeek("2026-12-07"), since: "2026-12-01" }],
      }),
    );
    writeFileSync(
      join(base, ".claude", "builds.json"),
      JSON.stringify({
        at: poolNow,
        builds: {
          "plans/secret-fixture-plan.md": {
            plan: "plans/secret-fixture-plan.md",
            built: "2026-12-01",
            back: [{ by: "owner", plan: "plans/secret-fixture-plan-2.md", day: "2026-12-02" }],
            cost: { all: 3 },
          },
        },
      }),
    );
    const file = poolFile({
      root: base,
      dirs: [folder],
      now: poolNow,
      project: "Alpha",
      machine: "one",
      trial: { part: "codex", until: "2027-01-31" },
    });
    expect(JSON.stringify(file)).not.toContain("secret-fixture-plan");
    expect(file).toMatchObject({ v: 1, project: "Alpha", machine: "one", at: poolNow });
    expect(file.trial).toEqual({ part: "codex", until: "2027-01-31" });
    expect(file.weeks).toHaveLength(1);
    expect(file.weeks[0]).toMatchObject({ since: "2026-12-01", until: "2026-12-07" });
    expect(file.weeks[0].times).toMatchObject({ started: 1, pushed: 1, minutes: [30] });
    expect(file.weeks[0].chats.executor).toMatchObject({ sessions: 1, turns: 3 });
    expect(file.builds).toEqual([
      { built: "2026-12-01", back: [{ by: "owner", day: "2026-12-02" }], cost: { all: 3 } },
    ]);
    // Sent once, a week's times and chats come from the file last written, its chat logs gone.
    rmSync(folder, { recursive: true, force: true });
    const again = poolFile({
      root: base,
      dirs: [folder],
      last: file,
      now: poolNow,
      project: "Alpha",
      machine: "one",
    });
    expect(again.weeks[0].times).toEqual(file.weeks[0].times);
    expect(again.weeks[0].chats).toEqual(file.weeks[0].chats);
  });

  it("plans numbers keeps a project's file in the folder, its names cleaned and its size bounded", () => {
    const dir = join(temp("numbers-keep-"), "workflow-numbers");
    const file = poolFileOf("Alpha", "one", [poolWeek("2026-12-07")]);
    // A first write makes the folders.
    const first = keepPool({ file, dir });
    expect(first).toEqual({ path: join(dir, "mine", "alpha", "one.json"), written: true });
    expect(JSON.parse(readFileSync(first.path, "utf8"))).toEqual(file);
    // Equal but for `at`: not written again.
    expect(keepPool({ file: { ...file, at: poolNow + 1000 }, dir }).written).toBe(false);
    expect(JSON.parse(readFileSync(first.path, "utf8")).at).toBe(poolNow);
    // Names cleaned as the sync carries them.
    const long = "m".repeat(120);
    const odd = keepPool({ file: poolFileOf(".My Project!", long, []), dir });
    expect(odd.path).toBe(join(dir, "mine", "my-project-", `${"m".repeat(95)}.json`));
    // Over 4,000,000 bytes, the oldest builds are left out until it fits.
    const builds = Array.from({ length: 5000 }, (_, i) => ({
      built: `2026-${String(i).padStart(5, "0")}`,
      note: "x".repeat(1000),
    })).reverse();
    const big = keepPool({ file: poolFileOf("Big", "one", [], { builds }), dir });
    const kept = readFileSync(big.path, "utf8");
    expect(Buffer.byteLength(kept)).toBeLessThanOrEqual(4_000_000);
    const left = JSON.parse(kept).builds.map((one: { built: string }) => one.built);
    expect(left.length).toBeGreaterThan(3000);
    expect(left).not.toContain("2026-00000");
    expect(left).toContain("2026-04999");
  });

  it("plans numbers reads the folder: the newer file of a place, nothing unreadable, no project gone quiet", () => {
    const dir = temp("numbers-read-");
    const put = (path: string, value: unknown) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), typeof value === "string" ? value : JSON.stringify(value));
    };
    put("all/alpha/one.json", poolFileOf("Alpha", "one", [poolWeek("2026-12-07")], { at: 1 }));
    put(
      "mine/alpha/one.json",
      poolFileOf("Alpha", "one", [poolWeek("2026-12-07", {}, { total: 50 })], { at: 2 }),
    );
    put(
      "all/beta/two.json",
      poolFileOf("Beta", "two", [poolWeek("2026-12-07", {}, { total: 300 })], { at: 5 }),
    );
    put("mine/beta/two.json", poolFileOf("Beta", "two", [poolWeek("2026-12-07")], { at: 4 }));
    put("all/gamma/three.json", "{ not json");
    put("all/delta/four.json", poolFileOf("Delta", "four", [poolWeek("2026-11-01")]));
    const read = readPool({ dir });
    expect(read.fetched).toBeNull();
    expect(read.files.map((one) => [one.project, one.at]).sort()).toEqual([
      ["Alpha", 2],
      ["Beta", 5],
      ["Delta", poolNow],
    ]);
    const lines = numbersWords(poolOf(read.files, { now: poolNow, project: "Alpha" }), {
      fetched: read.fetched,
      now: poolNow,
    });
    expect(lines[1]).toBe(
      "Only the projects on this machine are compared: nothing has brought other machines' numbers to the folder ~/.claude/workflow-numbers/all yet. The workflow plugin sends nothing anywhere; a sync that the owner sets up carries that folder between machines.",
    );
    expect(lines[2]).toMatch(/^Alpha \(1 week\): \$50 spent;/);
    expect(lines[3]).toMatch(/^Beta \(1 week\): \$300 spent;/);
    expect(lines.join("\n")).not.toContain("Delta");
    // Once the sync has fetched, the head says when and the line is gone.
    put("all/fetched.json", { at: new Date(2026, 11, 9, 8).getTime() });
    const fetched = readPool({ dir });
    const head = numbersWords(poolOf(fetched.files, { now: poolNow, project: "Alpha" }), {
      fetched: fetched.fetched,
      now: poolNow,
    });
    expect(head[0]).toMatch(
      / The other machines' numbers are those brought to that folder on 9 December\.$/,
    );
    expect(head[1]).toMatch(/^Alpha /);
  });

  /** A tool call as a log holds it. */
  const use = (id: string, name: string, input: object) => ({ type: "tool_use", id, name, input });
  /**
   * An executor's chat of 1 December that built plans/a.md, b.md and c.md, its
   * three Building lines at 10:00 and its one push at 11:00, `$1.60` of its own
   * turns and two reviews of `$0.16` each. `out` takes c.md out before the push;
   * `told` is the prompt.
   */
  const groupLog = (
    folder: string,
    id: string,
    {
      out = false,
      told = "Build plans/a.md, plans/b.md and plans/c.md together, as a group.",
      plans = ["a", "b", "c"],
    } = {},
  ) => {
    const at = (time: string) => `2026-12-01T${time}Z`;
    const write = { cache_creation_input_tokens: 100_000 };
    const building = (plan: string) =>
      use(plan, "Edit", {
        file_path: `/x/plans/${plan}.md`,
        old_string: "# A\n",
        new_string: `# A\n\n## Building, 1 December 2026, session ${id}\n`,
      });
    tokensLog(join(folder, `${id}.jsonl`), [
      { type: "agent-setting", agentSetting: "workflow:executor" },
      { type: "user", timestamp: at("10:00:00"), message: { content: told } },
      turnAt(`${id}1`, at("10:00:00"), write, plans.map(building)),
      ...plans.map((plan) => resultAt(at("10:00:01"), plan, "ok")),
      turnAt(`${id}2`, at("10:10:00"), {}, [
        ...["r1", "r2", "r3"].map((read) => use(read, "Read", { file_path: "/x/a.ts" })),
        ...(out
          ? [
              use("out", "Bash", {
                command:
                  "python3 - <<'E'\np='plans/c.md'\nnew='''## Taken out of a group, 1 December 2026\n\nBuilt with plans/a.md and plans/b.md, which went on without it.\n'''\nE",
              }),
            ]
          : []),
      ]),
      // Three reads of 1, 2 and 6 seconds.
      resultAt(at("10:10:01"), "r1", "x"),
      resultAt(at("10:10:02"), "r2", "x"),
      resultAt(at("10:10:06"), "r3", "x"),
      ...(out ? [resultAt(at("10:10:00"), "out", "")] : []),
      turnAt(`${id}3`, at("10:30:00"), write, [
        use("push", "Bash", { command: "git push origin HEAD:test" }),
      ]),
      resultAt(at("11:00:00"), "push", "To x\n   1..2  HEAD -> test"),
    ]);
    for (const [name, meta] of [
      ["p1", { agentType: "workflow:reviewer" }],
      ["c1", { agentType: "general-purpose", description: "code-review of the diff" }],
    ] as const) {
      const path = join(folder, id, "subagents", `agent-${name}`);
      const spent = { cache_creation_input_tokens: 20_000 };
      tokensLog(`${path}.jsonl`, [
        turnAt(name, at("10:20:00"), spent, [], "claude-opus-5-5", true),
      ]);
      writeFileSync(`${path}.meta.json`, JSON.stringify(meta));
    }
  };
  /**
   * A chat of the same day that built plans/<plan>.md alone, from 12:00 to its
   * push at `pushed`, its two turns each writing `write` tokens: $0.80 in all.
   */
  const aloneLog = (folder: string, plan: string, pushed = "12:50", write = 50_000) =>
    tokensLog(join(folder, `${plan}.jsonl`), [
      { type: "agent-setting", agentSetting: "workflow:executor" },
      turnAt(`${plan}1`, "2026-12-01T12:00:00Z", { cache_creation_input_tokens: write }, [
        use(`${plan}-line`, "Edit", {
          file_path: `/x/plans/${plan}.md`,
          new_string: `# A\n\n## Building, 1 December 2026, session ${plan}\n`,
        }),
      ]),
      resultAt("2026-12-01T12:00:01Z", `${plan}-line`, "ok"),
      turnAt(`${plan}2`, `2026-12-01T${pushed}:00Z`, { cache_creation_input_tokens: write }, [
        use(`${plan}-push`, "Bash", { command: "git push origin HEAD:test" }),
      ]),
      resultAt(`2026-12-01T${pushed}:00Z`, `${plan}-push`, "ok"),
    ]);
  const groupDay = { since: "2026-12-01", until: "2026-12-01" };

  it("a group's minutes are shared among its plans", () => {
    const folder = temp("group-times-");
    groupLog(folder, "g");
    const { builds } = timesOf([folder], groupDay);
    expect(builds.map(({ plan, group, minutes }) => ({ plan, group, minutes }))).toEqual(
      ["a.md", "b.md", "c.md"].map((plan) => ({ plan, group: 3, minutes: 20 })),
    );
    // The push took half an hour: ten minutes of it each. Each read is one plan's, at its own length.
    expect(builds.map((one) => one.shell)).toEqual([600_000, 600_000, 600_000]);
    expect(builds.flatMap((one) => one.reads)).toEqual([1, 2, 6]);
  });

  it("a plan taken out has no share", () => {
    const folder = temp("group-out-");
    groupLog(folder, "g", { out: true });
    const { builds } = timesOf([folder], groupDay);
    expect(builds.map(({ plan, group, minutes }) => ({ plan, group, minutes }))).toEqual(
      ["a.md", "b.md"].map((plan) => ({ plan, group: 2, minutes: 30 })),
    );
    const week = tokensOf([folder], groupDay);
    expect(week.pushed).toBe(2);
    expect(week.build).toBeCloseTo(1.92 / 2, 6);
  });

  it("the one plan left of a group is not said to be built alone", () => {
    const folder = temp("group-left-");
    groupLog(folder, "g", {
      out: true,
      told: "Build plans/a.md and plans/c.md together, as a group.",
      plans: ["a", "c"],
    });
    const times = timesWords(timesOf([folder], groupDay));
    expect(times[2]).toBe("Built together: 1 plan, median share 60 minutes.");
    const week = tokensOf([folder], { ...groupDay, small: () => true });
    expect([week.grouped.plans, week.aloneSmall.plans]).toEqual([1, 0]);
  });

  it("the plans of one group are one build in what chance explains", () => {
    const folder = temp("group-chance-");
    groupLog(folder, "g");
    aloneLog(folder, "d");
    const week = tokensOf([folder], groupDay);
    expect([week.pushed, week.pushes]).toEqual([4, 2]);
    // Four plans and two builds: too few to hold against another week's.
    const days = { since: "2026-11-24", until: "2026-11-30" };
    const review = { reviews: [{ at: 1, ...days, numbers: { ...week, ...days, build: 0.1 } }] };
    expect(tokensWords(week, { review }).join("\n")).toContain(
      "not compared: one of the two weeks had under 4 builds, plans built together counting as one (limit: up 15%).",
    );
  });

  it("two plans taken up one after the other with no word of a group are two builds", () => {
    const folder = temp("group-none-");
    groupLog(folder, "g", { told: "Build plans/a.md." });
    expect(
      timesOf([folder], groupDay).builds.map(({ plan, push, group }) => [plan, push > 0, group]),
    ).toEqual([
      ["a.md", false, 1],
      ["b.md", false, 1],
      ["c.md", true, 1],
    ]);
    expect(tokensOf([folder], groupDay).grouped).toEqual({ plans: 0, dollars: null });
  });

  it("a group's cost is shared among its plans", () => {
    const base = temp("group-cost-");
    const folder = join(base, "projects", "here");
    groupLog(folder, "g");
    const week = tokensOf([folder], groupDay);
    expect(week.pushed).toBe(3);
    expect(week.build).toBeCloseTo(0.64, 6);
    expect(week.grouped.dollars).toBeCloseTo(0.64, 6);
    const record = () =>
      recordBuilds({
        dirs: [folder],
        plans: join(base, "plans"),
        file: join(base, ".claude", "builds.json"),
        follows: join(base, ".claude", "follows.jsonl"),
        now: 1,
      }).builds;
    const builds = record();
    for (const plan of ["plans/a.md", "plans/b.md", "plans/c.md"]) {
      expect(builds[plan].cost.all).toBeCloseTo(0.64, 6);
      expect(builds[plan].cost.planReview).toBeCloseTo(0.16 / 3, 6);
      expect(builds[plan].cost.codeReview).toBeCloseTo(0.16 / 3, 6);
    }
    // Recorded with three plans, then one is taken out: what it held goes to the rest.
    groupLog(folder, "g", { out: true });
    const after = record();
    expect(after["plans/a.md"].cost.all).toBeCloseTo(0.96, 6);
    expect(after["plans/c.md"].cost).toBeNull();
  });

  it("a build's record says its group", () => {
    const base = temp("group-record-");
    const folder = join(base, "projects", "here");
    const file = join(base, ".claude", "builds.json");
    groupLog(folder, "g");
    aloneLog(folder, "d");
    recordBuilds({ dirs: [folder], plans: join(base, "plans"), file, follows: "" });
    const { builds } = JSON.parse(readFileSync(file, "utf8"));
    expect(["a", "b", "c"].map((plan) => builds[`plans/${plan}.md`].group)).toEqual([3, 3, 3]);
    expect(builds["plans/d.md"]).not.toHaveProperty("group");
  });

  /** The small plans built alone, each with the time of its push: 30, 40, 50 and 50 minutes, $0.80 each. */
  const smallAlone = { d: "12:30", e: "12:40", f: "12:50", h: "12:50" };
  /**
   * A checkout whose queue built plans/a.md, b.md and c.md together on 1
   * December, the plans of `small` alone, and k.md and l.md alone, which are not
   * small: 110 minutes and $3.20 each. `pull` makes the project land by pull
   * request, where the small plans are the fixes. `said` gives the lines of a
   * command of its queue, run on 8 December.
   */
  const sidesOf = (name: string, small: Record<string, string>, pull = false) => {
    const kinds = pull
      ? {
          small: "Plan only, 1 December 2026, for Javi.\nLands: fix.\n",
          k: "Plan only, 1 December 2026, for Javi.\nLands: fix, now.\n",
          l: "Short plan, 1 December 2026, for Javi.\nLands: topic big-one.\n",
        }
      : {
          small: "Short plan, 1 December 2026, for Javi.\n",
          k: "Plan only, 1 December 2026, for Javi.\nLands: fix.\n",
          l: "Plan only, 1 December 2026, for Javi.\n",
        };
    const built = (header: string) =>
      `# One\n\n${header}\n## Built, 1 December 2026\n\nPushed abc1234 to \`test\`.\n`;
    const names = ["a", "b", "c", ...Object.keys(small)];
    const one = pool(
      name,
      {
        ...Object.fromEntries(names.map((plan) => [`${plan}.md`, built(kinds.small)])),
        "k.md": built(kinds.k),
        "l.md": built(kinds.l),
      },
      pull ? "land: pull-request\n" : "",
    );
    const projects = temp("sides-projects-");
    const folder = join(projects, one.dir.replace(/[^a-zA-Z0-9]/g, "-"));
    groupLog(folder, "g");
    for (const [plan, pushed] of Object.entries(small)) aloneLog(folder, plan, pushed);
    for (const plan of ["k", "l"]) aloneLog(folder, plan, "13:50", 200_000);
    const numbers = temp("sides-numbers-");
    const said = (...args: string[]) =>
      one
        .queue(
          args,
          {},
          {
            WORKFLOW_PROJECTS: projects,
            WORKFLOW_NUMBERS: numbers,
            WORKFLOW_NOW: String(new Date(2026, 11, 8, 12).getTime()),
          },
        )
        .split("\n");
    const days = ["--since", "2026-12-01", "--until", "2026-12-01"];
    const from = (lines: string[], start: string) => lines.filter((line) => line.startsWith(start));
    return {
      ...one,
      numbers,
      said,
      times: () => said("times", ...days),
      timesLine: () => from(said("times", ...days), "Built alone"),
      tokensLine: () => from(said("tokens", ...days), "Average cost:"),
    };
  };

  it("plans built together are set beside small plans built alone", () => {
    for (const pull of [false, true]) {
      const one = sidesOf(pull ? "SidesPull" : "SidesPush", smallAlone, pull);
      expect(one.times().slice(1, 4)).toEqual([
        "For those 9, from the start of the build to its first push (a plan built together with others counts its equal share of their time): median 40 minutes, shortest 20, longest 110.",
        "Built together: 3 plans, median share 20 minutes.",
        "Built alone, among short plans and fixes (the only kinds grouped): 4 plans, median 40 minutes.",
      ]);
      expect(one.tokensLine()).toEqual([
        "Average cost: $0.64 a plan built together, an equal share of its group's cost (3 plans); $0.80 a short plan or fix alone (4 plans).",
      ]);
    }
  });

  it("too few small plans built alone give no figure", () => {
    const { h: _, ...three } = smallAlone;
    for (const [n, small] of [
      [3, three],
      [0, {}],
    ] as const) {
      const one = sidesOf(`SidesFew${n}`, small);
      expect(one.timesLine()).toEqual([
        `Built alone, among short plans and fixes (the only kinds grouped): ${n}, too few to compare.`,
      ]);
      expect(one.tokensLine()).toEqual([
        `Average cost: $0.64 a plan built together, an equal share of its group's cost (3 plans); a short plan or fix alone, too few to compare (${n}).`,
      ]);
      one.said("cost", "--summary");
      expect(one.said("numbers").filter((line) => line.includes(", alone: "))).toEqual([
        `SidesFew${n}, alone: ${n} short plans and fixes, too few to compare.`,
      ]);
    }
  });

  it("a plan whose file is gone is of no size", () => {
    const one = sidesOf("SidesGone", smallAlone);
    const [before] = one.times();
    rmSync(join(one.dir, "plans", "h.md"));
    expect(one.times()[0]).toBe(before);
    expect(one.timesLine()[0]).toContain("(the only kinds grouped): 3, too few to compare.");
    expect(one.tokensLine()[0]).toContain("(3 plans); a short plan or fix alone, too few to");
    // The plans built together are known by the log: their files are not asked.
    for (const plan of ["a", "b", "c"]) rmSync(join(one.dir, "plans", `${plan}.md`));
    expect(one.times()[2]).toBe("Built together: 3 plans, median share 20 minutes.");
  });

  it("a week with no group says nothing of groups", () => {
    const folder = temp("group-quiet-");
    aloneLog(folder, "d");
    const said = [
      ...timesWords(timesOf([folder], groupDay)),
      ...tokensWords(tokensOf([folder], groupDay)),
      ...numbersOf([poolFileOf("Alpha", "one", [poolWeek("2026-12-07")])]),
    ].join("\n");
    expect(said).not.toMatch(/built together|built alone|grouped|equal share/i);
  });

  it("a project's week holds the small plans built alone", () => {
    const one = sidesOf("SidesWeek", smallAlone);
    // The weekly review measures the dollars, and the file is written from it.
    one.said("cost", "--summary");
    const lines = one.said("numbers");
    const mine = join(one.numbers, "mine", "sidesweek");
    const file = JSON.parse(readFileSync(join(mine, readdirSync(mine)[0]), "utf8"));
    const [week] = file.weeks;
    expect(week.numbers.grouped).toEqual({ plans: 3, dollars: expect.closeTo(0.64, 6) });
    expect(week.numbers.aloneSmall).toEqual({ plans: 4, dollars: expect.closeTo(0.8, 6) });
    expect(week.times).toMatchObject({ grouped: 20, aloneSmall: 45 });
    expect([...week.times.each.aloneSmall].sort()).toEqual([30, 40, 50, 50]);
    expect(week.numbers).not.toHaveProperty("alone");
    expect(week.times).not.toHaveProperty("alone");
    const own = lines.findIndex((line) => line.startsWith("SidesWeek (1 week): "));
    expect(lines[own]).toContain(
      "to its first push (a plan built in a group counts its equal share of the group's time), and for ",
    );
    expect(lines.slice(own + 1, own + 3)).toEqual([
      "SidesWeek, grouped: 3 plans built in groups, each counted at an equal share of its group's cost and time: average $0.64 a plan, median 20 minutes.",
      "SidesWeek, alone: 4 short plans and fixes built one at a time (the only kinds grouped): average $0.80 a plan, median 45 minutes.",
    ]);
  });

  /** A week of `poolFile`'s with the minutes of a group's plans, and of the side `key` built alone. */
  const sidesWeek = (
    until: string,
    grouped: number[],
    key = "aloneSmall",
    alone: number[] = [],
  ) => {
    const week = poolWeek(until);
    const side = (list: number[]) => ({ plans: list.length, dollars: list.length ? 1 : null });
    return {
      ...week,
      numbers: { ...week.numbers, grouped: side(grouped), [key]: side(alone) },
      times: { ...week.times, each: { grouped, [key]: alone } },
    };
  };
  const aloneRow = (weeks: object[]) =>
    numbersOf([poolFileOf("Alpha", "one", weeks)]).filter((l) => l.startsWith("Alpha, alone"));

  it("a project's weeks are added by each plan's minutes, not by their medians", () => {
    const weeks = [
      sidesWeek("2026-12-07", [2, 2, 100, 100], "aloneSmall", [5, 5, 90]),
      sidesWeek("2026-11-30", [10, 10], "aloneSmall", [20]),
    ];
    expect(weeksAdded(weeks).grouped).toEqual({ plans: 6, minutes: 10, dollars: 1 });
    // Three in one week and one in the other: four over the weeks, enough to compare.
    expect(aloneRow(weeks)).toEqual([
      "Alpha, alone: 4 short plans and fixes built one at a time (the only kinds grouped): average $1.00 a plan, median 13 minutes.",
    ]);
    // Four pushed in a week that three of them did not start in: one's minutes are no median.
    const late = sidesWeek("2026-12-07", [20], "aloneSmall", [30, 40, 50, 60]);
    late.times.each.aloneSmall = [200];
    expect(aloneRow([late])).toEqual([
      "Alpha, alone: 4 short plans and fixes built one at a time (the only kinds grouped): average $1.00 a plan.",
    ]);
    expect(aloneRow(weeks.slice(1))).toEqual([
      "Alpha, alone: 1 short plan or fix, too few to compare.",
    ]);
  });

  it("an older week's plans built alone are not taken for small ones", () => {
    const old = sidesWeek("2026-11-30", [10, 10], "alone", [200, 200, 200, 200, 200]);
    expect(aloneRow([old])).toEqual(["Alpha, alone: 0 short plans and fixes, too few to compare."]);
    // Its dollars kept before the change, its minutes measured after: neither is read.
    const mixed = {
      ...old,
      times: { ...old.times, each: { grouped: [], aloneSmall: [200, 200] } },
    };
    const now = sidesWeek("2026-12-07", [20], "aloneSmall", [30, 40, 50, 60]);
    expect(weeksAdded([mixed, now]).aloneSmall).toEqual({ plans: 4, minutes: 45, dollars: 1 });
  });

  /** The record of three plans of one group whose "Built" says `half` of the trial, with a lone build beside them. */
  const groupTrial = (half: string) => {
    const base = temp("group-trial-");
    const plans = join(base, "plans");
    mkdirSync(plans, { recursive: true });
    const reviews = (said: string) =>
      `Reviews: plan. 120 lines added or deleted in 3 files. The code review ${said}. Until 15 April 2027 that review is left out, at random, of half of the builds.`;
    const others = {
      a: "plans/b.md\nand plans/c.md",
      b: "plans/a.md and plans/c.md",
      c: "plans/a.md and plans/b.md",
    };
    for (const [name, rest] of Object.entries(others))
      writeFileSync(
        join(plans, `${name}.md`),
        builtPlan(name, "1 December 2026", [
          `Built in a group with ${rest}.`,
          reviews(`${half} these 3 plans together`),
          "Code review: 2 findings; fixed 1.",
          ...(name === "b" ? ["Run failed: 48594170285; fixed in abc1234."] : []),
        ]),
      );
    writeFileSync(
      join(plans, "d.md"),
      builtPlan("d", "1 December 2026", [reviews(`${half} this build`)]),
    );
    const folder = join(base, "projects", "here");
    groupLog(folder, "g");
    mkdirSync(join(base, ".claude"));
    const file = join(base, ".claude", "builds.json");
    const record = recordBuilds({ dirs: [folder], plans, file, follows: "" });
    const trial = { part: "code-review", until: "2027-04-15" };
    const pooled = poolFile({ root: base, now: poolNow, project: "Alpha", machine: "one", trial });
    return { builds: Object.values(record.builds) as Record<string, unknown>[], trial, pooled };
  };

  it("a group is one build in the half that ran the review", () => {
    const { builds, trial, pooled } = groupTrial("runs on");
    const nothing = { n: 0, back: 0 };
    expect(trialScore(builds, trial, poolNow)).toEqual({
      with: { n: 2, back: 1 },
      without: nothing,
    });
    const [group] = inTrial(builds, trial, "with").filter((one) => one.together);
    expect(group.cost.all).toBeCloseTo(1.92, 6);
    expect(group.cost.codeReview).toBeCloseTo(0.16, 6);
    expect(group.findings.codeReview).toEqual({ found: 6, fixed: 3 });
    // The file sent to the other projects names no plan and counts the group once too.
    expect(JSON.stringify(pooled)).not.toContain("plans/");
    expect(trialScore(pooled.builds, trial, poolNow).with).toEqual({ n: 2, back: 1 });
    // An older file of the project that holds the same plans changes nothing.
    const older = pooled.builds.map((one: object) => ({ ...one, runFailed: false }));
    const both = inTrial([...pooled.builds, ...older], trial, "with");
    const held = both.filter((one) => one.together);
    expect(held.map((one) => [one.built, one.runFailed])).toEqual([["2026-12-01", true]]);
    // With one of its plans not on record, the group is not counted.
    const some = builds.filter((one) => one.plan !== "plans/c.md");
    expect(trialScore(some, trial, poolNow).with).toEqual({ n: 1, back: 0 });
  });

  it("a group is one build in the half left out", () => {
    const { builds, trial } = groupTrial("is left out of");
    const nothing = { n: 0, back: 0 };
    expect(trialScore(builds, trial, poolNow)).toEqual({
      with: nothing,
      without: { n: 2, back: 1 },
    });
  });

  it("plans numbers gives each project's questions a week", () => {
    const asked = (until: string, questions?: object) => {
      const counts = { commands: 30, withCalls: 10, ...(questions ? { questions } : {}) };
      return poolWeek(until, {}, { counts });
    };
    const lines = numbersOf([
      poolFileOf("Alpha", "one", [
        asked("2026-11-23"),
        asked("2026-11-30", { asked: 12, answered: 10, recommended: 6 }),
        asked("2026-12-07", { asked: 20, answered: 20, recommended: 9 }),
      ]),
      poolFileOf("Beta", "two", [asked("2026-12-07")]),
      // One week on two machines is one week of his answers.
      ...["three", "four"].map((machine, i) =>
        poolFileOf("Gamma", machine, [
          asked("2026-12-07", { asked: 10, answered: 10, recommended: 5 + i }),
        ]),
      ),
    ]);
    expect(lines.find((line) => line.startsWith("Gamma "))).toContain(
      "on average 20 answered a week, and in 55% he chose",
    );
    // The week written before the questions were counted is in neither the sums nor the average.
    expect(lines.find((line) => line.startsWith("Alpha (3 weeks): "))).toMatch(
      /\. Questions put to Javi: on average 15 answered a week, and in 50% he chose the option marked as recommended\.$/,
    );
    expect(lines.find((line) => line.startsWith("Beta (1 week): "))).not.toContain("Questions");
  });

  it("plans numbers adds dollars, not shares, and counts a project on two machines once", () => {
    const lines = numbersOf([
      poolFileOf("Alpha", "one", [poolWeek("2026-12-07", { reviews: 20 }, { total: 100 })]),
      poolFileOf("Beta", "two", [poolWeek("2026-12-07", { reviews: 10 }, { total: 200 })]),
      poolFileOf("Beta", "three", [poolWeek("2026-12-07", { reviews: 10 }, { total: 100 })]),
    ]);
    expect(lineOf(lines, "reviews")).toContain(
      ": Alpha 20.0% (from 1 week only), Beta 10.0% (limit 12%)".replace(
        " (limit",
        ", all together 12.5% (limit",
      ),
    );
    expect(lines).toContain(
      "Beta (2 weeks, 2 machines): $300 spent; 4 plans built at $37.50 each and 2 plans written at $37.50 each; building a plan took 35 minutes at the median, from the start of the work to its first push, and for 14% of all that building time the executor was waiting for a shell command to end.",
    );
    expect(lines).toContain(
      "All 2 projects together: $400 spent; 6 plans built at $33.33 each and 3 plans written at $33.33 each; building a plan took 35 minutes at the median, from the start of the work to its first push, and for 14% of all that building time the executor was waiting for a shell command to end.",
    );
    expect(lines).toContain(
      "How many replies an agent gave in one chat, at the median. An executor: Alpha 50, Beta 50. A planner: Alpha 20, Beta 20.",
    );
  });

  it("plans numbers counts once a week two machine names of one checkout both hold, and commands by the weeks that counted them", () => {
    const old = poolWeek("2026-11-30", {}, { counts: null as never });
    const same = poolWeek("2026-12-07");
    const lines = numbersOf([
      poolFileOf("Alpha", "box-1", [old, same], {
        at: poolNow - 1000,
        builds: [{ built: "2026-12-01" }],
      }),
      poolFileOf("Alpha", "box-2", [old, same], {
        builds: [{ built: "2026-12-01" }, { built: "2026-12-01" }],
      }),
      poolFileOf("Beta", "two", [poolWeek("2026-12-07"), poolWeek("2026-11-30")]),
    ]);
    expect(lines.find((line) => line.startsWith("Alpha "))).toMatch(
      /^Alpha \(2 weeks\): \$200 spent; 4 plans built/,
    );
    expect(lineOf(lines, "commands")).toContain(
      ": Alpha 3.00 (from 1 week only), Beta 3.00, all together 3.00",
    );
    expect(lineOf(lines, "commands")).toMatch(/ Too early to say:/);
    expect(lineOf(lines, "reviews")).toMatch(/ Within its limit in every project\.$/);
    expect(lines.find((line) => line.startsWith("All builds:"))).toMatch(/^All builds: /);
    expect(lines.find((line) => line.startsWith("What each review"))).toContain(
      "(2 builds on record)",
    );
  });

  it("plans numbers ends each signal's line by how many projects are past its limit", () => {
    const two = (reviews: number) => [
      poolWeek("2026-12-07", { reviews }),
      poolWeek("2026-11-30", { reviews }),
    ];
    const setup = SIGNALS.find((one) => one.key === "reviews")?.setup;
    // alone, past its limit and within it
    expect(lineOf(numbersOf([poolFileOf("Alpha", "one", two(20))]), "reviews")).toMatch(
      / Only Alpha measured it, so there is nothing to compare it with; it is past its limit there\.$/,
    );
    expect(lineOf(numbersOf([poolFileOf("Alpha", "one", two(5))]), "reviews")).toMatch(
      / Only Alpha measured it, so there is nothing to compare it with; it is within its limit there\.$/,
    );
    // alone with one week of numbers: still past or within
    expect(
      lineOf(
        numbersOf([poolFileOf("Alpha", "one", [poolWeek("2026-12-07", { reviews: 20 })])]),
        "reviews",
      ),
    ).toMatch(
      / \(from 1 week only\).* Only Alpha measured it, so there is nothing to compare it with; it is past its limit there\.$/,
    );
    // early
    expect(
      lineOf(
        numbersOf([
          poolFileOf("Alpha", "one", two(20)),
          poolFileOf("Beta", "two", [poolWeek("2026-12-07", { reviews: 20 })]),
        ]),
        "reviews",
      ),
    ).toMatch(
      / Too early to say: a project is judged once it has two weeks of numbers, and fewer than two projects have them\.$/,
    );
    // none
    expect(
      lineOf(
        numbersOf([poolFileOf("Alpha", "one", two(5)), poolFileOf("Beta", "two", two(6))]),
        "reviews",
      ),
    ).toMatch(/ Within its limit in every project\.$/);
    // all
    expect(
      lineOf(
        numbersOf([poolFileOf("Alpha", "one", two(20)), poolFileOf("Beta", "two", two(30))]),
        "reviews",
      ),
    ).toMatch(
      / Past its limit in every project, which points at the workflow itself and not at one project: the fix would be in the workflow plugin\.$/,
    );
    // some
    expect(
      lineOf(
        numbersOf([
          poolFileOf("Alpha", "one", two(20)),
          poolFileOf("Beta", "two", two(5)),
          poolFileOf("Gamma", "three", two(6)),
        ]),
        "reviews",
      ),
    ).toMatch(
      new RegExp(
        ` Past its limit in Alpha and within it in Beta and Gamma, which points at something set up differently in Alpha: the fix would be in the setup of Alpha\\. What in a project's setup moves this number, and so where to look \\(\\.claude/workflow\\.md is the project's file of settings for the workflow\\): ${setup?.replace(/[.()]/g, "\\$&")}\\.$`,
      ),
    );
  });

  it("plans numbers adds the long results over the weeks that hold them", () => {
    const old = poolWeek("2026-11-23", { long: 3, longAlone: undefined }, { pushed: 6 });
    const few = poolWeek("2026-11-30", { longAlone: null }, { pushed: 3 });
    const held = poolWeek("2026-12-07", { longAlone: 0.5 }, { pushed: 4 });
    expect(weeksAdded([old, few, held]).signals.longAlone).toBe(0.5);
    expect(weeksAdded([old, few]).signals.longAlone).toBeNull();
    // Each week by its plans built: 2 and 12 results over 16 plans.
    const more = poolWeek("2026-12-08", { longAlone: 1 }, { pushed: 12 });
    expect(weeksAdded([old, few, held, more]).signals.longAlone).toBe(14 / 16);
    // A project is judged by the weeks that hold the number, not by all it has.
    const lines = numbersOf([
      poolFileOf("Alpha", "one", [old, few, held]),
      poolFileOf("Beta", "two", [
        poolWeek("2026-12-07", {}, { pushed: 4 }),
        poolWeek("2026-11-30", {}, { pushed: 4 }),
      ]),
    ]);
    expect(lineOf(lines, "longAlone")).toMatch(
      /: Alpha 0\.50 \(from 1 week only\), Beta 0\.50, all together 0\.50 \(limit 0\.5\)\. Too early to say:/,
    );
  });

  it("plans numbers adds a trial's builds across projects, by project first", () => {
    const builds = (until: string, arm: string, n: number, back: number) =>
      Array.from({ length: n }, (_, i) => ({
        built: "2026-11-01",
        trial: { part: "code-review", arm, until },
        runFailed: i < back,
      }));
    const alpha = poolFileOf("Alpha", "one", [poolWeek("2026-12-07")], {
      trial: { part: "code-review", until: "2027-04-15" },
      builds: [...builds("2027-04-15", "with", 30, 3), ...builds("2027-04-15", "without", 30, 10)],
    });
    const beta = poolFileOf("Beta", "two", [poolWeek("2026-12-07")], {
      trial: { part: "code-review", until: "2027-03-01" },
      builds: [...builds("2027-03-01", "with", 10, 1), ...builds("2027-03-01", "without", 10, 4)],
    });
    const lines = numbersOf([alpha, beta]);
    expect(lines.find((line) => line.startsWith("What each review"))).toMatch(
      /^What each review of a build costs and what it found, in 2 projects together, from 1 November/,
    );
    expect(lines.at(-3)).toBe(
      "The trial of the code review, by project. In this trial the code review, a check of a build by another agent, is left out, at random, of half of the builds of 31 to 300 changed lines, to see whether the builds that went without it need fixing more often. A build came back when that build needed fixing within seven days of its push. Alpha: with the review, 3 of 30 builds came back; without it, 10 of 30. Beta: with the review, 1 of 10 builds came back; without it, 4 of 10.",
    );
    expect(lines.at(-2)).toMatch(
      /: with the review 4 of 40 builds came back, without it 14 of 40\.$/,
    );
    expect(lines.at(-1)).toBe(
      "Without the code review more builds came back: between 10 and 39 more in every 100 (nine chances in ten that the true difference is in that range).",
    );
    // A trial in one project only: no builds of two are added together.
    expect(numbersOf([alpha, { ...beta, trial: null }]).at(-1)).toBe(
      'Right now fewer than two projects have a trial of the same review (a check of a build by another agent, left out of some builds at random to see what it is worth), so no builds of two projects are added together here. The command "plans worth", run in a project, says what each review costs and finds there.',
    );
  });

  it("plans tokens: tokensOf gives the two sums of commands, and every signal but buildChange says what in a setup moves it", () => {
    const base = temp("tokens-counts-");
    const folder = join(base, "projects", "here");
    tokensLog(join(folder, "ex.jsonl"), [
      { type: "agent-setting", agentSetting: "workflow:executor" },
      turnAt("c1", "2026-12-01T10:00:00Z", { cache_creation_input_tokens: 1000 }, [
        { type: "tool_use", id: "u1", name: "Bash", input: { command: "ls && pwd && date" } },
      ]),
      turnAt("c2", "2026-12-01T10:01:00Z", { cache_read_input_tokens: 1000 }, [
        { type: "tool_use", id: "u2", name: "Read", input: { file_path: "/x" } },
      ]),
    ]);
    const week = tokensOf([folder], { since: "2026-12-01", until: "2026-12-01" });
    expect(week.counts).toMatchObject({ commands: 4, withCalls: 2 });
    expect(week.signals.commands).toBe(2);
    expect(SIGNALS.filter((one) => !one.setup).map((one) => one.key)).toEqual(["buildChange"]);
  });

  it("plans tokens prices a week by kind and by agent, a subagent's turns with the session that started it", () => {
    const one = pool("Tokens", {});
    const folder = join(
      process.env.WORKFLOW_PROJECTS as string,
      one.dir.replace(/[^a-zA-Z0-9]/g, "-"),
    );
    const plan = (name: string) => join(one.dir, "plans", name);
    // An executor: its start, a turn writing its Building line, a push, and a turn after the week.
    tokensLog(join(folder, "ex.jsonl"), [
      { type: "agent-setting", agentSetting: "workflow:executor" },
      {
        type: "user",
        timestamp: "2026-11-27T10:00:00Z",
        message: { content: "Build plans/a.md." },
      },
      turnAt("e1", "2026-11-27T10:00:00Z", { cache_creation_input_tokens: 100_000 }),
      turnAt(
        "e2",
        "2026-11-27T10:05:00Z",
        {
          cache_read_input_tokens: 100_000,
          cache_creation_input_tokens: 10_000,
          output_tokens: 1000,
        },
        [
          {
            type: "tool_use",
            id: "t1",
            name: "Edit",
            input: {
              file_path: plan("a.md"),
              old_string: "# A\n",
              new_string: "# A\n\n## Building, 27 November 2026, session ex\n",
            },
          },
        ],
      ),
      resultAt("2026-11-27T10:05:01Z", "t1", "ok"),
      turnAt(
        "e3",
        "2026-11-27T10:10:00Z",
        { cache_read_input_tokens: 110_000, output_tokens: 1000 },
        [
          {
            type: "tool_use",
            id: "t2",
            name: "Bash",
            input: { command: "git push origin HEAD:test" },
          },
        ],
      ),
      resultAt("2026-11-27T10:10:05Z", "t2", "To x\n   1..2  HEAD -> test"),
      turnAt("e4", "2026-12-03T10:00:00Z", {
        cache_read_input_tokens: 110_000,
        output_tokens: 1000,
      }),
    ]);
    // Its reviewer, a subagent: priced with the executor, and counted as a review.
    tokensLog(join(folder, "ex", "subagents", "agent-r1.jsonl"), [
      turnAt(
        "s1",
        "2026-11-27T10:06:00Z",
        { cache_creation_input_tokens: 20_000 },
        [],
        "claude-opus-5-5",
        true,
      ),
    ]);
    writeFileSync(
      join(folder, "ex", "subagents", "agent-r1.meta.json"),
      JSON.stringify({ agentType: "workflow:reviewer", description: "Review diff against plan" }),
    );
    // A planner on Fable 5.2, at its own prices, writing its Planning line.
    tokensLog(join(folder, "pl.jsonl"), [
      { type: "agent-setting", agentSetting: "workflow:planner" },
      turnAt(
        "p1",
        "2026-11-28T09:00:00Z",
        { cache_creation_input_tokens: 50_000 },
        [
          {
            type: "tool_use",
            id: "t3",
            name: "Write",
            input: {
              file_path: plan("b.md"),
              content: "# B\n\n## Planning, 28 November 2026, session pl\n",
            },
          },
        ],
        "claude-fable-5-2",
      ),
      resultAt("2026-11-28T09:00:01Z", "t3", "ok"),
      turnAt(
        "p2",
        "2026-11-28T09:01:00Z",
        { cache_read_input_tokens: 50_000, output_tokens: 2000 },
        [],
        "claude-fable-5-2",
      ),
    ]);
    const numbers = tokensOf([folder], { since: "2026-11-26", until: "2026-12-02" });
    // Executor: start 100k x $8 = $0.80; reads 210k x $0.20 = $0.042; new 10k x $8 = $0.08;
    // output 2k x $20 = $0.04; its reviewer's start 20k x $8 = $0.16. Planner: 50k x $16 =
    // $0.80, 50k x $0.20 = $0.01, 2k x $40 = $0.08.
    expect(numbers.transcripts).toBe(3);
    expect(numbers.total).toBeCloseTo(2.012, 6);
    expect(numbers.kinds.start).toBeCloseTo(1.76, 6);
    expect(numbers.kinds.read).toBeCloseTo(0.052, 6);
    expect(numbers.kinds.new).toBeCloseTo(0.08, 6);
    expect(numbers.kinds.output).toBeCloseTo(0.12, 6);
    expect(numbers.agents.executor).toBeCloseTo(1.122, 6);
    expect(numbers.agents.planner).toBeCloseTo(0.89, 6);
    expect([numbers.pushed, numbers.planned]).toEqual([1, 1]);
    expect(numbers.signals.reviews).toBeCloseTo((100 * 0.16) / 2.012, 6);
    const tokens = (...args: string[]) =>
      spawnSync("node", [join(here, "plan-queue.mjs"), "tokens", ...args], {
        env: one.env,
        encoding: "utf8",
      });
    const said = tokens("--since", "2026-11-26", "--until", "2026-12-02").stdout.split("\n");
    expect(said.slice(0, 7)).toEqual([
      "Where this queue's tokens went from 26 November to 2 December, both days included (3 chat logs, counting those of the agents another agent started): $2.01, at the prices read on 3 December 2026 from platform.claude.com/docs/en/about-claude/pricing.",
      "By kind: context read again from the cache 3%, new context written to the cache 4%, what the agents wrote 6%, the first turn of each chat, which loads its instructions, 87%, context paid for again after a pause of over an hour 0%, compactions (a long chat summarized to shorten it) 0%.",
      "By agent, each one's figure counting the agents it started: executors $1.12 (56%), planners $0.89 (44%), the assistant $0.00 (0%).",
      "Pauses and compactions: executors' chats never paused over an hour and then paid for their whole context again; planners' chats never did; the assistant's chat never did. The assistant's chat was never compacted. The queue never sent a quiet chat a message to keep its context stored.",
      // The build is counted whole: its turn after the week too, $0.042.
      "Per plan: $1.16 to build (the average of 1 plan pushed), $0.89 to plan (the average of 1 plan written).",
      "Questions put to Javi: none.",
      "What the review watches; a line is flagged when its number is on the wrong side of its limit:",
    ]);
    expect(said.at(-2)).toBe(
      "The weekly review has not run yet; the queue runs it in the background once a week.",
    );
    const wrong = tokens("--from", "2026-12-01");
    expect(wrong.status).toBe(2);
    expect(wrong.stderr.split("\n")[0]).toBe('plans: unknown option "--from"');
    expect(tokens("--since", "2026-02-30").status).toBe(2);
    expect(tokens("--since", "2026-12-02", "--until", "2026-11-26").status).toBe(2);
  });

  it("plans tokens counts a build whole in the week of its first push", () => {
    const folder = temp("tokens-whole-");
    // Each turn writes 100,000 tokens of new context: $0.80.
    const turn = (id: string, at: string, uses: object[] = []) =>
      turnAt(id, at, { cache_creation_input_tokens: 100_000 }, uses);
    const building = (id: string, plan: string) => ({
      type: "tool_use",
      id,
      name: "Edit",
      input: {
        file_path: `/x/plans/${plan}.md`,
        old_string: "# A\n",
        new_string: "# A\n\n## Building, 9 December 2026, session x\n",
      },
    });
    const push = (id: string) => ({
      type: "tool_use",
      id,
      name: "Bash",
      input: { command: "git push origin HEAD:test" },
    });
    const executor = { type: "agent-setting", agentSetting: "workflow:executor" };
    // Its Building line the day before the week, its push in it.
    tokensLog(join(folder, "a.jsonl"), [
      executor,
      turn("a1", "2026-12-09T22:00:00Z"),
      turn("a2", "2026-12-09T22:05:00Z", [building("t1", "a")]),
      resultAt("2026-12-09T22:05:01Z", "t1", "ok"),
      turn("a3", "2026-12-10T01:00:00Z", [push("t2")]),
      resultAt("2026-12-10T01:00:05Z", "t2", "To x\n   1..2  HEAD -> test"),
    ]);
    // Its reviewer, started before the week: 20,000 tokens, $0.16.
    tokensLog(join(folder, "a", "subagents", "agent-r1.jsonl"), [
      turnAt(
        "s1",
        "2026-12-09T23:00:00Z",
        { cache_creation_input_tokens: 20_000 },
        [],
        "claude-opus-5-5",
        true,
      ),
    ]);
    writeFileSync(
      join(folder, "a", "subagents", "agent-r1.meta.json"),
      JSON.stringify({ agentType: "workflow:reviewer", description: "Review diff against plan" }),
    );
    // A build begun in the week and not pushed: in no plan's cost.
    tokensLog(join(folder, "b.jsonl"), [
      executor,
      turn("b1", "2026-12-11T09:00:00Z", [building("t3", "b")]),
      resultAt("2026-12-11T09:00:01Z", "t3", "ok"),
      turn("b2", "2026-12-11T09:05:00Z"),
    ]);
    const week = { since: "2026-12-10", until: "2026-12-16" };
    const one = tokensOf([folder], week);
    expect(one.pushed).toBe(1);
    expect(one.build).toBeCloseTo(3 * 0.8 + 0.16, 6);
    expect(one.buildSpread).toBe(0);
    // A second build, of $0.80: the spread is their sample standard deviation.
    tokensLog(join(folder, "c.jsonl"), [
      executor,
      {
        type: "user",
        timestamp: "2026-12-12T09:00:00Z",
        message: { content: "Build plans/c.md." },
      },
      turn("c1", "2026-12-12T09:00:00Z", [push("t4")]),
      resultAt("2026-12-12T09:00:05Z", "t4", "To x\n   1..2  HEAD -> test"),
    ]);
    // A copy of that chat holds its push again: counted once.
    writeFileSync(join(folder, "c-copy.jsonl"), readFileSync(join(folder, "c.jsonl")));
    // A plan first pushed before the week and pushed again in it: left out.
    tokensLog(join(folder, "d.jsonl"), [
      executor,
      {
        type: "user",
        timestamp: "2026-12-09T09:00:00Z",
        message: { content: "Build plans/d.md." },
      },
      turn("d1", "2026-12-09T09:00:00Z", [push("t5")]),
      resultAt("2026-12-09T09:00:05Z", "t5", "To x\n   1..2  HEAD -> test"),
      turn("d2", "2026-12-10T09:00:00Z"),
    ]);
    tokensLog(join(folder, "e.jsonl"), [
      executor,
      {
        type: "user",
        timestamp: "2026-12-11T09:00:00Z",
        message: { content: "Build plans/d.md." },
      },
      turn("e1", "2026-12-11T09:00:00Z", [push("t6")]),
      resultAt("2026-12-11T09:00:05Z", "t6", "To x\n   1..2  HEAD -> test"),
    ]);
    const two = tokensOf([folder], week);
    expect(two.pushed).toBe(2);
    expect(two.build).toBeCloseTo((2.56 + 0.8) / 2, 6);
    expect(two.buildSpread).toBeCloseTo((2.56 - 0.8) / Math.SQRT2, 6);
  });

  it("plans tokens counts a stopped build and a pick-up, not the builds finished after", () => {
    const folder = temp("tokens-unbuilt-");
    // Each turn writes 100,000 tokens of new context, so each costs the same.
    const turn = (id: string, at: string, uses: object[] = []) =>
      turnAt(id, `2026-12-01T${at}:00Z`, { cache_creation_input_tokens: 100_000 }, uses);
    const line = (id: string, plan: string, head: string) => ({
      type: "tool_use",
      id,
      name: "Edit",
      input: {
        file_path: `/x/plans/${plan}.md`,
        old_string: "# A\n",
        new_string: `# A\n\n## ${head}, 1 December 2026, session x\n`,
      },
    });
    const shell = (id: string, command: string) => ({
      type: "tool_use",
      id,
      name: "Bash",
      input: { command },
    });
    const ok = (id: string, at: string, text = "ok") => resultAt(`2026-12-01T${at}:30Z`, id, text);
    const prompt = (text: string) => ({ type: "user", message: { content: text } });
    const executor = { type: "agent-setting", agentSetting: "workflow:executor" };
    // A: its build is stopped for a change. Four turns, all counted.
    tokensLog(join(folder, "a.jsonl"), [
      executor,
      prompt("Build plans/p.md."),
      turn("a1", "10:00"),
      turn("a2", "10:01", [line("ta", "p", "Building")]),
      ok("ta", "10:01"),
      turn("a3", "10:02"),
      turn("a4", "10:03"),
    ]);
    // The assistant's chat that stopped it.
    const assistant = join(folder, "assistant.jsonl");
    tokensLog(assistant, [
      { type: "agent-setting", agentSetting: "workflow:assistant" },
      turn("s1", "10:05", [shell("ts", "plans change ./plans/p.md")]),
      ok("ts", "10:05", "Stopped plans/p.md: Workflow Executor 1 [aaaaaaaa] is ended."),
    ]);
    // B: the changed plan built and pushed. Nothing counted.
    tokensLog(join(folder, "b.jsonl"), [
      executor,
      prompt("Build plans/p.md."),
      turn("b1", "10:10"),
      turn("b2", "10:11", [line("tb", "p", "Building")]),
      ok("tb", "10:11"),
      turn("b3", "10:12", [shell("tp", "git push origin p:test")]),
      ok("tp", "10:12"),
      turn("b4", "10:13"),
    ]);
    // C: a build handed over, resumed at its third turn and pushed. Three turns counted.
    tokensLog(join(folder, "c.jsonl"), [
      executor,
      prompt('Resume plans/q.md from its "Handing over" section.'),
      turn("c1", "11:00"),
      turn("c2", "11:01"),
      turn("c3", "11:02", [line("tc", "q", "Resumed")]),
      ok("tc", "11:02"),
      turn("c4", "11:03", [shell("tq", "git push origin q:test")]),
      ok("tq", "11:03"),
      turn("c5", "11:04"),
    ]);
    const week = { since: "2026-12-01", until: "2026-12-01" };
    // 4 and 3 of the 14 turns.
    expect(tokensOf([folder], week).signals.unbuilt).toBeCloseTo(50, 5);
    const c = readTranscript(join(folder, "c.jsonl"));
    expect(c?.segments).toEqual([{ plan: "plans/q.md", start: 3, resumed: true, pushTurn: 3 }]);
    // With no chat that stopped it, A is a build like another: 3 of 13.
    rmSync(assistant);
    expect(tokensOf([folder], week).signals.unbuilt).toBeCloseTo(300 / 13, 5);
    // A chat that resumed a build and pushed it, its line not read: none counted.
    tokensLog(join(folder, "d.jsonl"), [
      executor,
      prompt('Resume plans/r.md from its "Handing over" section.'),
      turn("d1", "12:00"),
      turn("d2", "12:01", [shell("td", "git push origin r:test")]),
      ok("td", "12:01"),
    ]);
    expect(tokensOf([folder], week).signals.unbuilt).toBeCloseTo(300 / 15, 5);
    // A share is averaged over the weeks that hold it.
    const numbers = (signals: object) => ({ numbers: { total: 300, signals } });
    expect(weeksAdded([numbers({ idle: 4 }), numbers({ unbuilt: 2 })]).signals.unbuilt).toBe(2);
    expect(weeksAdded([numbers({ idle: 4 })]).signals.unbuilt).toBeNull();
  });

  it("plans tokens counts a turn once and a picture as 1,500 tokens", () => {
    const folder = temp("tokens-count-");
    const picture = { type: "image", source: { type: "base64", data: "x" } };
    tokensLog(join(folder, "ex.jsonl"), [
      { type: "agent-setting", agentSetting: "workflow:executor" },
      // A turn written in two entries: its last's usage, once.
      turnAt("e1", "2026-11-27T10:00:00Z", { output_tokens: 1 }, [
        {
          type: "tool_use",
          id: "t1",
          name: "Bash",
          input: { command: "printf '## Building, 27 November 2026, session ex\\n' >> plans/a.md" },
        },
      ]),
      turnAt("e1", "2026-11-27T10:00:01Z", {
        cache_creation_input_tokens: 10_000,
        output_tokens: 500,
      }),
      resultAt("2026-11-27T10:00:02Z", "t1", ""),
      // Claude Code's own entry and a request's blob: neither is a turn.
      turnAt("syn", "2026-11-27T10:00:03Z", { output_tokens: 9_999 }, [], "<synthetic>"),
      '{"type":"api-request-blob","blob":',
      // Four pictures are 24,000 characters, over 20,000; three and some text are not.
      turnAt("e2", "2026-11-27T10:01:00Z", {}, [
        { type: "tool_use", id: "t2", name: "Read", input: { file_path: "a.png" } },
        { type: "tool_use", id: "t3", name: "Read", input: { file_path: "b.png" } },
      ]),
      resultAt("2026-11-27T10:01:01Z", "t2", [picture, picture, picture, picture]),
      resultAt("2026-11-27T10:01:01Z", "t3", [
        picture,
        picture,
        picture,
        { type: "text", text: "x".repeat(1000) },
      ]),
      turnAt("e3", "2026-11-27T10:02:00Z", {}, [
        {
          type: "tool_use",
          id: "t4",
          name: "Bash",
          input: { command: "git push origin HEAD:test" },
        },
      ]),
      resultAt("2026-11-27T10:02:01Z", "t4", "To x\n   1..2  HEAD -> test"),
    ]);
    const numbers = tokensOf([folder], { since: "2026-11-26", until: "2026-12-02" });
    // 10k x $8 + 500 x $20: $0.09, the first entry's usage and the synthetic one's not counted.
    expect(numbers.total).toBeCloseTo(0.09, 6);
    expect(numbers.kinds.start).toBeCloseTo(0.08, 6);
    expect(numbers.pushed).toBe(1);
    // One plan pushed is too few to measure the long results by; the one is still there.
    expect(numbers.signals.longAlone).toBeNull();
    const one = readTranscript(join(folder, "ex.jsonl"))!;
    const [from, end] = [new Date(2026, 10, 26).getTime(), new Date(2026, 11, 3).getTime()];
    expect(priced(one, from, end).long).toBe(1);
    // Three turns with calls: one, two and one.
    expect(numbers.signals.commands).toBeCloseTo(4 / 3, 6);
  });

  it("plans tokens counts a long file read and a lone command's long output, not a plan's reading or a chained call", () => {
    const read = (file_path: string) => ({ name: "Read", input: { file_path } });
    const bash = (command: string) => ({ name: "Bash", input: { command } });
    const cached = "/home/x/.claude/plugins/cache/workflow/workflow/31b38722d4dd";
    // Each call's result is over 20,000 characters.
    const longOf = (calls: object[], pushes: number) => {
      const folder = temp("tokens-long-");
      const path = join(folder, "ex.jsonl");
      const at = (n: number) => `2026-11-27T10:${String(n).padStart(2, "0")}`;
      tokensLog(path, [
        { type: "agent-setting", agentSetting: "workflow:executor" },
        ...calls.flatMap((call, i) => [
          turnAt(`r${i}`, `${at(i)}:00Z`, {}, [{ type: "tool_use", id: `l${i}`, ...call }]),
          resultAt(`${at(i)}:30Z`, `l${i}`, "x".repeat(20_001)),
        ]),
        ...Array.from({ length: pushes }, (_, i) => [
          turnAt(`b${i}`, `${at(30 + 2 * i)}:00Z`, {}, [
            {
              type: "tool_use",
              id: `s${i}`,
              ...bash(`printf '## Building, 27 November 2026, session ex\\n' >> plans/p${i}.md`),
            },
          ]),
          resultAt(`${at(30 + 2 * i)}:30Z`, `s${i}`, ""),
          turnAt(`p${i}`, `${at(31 + 2 * i)}:00Z`, {}, [
            { type: "tool_use", id: `g${i}`, ...bash("git push origin HEAD:test") },
          ]),
          resultAt(`${at(31 + 2 * i)}:30Z`, `g${i}`, "To x\n   1..2  HEAD -> test"),
        ]).flat(),
      ]);
      const numbers = tokensOf([folder], { since: "2026-11-26", until: "2026-12-02" });
      expect(numbers.pushed).toBe(pushes);
      const week = [new Date(2026, 10, 26).getTime(), new Date(2026, 11, 3).getTime()] as const;
      return {
        signal: numbers.signals.longAlone,
        n: priced(readTranscript(path)!, ...week).long,
      };
    };
    const left = [
      read("plans/a.md"),
      read(`${cached}/docs/landing.md`),
      bash("cat plans/a.md && cat .claude/workflow.md && git status --porcelain"),
      bash("cat plans/a.md"),
      bash("sed -n 1,300p a.mjs; sed -n 400,700p a.mjs"),
    ];
    const counted = [
      read("scripts/a.mjs"),
      read("plugins/workflow/docs/landing.md"),
      bash("npm test"),
      bash("cd x; npm test 2>&1 | tail -400"),
    ];
    expect(longOf([...left, ...counted], 4)).toEqual({ signal: 1, n: 4 });
    expect(longOf([...left, ...counted], 3)).toEqual({ signal: null, n: 4 });
    // Each by itself, and the other ways a plugin's doc is named.
    for (const [call, n] of [
      ...left.map((one) => [one, 0] as const),
      ...counted.map((one) => [one, 1] as const),
      [bash("cat ${CLAUDE_PLUGIN_ROOT}/docs/landing.md"), 0],
      [bash('cat "$CLAUDE_PLUGIN_ROOT"/docs/push.md'), 0],
      [bash(`cat ${cached}/docs/push.md`), 0],
      [bash(`cat ${cached}/scripts/tokens.mjs`), 1],
      [read("/x/docs/plan.md"), 1],
      // Neither a file read nor a command.
      [{ name: "Agent", input: { prompt: "x" } }, 0],
    ] as const)
      expect([call, longOf([call], 0).n]).toEqual([call, n]);
  });

  it("plans tokens leaves out the reading of a saved output whose call read a plan", () => {
    const folder = temp("tokens-saved-");
    const path = join(folder, "ex.jsonl");
    const cached = "/home/x/.claude/plugins/cache/workflow/workflow/31b38722d4dd";
    const file = (name: string) => join(folder, "ex", "tool-results", `${name}.txt`);
    const read = (file_path: string) => ({ name: "Read", input: { file_path } });
    const bash = (command: string) => ({ name: "Bash", input: { command } });
    const at = (n: number) => `2026-11-27T10:${String(n).padStart(2, "0")}`;
    // Each call with the file its output was saved to, if any; a reading's
    // result is over 20,000 characters, a saved call's is the 2,300 shown.
    const calls: [object, string | null][] = [
      [bash("cat plans/a.md && cat .claude/workflow.md && git status --porcelain"), "b1"],
      [read(file("b1")), null],
      [bash(`F=${file("b1")}; sed -n '242,$p' $F`), null],
      [bash(`cat ${cached}/docs/landing.md ${cached}/docs/push.md`), "b2"],
      [read(file("b2")), null],
      [bash(`cat ${file("b1")}`), "b3"],
      [read(file("b3")), null],
      // Counted: what was saved read no plan, or nothing saved the file.
      [bash("cat README.md && cat bin/x"), "b4"],
      [read(file("b4")), null],
      [bash("npm test"), "b5"],
      [bash(`cat ${file("b5")}`), null],
      [read(file("b9")), null],
    ];
    tokensLog(path, [
      { type: "agent-setting", agentSetting: "workflow:executor" },
      ...calls.flatMap(([call, saved], i) => [
        turnAt(`r${i}`, `${at(i)}:00Z`, {}, [{ type: "tool_use", id: `l${i}`, ...call }]),
        saved
          ? {
              ...resultAt(`${at(i)}:30Z`, `l${i}`, "x".repeat(2_300)),
              toolUseResult: { stdout: "", persistedOutputPath: file(saved) },
            }
          : resultAt(`${at(i)}:30Z`, `l${i}`, "x".repeat(20_001)),
      ]),
    ]);
    const week = [new Date(2026, 10, 26).getTime(), new Date(2026, 11, 3).getTime()] as const;
    expect(priced(readTranscript(path)!, ...week).long).toBe(3);
  });

  it("plans tokens counts a shell call by the commands it runs and any other tool call as one", () => {
    const folder = temp("tokens-commands-");
    const bash = (id: string, command: string) => ({
      type: "tool_use",
      id,
      name: "Bash",
      input: { command },
    });
    tokensLog(join(folder, "ex.jsonl"), [
      { type: "agent-setting", agentSetting: "workflow:executor" },
      // Three: the two reads and git's, the echo none and the pipe one command.
      turnAt("c1", "2026-11-27T10:00:00Z", {}, [
        bash("b1", "cat a.md && echo ---- && cat b.md; git status --porcelain | head"),
      ]),
      // One: a heredoc's body holds no command of the shell's.
      turnAt("c2", "2026-11-27T10:01:00Z", {}, [
        bash("b2", "python3 - <<'EOF'\nimport os; print(1)\nfor x in []:\n    pass\nEOF"),
      ]),
      // Two: a Read and a shell call beside it.
      turnAt("c3", "2026-11-27T10:02:00Z", {}, [
        { type: "tool_use", id: "r3", name: "Read", input: { file_path: "a.md" } },
        bash("b3", "sed -n 1,5p a.md"),
      ]),
      // One: the loop's words none, a quoted `;` no split.
      turnAt("c4", "2026-11-27T10:03:00Z", {}, [
        bash("b4", 'for f in a b; do grep -n x "$f; y"; done'),
      ]),
      // One: an assignment alone and cd none.
      turnAt("c5", "2026-11-27T10:04:00Z", {}, [
        bash("b5", "M=/tmp/m; cd /x && timeout 5 npm test 2>&1 | tail -4"),
      ]),
      // Text alone: not counted.
      turnAt("c6", "2026-11-27T10:05:00Z", {}, [{ type: "text", text: "Done." }]),
    ]);
    const numbers = tokensOf([folder], { since: "2026-11-26", until: "2026-12-02" });
    expect(numbers.signals.commands).toBeCloseTo(8 / 5, 6);
    // Each call by itself, and what the reviews of the build found (Codex C2 to C5 and C8,
    // /code-review): a loop's body counted, heredocs and quotes read as the shell reads them.
    for (const [command, n] of [
      ["cat a.md && echo ---- && cat b.md; git status --porcelain | head", 3],
      ["python3 - <<'EOF'\nimport os; print(1)\nfor x in []:\n    pass\nEOF", 1],
      ['for f in a b; do grep -n x "$f; y"; done; git status', 2],
      ["M=/tmp/m; cd /x && timeout 5 npm test 2>&1 | tail -4", 1],
      ['git status\nrg "<<EOF marker" a\ngit diff\ngit log -1', 4],
      ["cat <<A; cat <<B\nx\nA\ny; z\nB\ngit status", 3],
      ["cat <<\\EOF\nfoo bar\n  EOF\nEOF\nls", 2],
      ["cat > f <<'END-X'\na\nb\nEND-X", 1],
      ["cat a\\;b && git status", 2],
      ["git status # saved; nothing else", 1],
      ["# read\ncat a\n# then\ncat b", 2],
      ["git status |\n  head && git diff", 2],
      ["printf '%s\\n' x | rg x && git status", 2],
      ["npm test \\\n  --run \\\n  --reporter dot", 1],
      ["echo $((1<<4)); ls\ncat a\ngit log", 3],
      ["cat a <<<'x'\nls\ncat b", 3],
      ["cd /x", 1],
      // A looked-up value counts the command it runs.
      ['n=$(grep -n "^function x" a.mjs | cut -d: -f1); sed -n "$n,$((n+40))p" a.mjs', 2],
      ['n="$(grep -n x a | cut -d: -f1)" && sed -n "${n}p" a', 2],
      ['f=`ls -t | head -1`; cat "$f"', 2],
      ['m=$((n+40)); sed -n "$n,${m}p" a', 1],
      ["x='$(not run)'; ls", 1],
      ["n=$(grep -c x a)", 1],
      ["export N=$(grep -c x a); ls", 1],
      // What the reviews found: a substitution's own quotes, a command inside arithmetic.
      ['n="$(grep -n "^f; x" a | cut -d: -f1)"; sed -n "${n}p" a', 2],
      ["x=$(( $(wc -l < a) + 1 )); ls", 2],
      ["x=$(ls); cat a; git log", 3],
    ] as const)
      expect([command, commandsIn(command)]).toEqual([command, n]);
  });

  it("plans tokens counts a chat's tool names once, at their length as read, however often it was compacted", () => {
    const folder = temp("tokens-names-");
    // 4,000 characters of names as read, 1,000 tokens, and 4,000 of the
    // connectors' instructions, another 1,000; as JSON each is more.
    const names = {
      type: "attachment",
      attachment: {
        type: "deferred_tools_delta",
        addedNames: ["x".repeat(4000)],
        addedLines: ["x".repeat(4000)],
        removedNames: [],
        pendingMcpServers: ["claude.ai Example"],
      },
    };
    const instructions = {
      type: "attachment",
      attachment: {
        type: "mcp_instructions_delta",
        addedNames: ["claude.ai Example"],
        addedBlocks: ["y".repeat(2000), "z".repeat(1998)],
        removedNames: [],
      },
    };
    const compaction = { type: "system", subtype: "compact_boundary" };
    const read = { cache_read_input_tokens: 10_000 };
    tokensLog(join(folder, "as.jsonl"), [
      { type: "agent-setting", agentSetting: "workflow:assistant" },
      names,
      instructions,
      turnAt("a1", "2026-11-27T10:00:00Z", { cache_creation_input_tokens: 10_000 }),
      turnAt("a2", "2026-11-27T10:01:00Z", read),
      // Announced again after each compaction.
      compaction,
      names,
      instructions,
      turnAt("a3", "2026-11-27T10:02:00Z", read),
      turnAt("a4", "2026-11-27T10:03:00Z", read),
      compaction,
      names,
      instructions,
      turnAt("a5", "2026-11-27T10:04:00Z", read),
    ]);
    const numbers = tokensOf([folder], { since: "2026-11-26", until: "2026-12-02" });
    // 10k x $8, then four reads of 10k x $0.20: $0.088.
    expect(numbers.total).toBeCloseTo(0.088, 6);
    // 2,000 tokens written once and read at the first stretch's two turns,
    // then read at the second's two and the third's one: $0.0168 + $0.0008 + $0.0004.
    expect(numbers.signals.start).toBeCloseTo((100 * 0.018) / 0.088, 6);
    // A connector announced late is read only at the turns after it (Codex C7):
    // 1,000 tokens written once and read at one turn of two.
    const late = temp("tokens-late-");
    tokensLog(join(late, "as.jsonl"), [
      { type: "agent-setting", agentSetting: "workflow:assistant" },
      turnAt("b1", "2026-11-27T10:00:00Z", { cache_creation_input_tokens: 10_000 }),
      names,
      turnAt("b2", "2026-11-27T10:01:00Z", read),
    ]);
    const lateNumbers = tokensOf([late], { since: "2026-11-26", until: "2026-12-02" });
    expect(lateNumbers.signals.start).toBeCloseTo((100 * 0.0082) / 0.082, 6);
  });

  it("plans tokens gives a fresh executor's and planner's first turn against its limit", () => {
    const folder = temp("tokens-first-");
    const chat = (file: string, agent: string, tokens: number, at: string) =>
      tokensLog(join(folder, file), [
        { type: "agent-setting", agentSetting: `workflow:${agent}` },
        turnAt(`${file}1`, at, {
          input_tokens: 3,
          cache_creation_input_tokens: tokens - 1003,
          cache_read_input_tokens: 1000,
        }),
        turnAt(`${file}2`, at.replace(":00Z", ":30Z"), { cache_read_input_tokens: tokens }),
      ]);
    chat("e1.jsonl", "executor", 41_000, "2026-11-27T10:00:00Z");
    chat("e2.jsonl", "executor", 45_000, "2026-11-28T10:00:00Z");
    chat("e3.jsonl", "executor", 30_000, "2026-11-29T10:00:00Z");
    chat("p1.jsonl", "planner", 37_000, "2026-11-27T11:00:00Z");
    // A chat that started before the week has no first turn in it.
    tokensLog(join(folder, "e4.jsonl"), [
      { type: "agent-setting", agentSetting: "workflow:executor" },
      turnAt("e41", "2026-11-20T10:00:00Z", { cache_creation_input_tokens: 90_000 }),
      turnAt("e42", "2026-11-27T10:00:00Z", { cache_read_input_tokens: 90_000 }),
    ]);
    const numbers = tokensOf([folder], { since: "2026-11-26", until: "2026-12-02" });
    expect(numbers.signals.firstTurn).toEqual({ executor: 41_000, planner: 37_000 });
    const head =
      "the first turn of a new chat, which holds everything a chat is given at its start, with the full descriptions of its tools";
    const limit = "(limit 40,000 for each, flagged when either is over)";
    expect(tokensWords(numbers)).toContain(
      `flagged  ${head}: a median of 41,000 tokens for executors and 37,000 for planners ${limit}. The fix would be in this project's setup.`,
    );
    const within = {
      ...numbers,
      signals: { ...numbers.signals, firstTurn: { executor: 33_240, planner: 37_000 } },
    };
    expect(tokensWords(within)).toContain(
      `within its limit  ${head}: a median of 33,200 tokens for executors and 37,000 for planners ${limit}.`,
    );
    const noPlanner = {
      ...numbers,
      signals: { ...numbers.signals, firstTurn: { executor: 33_240, planner: null } },
    };
    expect(tokensWords(noPlanner)).toContain(
      `within its limit  ${head}: a median of 33,200 tokens for executors, and no new planner chat this week ${limit}.`,
    );
    const none = {
      ...numbers,
      signals: { ...numbers.signals, firstTurn: { executor: null, planner: null } },
    };
    expect(tokensWords(none)).toContain(
      `within its limit  ${head}: nothing to measure this week ${limit}.`,
    );
  });

  it("plans tokens counts the questions put to the owner and how many he answered with the recommended option", () => {
    const folder = temp("tokens-questions-");
    const question = (text: string) => ({
      question: text,
      header: "Look",
      options: [
        { label: "Keep it (Recommended)", description: "As built." },
        { label: "Change it", description: "One small plan." },
      ],
    });
    const ask = (id: string, ...texts: string[]) => ({
      type: "tool_use",
      id,
      name: "AskUserQuestion",
      input: { questions: texts.map(question) },
    });
    const answered = (at: string, id: string, answers: object) => ({
      ...resultAt(at, id, "The user answered."),
      toolUseResult: { questions: [], answers },
    });
    const refusal = questionRefusal({ found: [], single: true }, "Javi") as string;
    const first = [
      { type: "agent-setting", agentSetting: "workflow:assistant" },
      // A day before the week.
      turnAt("a0", "2026-11-25T10:00:00Z", { output_tokens: 1 }, [ask("q0", "Before?")]),
      answered("2026-11-25T10:01:00Z", "q0", { "Before?": "Keep it (Recommended)" }),
      // Two questions answered, their result written twice, the first without the answers.
      turnAt("a1", "2026-11-27T10:00:00Z", { output_tokens: 1 }, [ask("q1", "One?", "Two?")]),
      resultAt("2026-11-27T10:01:00Z", "q1", "The user answered."),
      answered("2026-11-27T10:01:00Z", "q1", {
        "One?": "Keep it (Recommended)",
        "Two?": "Change it",
      }),
      // Refused by the plain-words check: he never saw it.
      turnAt("a2", "2026-11-27T10:02:00Z", { output_tokens: 1 }, [ask("q2", "Refused?")]),
      {
        type: "user",
        timestamp: "2026-11-27T10:02:01Z",
        message: {
          content: [{ type: "tool_result", tool_use_id: "q2", is_error: true, content: refusal }],
        },
        toolUseResult: `Error: ${refusal}`,
      },
      // Refused by Claude Code, a field missing: he never saw it either.
      turnAt("a5", "2026-11-27T10:02:30Z", { output_tokens: 1 }, [ask("q5", "Malformed?")]),
      {
        type: "user",
        timestamp: "2026-11-27T10:02:31Z",
        message: {
          content: [
            {
              type: "tool_result",
              tool_use_id: "q5",
              is_error: true,
              content:
                "<tool_use_error>InputValidationError: AskUserQuestion failed</tool_use_error>",
            },
          ],
        },
      },
    ];
    tokensLog(join(folder, "as.jsonl"), [
      ...first,
      // Never answered.
      turnAt("a3", "2026-11-27T10:03:00Z", { output_tokens: 1 }, [ask("q3", "Open?")]),
    ]);
    const days = { since: "2026-11-26", until: "2026-12-02" };
    const numbers = tokensOf([folder], days);
    expect(numbers.counts.questions).toEqual({ asked: 3, answered: 2, recommended: 1 });
    const said =
      "Questions put to Javi: 2 answered, and in 1 of them (50%) he chose the option marked as recommended; 1 more he did not answer.";
    const lines = tokensWords(numbers, { owner: "Javi" });
    expect(lines[4]).toMatch(/^Per plan: /);
    expect(lines[5]).toBe(said);
    // Beside the review before, when that one counted them.
    const before = (counts: object) => ({
      reviews: [
        {
          at: 1,
          since: "2026-11-19",
          until: "2026-11-25",
          flags: [],
          numbers: { ...numbers, counts },
        },
      ],
    });
    const questions = { asked: 9, answered: 8, recommended: 6 };
    expect(tokensWords(numbers, { owner: "Javi", review: before({ questions }) })[5]).toBe(
      `${said} The last report before this one, for the seven days to 25 November: 8 answered, and in 75% he chose the option marked as recommended.`,
    );
    expect(tokensWords(numbers, { owner: "Javi", review: before({}) })[5]).toBe(said);
    const none = { ...numbers, counts: { questions: { asked: 0, answered: 0, recommended: 0 } } };
    expect(tokensWords(none)[5]).toBe("Questions put to the owner: none.");
    // A chat opened as a copy holds the same calls: each is counted once. Several picked are the
    // recommended option only when that one alone was.
    tokensLog(join(folder, "copy.jsonl"), [
      ...first,
      turnAt("a4", "2026-11-28T10:00:00Z", { output_tokens: 1 }, [ask("q4", "All?", "Alone?")]),
      answered("2026-11-28T10:01:00Z", "q4", {
        "All?": ["Keep it (Recommended)", "Change it"],
        "Alone?": ["Keep it (Recommended)"],
      }),
    ]);
    expect(tokensOf([folder], days).counts.questions).toEqual({
      asked: 5,
      answered: 4,
      recommended: 2,
    });
  });

  it("plans tokens flags a signal past its limit and says where the fix would be", () => {
    const numbers = {
      since: "2026-11-26",
      until: "2026-12-02",
      transcripts: 1007,
      total: 2211,
      kinds: { read: 818, new: 685, output: 442, start: 177, rewrite: 44, compaction: 44 },
      agents: { executor: 1525, planner: 431, assistant: 255 },
      pushed: 186,
      planned: 64,
      build: 8.2,
      plan: 6.74,
      signals: {
        reviews: 15.9,
        start: 9.8,
        afterPush: 8,
        commands: 2.43,
        longAlone: 2,
        listing: 2.9,
        coldReaders: 3.5,
        unbuilt: 1.5,
        rewrites: 3.8,
      },
      pauses: {
        executor: { n: 27, cost: 40.06 },
        planner: { n: 0, cost: 0 },
        assistant: { n: 9, cost: 8.76 },
      },
      compactions: {
        executor: { n: 0, cost: 0 },
        planner: { n: 0, cost: 0 },
        assistant: { n: 82, cost: 34.92 },
      },
      warm: {
        executor: { n: 40, cost: 1.5 },
        planner: { n: 0, cost: 0 },
        assistant: { n: 6, cost: 0.2 },
      },
    };
    const before = {
      at: new Date(2026, 10, 26, 9).getTime(),
      since: "2026-11-19",
      until: "2026-11-25",
      numbers: { ...numbers, build: 8.4, plan: 6.9 },
      flags: ["start"],
    };
    const review = nextReview({ reviews: [before] }, numbers, new Date(2026, 11, 3, 9).getTime());
    expect(review.flags).toEqual([
      "reviews",
      "start",
      "afterPush",
      "commands",
      "longAlone",
      "listing",
      "unbuilt",
      "rewrites",
    ]);
    // What the review before had is no new flag.
    expect(review.fresh).not.toContain("start");
    expect(review.told).toBe(false);
    const lines = tokensWords(numbers, { review });
    expect(lines[0]).toBe(
      "Where this queue's tokens went from 26 November to 2 December, both days included (1,007 chat logs, counting those of the agents another agent started): $2,211, at the prices read on 3 December 2026 from platform.claude.com/docs/en/about-claude/pricing.",
    );
    expect(lines[3]).toBe(
      "Pauses and compactions: executors' chats paused over an hour and then paid for their whole context again 27 times, which cost $40 in all; planners' chats never did; the assistant's chat did so 9 times, which cost $8.76 in all. The assistant's chat was compacted 82 times, which cost $35 in all. The queue sent quiet chats 46 messages in all to keep their context stored, and the turns those messages started cost $1.70 in all.",
    );
    expect(lines[4]).toBe(
      "Per plan: $8.20 to build (the average of 186 plans pushed), $6.74 to plan (the average of 64 plans written); the review of 26 November gave $8.40 and $6.90.",
    );
    expect(lines).toContain(
      "flagged  a build's two reviews, the code review (/code-review) and the check of the build against its plan: 15.9% of the week's dollars (limit 12%). The fix would be in the workflow plugin.",
    );
    expect(lines).toContain(
      "flagged  what a chat loads at its start and reads again at every turn (the list of skills, tool names, instructions, the index of the notes agents keep between chats): about 9.8% of the week's dollars (limit 5%). The fix would be in this project's setup.",
    );
    expect(lines).toContain(
      "within its limit  cold readers, the agents that read a plan or a doc knowing nothing else: 3.5% of the week's dollars (limit 5%).",
    );
    expect(lines).toContain(
      "flagged  commands and other tool calls per turn by executors, a shell call that runs three commands counting as three (fewer, fuller turns cost less): 2.43 (limit: at least 2.8). The fix would be in the workflow plugin.",
    );
    expect(lines).toContain(
      "flagged  how many results of over 20,000 characters an executor got from reading one file or running one command, on average for each built plan (not counted: a plan it read, a doc of an installed plugin it read, or the result of a shell call that runs several commands): 2.00 (limit 0.5). The fix would be in this project's setup.",
    );
    expect(lines).toContain(
      "within its limit  the cost to build a plan against the review before, of 26 November: down 2% (limit: up 15%).",
    );
    expect(lines.at(-1)).toMatch(
      /^The weekly review last ran on 3 December\. Flags it had that the review of 26 November did not, not yet sent to the assistant's chat: a build's two reviews, the code review \(\/code-review\) and the check of the build against its plan; an executor's turns/,
    );
    // A new flag the review before could not send is still new while it holds (Codex C2).
    const unsent = { ...review, told: false };
    const next = nextReview(
      unsent,
      { ...numbers, since: "2026-12-03", until: "2026-12-09" },
      new Date(2026, 11, 10, 9).getTime(),
    );
    expect(next.fresh).toEqual(review.fresh);
    expect(
      nextReview(
        { ...unsent, told: true },
        { ...numbers, since: "2026-12-03", until: "2026-12-09" },
      ).fresh,
    ).toEqual([]);
    // A flag a week of few builds did not measure is not new the week after.
    const weekOf = (old: object | null, n: number, longAlone: number | null) =>
      nextReview(
        old,
        {
          ...numbers,
          since: `2026-12-${String(n).padStart(2, "0")}`,
          until: `2026-12-${String(n + 6).padStart(2, "0")}`,
          signals: { longAlone },
        },
        new Date(2026, 11, n + 7, 9).getTime(),
      );
    const long = { ...weekOf(null, 3, 0.8), told: true };
    expect(long.fresh).toEqual(["longAlone"]);
    const quiet = weekOf(long, 10, null);
    // The quiet week is not flagged itself.
    expect([quiet.flags, quiet.standing, quiet.fresh, quiet.told]).toEqual([
      [],
      ["longAlone"],
      [],
      true,
    ]);
    expect(weekOf(weekOf(quiet, 17, null), 24, 0.8).fresh).toEqual([]);
    expect(weekOf(quiet, 17, 0.8).fresh).toEqual([]);
    expect(weekOf({ ...weekOf(quiet, 17, 0.2), told: true }, 24, 0.8).fresh).toEqual(["longAlone"]);
    // Not sent in the week it was new: still new in the next that measures it.
    const unsentWeek = weekOf({ ...long, told: false }, 10, null);
    expect([unsentWeek.standing, unsentWeek.fresh]).toEqual([[], []]);
    expect(weekOf(unsentWeek, 17, 0.8).fresh).toEqual(["longAlone"]);
    // Up 20%, a rise of $1.68, with a small spread: past its limit and past chance.
    const at = new Date(2026, 11, 3, 9).getTime();
    const dearer = { ...numbers, build: 10.08, buildSpread: 1 };
    expect(tokensWords(dearer, { review })).toContain(
      "flagged  the cost to build a plan against the review before, of 26 November: up 20% (limit: up 15%). The fix would be in the workflow plugin.",
    );
    expect(nextReview({ reviews: [before] }, dearer, at).flags).toContain("buildChange");
    // The same 20% with a spread of $11 in both weeks: twice the standard error,
    // $2.28, is more than the rise. The review before kept no spread, so this
    // week's is taken for it.
    const spread = { ...numbers, build: 10.08, buildSpread: 11 };
    const chance =
      "within its limit  the cost to build a plan against the review before, of 26 November: up 20%, no more than chance gives with 186 plans now and 186 before, so not flagged (limit: up 15%).";
    expect(tokensWords(spread, { review })).toContain(chance);
    expect(nextReview({ reviews: [before] }, spread, at).flags).not.toContain("buildChange");
    // With the review before's own spread of $0, twice the error is $1.61: flagged.
    const steady = { ...before, numbers: { ...before.numbers, buildSpread: 0 } };
    expect(nextReview({ reviews: [steady] }, spread, at).flags).toContain("buildChange");
    // Under 4 plans pushed in either week: not compared, and not flagged (Codex C9).
    const few =
      "within its limit  the cost to build a plan against the review before, of 26 November: not compared: one of the two weeks had under 4 plans (limit: up 15%).";
    expect(tokensWords({ ...dearer, pushed: 3 }, { review })).toContain(few);
    const fewBefore = { ...before, numbers: { ...before.numbers, pushed: 3 } };
    expect(tokensWords(dearer, { review: { reviews: [fewBefore] } })).toContain(few);
    expect(nextReview({ reviews: [fewBefore] }, dearer, at).flags).not.toContain("buildChange");
    // A rise of 15%, $3 to $3.45, is not past 15% (Codex C5).
    const three = { ...before, numbers: { ...before.numbers, build: 3 } };
    expect(
      tokensWords({ ...numbers, build: 3.45, buildSpread: 0 }, { review: { reviews: [three] } }),
    ).toContain(
      "within its limit  the cost to build a plan against the review before, of 26 November: up 15% (limit: up 15%).",
    );
  });

  it("plans tokens marks every limit not yet tested, and says once a trial that has ended", () => {
    expect(SIGNALS.every((signal) => "tested" in signal && signal.tested === null)).toBe(true);
    const nobody = {
      executor: { n: 0, cost: 0 },
      planner: { n: 0, cost: 0 },
      assistant: { n: 0, cost: 0 },
    };
    const numbers = {
      since: "2027-04-14",
      until: "2027-04-20",
      transcripts: 10,
      total: 100,
      kinds: { read: 50, new: 30, output: 20, start: 0, rewrite: 0, compaction: 0 },
      agents: { executor: 60, planner: 30, assistant: 10 },
      pushed: 5,
      planned: 5,
      build: 12,
      plan: 6,
      signals: {},
      pauses: nobody,
      compactions: nobody,
      warm: nobody,
    };
    const tested =
      "Limits set from a finished trial's result (a trial leaves one review out of some builds at random, to see how many more need fixing afterwards; the command \"plans worth\" gives each result): none yet. Every other limit was set from one week's spend alone.";
    const ended =
      'The trial of the code review, left out at random of half of the builds of 31 to 300 changed lines that touch no sensitive path, ended on 15 April 2027: the command "plans worth" has its result.';
    const trial = { part: "code-review", until: "2027-04-15" };
    const during = tokensWords(numbers, { trial, now: new Date(2027, 3, 15, 12).getTime() });
    expect(during.at(-2)).toBe(tested);
    expect(during).not.toContain(ended);
    const after = tokensWords(numbers, { trial, now: new Date(2027, 3, 16, 9).getTime() });
    expect(after.slice(-3, -1)).toEqual([tested, ended]);
    // The weekly review counts a trial that has ended as news once.
    const first = nextReview(null, numbers, new Date(2027, 3, 21, 9).getTime(), {
      ended: "2027-04-15",
    });
    expect(first.fresh).toEqual(["trial"]);
    expect(first.trial).toBe("2027-04-15");
    expect(lastRunLine(first)).toBe(
      "The weekly review last ran on 21 April. Flags it had that no review before it did not, not yet sent to the assistant's chat: a trial that has ended.",
    );
    // A kept flag whose signal is gone is no flag.
    expect(lastRunLine({ ...first, fresh: ["long"], told: true })).toBe(
      "The weekly review last ran on 21 April, with no flag that the review before did not have.",
    );
    expect(lastRunLine({ ...first, fresh: ["long", "trial"] })).toBe(lastRunLine(first));
    const week = { ...numbers, since: "2027-04-21", until: "2027-04-27" };
    const later = new Date(2027, 3, 28, 9).getTime();
    expect(nextReview(first, week, later, { ended: "2027-04-15" }).fresh).toEqual(["trial"]);
    const told = { ...first, told: true };
    expect(nextReview(told, week, later, { ended: "2027-04-15" }).fresh).toEqual([]);
    expect(nextReview(told, week, later).trial).toBe("2027-04-15");
    expect(tokensMessage()).toContain(
      "this week's review of where the tokens went has something the review before did not have: a number on the wrong side of its limit, or a trial (one check left out of some builds at random) that has ended.",
    );
  });

  it("plans tokens says who paid for pauses and compactions, and what keeping warm cost", () => {
    const folder = temp("tokens-pauses-");
    const said = (text: string, at: string) => ({
      type: "user",
      timestamp: at,
      message: { content: text },
    });
    const warm = `Another Claude session sent a message:\n<cross-session-message from="uds:/tmp/q.sock" from-name="The queue">\n${KEEP_WARM.join("\n")}\n</cross-session-message>`;
    // An executor: paused two hours (100k written again, $0.80), kept warm twice, then a
    // prompt of another kind and a pause of 80 minutes (120k written again, $0.96).
    tokensLog(join(folder, "ex.jsonl"), [
      { type: "agent-setting", agentSetting: "workflow:executor" },
      turnAt("e1", "2026-11-27T10:00:00Z", { cache_creation_input_tokens: 100_000 }),
      turnAt("e2", "2026-11-27T12:00:00Z", { cache_creation_input_tokens: 120_000 }),
      said(warm, "2026-11-27T12:50:00Z"),
      // A reminder between the prompt and its turn changes nothing.
      {
        type: "user",
        isMeta: true,
        timestamp: "2026-11-27T12:50:00Z",
        message: { content: "<system-reminder>x</system-reminder>" },
      },
      turnAt("e3", "2026-11-27T12:50:01Z", { cache_read_input_tokens: 120_000, output_tokens: 10 }),
      said(warm, "2026-11-27T13:40:00Z"),
      turnAt("e4", "2026-11-27T13:40:01Z", { cache_read_input_tokens: 120_000, output_tokens: 10 }),
      said("Go on.", "2026-11-27T15:00:00Z"),
      turnAt("e5", "2026-11-27T15:00:01Z", { cache_creation_input_tokens: 120_000 }),
    ]);
    // The assistant: compacted twice ($0.32 and $0.40), then paused 80 minutes ($0.40).
    tokensLog(join(folder, "as.jsonl"), [
      { type: "agent-setting", agentSetting: "workflow:assistant" },
      turnAt("a1", "2026-11-28T09:00:00Z", { cache_creation_input_tokens: 100_000 }),
      { type: "system", subtype: "compact_boundary", timestamp: "2026-11-28T09:29:00Z" },
      turnAt("a2", "2026-11-28T09:30:00Z", { cache_creation_input_tokens: 40_000 }),
      turnAt("a3", "2026-11-28T09:31:00Z", { cache_read_input_tokens: 40_000 }),
      { type: "system", subtype: "compact_boundary", timestamp: "2026-11-28T09:39:00Z" },
      turnAt("a4", "2026-11-28T09:40:00Z", { cache_creation_input_tokens: 50_000 }),
      turnAt("a5", "2026-11-28T11:00:00Z", { cache_creation_input_tokens: 50_000 }),
    ]);
    // A planner that never paused.
    tokensLog(join(folder, "pl.jsonl"), [
      { type: "agent-setting", agentSetting: "workflow:planner" },
      turnAt("p1", "2026-11-28T09:00:00Z", { cache_creation_input_tokens: 10_000 }),
    ]);
    const numbers = tokensOf([folder], { since: "2026-11-26", until: "2026-12-02" });
    expect(numbers.pauses.executor.n).toBe(2);
    expect(numbers.pauses.executor.cost).toBeCloseTo(1.76, 6);
    expect(numbers.pauses.planner).toEqual({ n: 0, cost: 0 });
    expect(numbers.pauses.assistant.cost).toBeCloseTo(0.4, 6);
    expect(numbers.compactions.assistant.n).toBe(2);
    expect(numbers.compactions.assistant.cost).toBeCloseTo(0.72, 6);
    // Each keep-warm turn reads 120k ($0.024) and writes 10 tokens ($0.0002).
    expect(numbers.warm.executor.n).toBe(2);
    expect(numbers.warm.executor.cost).toBeCloseTo(0.0484, 6);
    const lines = tokensWords(numbers);
    expect(lines[2]).toMatch(/^By agent/);
    expect(lines[3]).toBe(
      "Pauses and compactions: executors' chats paused over an hour and then paid for their whole context again 2 times, which cost $1.76 in all; planners' chats never did; the assistant's chat did so once, which cost $0.40. The assistant's chat was compacted 2 times, which cost $0.72 in all. The queue sent quiet chats 2 messages in all to keep their context stored, and the turns those messages started cost $0.05 in all.",
    );
    // Nothing paid and nothing sent: "never"; one message: "once".
    const none = { n: 0, cost: 0 };
    const nobody = { executor: none, planner: none, assistant: none };
    expect(tokensWords({ ...numbers, pauses: nobody, compactions: nobody, warm: nobody })[3]).toBe(
      "Pauses and compactions: executors' chats never paused over an hour and then paid for their whole context again; planners' chats never did; the assistant's chat never did. The assistant's chat was never compacted. The queue never sent a quiet chat a message to keep its context stored.",
    );
    expect(
      tokensWords({ ...numbers, warm: { ...nobody, assistant: { n: 1, cost: 0.04 } } })[3],
    ).toMatch(
      /The queue sent a quiet chat a message once to keep its context stored, and the turn that message started cost \$0\.04\.$/,
    );
  });

  it("plans check says a number given to machine is not read", () => {
    const one = pool("Machine", {}, "resources:\n  machine: 2\n  browser: 1\n");
    const note = (slots: number) =>
      `The line "machine: 2" under "resources" in .claude/workflow.md has no effect. The number of commands with "plans hold machine --" in front that run at once is set on each computer separately, for all its projects together, and never in a project's file. On this computer that number is ${slots}. To change it, run: plans option machine_slots <n>`;
    // Said, and no fault (the check exits 0, or queue would throw): the line changes nothing.
    const said = one.queue(
      ["check"],
      {},
      { CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS: "", HOME: temp("machine-home-") },
    );
    expect(said).toContain(note(1));
    expect(said).not.toContain("browser");
    expect(one.queue(["check"], {}, { CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS: "3" })).toContain(
      note(3),
    );
  });

  // A person who set the option sees it read.
  it("plans prints the machine's line with none taken where machine_slots is above one", () => {
    const one = pool("Slots", {});
    const data = { WORKFLOW_DATA: temp("machine-idle-"), WORKFLOW_LIVE: "[]" };
    expect(one.queue(["list"], {}, { ...data, CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS: "3" })).toMatch(
      /\nmachine: 0 of 3 taken, 0 waiting\n/,
    );
    const unset = { ...data, CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS: "", HOME: temp("machine-home-") };
    const listed = one.queue(["list"], {}, unset);
    expect(listed).toMatch(/^Plans on /m);
    expect(listed).not.toMatch(/^machine:/m);
  });

  // Plans check names a timezone this machine knows no zone by, and says
  // nothing of a good one.
  it("plans check names a timezone that is no time zone, and nothing of a good one", () => {
    const checked = (front: string) => {
      try {
        return { said: pool("Zone", {}, front).queue(["check"]), status: 0 };
      } catch (error) {
        const failed = error as { stdout?: string; status?: number };
        return { said: String(failed.stdout || ""), status: failed.status ?? 1 };
      }
    };
    const bad = checked("timezone: Mars/Olympus\n");
    expect(bad.status).toBe(1);
    expect(bad.said).toContain(
      "timezone: Mars/Olympus is no time zone this machine knows; a valid name looks like Europe/Madrid. Until it is corrected, the small fixes are dated by the machine's own clock.",
    );
    const good = checked("timezone: America/Chicago\n");
    expect(good.status).toBe(0);
    expect(good.said).not.toContain("timezone");
    expect(checked("").said).not.toContain("timezone");
  });

  // Plans check says a labels key it cannot read, and one that has no effect
  // without issues.
  it("plans check says a labels key that names no label, a label with no prompt and a line it could not read, and that the key has no effect without issues", () => {
    const checked = (front: string) => {
      try {
        return { said: pool("Labels", {}, front).queue(["check"]), status: 0 };
      } catch (error) {
        const failed = error as { stdout?: string; status?: number };
        return { said: String(failed.stdout || ""), status: failed.status ?? 1 };
      }
    };
    const noEffect =
      'The labels key in .claude/workflow.md has no effect in this project: the assistant chat is given no prompt for a label unless the same file has both land: pull-request and a "## Issues" heading.';
    const flat = checked("labels: /plan-failures\n");
    expect(flat.said).toContain(
      'labels: names no label; each label goes on a line of its own under labels, as "<label>: <prompt>", the prompt the assistant chat is given for it',
    );
    expect(flat.status).toBe(1);
    const listed = checked("labels:\n  - /plan-failures\n");
    expect(listed.said).toContain("labels: names no label;");
    expect(listed.status).toBe(1);
    const faults = checked(
      "labels:\n  suites: /plan-failures\n  Empty:\n  good first issue: /triage\n  listed: [plan]\n",
    );
    expect(faults.said).toContain(
      "labels: Empty: no prompt after the label, so the assistant chat is given nothing for it",
    );
    expect(faults.said).toContain(
      'labels: line 7 of .claude/workflow.md is not read ("good first issue: /triage"): write "<label>: <prompt>" on one line; a label whose name has a space cannot be given a prompt',
    );
    expect(faults.said).not.toContain("labels: suites");
    // A prompt the parser could not read is said once, as its line (/code-review).
    expect(faults.said).toContain(
      'labels: line 8 of .claude/workflow.md is not read ("listed: [plan]")',
    );
    expect(faults.said).not.toContain("labels: listed: no prompt");
    expect(faults.said).toContain(noEffect);
    expect(faults.status).toBe(1);
    // Read, and no fault: the key only has no effect without issues.
    const alone = checked("labels:\n  suites: /plan-failures\n");
    expect(alone.said).toContain(noEffect);
    expect(alone.said).not.toContain("labels:");
    expect(alone.status).toBe(0);
    // With pull requests and an Issues heading, nothing is said.
    const on = pool("LabelsOn", {}, "land: pull-request\nlabels:\n  suites: /plan-failures\n");
    writeFileSync(
      join(on.dir, ".claude", "workflow.md"),
      "---\nname: LabelsOn\nbranch: test\nland: pull-request\nlabels:\n  suites: /plan-failures\n---\n\n## Issues\n\nTopics are issues.\n",
    );
    const quiet = on.queue(["check"]);
    expect(quiet).not.toContain("labels");
    expect(quiet).not.toContain("no effect");
  });

  it("plans check says a resources value that is no whole number of 1 or more", () => {
    const one = pool("Slots", {}, "resources:\n  browser: 0\n  db: two\n  Big: 2\n  gpu: 2\n");
    let said = "";
    try {
      one.queue(["check"]);
    } catch (error) {
      said = String((error as { stdout?: string }).stdout || "");
    }
    expect(said).toContain("resources: browser: 0 is no whole number of 1 or more.");
    expect(said).toContain("resources: db: two is no whole number of 1 or more.");
    expect(said).toContain("resources: Big is no name plans hold takes (a-z, 0-9 and -).");
    expect(said).not.toContain("gpu");
    const flat = pool("Flat", {}, "resources: 2\n");
    try {
      flat.queue(["check"]);
      said = "";
    } catch (error) {
      said = String((error as { stdout?: string }).stdout || "");
    }
    expect(said).toContain("resources: 2 is no map of names to whole numbers.");
  });
});
