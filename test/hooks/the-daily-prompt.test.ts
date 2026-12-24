import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { KEEP_WARM } from "../../plugins/workflow/scripts/cost.mjs";
import { ownPrompt, queuedIn, askedIn } from "../../plugins/workflow/scripts/plan-queue.mjs";
import { here, temp, g, stateFile, fixture, queueStub } from "./helpers";

describe("the daily prompt", () => {
  const {
    stub,
    socks,
    chat,
    project,
    queue,
    linesOf,
    sent,
    coldChat,
    quietProject,
    launchesOf,
    freshOf,
    stopsOf,
  } = queueStub("daily-claude-");
  const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m).getTime();
  const clock = (t: number) => new Date(t).toTimeString().slice(0, 5);
  const record = (dir: string) => {
    const file = join(dir, ".claude", "assistant.daily.json");
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  };
  const dailyTimers = (dir: string) =>
    linesOf(join(dir, "stops.log")).filter((line) => line.startsWith("daily at "));
  const session = (dir: string, now: number, id = "daily-s1") =>
    queue(dir, ["session"], now, {
      INPUT: JSON.stringify({ session_id: id, source: "startup", hook_event_name: "SessionStart" }),
    });

  // plans/two-takers-on-one-brief.md
  it("the queue tells the assistant once when both twins are planned", { timeout: 90_000 }, () => {
    const dir = project("");
    const now = Date.now();
    const twin = (name: string, other: string, plan: boolean, more = "") =>
      writeFileSync(
        join(dir, "plans", `${name}.md`),
        `# Tw\n\n${plan ? "Plan only, 5 December 2026, for Javi; the executor builds it." : "Brief for the planner, 5 December 2026, by the assistant with Javi."}\n\nTwin: plans/${other}.md, planned apart.\n\n## What was asked\n\nX.\n${more}`,
      );
    const line =
      "Twins: plans/tw-a.md and plans/tw-b.md are both written and wait for Javi to choose the one to build.";
    const planner = "twin-asking-planner";
    try {
      twin("tw-a", "tw-b", true);
      twin("tw-b", "tw-a", false);
      // The first twin is a plan, the second still a brief: nothing is sent.
      queue(dir, ["start", "plans/tw-a.md"], now);
      expect(sent(dir)).toHaveLength(0);
      // The second planner's plans start on its plan, which is held: told once.
      twin("tw-b", "tw-a", true);
      expect(queue(dir, ["start", "plans/tw-b.md"], now)).toContain("plans/tw-b.md is held:");
      expect(sent(dir)).toHaveLength(1);
      expect(sent(dir)[0].split("\n").slice(0, 3)).toEqual([
        `Recipient: uds:${join(socks, "111.sock")}`,
        "Text:",
        line,
      ]);
      queue(dir, ["start", "plans/tw-b.md"], now);
      expect(sent(dir)).toHaveLength(1);
      // A twin still asking Javi inside its window is not done.
      writeFileSync(
        join(dir, "rows.json"),
        JSON.stringify([
          chat(dir),
          {
            sessionId: planner,
            name: "Runs Planner 1 (lab)",
            kind: "background",
            status: "idle",
            pid: process.pid,
            cwd: dir,
          },
        ]),
      );
      writeFileSync(
        stateFile(planner),
        JSON.stringify({
          agent: "planner",
          brief: "plans/tw-d.md",
          plans: [],
          asked: { "plans/tw-d.md": Date.now() - 5 * 60_000 },
        }),
      );
      twin("tw-c", "tw-d", true);
      twin("tw-d", "tw-c", true, "\n## Decisions for Javi\n\n1. Which? Recommended: one.\n");
      queue(dir, ["start", "plans/tw-c.md"], now);
      expect(sent(dir)).toHaveLength(1);
    } finally {
      rmSync(stateFile(planner), { force: true });
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // plans/token-costs-back-under-limits.md
  it("plans tokens says when its week is not the latest", { timeout: 60_000 }, () => {
    const dir = project("");
    const file = join(dir, ".claude", "tokens.json");
    const now = new Date(2026, 11, 17, 9).getTime();
    const kept = (at: number, since: string, until: string) =>
      writeFileSync(file, JSON.stringify({ at, since, until, reviews: [] }));
    // The review of 10 December measured 3 to 9 December, which ended eight days ago.
    kept(new Date(2026, 11, 10, 15, 17).getTime(), "2026-12-03", "2026-12-09");
    const first = (...args: string[]) => queue(dir, ["tokens", ...args], now).split("\n")[0];
    expect(first()).toBe(
      "The numbers below are for 3 December to 9 December, the days the last weekly review of token costs measured. For the last seven full days, 10 December to 16 December, run: plans tokens --since 2026-12-10 --until 2026-12-16",
    );
    expect(first("--since", "2026-12-03", "--until", "2026-12-09")).toMatch(
      /^Where this queue's tokens went from 3 December to 9 December,/,
    );
    // A review whose week ended yesterday is the latest.
    kept(new Date(2026, 11, 17, 6).getTime(), "2026-12-10", "2026-12-16");
    expect(first()).toMatch(/^Where this queue's tokens went from 10 December to 16 December,/);
  });

  it(
    "a token review a week old runs with the background refresh and tells the assistant a new flag once",
    { timeout: 90_000 },
    async () => {
      const dir = project("");
      const id = chat(dir).sessionId;
      const state = stateFile(id);
      const folder = join(
        process.env.WORKFLOW_PROJECTS as string,
        dir.replace(/[^a-zA-Z0-9]/g, "-"),
      );
      mkdirSync(folder, { recursive: true });
      // An executor making one call a turn, under the 2.8 its signal asks for, and
      // building nothing.
      const turn = (n: number, day: number) =>
        JSON.stringify({
          type: "assistant",
          timestamp: new Date(2026, 10, day, 10, n).toISOString(),
          message: {
            id: `m${day}-${n}`,
            model: "claude-opus-5-5",
            usage: { cache_creation_input_tokens: 1000 },
            content: [{ type: "tool_use", id: `t${day}-${n}`, name: "Read", input: {} }],
          },
        });
      const week = (day: number) =>
        writeFileSync(
          join(folder, `ex-${day}.jsonl`),
          [
            JSON.stringify({ type: "agent-setting", agentSetting: "workflow:executor" }),
            turn(1, day),
            turn(2, day),
          ].join("\n"),
        );
      week(25);
      const file = join(dir, ".claude", "tokens.json");
      const review = () => JSON.parse(readFileSync(file, "utf8"));
      // The last review eight days old.
      writeFileSync(file, JSON.stringify({ at: at(21, 9), reviews: [] }));
      try {
        queue(dir, ["cost", "--summary"], at(29, 9));
        expect(review()).toMatchObject({
          at: at(29, 9),
          since: "2026-11-22",
          until: "2026-11-28",
          flags: ["commands", "unbuilt"],
          fresh: ["commands", "unbuilt"],
          told: true,
        });
        expect(sent(dir)).toHaveLength(1);
        expect(sent(dir)[0].split("\n").slice(0, 4)).toEqual([
          `Recipient: uds:${join(socks, "111.sock")}`,
          "Text:",
          "Tokens: plans tokens.",
          `From this project's queue, not a person: this week's review of where the tokens went has something the review before did not have: a number on the wrong side of its limit, or a trial (one check left out of some builds at random) that has ended. Assistant: run the command plans tokens, read "The token review" in ${join(here, "..", "docs", "handing-on.md")}, and tell Javi what that section says to tell.`,
        ]);
        // A kept flag whose signal is gone is nothing to tell.
        const kept = readFileSync(file, "utf8");
        writeFileSync(file, JSON.stringify({ ...review(), fresh: ["long"], told: false }));
        queue(dir, ["cost", "--summary"], at(29, 10));
        expect(sent(dir)).toHaveLength(1);
        writeFileSync(file, kept);
        // Told once: the next refresh, the next day, sends nothing.
        queue(dir, ["cost", "--summary"], at(30, 9));
        expect(sent(dir)).toHaveLength(1);
        // A week on, the same flag again: no new flag, nothing sent.
        week(30);
        const later = new Date(2026, 11, 6, 9).getTime();
        writeFileSync(file, JSON.stringify({ ...review(), at: later - 8 * 24 * 3_600_000 }));
        queue(dir, ["cost", "--summary"], later);
        expect(review()).toMatchObject({
          at: later,
          flags: ["commands", "unbuilt"],
          fresh: [],
          told: true,
        });
        expect(review().reviews).toHaveLength(2);
        expect(sent(dir)).toHaveLength(1);
        expect(queue(dir, ["tokens"], later).trim().split("\n").at(-1)).toBe(
          "The weekly review last ran on 6 December, with no flag that the review before did not have.",
        );
      } finally {
        rmSync(state, { force: true });
      }
      // plans, with no review yet, starts one in the background.
      const other = project("");
      queue(other, ["list"], at(29, 9), { WORKFLOW_LIVE: "[]" });
      expect(existsSync(join(other, ".claude", "tokens.refreshing"))).toBe(true);
      const ran = join(other, ".claude", "tokens.json");
      for (let i = 0; i < 300 && !existsSync(ran); i++)
        await new Promise((done) => setTimeout(done, 100));
      expect(JSON.parse(readFileSync(ran, "utf8"))).toMatchObject({ flags: [], told: true });
    },
  );

  it(
    "the weekly review keeps the project's numbers in the folder, and a write that fails changes nothing else of the review",
    { timeout: 60_000 },
    () => {
      const run = (numbers: string) => {
        const dir = project("", []);
        const file = join(dir, ".claude", "tokens.json");
        writeFileSync(file, JSON.stringify({ at: at(21, 9), reviews: [] }));
        queue(dir, ["cost", "--summary"], at(29, 9), {
          WORKFLOW_NUMBERS: numbers,
          CLAUDE_PLUGIN_OPTION_MACHINE: "box",
        });
        return JSON.parse(readFileSync(file, "utf8"));
      };
      const numbers = join(temp("weekly-numbers-"), "workflow-numbers");
      const review = run(numbers);
      expect(review).toMatchObject({ at: at(29, 9), since: "2026-11-22", until: "2026-11-28" });
      const kept = JSON.parse(readFileSync(join(numbers, "mine", "runs", "box.json"), "utf8"));
      expect(kept).toMatchObject({ v: 1, project: "Runs", machine: "box", at: at(29, 9) });
      expect(kept.weeks.map((week: { until: string }) => week.until)).toEqual(["2026-11-28"]);
      // The folder cannot be made: the review is written all the same.
      const blocked = join(temp("weekly-blocked-"), "a-file");
      writeFileSync(blocked, "");
      expect(run(blocked)).toMatchObject({
        at: at(29, 9),
        since: "2026-11-22",
        until: "2026-11-28",
        flags: review.flags,
        told: true,
      });
    },
  );

  it(
    "an open assistant chat is sent it once a day, and plans says when",
    { timeout: 60_000 },
    () => {
      const dir = project();
      const id = chat(dir).sessionId;
      const state = stateFile(id);
      try {
        const first = queue(dir, ["daily"], at(29, 9));
        expect(first.split("\n")[0]).toBe(
          `Daily: Runs Assistant [${id.slice(0, 8)}] was sent the daily prompt.`,
        );
        expect(sent(dir)).toHaveLength(1);
        expect(sent(dir)[0].split("\n").slice(0, 3)).toEqual([
          `Recipient: uds:${join(socks, "111.sock")}`,
          "Text:",
          "Daily: .claude/workflow.md.",
        ]);
        // A chat the queue has not seen run the assistant's agent: the line for it.
        expect(sent(dir)[0]).toContain(
          'If your instructions hold no heading "What crosses chats", this chat has the assistant\'s name and not its instructions',
        );
        expect(sent(dir)[0]).not.toContain("/file-reports");
        // The same day: nothing sent.
        expect(queue(dir, ["daily"], at(29, 15)).trim()).toBe(
          "The daily prompt: /file-reports at 07:00, last given at 09:00 on 29 November to Runs Assistant, next at 07:00 on 30 November.",
        );
        expect(sent(dir)).toHaveLength(1);
        expect(queue(dir, ["list"], at(29, 15))).toContain(
          "\nThe daily prompt: /file-reports at 07:00, last given at 09:00 on 29 November to Runs Assistant, next at 07:00 on 30 November.\n",
        );
        // After the next day's time: sent again, with no third line to a chat that ran the agent.
        writeFileSync(state, JSON.stringify({ agent: "assistant" }));
        expect(queue(dir, ["daily"], at(30, 7, 1))).toContain("was sent the daily prompt.");
        expect(sent(dir)).toHaveLength(2);
        expect(sent(dir)[1]).not.toContain("What crosses chats");
        expect(record(dir).given).toEqual({ at: at(30, 7, 1), to: "Runs Assistant", how: "sent" });
        expect(record(dir).giving).toBeUndefined();
      } finally {
        rmSync(state, { force: true });
      }
    },
  );

  it("with no assistant chat open, one is opened on it", { timeout: 60_000 }, () => {
    const dir = project("daily: /file-reports\n", []);
    const said = queue(dir, ["daily"], at(29, 9));
    expect(said).toContain("Runs Assistant was opened for the daily prompt.");
    const launches = linesOf(join(dir, "launches.log")).map((line) => JSON.parse(line));
    expect(launches).toHaveLength(1);
    expect(launches[0].at(-1)).toBe("Daily: .claude/workflow.md.");
    const starts = linesOf(join(dir, "starts.log")).map((line) => JSON.parse(line));
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({ name: "Runs Assistant", paths: [] });
    expect(record(dir).given).toEqual({ at: at(29, 9), to: "Runs Assistant", how: "opened" });
    expect(sent(dir)).toHaveLength(0);
    // The next run opens none and sends nothing.
    queue(dir, ["daily"], at(29, 9, 30));
    expect(linesOf(join(dir, "launches.log"))).toHaveLength(1);
    expect(sent(dir)).toHaveLength(0);
    expect(queue(dir, ["list"], at(29, 9, 30))).toContain(
      "The daily prompt: /file-reports at 07:00, last given at 09:00 on 29 November to Runs Assistant, opened for it, next at 07:00 on 30 November.",
    );
  });

  it("a launch that fails is tried again, five times at most", { timeout: 120_000 }, () => {
    const dir = project("daily: /file-reports\n", []);
    for (let n = 1; n <= 5; n++) {
      const said = queue(dir, ["daily"], at(29, 9, (n - 1) * 10), { STUB_BG_FAIL: "1" });
      expect(said, `try ${n}`).toContain(
        "Daily: no assistant chat was opened: Runs Assistant was not started: Workspace not trusted",
      );
      expect(said, `try ${n}`).toContain(
        n < 5 ? "; tried again at " : "; not sent again before 07:00 on 30 November.",
      );
      expect(record(dir).tried.tries, `try ${n}`).toBe(n);
    }
    expect(linesOf(join(dir, "launches.log"))).toHaveLength(5);
    // A sixth run before the next day's time launches nothing.
    expect(queue(dir, ["daily"], at(29, 9, 50), { STUB_BG_FAIL: "1" })).toContain(
      "not sent again before 07:00 on 30 November.",
    );
    expect(linesOf(join(dir, "launches.log"))).toHaveLength(5);
    expect(record(dir).given).toBeUndefined();
  });

  it("five missed days are made up once", { timeout: 60_000 }, () => {
    const dir = project();
    writeFileSync(
      join(dir, ".claude", "assistant.daily.json"),
      JSON.stringify({ given: { at: at(24, 7), to: "Runs Assistant", how: "sent" } }),
    );
    expect(queue(dir, ["daily"], at(29, 6))).toContain("was sent the daily prompt.");
    expect(sent(dir)).toHaveLength(1);
    expect(queue(dir, ["daily"], at(29, 6, 30))).not.toContain("was sent");
    expect(sent(dir)).toHaveLength(1);
  });

  it("the line names the private file when the key is its", { timeout: 60_000 }, () => {
    const dir = project();
    const id = chat(dir).sessionId;
    const local = join(dir, ".claude", "workflow.local.md");
    writeFileSync(local, "---\ndaily: /my-morning\n---\n");
    try {
      expect(queue(dir, ["daily"], at(29, 9))).toContain("was sent the daily prompt.");
      expect(sent(dir)[0]).toContain("\nDaily: .claude/workflow.local.md.\n");
      expect(sent(dir)[0]).toContain(
        "From this project's queue, not a person: .claude/workflow.local.md's `daily` key names a prompt",
      );
      expect(queue(dir, ["list"], at(29, 15))).toContain(
        "\nThe daily prompt: /my-morning at 07:00,",
      );
      // A private file without the key leaves the project file's, and its line.
      writeFileSync(local, "---\nexecutors: 2\n---\n");
      expect(queue(dir, ["daily"], at(30, 9))).toContain("was sent the daily prompt.");
      expect(sent(dir)[1]).toContain("\nDaily: .claude/workflow.md.\n");
      expect(sent(dir)[1]).toContain("not a person: the project file's `daily` key names a prompt");
    } finally {
      rmSync(stateFile(id), { force: true });
    }
  });

  // plans/private-project-settings.md
  it("a chat's start ignores the private file before anyone writes it", { timeout: 60_000 }, () => {
    for (const form of ["", "form: compact\n"]) {
      const dir = fixture("Runs", form);
      const exclude = join(dir, ".git", "info", "exclude");
      const lines = () => (existsSync(exclude) ? readFileSync(exclude, "utf8") : "").split("\n");
      expect(lines()).not.toContain(".claude/workflow.local.md");
      writeFileSync(join(dir, "rows.json"), "[]");
      // The agent is set already, so nothing but this start writes the line.
      writeFileSync(
        join(dir, ".claude", "settings.local.json"),
        JSON.stringify({ agent: `workflow:${form ? "maker" : "assistant"}` }),
      );
      session(dir, at(29, 9));
      expect(lines()).toContain(".claude/workflow.local.md");
    }
    // A project with no project file is not the workflow's: nothing is written.
    const bare = temp("local-bare-");
    g(bare, "init", "-q");
    session(bare, at(29, 9));
    expect(readFileSync(join(bare, ".git", "info", "exclude"), "utf8")).not.toContain(".claude");
  });

  it("a project file that names none changes nothing", { timeout: 60_000 }, () => {
    const dir = project("");
    expect(queue(dir, ["daily"], at(29, 9))).toBe(
      "No daily prompt here: to have one, write the daily key in .claude/workflow.md or .claude/workflow.local.md.\n",
    );
    expect(queue(dir, ["list"], at(29, 9))).not.toMatch(/^The daily prompt/m);
    session(dir, at(29, 9));
    expect(dailyTimers(dir)).toEqual([]);
    expect(sent(dir)).toHaveLength(0);
    expect(existsSync(join(dir, ".claude", "assistant.daily.json"))).toBe(false);
  });

  it("a send that fails is tried again, five times at most", { timeout: 120_000 }, () => {
    const dir = project();
    const id = chat(dir).sessionId.slice(0, 8);
    const why = "No agent named 'Runs' is reachable";
    for (let n = 1; n <= 5; n++) {
      const now = at(29, 9, (n - 1) * 10);
      const said = queue(dir, ["daily"], now, { STUB_FAIL: "1" }).split("\n")[0];
      expect(said, `try ${n}`).toBe(
        `Daily: Runs Assistant [${id}] could not be sent the daily prompt: ${why}; ${
          n < 5
            ? `tried again at ${clock(now + 10 * 60_000)}`
            : "not sent again before 07:00 on 30 November"
        }.`,
      );
      expect(record(dir).given, `try ${n}`).toBeUndefined();
    }
    expect(sent(dir)).toHaveLength(5);
    expect(queue(dir, ["list"], at(29, 9, 45))).toContain(
      `The daily prompt: /file-reports at 07:00, not given yet, not given since: ${why} (5 tries), not sent again before 07:00 on 30 November.`,
    );
    // A sixth run before the next day's time sends nothing.
    expect(queue(dir, ["daily"], at(29, 9, 50), { STUB_FAIL: "1" })).toContain(
      "not sent again before 07:00 on 30 November.",
    );
    expect(sent(dir)).toHaveLength(5);
    expect(dailyTimers(dir).at(-1)).toBe(`daily at ${at(30, 7)}`);
    // The next day's time: sent again.
    expect(queue(dir, ["daily"], at(30, 7))).toContain("was sent the daily prompt.");
    expect(sent(dir)).toHaveLength(6);
  });

  it("a pause holds the daily prompt", { timeout: 60_000 }, () => {
    const dir = project();
    session(dir, at(29, 9));
    expect(dailyTimers(dir)).toHaveLength(1);
    expect(record(dir).timer).toBeTruthy();
    queue(dir, ["pause"], at(29, 9));
    expect(record(dir).timer).toBeUndefined();
    expect(queue(dir, ["daily"], at(29, 9, 5)).split("\n")[0]).toBe(
      "The daily prompt is held while the queue is paused.",
    );
    expect(queue(dir, ["list"], at(29, 9, 5))).toContain(
      "The daily prompt: /file-reports at 07:00, not given yet, held while the queue is paused.",
    );
    session(dir, at(29, 9, 6), "daily-s2");
    expect(dailyTimers(dir)).toHaveLength(1);
    expect(sent(dir)).toHaveLength(0);
    queue(dir, ["resume"], at(29, 9, 7));
    expect(dailyTimers(dir)).toEqual([`daily at ${at(29, 9)}`, `daily at ${at(29, 9, 7)}`]);
  });

  it(
    "a pause leaves a timer that is giving it, and a give waits on another's guard",
    {
      timeout: 60_000,
    },
    () => {
      const dir = project();
      // Two sleeping processes with a timer's command line: one giving, one not.
      const sleeper = () =>
        spawn(
          "node",
          [
            "-e",
            "setTimeout(() => {}, 30000)",
            join(here, "plan-queue.mjs"),
            "daily",
            "--timer",
            "1",
          ],
          { stdio: "ignore" },
        );
      const giving = sleeper();
      const idle = sleeper();
      // A child killed stays a zombie until this process reaps it: not alive.
      const alive = (pid: number) => {
        try {
          return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
        } catch {
          return false;
        }
      };
      try {
        const file = join(dir, ".claude", "assistant.daily.json");
        // Codex C1: a timer mid-give is left to record what it gave.
        writeFileSync(
          file,
          JSON.stringify({ timer: { pid: giving.pid, at: 1 }, giving: giving.pid }),
        );
        queue(dir, ["pause"], at(29, 9));
        expect(alive(giving.pid!)).toBe(true);
        queue(dir, ["resume"], at(29, 9));
        // One that is not giving is killed.
        writeFileSync(file, JSON.stringify({ timer: { pid: idle.pid, at: 1 } }));
        queue(dir, ["pause"], at(29, 9));
        const until = Date.now() + 5000;
        while (alive(idle.pid!) && Date.now() < until) execFileSync("sleep", ["0.1"]);
        expect(alive(idle.pid!)).toBe(false);
        queue(dir, ["resume"], at(29, 9));
        // Codex C5: a guard another run holds gives nothing.
        writeFileSync(`${file}.guard`, "1");
        expect(queue(dir, ["daily"], at(29, 9)).split("\n")[0]).toBe(
          "The daily prompt is being given by another run at this moment.",
        );
        expect(sent(dir)).toHaveLength(0);
      } finally {
        giving.kill();
        idle.kill();
      }
    },
  );

  it("a chat's start arms the daily timer once", { timeout: 60_000 }, () => {
    const dir = project();
    writeFileSync(
      join(dir, ".claude", "assistant.daily.json"),
      JSON.stringify({ given: { at: at(29, 7), to: "Runs Assistant", how: "sent" } }),
    );
    session(dir, at(29, 9));
    session(dir, at(29, 9, 1), "daily-s2");
    expect(dailyTimers(dir)).toEqual([`daily at ${at(30, 7)}`]);
    expect(record(dir).timer).toEqual({ pid: null, at: at(30, 7) });
    // The timer, at a time past: gives it as plans daily does, printing nothing.
    // Its wait is by the real clock, so its time is a moment ago.
    expect(queue(dir, ["daily", "--timer", String(Date.now() - 1000)], at(30, 7, 2))).toBe("");
    expect(sent(dir)).toHaveLength(1);
    expect(record(dir).given.at).toBe(at(30, 7, 2));
    expect(dailyTimers(dir).at(-1)).toBe(`daily at ${at(31, 7)}`);
  });

  // plans/queue-script-consolidated.md
  it("When another process holds the daily record's guard, then a chat's start starts no timer and ends within its hook's ten seconds", () => {
    const dir = project();
    const file = join(dir, ".claude", "assistant.daily.json");
    const guard = `${file}.guard`;
    const before = JSON.stringify({ given: { at: at(29, 7), to: "Runs Assistant", how: "sent" } });
    writeFileSync(file, before);
    writeFileSync(guard, String(process.pid));
    // Dated ahead, so it never grows old enough to be a crashed process's.
    utimesSync(guard, Date.now() / 1000 + 600, Date.now() / 1000 + 600);
    const from = Date.now();
    session(dir, at(29, 9));
    expect(Date.now() - from).toBeLessThan(10_000);
    expect(dailyTimers(dir)).toEqual([]);
    expect(readFileSync(file, "utf8")).toBe(before);
    rmSync(guard);
    session(dir, at(29, 9, 1), "daily-s2");
    expect(dailyTimers(dir)).toEqual([`daily at ${at(30, 7)}`]);
  });

  // plans/assistant-cold-takes-fresh.md: a message for a cold assistant chat opens a fresh one.

  it(
    "plans start --agent assistant opens a fresh chat in place of a cold one",
    { timeout: 60_000 },
    () => {
      const { dir, id } = quietProject("", 120);
      const said = queue(dir, ["start", "--agent", "assistant"], Date.now());
      const launches = launchesOf(dir);
      expect(launches).toHaveLength(1);
      expect(launches[0]).not.toContain("--resume");
      const fresh = freshOf(dir);
      expect(
        JSON.parse(readFileSync(join(dir, ".claude", "assistant.json"), "utf8")).sessionId,
      ).toBe(fresh);
      expect(stopsOf(dir)).toContain(id);
      const stopped = `Runs Assistant [${id.slice(0, 8)}] was stopped: quiet since `;
      expect(said).toContain("Runs Assistant was opened for Javi.");
      expect(said).toContain(stopped);
      expect(said).toContain(
        ", so its cache has gone cold, and writing its context again costs more than a fresh chat.",
      );
      const starts = linesOf(join(dir, "starts.log")).map((line) => JSON.parse(line));
      expect(starts.at(-1)).toMatchObject({ name: "Runs Assistant", id: fresh, for: "Javi" });
      expect(starts.at(-1).why).toContain(stopped);
      expect(queue(dir, ["list"], Date.now())).toContain(
        `Last fresh assistant: Runs Assistant [${fresh.slice(0, 8)}] at `,
      );
      expect(queue(dir, ["list"], Date.now())).toMatch(
        new RegExp(
          `, opened for Javi; Runs Assistant \\[${id.slice(0, 8)}\\] was stopped: quiet since `,
        ),
      );
      const state = JSON.parse(readFileSync(stateFile(fresh), "utf8"));
      expect(state.after).toMatchObject({ sessionId: id, name: "Runs Assistant", stopped: true });
      expect(existsSync(join(dir, ".claude", "assistant.after.json"))).toBe(false);
      rmSync(stateFile(fresh), { force: true });
      rmSync(stateFile(id), { force: true });
    },
  );

  it(
    "plans start --agent assistant names a warm chat, and a cold one when no chat can be started",
    { timeout: 60_000 },
    () => {
      const warm = quietProject("", 10);
      expect(queue(warm.dir, ["start", "--agent", "assistant"], Date.now())).toContain(
        `Runs Assistant [${warm.id.slice(0, 8)}] is open: send it the message.`,
      );
      expect(launchesOf(warm.dir)).toHaveLength(0);
      const cold = quietProject("", 120);
      queue(cold.dir, ["pause"], Date.now());
      expect(queue(cold.dir, ["start", "--agent", "assistant"], Date.now())).toContain(
        `Runs Assistant [${cold.id.slice(0, 8)}] is open: send it the message.`,
      );
      expect(launchesOf(cold.dir)).toHaveLength(0);
      expect(stopsOf(cold.dir)).not.toContain(cold.id);
    },
  );

  it("the daily prompt opens a fresh chat in place of a cold one", { timeout: 60_000 }, () => {
    const { dir, id } = quietProject("daily: /file-reports\n", 120);
    queue(dir, ["daily"], at(29, 9));
    const launches = launchesOf(dir);
    expect(launches).toHaveLength(1);
    expect(launches[0].at(-1)).toBe("Daily: .claude/workflow.md.");
    expect(record(dir).given).toEqual({ at: at(29, 9), to: "Runs Assistant", how: "opened" });
    expect(sent(dir)).toHaveLength(0);
    expect(stopsOf(dir)).toContain(id);
    rmSync(stateFile(freshOf(dir)), { force: true });
    rmSync(stateFile(id), { force: true });
  });

  it("a cold chat opened outside the queue is left running", { timeout: 60_000 }, () => {
    const { dir, id } = quietProject("", 120, { kind: "interactive" });
    const said = queue(dir, ["start", "--agent", "assistant"], Date.now());
    expect(launchesOf(dir)).toHaveLength(1);
    expect(stopsOf(dir)).not.toContain(id);
    expect(said).toContain(
      `Runs Assistant [${id.slice(0, 8)}] is sent no more of the queue's messages: quiet since `,
    );
    expect(said).toContain("The queue stops only chats it started, so this one is left running.");
    expect(said).not.toContain("was stopped");
    const fresh = freshOf(dir);
    expect(JSON.parse(readFileSync(stateFile(fresh), "utf8")).after.stopped).toBe(false);
    rmSync(stateFile(fresh), { force: true });
  });

  // plans/hand-opened-assistant-is-heard.md, part 2.
  it("a start names the recorded chat alone", { timeout: 60_000 }, () => {
    const built = (dir: string) =>
      writeFileSync(
        join(dir, "plans", "x.md"),
        "# X\n\nPlan only, 20 December 2026, for Javi; the executor builds it.\n\n## Built, 20 December 2026\n\nCommit 1234abcd.\n",
      );
    const other = (dir: string) => ({
      ...chat(dir),
      sessionId: `0be7a000-${basename(dir)}`,
      kind: "interactive",
      pid: 222,
      startedAt: 9999,
    });
    const both = (minutes: number) => {
      const { dir, id } = quietProject("", minutes);
      const rows = JSON.parse(readFileSync(join(dir, "rows.json"), "utf8"));
      writeFileSync(join(dir, "rows.json"), JSON.stringify([...rows, other(dir)]));
      writeFileSync(join(dir, ".claude", "assistant.json"), JSON.stringify({ sessionId: id }));
      built(dir);
      return { dir, id };
    };
    const warm = both(10);
    const named = queue(warm.dir, ["start", "--agent", "assistant", "plans/x.md"], Date.now());
    expect(named).toContain(
      `Runs Assistant [${warm.id.slice(0, 8)}] is open: send it the message. Built: plans/x.md.`,
    );
    expect(named).not.toContain(other(warm.dir).sessionId.slice(0, 8));
    expect(launchesOf(warm.dir)).toHaveLength(0);
    // Cold and idle: a fresh chat, and the other live chat of the name is not named.
    const cold = both(120);
    const said = queue(cold.dir, ["start", "--agent", "assistant", "plans/x.md"], Date.now());
    expect(launchesOf(cold.dir)).toHaveLength(1);
    expect(said).not.toContain(other(cold.dir).sessionId.slice(0, 8));
    expect(said).not.toContain("is open: send it the message");
    const fresh = freshOf(cold.dir);
    expect(
      JSON.parse(readFileSync(join(cold.dir, ".claude", "assistant.json"), "utf8")).sessionId,
    ).toBe(fresh);
    rmSync(stateFile(fresh), { force: true });
    rmSync(stateFile(cold.id), { force: true });
  });

  /** A transcript as Claude Code 2.1.353 writes one: a question, then the messages behind it. */
  const askedTranscript = (path: string, askedAt: number, tool = "AskUserQuestion") => {
    mkdirSync(dirname(path), { recursive: true });
    const enqueue = (at: number, from: string, name: string, body: string) => ({
      type: "queue-operation",
      operation: "enqueue",
      timestamp: new Date(at).toISOString(),
      content: `<cross-session-message from="${from}" from-name="${name}" from-mode="bypass">\n${body}`,
    });
    writeFileSync(
      path,
      [
        { type: "user", message: { role: "user", content: "Plan the export." } },
        // Queued before the last turn: read already.
        enqueue(askedAt - 60_000, "uds:/tmp/cc-socks/1.sock", "Runs Planner 1 (lab)", "Old."),
        {
          type: "assistant",
          timestamp: new Date(askedAt).toISOString(),
          message: {
            id: "m2",
            model: "claude-opus-5-5",
            usage: { cache_read_input_tokens: 100_000, output_tokens: 10 },
            content: [
              {
                type: "tool_use",
                id: "t2",
                name: tool,
                input: {
                  questions: [
                    {
                      header: "Export",
                      question: "Which format should the export use?",
                      options: [
                        { label: "CSV", description: "Opens in a spreadsheet." },
                        { label: "JSON", description: "Keeps the nesting." },
                      ],
                    },
                  ],
                },
              },
            ],
          },
        },
        enqueue(
          askedAt + 60_000,
          "uds:/tmp/cc-socks/5334.sock",
          "Runs Executor 3 (lab)",
          "Built: plans/q.md.\nThe export reads the new table.",
        ),
        enqueue(askedAt + 120_000, "uds:/tmp/cc-socks/9.sock", "", "GitHub: plans/github/7.md."),
        enqueue(askedAt + 180_000, "uds:/tmp/cc-socks/9.sock", "", KEEP_WARM.join("\n")),
      ]
        .map((one) => JSON.stringify(one))
        .join("\n"),
    );
  };

  it("the messages queued behind a question are read from the transcript", () => {
    const path = join(temp("asked-"), "t.jsonl");
    const at = new Date(2026, 11, 20, 19, 4).getTime();
    askedTranscript(path, at);
    expect(queuedIn(path)).toEqual([
      {
        at: at + 60_000,
        from: "uds:/tmp/cc-socks/5334.sock",
        fromName: "Runs Executor 3 (lab)",
        body: "Built: plans/q.md.\nThe export reads the new table.",
        own: false,
      },
      {
        at: at + 120_000,
        from: "uds:/tmp/cc-socks/9.sock",
        fromName: "",
        body: "GitHub: plans/github/7.md.",
        own: true,
      },
    ]);
    expect(askedIn(path)).toBe("Export: Which format should the export use? Options: CSV; JSON.");
    expect(queuedIn(join(dirname(path), "none.jsonl"))).toEqual([]);
    expect(askedIn(join(dirname(path), "none.jsonl"))).toBe("");
  });

  it("his own prompt is told from another chat's", () => {
    for (const not of [
      "<task-notification>\n<task-id>x</task-id>\n</task-notification>",
      '<cross-session-message from="uds:/tmp/x.sock">\nWhat now?\n</cross-session-message>',
      'Note.\n<cross-session-message from="uds:/tmp/x.sock">\nBuilt: plans/q.md.',
      KEEP_WARM.join("\n"),
      "Heartbeat.",
      "Built: plans/q.md.",
      "GitHub: plans/github/7.md.",
      "Opened for Javi by Runs Executor 1 (lab): nothing is handed over. Say in a line that you are open, and wait for him.",
      "Copied from Runs Assistant [12345678], which was over its ceiling: this is the assistant chat from now on.",
      "Queue check, for the assistant: plans/a.md's executor is not running.",
      "Daily: .claude/workflow.md.",
      "Tokens: plans tokens.",
      "Twins: plans/a.md and plans/b.md are both written.",
      "Message: plans/messages/1.md.\nSent by the assistant chat of the project Lab.",
      "Report: runs/a/report.md.",
    ])
      expect(ownPrompt(not), not).toBe(false);
    for (const his of [
      "What is waiting?",
      "Built: plans/q.md. What does it change?",
      "Message: please ask the planner about the export",
      "Why did the queue check say plans/a.md's executor is not running?",
    ])
      expect(ownPrompt(his), his).toBe(true);
  });

  // plans/hand-opened-assistant-is-heard.md, part 3.
  it("the queue check replaces a chat held by a question", { timeout: 90_000 }, () => {
    // Under half an hour old, or a permission prompt in place of a question: no
    // chat is opened, and a young question keeps the check armed.
    for (const [minutes, tool] of [
      [10, "AskUserQuestion"],
      [40, "Bash"],
    ] as const) {
      const early = quietProject("", 120, { status: "waiting", waitingFor: "input needed" });
      askedTranscript(
        join(
          process.env.WORKFLOW_PROJECTS as string,
          early.dir.replace(/[^a-zA-Z0-9]/g, "-"),
          `${early.id}.jsonl`,
        ),
        Date.now() - minutes * 60_000,
        tool,
      );
      const at = Date.now() - 1;
      writeFileSync(
        join(early.dir, ".claude", "assistant.check.json"),
        JSON.stringify({ pid: null, at }),
      );
      const log = join(early.dir, "check.log");
      queue(early.dir, ["check", "--timer", String(at)], Date.now(), { WORKFLOW_CHECK_LOG: log });
      expect(launchesOf(early.dir), tool).toHaveLength(0);
      expect(stopsOf(early.dir), tool).not.toContain(early.id);
      expect(existsSync(log), tool).toBe(tool === "AskUserQuestion");
    }
    const { dir, id } = quietProject("", 120, { status: "waiting", waitingFor: "input needed" });
    const transcript = join(
      process.env.WORKFLOW_PROJECTS as string,
      dir.replace(/[^a-zA-Z0-9]/g, "-"),
      `${id}.jsonl`,
    );
    const askedAt = Date.now() - 40 * 60_000;
    askedTranscript(transcript, askedAt);
    writeFileSync(join(dir, ".claude", "assistant.json"), JSON.stringify({ sessionId: id }));
    // The fresh chat takes pid 333: both chats have a socket here.
    const own = join(dir, "socks");
    mkdirSync(own);
    for (const pid of [111, 333]) writeFileSync(join(own, `${pid}.sock`), "");
    const due = Date.now() - 1;
    writeFileSync(
      join(dir, ".claude", "assistant.check.json"),
      JSON.stringify({ pid: null, at: due }),
    );
    const env = { WORKFLOW_CHECK_LOG: join(dir, "check.log"), WORKFLOW_SOCKS: own };
    queue(dir, ["check", "--timer", String(due)], Date.now(), env);
    const launches = launchesOf(dir);
    expect(launches).toHaveLength(1);
    expect(launches[0].at(-1)).toContain(
      `Queue check, for the assistant: Runs Assistant [${id.slice(0, 8)}] has waited on a question since ${clock(askedAt)} with 2 messages behind it, and this chat was opened in its place: do as the line on the chat this one replaced says.`,
    );
    const fresh = freshOf(dir);
    expect(JSON.parse(readFileSync(join(dir, ".claude", "assistant.json"), "utf8")).sessionId).toBe(
      fresh,
    );
    const after = JSON.parse(readFileSync(stateFile(fresh), "utf8")).after;
    expect(after).toMatchObject({
      sessionId: id,
      why: "asked",
      queued: 2,
      asked: "Export: Which format should the export use? Options: CSV; JSON.",
    });
    // The old chat is stopped and the worker's message, not the queue's own, is moved once.
    expect(stopsOf(dir)).toContain(id);
    const moved = sent(dir);
    expect(moved).toHaveLength(1);
    expect(moved[0].split("\n")).toEqual([
      `Recipient: uds:${join(own, "333.sock")}`,
      "Text:",
      "Built: plans/q.md.",
      "The export reads the new table.",
      `Moved by the queue from Runs Assistant [${id.slice(0, 8)}], where it waited since ${clock(askedAt + 60_000)}; sent by Runs Executor 3 (lab) (uds:/tmp/cc-socks/5334.sock).`,
    ]);
    queue(dir, ["end", "--timer", String(Date.now()), id], Date.now(), env);
    expect(sent(dir)).toHaveLength(1);
    // The fresh chat's first prompt is told what the old one asked.
    const told = queue(dir, ["prompt"], Date.now(), {
      ...env,
      INPUT: JSON.stringify({
        session_id: fresh,
        agent_type: "workflow:assistant",
        prompt: launches[0].at(-1),
        hook_event_name: "UserPromptSubmit",
      }),
    });
    const line = JSON.parse(told).hookSpecificOutput.additionalContext;
    expect(line).toContain(
      `This chat was opened in place of Runs Assistant [${id.slice(0, 8)}], which waited on a question to Javi from ${clock(askedAt)} on `,
    );
    expect(line).toContain(
      " while 2 messages from other chats waited behind it. That chat is being stopped, and the queue sends those messages on to this one.",
    );
    expect(line).toContain(
      "The question, not answered:\nExport: Which format should the export use? Options: CSV; JSON.\nThe end of what was said there:",
    );
    rmSync(stateFile(fresh), { force: true });
    rmSync(stateFile(id), { force: true });
  });

  it(
    "a note, a queue check, the token review and the twins' line open a fresh chat in place of a cold one",
    { timeout: 180_000 },
    () => {
      const opened = (dir: string, id: string) => {
        expect(sent(dir), dir).toHaveLength(0);
        expect(stopsOf(dir), dir).toContain(id);
        const launches = launchesOf(dir);
        expect(launches, dir).toHaveLength(1);
        rmSync(stateFile(freshOf(dir)), { force: true });
        rmSync(stateFile(id), { force: true });
        return launches[0].at(-1) as string;
      };
      // A note waiting, at the minute's send.
      const note = quietProject("land: pull-request\n", 120);
      mkdirSync(join(note.dir, "plans", "github"), { recursive: true });
      writeFileSync(
        join(note.dir, "plans", "github", "7.md"),
        "# GitHub #7: T\n\nfailed, 10 December 2026 15:00, Checks run 1 on 4f1c2b9a: https://github.com/o/r/actions/runs/1\n\n",
      );
      queue(note.dir, ["github", "--inbox"], Date.now());
      expect(opened(note.dir, note.id)).toBe("GitHub: plans/github/7.md.");
      // A queue check finding a building plan's executor gone.
      const check = quietProject("", 120);
      const gone = `0e000000-${basename(check.dir)}`;
      writeFileSync(
        join(check.dir, "rows.json"),
        JSON.stringify([
          coldChat(check.dir),
          { sessionId: gone, name: "Runs Executor 1", kind: "background", cwd: check.dir },
        ]),
      );
      writeFileSync(
        join(check.dir, "plans", "building.md"),
        `# A plan\n\nPlan only, 10 December 2026, for Javi; the executor builds it.\n\n## Building, 10 December 2026, session ${gone}\n`,
      );
      const due = Date.now() - 1;
      writeFileSync(
        join(check.dir, ".claude", "assistant.check.json"),
        JSON.stringify({ pid: null, at: due }),
      );
      queue(check.dir, ["check", "--timer", String(due)], Date.now(), {
        WORKFLOW_CHECK_LOG: join(check.dir, "check.log"),
      });
      expect(opened(check.dir, check.id)).toMatch(/^Queue check, for the assistant: /);
      // The token review with a new flag.
      const tokens = quietProject("", 120);
      const folder = join(
        process.env.WORKFLOW_PROJECTS as string,
        tokens.dir.replace(/[^a-zA-Z0-9]/g, "-"),
      );
      const turn = (n: number) =>
        JSON.stringify({
          type: "assistant",
          timestamp: new Date(2026, 10, 25, 10, n).toISOString(),
          message: {
            id: `m25-${n}`,
            model: "claude-opus-5-5",
            usage: { cache_creation_input_tokens: 1000 },
            content: [{ type: "tool_use", id: `t25-${n}`, name: "Read", input: {} }],
          },
        });
      writeFileSync(
        join(folder, "ex-25.jsonl"),
        [
          JSON.stringify({ type: "agent-setting", agentSetting: "workflow:executor" }),
          turn(1),
          turn(2),
        ].join("\n"),
      );
      const file = join(tokens.dir, ".claude", "tokens.json");
      writeFileSync(file, JSON.stringify({ at: at(21, 9), reviews: [] }));
      queue(tokens.dir, ["cost", "--summary"], at(29, 9));
      expect(opened(tokens.dir, tokens.id)).toMatch(/^Tokens: plans tokens\./);
      expect(JSON.parse(readFileSync(file, "utf8")).told).toBe(true);
      // The twins' line, once both are planned.
      const twins = quietProject("", 120);
      const twin = (name: string, other: string) =>
        writeFileSync(
          join(twins.dir, "plans", `${name}.md`),
          `# Tw\n\nPlan only, 5 December 2026, for Javi; the executor builds it.\n\nTwin: plans/${other}.md, planned apart.\n\n## What was asked\n\nX.\n`,
        );
      twin("tw-a", "tw-b");
      twin("tw-b", "tw-a");
      queue(twins.dir, ["start", "plans/tw-b.md"], Date.now());
      expect(opened(twins.dir, twins.id)).toBe(
        "Twins: plans/tw-a.md and plans/tw-b.md are both written and wait for Javi to choose the one to build.",
      );
    },
  );

  it("a chat opened in place of a quiet one is told so once", { timeout: 60_000 }, () => {
    const { dir, id } = quietProject("", 120);
    const fresh = `f7e5a000-${basename(dir)}`;
    writeFileSync(join(dir, ".claude", "assistant.json"), JSON.stringify({ sessionId: fresh }));
    const transcript = join(
      process.env.WORKFLOW_PROJECTS as string,
      dir.replace(/[^a-zA-Z0-9]/g, "-"),
      `${id}.jsonl`,
    );
    const since = new Date(2026, 11, 12, 13, 5).getTime();
    writeFileSync(
      stateFile(fresh),
      JSON.stringify({
        agent: "assistant",
        after: { sessionId: id, name: "Runs Assistant", since, transcript, stopped: true },
      }),
    );
    const prompt = () => {
      const out = queue(dir, ["prompt"], Date.now(), {
        INPUT: JSON.stringify({
          session_id: fresh,
          agent_type: "workflow:assistant",
          prompt: "Daily: .claude/workflow.md.",
          hook_event_name: "UserPromptSubmit",
        }),
      });
      return out ? JSON.parse(out).hookSpecificOutput?.additionalContext || "" : "";
    };
    try {
      expect(prompt()).toBe(
        [
          `This chat was opened in place of Runs Assistant [${id.slice(0, 8)}], quiet since 13:05 on 12 December, its cache gone cold. That chat was stopped. Read "In place of a quiet chat" in ${join(here, "..", "docs", "handing-on.md")} and do as it says. Its transcript is ${transcript}. The end of what was said there:`,
          "Javi: Write the brief on the daily cost.",
          "Runs Assistant: I will write it once the run is in.",
        ].join("\n"),
      );
      expect(prompt()).not.toContain("This chat was opened in place of");
    } finally {
      rmSync(stateFile(fresh), { force: true });
    }
  });
});
