import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { REUSE_DEFAULT } from "../../plugins/workflow/scripts/project.mjs";
import { inputsOf, measureFile } from "../../plugins/workflow/scripts/cost.mjs";
import {
  addressOf,
  transcriptsDir,
  marksReady,
  canStart,
  decidePlannerStop,
  plannerPrompt,
  assistantPrompt,
  copiedPrompt,
  assistantCeiling,
  windowFor,
  compactWords,
  compactedWords,
  startPrompt,
  githubPrompt,
  PLANNER_PROMPT,
  versionLine,
  pathsIn,
  plannerMayEdit,
  planTaken,
  noteWritten,
  plannerContext,
  ANSWER_WINDOW,
  describeSession,
  stopPlannersOn,
  stopRetiredPlanners,
  stopTakenPlanners,
  whoTook,
  stateOf,
  startedConfirmed,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import { briefPaths } from "../../plugins/workflow/scripts/seen.mjs";
import {
  here,
  repo,
  temp,
  stateFile,
  fixture,
  fakeClaude,
  withOrigin,
  run,
  listWith,
} from "./helpers";

/**
 * **Briefs reach a fresh planner the way plans reach the executor**.
 */
describe("the planner queue", () => {
  const brief = (day: string, extra = "") =>
    `# A topic\n\nBrief for the planner, ${day}, by the assistant with Javi. The planner's plan replaces this file.\n${extra}\n## What was asked\n\nSomething.\n`;
  const ids = {
    p2: "22222222-aaaa-0000-0000-000000000000",
    gone: "99999999-aaaa-0000-0000-000000000000",
    javi: "33333333-aaaa-0000-0000-000000000000",
  };
  const plansDir = () => join(repo, "plans");
  const written: string[] = [];
  const put = (name: string, text: string) => {
    mkdirSync(plansDir(), { recursive: true });
    writeFileSync(join(plansDir(), name), text);
    written.push(join(plansDir(), name));
  };
  afterAll(() => {
    for (const file of written) rmSync(file, { force: true });
  });
  // An executor holds the lock, alive as this process, so a planner's or an
  // assistant's stop in this checkout of ready plans starts none; the release
  // puts it back.
  const executorHeld = () => {
    const lock = join(repo, ".claude", "executor.1.lock");
    const before = existsSync(lock) ? readFileSync(lock, "utf8") : null;
    writeFileSync(lock, JSON.stringify({ sessionId: "held", pid: process.pid, released: false }));
    return () => (before === null ? rmSync(lock, { force: true }) : writeFileSync(lock, before));
  };

  it(
    "opens the one assistant chat on a built plan or on nothing, sends it the message when open, and lists it",
    { timeout: 60_000 },
    () => {
      const live = (rows: object[]) => JSON.stringify(rows);
      const env = (rows: object[] = []) => ({
        ...process.env,
        CLAUDE_PROJECT_DIR: repo,
        CLAUDE_CODE_SESSION_ID: "",
        WORKFLOW_STARTS_LOG: join(repo, ".claude", "starts-assistant.log"),
        WORKFLOW_USAGE_FILE: join(repo, ".claude", "usage-assistant.json"),
        WORKFLOW_LIVE: live(rows),
      });
      const start = (path: string, rows: object[] = []) =>
        execFileSync(
          "node",
          [
            join(here, "plan-queue.mjs"),
            "start",
            "--agent",
            "assistant",
            "--dry",
            ...(path ? [path] : []),
          ],
          { encoding: "utf8", env: env(rows) },
        ).trim();
      put(
        "q-built.md",
        "# Built\n\nPlan only, 31 October 2026, for Javi.\n\n## Built, 31 October 2026\n\nPushed to test as commit 0123abcd.\n",
      );
      put("q-ready-a.md", "# Ready\n\nPlan only, 31 October 2026, for Javi.\n");
      put("q-brief-a.md", brief("31 October 2026"));
      // When none is listed: a chat named Test Assistant, with no number, on Built:.
      const out = start("plans/q-built.md");
      expect(out).toContain(
        'Would run: claude "--bg" "--remote-control" "Test Assistant" "--name" "Test Assistant" "--agent" "workflow:assistant" "--effort" "medium" "--autocompact" "180000" "Built: plans/q-built.md."',
      );
      expect(out).toContain(JSON.stringify(assistantPrompt("plans/q-built.md")));
      // With no path: the opened prompt.
      expect(start("")).toContain(
        `"--name" "Test Assistant" "--agent" "workflow:assistant" "--effort" "medium" "--autocompact" "180000" "Opened for Javi by a terminal: nothing is handed over. Say in a line that you are open, and wait for him."`,
      );
      for (const path of ["plans/q-ready-a.md", "plans/q-brief-a.md"])
        expect(start(path)).toBe(`${path} is not a built plan; plans shows the built plans.`);
      // With one listed, idle or busy: the line naming it and the message to send.
      const open = {
        sessionId: "44444444-bbbb-0000-0000-000000000000",
        name: "Test Assistant",
        status: "busy",
        kind: "interactive",
        cwd: repo,
      };
      expect(start("plans/q-built.md", [open])).toBe(
        "Test Assistant [44444444] is open: send it the message. Built: plans/q-built.md.",
      );
      expect(start("", [open])).toBe("Test Assistant [44444444] is open: send it the message.");
      // Not beside another project's, a numbered one, nor another machine's chat.
      for (const row of [
        {
          sessionId: "a2",
          name: "Other Assistant",
          status: "idle",
          kind: "interactive",
          cwd: repo,
        },
        {
          sessionId: "a4",
          name: "Test Assistant 2 (lab)",
          status: "idle",
          kind: "background",
          cwd: repo,
        },
        {
          sessionId: "a3",
          name: "Test Assistant",
          status: "idle",
          kind: "remote-control",
          cwd: repo,
        },
      ])
        expect(start("plans/q-built.md", [row])).toContain("Would run: claude");
      // The line, while the one chat is open.
      const chat = {
        sessionId: "44444444-aaaa-0000-0000-000000000000",
        name: "Test Assistant",
        status: "idle",
        kind: "background",
        cwd: repo,
      };
      expect(listWith([chat])).toMatch(/\nThe assistant: Test Assistant \[44444444\], idle\.\n/);
      expect(listWith([])).not.toContain("The assistant:");
      // A row of the name with no process is no open chat.
      expect(listWith([{ ...chat, status: undefined }])).not.toContain("The assistant:");
      // A quiet stop arms no end timer.
      const log = process.env.WORKFLOW_STOP_LOG!;
      rmSync(log, { force: true });
      const releaseHeld = executorHeld();
      const transcript = join(repo, ".claude", "assistant-transcript.jsonl");
      writeFileSync(
        transcript,
        `${JSON.stringify({ type: "assistant", timestamp: new Date().toISOString(), message: { model: "claude-opus-5-5", usage: { input_tokens: 40_000 } } })}\n`,
      );
      try {
        expect(
          execFileSync("node", [join(here, "plan-queue.mjs"), "stop"], {
            input: JSON.stringify({
              session_id: chat.sessionId,
              agent_type: "workflow:assistant",
              transcript_path: transcript,
            }),
            encoding: "utf8",
            env: env([chat]),
          }),
        ).toBe("");
        expect(existsSync(log) ? readFileSync(log, "utf8") : "").not.toContain(chat.sessionId);
        // A hand-over file a project still holds is no plan of the queue's.
        put("assistant-handover.md", "# Handing the assistant chat on\n\nOpen: nothing.\n");
        expect(listWith([])).not.toContain("assistant-handover");
        expect(start("plans/assistant-handover.md")).toBe(
          "plans/assistant-handover.md is not a built plan; plans shows the built plans.",
        );
      } finally {
        releaseHeld();
        rmSync(join(plansDir(), "assistant-handover.md"), { force: true });
        rmSync(transcript, { force: true });
        rmSync(stateFile(chat.sessionId), { force: true });
      }
      for (const name of ["q-built.md", "q-ready-a.md", "q-brief-a.md"])
        rmSync(join(plansDir(), name), { force: true });
    },
  );

  // Two rows named Test Assistant, the older handed on, the newer the one the
  // queue addresses.
  const oneChat = () => {
    const log = process.env.WORKFLOW_STOP_LOG!;
    const starts = join(repo, ".claude", "starts-one-chat.log");
    const env = (rows: object[]) => ({
      ...process.env,
      CLAUDE_PROJECT_DIR: repo,
      CLAUDE_CODE_SESSION_ID: "",
      WORKFLOW_STARTS_LOG: starts,
      WORKFLOW_USAGE_FILE: join(repo, ".claude", "usage-one-chat.json"),
      WORKFLOW_LIVE: JSON.stringify(rows),
    });
    // An executor holds the lock, so the sweep after an end starts none.
    const queue = (rows: object[], args: string[], extra: object = {}) => {
      const release = executorHeld();
      try {
        return execFileSync("node", [join(here, "plan-queue.mjs"), ...args], {
          encoding: "utf8",
          env: { ...env(rows), ...extra },
        });
      } finally {
        release();
      }
    };
    const row = (id: string, startedAt: number, status = "idle") => ({
      sessionId: id,
      name: "Test Assistant",
      kind: "background",
      status,
      pid: startedAt,
      startedAt,
      cwd: repo,
    });
    const old = row("81000000-aaaa-0000-0000-000000000000", 1000);
    const fresh = row("82000000-aaaa-0000-0000-000000000000", 2000);
    const lines = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n") : []);
    const startLines = () => (existsSync(starts) ? readFileSync(starts, "utf8").trim() : "");
    const clean = () => {
      for (const one of [old, fresh]) rmSync(stateFile(one.sessionId), { force: true });
      rmSync(log, { force: true });
      rmSync(starts, { force: true });
      rmSync(join(repo, ".claude", "assistant.json"), { force: true });
      rmSync(join(repo, ".claude", "assistant.copy.json"), { force: true });
    };
    // The chat to be copied, as armCopy marks it; the mark, or null.
    const copyFile = join(repo, ".claude", "assistant.copy.json");
    const markCopy = (sessionId: string) =>
      writeFileSync(copyFile, JSON.stringify({ sessionId, at: Date.now(), pid: null }));
    const mark = () => (existsSync(copyFile) ? JSON.parse(readFileSync(copyFile, "utf8")) : null);
    return { log, env, queue, row, old, fresh, lines, startLines, markCopy, mark, clean };
  };

  it("a chat to be copied is ended, with no copy started, once another is open", () => {
    const { queue, old, fresh, lines, startLines, markCopy, mark, clean } = oneChat();
    clean();
    try {
      writeFileSync(stateFile(old.sessionId), JSON.stringify({ agent: "assistant" }));
      markCopy(old.sessionId);
      queue([old, fresh], ["end", "--timer", String(Date.now()), old.sessionId]);
      expect(lines()).toContain(old.sessionId);
      expect(lines()).not.toContain(fresh.sessionId);
      expect(lines().some((line) => line.startsWith(`end ${old.sessionId} at `))).toBe(false);
      expect(startLines()).toBe("");
      const state = JSON.parse(readFileSync(stateFile(old.sessionId), "utf8"));
      expect(mark()).toBeNull();
      expect(state.end).toBeUndefined();
      expect(state.agent).toBe("assistant");
      // Its process gone, it is as quiet: ended the same way, not tried again (Codex C4).
      clean();
      writeFileSync(stateFile(old.sessionId), JSON.stringify({ agent: "assistant" }));
      markCopy(old.sessionId);
      const gone = { ...old, pid: undefined, status: undefined };
      queue([gone, fresh], ["end", "--timer", String(Date.now()), old.sessionId]);
      // Nothing to stop, its state cleared.
      expect(lines()).not.toContain(old.sessionId);
      expect(lines().some((line) => line.startsWith(`end ${old.sessionId} at `))).toBe(false);
      const cleared = JSON.parse(readFileSync(stateFile(old.sessionId), "utf8"));
      expect(mark()).toBeNull();
      expect(cleared.end).toBeUndefined();
    } finally {
      clean();
    }
  });

  it("the copy's timer tries again until the old chat is ended", () => {
    const { queue, row, old, fresh, lines, markCopy, mark, clean } = oneChat();
    // Busy or asking, a minute on; with the chats unread, ten minutes on.
    const cases: [string, object[], object, number][] = [
      ["busy", [row(old.sessionId, 1000, "busy"), fresh], {}, 1],
      [
        "a question open",
        [{ ...row(old.sessionId, 1000, "waiting"), waitingFor: "input needed" }, fresh],
        {},
        1,
      ],
      // claude agents cannot be read: a claude whose every call fails.
      ["unread", [], { WORKFLOW_LIVE: "", WORKFLOW_CLAUDE: "/bin/false" }, 10],
    ];
    for (const [what, rows, extra, minutes] of cases) {
      clean();
      try {
        writeFileSync(stateFile(old.sessionId), JSON.stringify({ agent: "assistant" }));
        markCopy(old.sessionId);
        queue(rows, ["end", "--timer", String(Date.now()), old.sessionId], extra);
        expect(lines(), what).not.toContain(old.sessionId);
        const at = Number(
          lines()
            .map((line) => new RegExp(`^end ${old.sessionId} at (\\d+)$`).exec(line)?.[1])
            .find(Boolean),
        );
        expect(at, what).toBeGreaterThan(Date.now() + (minutes - 0.5) * 60_000);
        expect(at, what).toBeLessThan(Date.now() + (minutes + 0.5) * 60_000);
        // In the mark's file, not the chat's state, which older hooks re-arm.
        expect(mark().at, what).toBe(at);
        expect(
          JSON.parse(readFileSync(stateFile(old.sessionId), "utf8")).end,
          what,
        ).toBeUndefined();
      } finally {
        clean();
      }
    }
  });

  it("no assistant chat is opened when claude agents cannot be read", () => {
    const { queue, startLines, clean } = oneChat();
    const bin = mkdtempSync(join(tmpdir(), "unread-claude-"));
    const script = join(bin, "claude");
    writeFileSync(script, '#!/bin/sh\n[ "$1" = agents ] && exit 1\necho "Started $*"\n');
    chmodSync(script, 0o755);
    clean();
    try {
      expect(
        queue([], ["start", "--agent", "assistant"], {
          WORKFLOW_LIVE: "",
          WORKFLOW_CLAUDE: script,
        })
          .trim()
          .split("\n")
          .at(-1),
      ).toBe(
        "claude agents could not be read, so no assistant chat is opened: start again once plans lists the chats.",
      );
      expect(startLines()).toBe("");
    } finally {
      clean();
      rmSync(bin, { recursive: true, force: true });
    }
  });

  it("plans end --now ends an assistant chat named", () => {
    const { queue, old, fresh, lines, clean } = oneChat();
    clean();
    try {
      // Named without --now: refused, pointing to it.
      expect(queue([old, fresh], ["end", "81000000"])).toBe(
        "Not ended: Test Assistant [81000000], it is Javi's one chat: plans end 81000000 --now ends it.\n",
      );
      // Not named: left.
      queue([old, fresh], ["end"]);
      expect(lines()).not.toContain(old.sessionId);
      // Named with --now: stopped, another open.
      expect(queue([old, fresh], ["end", "81000000", "--now"])).toBe(
        "Ended Test Assistant [81000000]: idle.\n",
      );
      expect(lines()).toContain(old.sessionId);
      // The last one: stopped, and the line says none is open.
      expect(queue([fresh], ["end", "82000000", "--now"])).toBe(
        "Ended Test Assistant [82000000]: idle. No assistant chat is open: plans start --agent assistant opens one.\n",
      );
      expect(lines()).toContain(fresh.sessionId);
    } finally {
      clean();
    }
  });

  // A project of its own with a fake claude, no WORKFLOW_LIVE, the old chat to
  // be copied since twenty minutes ago; `calls` records each call to claude
  // whole.
  const takeover = (first: string, front = "") => {
    const dir = fixture("Test", front);
    withOrigin(dir);
    const calls = join(dir, "calls.log");
    const script = fakeClaude(dir, { status: "idle", calls, whole: true });
    const rows = join(dir, "rows.json");
    const log = join(dir, "stops.log");
    const starts = join(dir, ".claude", "starts.log");
    const old = {
      sessionId: `${first}-aaaa-0000-0000-000000000000`,
      name: "Test Assistant",
      kind: "background",
      status: "idle",
      pid: 1000,
      startedAt: 1000,
      cwd: dir,
    };
    const state = stateFile(old.sessionId);
    // The chat to be copied, as armCopy marks it; the mark, or null.
    const copyFile = join(dir, ".claude", "assistant.copy.json");
    const handOn = () => {
      writeFileSync(state, JSON.stringify({ agent: "assistant" }));
      writeFileSync(
        copyFile,
        JSON.stringify({ sessionId: old.sessionId, at: Date.now(), pid: null }),
      );
    };
    const mark = () => (existsSync(copyFile) ? JSON.parse(readFileSync(copyFile, "utf8")) : null);
    const env = (): Record<string, string | undefined> => {
      const { WORKFLOW_LIVE: _, ...rest } = process.env;
      return {
        ...rest,
        CLAUDE_PROJECT_DIR: dir,
        CLAUDE_CODE_SESSION_ID: "",
        WORKFLOW_CLAUDE: script,
        WORKFLOW_STARTS_LOG: starts,
        WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
        WORKFLOW_STOP_LOG: log,
      };
    };
    const queue = (args: string[], extra: Record<string, string> = {}) =>
      execFileSync("node", [join(here, "plan-queue.mjs"), ...args], {
        encoding: "utf8",
        env: { ...env(), ...extra },
      });
    const timer = (extra: Record<string, string> = {}) =>
      queue(["end", "--timer", String(Date.now()), old.sessionId], extra);
    const lines = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n") : []);
    const ends = () =>
      lines()
        .map((line) => Number(new RegExp(`^end ${old.sessionId} at (\\d+)$`).exec(line)?.[1]))
        .filter(Boolean);
    const startLines = () =>
      existsSync(starts) ? readFileSync(starts, "utf8").trim().split("\n").filter(Boolean) : [];
    const stateNow = () => JSON.parse(readFileSync(state, "utf8"));
    const record = () => {
      const file = join(dir, ".claude", "assistant.json");
      return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    };
    const called = () => (existsSync(calls) ? readFileSync(calls, "utf8") : "");
    const clean = () => {
      rmSync(state, { force: true });
      // The copy's state, by the id claude --bg's line printed or the row it added.
      const copy = record()?.sessionId;
      if (copy) rmSync(stateFile(copy), { force: true });
      rmSync(stateFile("1234abcd"), { force: true });
      rmSync(dir, { recursive: true, force: true });
    };
    return {
      dir,
      record,
      called,
      rows,
      old,
      state,
      handOn,
      mark,
      env,
      queue,
      timer,
      lines,
      ends,
      startLines,
      stateNow,
      clean,
    };
  };

  it(
    "a copy whose launch fails keeps the old chat, and the next timer opens the copy",
    { timeout: 60_000 },
    () => {
      const {
        rows,
        old,
        handOn,
        mark,
        timer,
        lines,
        ends,
        startLines,
        stateNow,
        record,
        called,
        clean,
      } = takeover("83000000");
      try {
        writeFileSync(rows, JSON.stringify([old]));
        handOn();
        timer({ STUB: "untrusted" });
        expect(lines()).not.toContain(old.sessionId);
        expect(ends()).toHaveLength(1);
        expect(ends()[0]).toBeGreaterThan(Date.now() + 9 * 60_000);
        expect(ends()[0]).toBeLessThan(Date.now() + 11 * 60_000);
        expect(startLines()).toEqual([]);
        expect(mark().sessionId).toBe(old.sessionId);
        // The next firing, the launch working: the copy open, the old one stopped.
        timer();
        expect(startLines()).toHaveLength(1);
        expect(JSON.parse(startLines()[0]).paths).toEqual([]);
        expect(called()).toContain(`--bg --resume ${old.sessionId} `);
        expect(record().sessionId).toMatch(/^stub-/);
        expect(lines().filter((line) => line === old.sessionId)).toHaveLength(1);
        expect(mark()).toBeNull();
        expect(stateNow().end).toBeUndefined();
      } finally {
        clean();
      }
    },
  );

  it("a copy confirmed but not listed leaves the old one running", { timeout: 60_000 }, () => {
    // claude --bg's backgrounded line with no row: confirmed, but no other chat is open
    // (Codex C1).
    const { rows, old, handOn, mark, timer, lines, ends, startLines, clean } = takeover("89000000");
    try {
      writeFileSync(rows, JSON.stringify([old]));
      handOn();
      timer({ STUB: "backgrounded" });
      expect(startLines()).toHaveLength(1);
      expect(lines()).not.toContain(old.sessionId);
      expect(ends()).toHaveLength(1);
      expect(mark().sessionId).toBe(old.sessionId);
    } finally {
      clean();
    }
  });

  it(
    "a chat to be copied with no process is replaced, with nothing stopped",
    { timeout: 60_000 },
    () => {
      for (const [what, first, listed] of [
        ["its row with no process", "84000000", true],
        ["no row", "85000000", false],
      ] as const) {
        const { rows, old, handOn, timer, lines, startLines, clean } = takeover(first);
        try {
          const { pid: _pid, status: _status, ...gone } = old;
          writeFileSync(rows, JSON.stringify(listed ? [gone] : []));
          handOn();
          timer();
          expect(startLines(), what).toHaveLength(1);
          expect(lines(), what).not.toContain(old.sessionId);
        } finally {
          clean();
        }
      }
    },
  );

  it("an assistant chat is opened beside a row with no process", { timeout: 60_000 }, () => {
    const { rows, old, queue, startLines, clean } = takeover("88000000");
    try {
      const { pid: _pid, status: _status, ...gone } = old;
      writeFileSync(rows, JSON.stringify([gone]));
      const refused = queue(["start", "--agent", "assistant"], { STUB: "untrusted" });
      expect(refused).toContain("Test Assistant was not started: Workspace not trusted.");
      expect(startLines()).toEqual([]);
      expect(queue(["start", "--agent", "assistant"])).toContain(
        "Test Assistant was opened for Javi.",
      );
      expect(startLines()).toHaveLength(1);
    } finally {
      clean();
    }
  });

  it("startedConfirmed reads a start's line", () => {
    const started = "Test Assistant was started on: plans/github/1.md.";
    expect(startedConfirmed(started)).toBe(true);
    expect(startedConfirmed("Test Assistant was opened for Javi.")).toBe(true);
    expect(
      startedConfirmed(
        `${started} claude agents could not be read, so it is not confirmed; its output is in .claude/assistant.1.started.`,
      ),
    ).toBe(false);
    expect(startedConfirmed("Test Assistant [44444444] is open: send it the message.")).toBe(false);
    // A launcher's line quoted in a failed start says nothing of a start (Codex C5).
    expect(
      startedConfirmed(
        "Test Assistant was not started: Workspace not trusted. Run claude in /w/x was opened for y once; its output is in .claude/assistant.1.started.",
      ),
    ).toBe(false);
  });

  // The hooks an assistant chat runs, in a takeover project, with its input on
  // stdin.
  const hookOf =
    (dir: string, script: string) =>
    (mode: string, sessionId: string, input: object = {}, extra: Record<string, string> = {}) => {
      const { WORKFLOW_LIVE: _, ...rest } = process.env;
      return execFileSync("node", [join(here, "plan-queue.mjs"), mode], {
        input: JSON.stringify({
          session_id: sessionId,
          agent_type: "workflow:assistant",
          ...input,
        }),
        encoding: "utf8",
        env: {
          ...rest,
          CLAUDE_PROJECT_DIR: dir,
          CLAUDE_CODE_SESSION_ID: "",
          WORKFLOW_CLAUDE: script,
          WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
          WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
          WORKFLOW_STOP_LOG: join(dir, "stops.log"),
          ...extra,
        },
      });
    };
  /** A transcript whose last turn read `tokens` of context. */
  const transcriptAt = (path: string, tokens: number) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(
      path,
      `${JSON.stringify({ type: "assistant", timestamp: new Date().toISOString(), message: { model: "claude-opus-5-5", usage: { input_tokens: tokens } } })}\n`,
    );
  };
  /** The context a prompt hook gave, or "". */
  const contextOf = (out: string) =>
    out ? JSON.parse(out).hookSpecificOutput.additionalContext : "";

  it("an assistant chat is started with its auto-compact window", { timeout: 60_000 }, () => {
    // An installed Claude Code that reads as 2.1.200, older than the flag.
    const home = temp("queue-home-");
    mkdirSync(join(home, ".local", "bin"), { recursive: true });
    mkdirSync(join(home, "versions"), { recursive: true });
    writeFileSync(join(home, "versions", "2.1.200"), "");
    symlinkSync(join(home, "versions", "2.1.200"), join(home, ".local", "bin", "claude"));
    const dry = (front: string, args: string[], extra: Record<string, string> = {}) => {
      const dir = fixture("Window", front);
      try {
        writeFileSync(
          join(dir, "plans", "brief.md"),
          "# B\n\nBrief for the planner, 28 November 2026, by the assistant with Javi.\n",
        );
        writeFileSync(
          join(dir, "plans", "ready.md"),
          "# Ready\n\nPlan only, 28 November 2026, for Javi; the executor builds it.\n",
        );
        return execFileSync("node", [join(here, "plan-queue.mjs"), "start", "--dry", ...args], {
          encoding: "utf8",
          env: {
            ...process.env,
            CLAUDE_PROJECT_DIR: dir,
            CLAUDE_CODE_SESSION_ID: "",
            WORKFLOW_LIVE: "[]",
            WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
            WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
            ...extra,
          },
        });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    const assistant = ["--agent", "assistant"];
    try {
      expect(dry("", assistant)).toContain('"--effort" "medium" "--autocompact" "180000" "Opened');
      expect(dry("reuse:\n  assistant: 120000\n", assistant)).toContain('"--autocompact" "120000"');
      // Never under Claude Code's least, 100k.
      expect(dry("reuse:\n  assistant: 90000\n", assistant)).toContain('"--autocompact" "100000"');
      // The launch runs the installed binary, so its link's version is read.
      const old = dry("", assistant, {
        HOME: home,
        WORKFLOW_CLAUDE: join(home, ".local", "bin", "claude"),
      });
      expect(old).toContain("Would run: claude");
      expect(old).not.toContain("--autocompact");
      for (const args of [["--agent", "planner", "plans/brief.md"], ["plans/ready.md"]]) {
        const out = dry("", args);
        expect(out, args.join(" ")).toContain("Would run: claude");
        expect(out, args.join(" ")).not.toContain("--autocompact");
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
    // A confirmed start records the chat as the open one, its window in its state.
    const { queue, record, called, clean } = takeover("91000000");
    try {
      expect(queue(["start", "--agent", "assistant"])).toContain(
        "Test Assistant was opened for Javi.",
      );
      expect(called()).toContain(" --autocompact 180000 Opened for Javi");
      expect(record().sessionId).toMatch(/^stub-/);
      expect(JSON.parse(readFileSync(stateFile(record().sessionId), "utf8")).window).toBe(180_000);
    } finally {
      clean();
    }
  });

  it("a compaction of the assistant chat is told what to keep", () => {
    const { dir, old, clean } = takeover("92000000");
    const hook = hookOf(dir, join(dir, "claude"));
    try {
      const line =
        'Keep in the summary: every question asked of Javi and not answered, in its words; what Javi said that no plan, brief or memory note records; what he is waiting to hear; each thing still to do that waits on something, as "When <what happens>, then <what to do>"; each message from another chat not acted on yet, by its first line and its sender; and the paths of the plans and briefs written or handed on in this chat. Leave out what plans/, plans/decisions-taken.md and the git log already record.';
      expect(compactWords()).toBe(line);
      expect(hook("compact", old.sessionId, { trigger: "auto" })).toBe(`${line}\n`);
      // A chat with no agent whose state says it ran the assistant's.
      writeFileSync(stateFile(old.sessionId), JSON.stringify({ agent: "assistant" }));
      expect(hook("compact", old.sessionId, { agent_type: "" })).toBe(`${line}\n`);
      expect(hook("compact", "92100000-aaaa", { agent_type: "workflow:planner" })).toBe("");
    } finally {
      clean();
    }
  });

  it("the assistant chat is told it was compacted", () => {
    const { dir, old, clean } = takeover("93000000");
    const hook = hookOf(dir, join(dir, "claude"));
    try {
      const line =
        'This chat was compacted where it is: go on from the summary. First write and hand on any brief or short plan it says is still to write ("Where each topic ends"), and say nothing of the compaction to Javi.';
      expect(compactedWords()).toBe(line);
      expect(JSON.parse(hook("compacted", old.sessionId, { source: "compact" }))).toEqual({
        hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: line },
      });
      expect(hook("compacted", "93100000-aaaa", { agent_type: "workflow:executor" })).toBe("");
    } finally {
      clean();
    }
  });

  it(
    "an assistant chat over its ceiling with no window is replaced by a copy of itself, with messages arriving",
    { timeout: 60_000 },
    () => {
      const {
        dir,
        rows,
        old,
        state,
        queue,
        timer,
        lines,
        ends,
        startLines,
        stateNow,
        mark,
        record,
        called,
        clean,
      } = takeover("94000000");
      const hook = hookOf(dir, join(dir, "claude"));
      const transcript = join(dir, "transcript.jsonl");
      try {
        writeFileSync(rows, JSON.stringify([old]));
        writeFileSync(state, JSON.stringify({ agent: "assistant" }));
        transcriptAt(transcript, 190_000);
        // Its stop is not held and asks for no file; the timer is armed twenty seconds on.
        expect(hook("stop", old.sessionId, { transcript_path: transcript })).toBe("");
        expect(ends()).toHaveLength(1);
        expect(ends()[0]).toBeGreaterThan(Date.now() + 10_000);
        expect(ends()[0]).toBeLessThan(Date.now() + 30_000);
        expect(mark().sessionId).toBe(old.sessionId);
        expect(mark().at).toBe(ends()[0]);
        expect(stateNow().end).toBeUndefined();
        // A firing that finds it busy comes back a minute on, nothing started.
        writeFileSync(rows, JSON.stringify([{ ...old, status: "busy" }]));
        timer();
        expect(ends()).toHaveLength(2);
        expect(ends()[1]).toBeGreaterThan(Date.now() + 50_000);
        expect(ends()[1]).toBeLessThan(Date.now() + 70_000);
        expect(startLines()).toEqual([]);
        // His prompt meanwhile, and another chat's message, cancel nothing.
        for (const prompt of [
          "Anything new?",
          '<cross-session-message from="uds:/tmp/x.sock" from-name="Executor">\nBuilt: plans/q.md.\n</cross-session-message>',
        ]) {
          hook("prompt", old.sessionId, { prompt, transcript_path: transcript });
          expect(mark().sessionId, prompt).toBe(old.sessionId);
          expect(ends(), prompt).toHaveLength(2);
        }
        // The next firing, idle: the copy resumes it with the window, and the old one is stopped.
        writeFileSync(rows, JSON.stringify([old]));
        timer();
        expect(called()).toContain(
          `--bg --resume ${old.sessionId} --remote-control Test Assistant --name Test Assistant --agent workflow:assistant --effort medium --autocompact 180000 Copied from Test Assistant [94000000], which was over its ceiling: this is the assistant chat from now on.`,
        );
        expect(copiedPrompt("Test Assistant", old.sessionId)).toBe(
          "Copied from Test Assistant [94000000], which was over its ceiling: this is the assistant chat from now on.",
        );
        expect(startLines()).toHaveLength(1);
        const copy = record().sessionId;
        expect(copy).toMatch(/^stub-/);
        expect(JSON.parse(readFileSync(stateFile(copy), "utf8")).window).toBe(180_000);
        expect(lines().filter((line) => line === old.sessionId)).toHaveLength(1);
        expect(mark()).toBeNull();
        // When plans runs a minute on, its assistant line names one chat: the copy.
        const after = JSON.parse(readFileSync(rows, "utf8")).map((row: { sessionId: string }) =>
          row.sessionId === old.sessionId ? { ...row, pid: undefined, status: undefined } : row,
        );
        writeFileSync(rows, JSON.stringify(after));
        const listed = queue([]);
        expect(listed).toMatch(
          new RegExp(`\\nThe assistant: Test Assistant \\[${copy.slice(0, 8)}\\], idle\\.\\n`),
        );
      } finally {
        clean();
      }
    },
  );

  it("the assistant's window is worked out from what its compactions left, wrote and how fast the chat grows", () => {
    // the first project's medians: a compaction at 140k, the window 52k over it.
    const measured = { left: 72_000, written: 50_000, growth: 1170, model: "claude-opus-5-5" };
    expect(windowFor(measured)).toBe(192_000);
    expect(windowFor({ ...measured, model: "claude-fable-5-2" })).toBe(221_000);
    expect(windowFor({ left: 0, written: 0, growth: 0 })).toBe(100_000);
    expect(windowFor({ ...measured, left: 500_000 })).toBe(480_000);
    // With fewer than five compactions measured and no number in the project file, 180,000.
    expect(REUSE_DEFAULT.assistant).toBe(180_000);
    const four = {
      assistant: { sessions: 1, start: 40_000, turns: 9, compactions: 4, ...measured },
    };
    expect(assistantCeiling(four, REUSE_DEFAULT.assistant)).toBe(180_000);
    const five = { assistant: { ...four.assistant, compactions: 5 } };
    expect(assistantCeiling(five, REUSE_DEFAULT.assistant)).toBe(192_000);
    // What a transcript's compactions left and wrote, and what a turn added between two.
    const dir = temp("window-");
    const at = (n: number) => new Date(Date.UTC(2026, 10, 28, 9, n)).toISOString();
    const turn = (n: number, read: number, write: number) => ({
      type: "assistant",
      timestamp: at(n),
      message: {
        id: `a${n}`,
        model: "claude-opus-5-5",
        usage: { cache_read_input_tokens: read, cache_creation_input_tokens: write },
      },
    });
    const compacted = { type: "system", subtype: "compact_boundary", timestamp: at(0) };
    const entries = [
      { type: "agent-setting", agentSetting: "workflow:assistant" },
      turn(1, 0, 40_000),
      turn(2, 40_000, 8_000),
      compacted,
      // Left 20k, wrote 20k; four turns of 2k each to the next compaction.
      turn(3, 0, 20_000),
      turn(4, 20_000, 2000),
      turn(5, 22_000, 2000),
      turn(6, 24_000, 2000),
      turn(7, 26_000, 2000),
      compacted,
      // Left 20k, wrote 15k; two turns to the next, too few to measure growth by.
      turn(8, 5000, 15_000),
      turn(9, 20_000, 1000),
      compacted,
      turn(10, 0, 10_000),
    ];
    writeFileSync(join(dir, "as.jsonl"), entries.map((one) => JSON.stringify(one)).join("\n"));
    const row = measureFile(join(dir, "as.jsonl"));
    expect(row.compactions).toBe(3);
    expect(row.compacts).toEqual([
      [20_000, 20_000],
      [20_000, 15_000],
      [10_000, 10_000],
    ]);
    expect(row.growths).toEqual([2000]);
    expect(inputsOf([row]).assistant).toMatchObject({
      compactions: 3,
      left: 20_000,
      written: 15_000,
      growth: 2000,
    });
  });

  it(
    "an assistant chat whose window is under four fifths of the one worked out is replaced by a copy with it",
    { timeout: 60_000 },
    () => {
      const { dir, rows, old, state, queue, ends, mark, called, timer, clean } =
        takeover("98500000");
      const projects = join(dir, "projects");
      const transcripts = transcriptsDir(dir, projects);
      // The project's summary: an earlier assistant chat's 81 compactions, the first project's
      // medians, a window of 192,000; its row kept by a refresh while its file is as measured.
      const summary = join(
        process.env.WORKFLOW_DATA as string,
        "reuse",
        `${basename(transcripts)}.json`,
      );
      mkdirSync(dirname(summary), { recursive: true });
      mkdirSync(transcripts, { recursive: true });
      const earlier = join(transcripts, "earlier.jsonl");
      writeFileSync(earlier, "{}\n");
      const { mtimeMs, size } = statSync(earlier);
      const row = {
        id: "earlier",
        agent: "workflow:assistant",
        model: "claude-opus-5-5",
        models: ["claude-opus-5-5"],
        turns: 1899,
        startContext: 40_000,
        endContext: 90_000,
        compactions: 81,
        compacts: Array.from({ length: 81 }, () => [72_000, 50_000]),
        growths: [1170],
        cost: { input: 0, write: 0, read: 0, output: 0 },
        mtime: mtimeMs,
        size,
      };
      writeFileSync(
        summary,
        JSON.stringify({
          measuredAt: Date.now(),
          rows: { earlier: row },
          inputs: inputsOf([row]),
        }),
      );
      try {
        writeFileSync(rows, JSON.stringify([old]));
        transcriptAt(join(transcripts, `${old.sessionId}.jsonl`), 60_000);
        // Four fifths of 192,000 is 153,600: a window of 160,000 is left.
        writeFileSync(state, JSON.stringify({ agent: "assistant", window: 160_000 }));
        expect(queue(["start", "--agent", "assistant"], { WORKFLOW_PROJECTS: projects })).toContain(
          "Test Assistant [98500000] is open",
        );
        expect(mark()).toBeNull();
        // Started at 150,000, compacting at 98k: the copy is armed, and said.
        writeFileSync(state, JSON.stringify({ agent: "assistant", window: 150_000 }));
        expect(queue(["start", "--agent", "assistant"], { WORKFLOW_PROJECTS: projects })).toContain(
          "Test Assistant [98500000] is set to be compacted (summarized and shortened) each time its context reaches 98k tokens. From how much each of that chat's earlier compactions kept and what each cost, the queue works out that compacting at 140k tokens would cost less over time. The queue makes the change itself: when that chat is between turns, the queue starts a copy of it and then the queue stops the chat it copied. The copy keeps the conversation as it stands, is compacted at 140k tokens from then on, and tells the owner in one line that it is the chat to write in.",
        );
        expect(mark().sessionId).toBe(old.sessionId);
        expect(ends()).toHaveLength(1);
        // A window as large as the one worked out by the time the copy's timer fires: no
        // copy lowers it, and the mark goes (Codex C2).
        writeFileSync(state, JSON.stringify({ agent: "assistant", window: 200_000 }));
        expect(timer({ WORKFLOW_PROJECTS: projects })).toBe("");
        expect(called()).not.toContain("--resume");
        expect(mark()).toBeNull();
        writeFileSync(state, JSON.stringify({ agent: "assistant", window: 150_000 }));
        queue(["start", "--agent", "assistant"], { WORKFLOW_PROJECTS: projects });
        expect(mark().sessionId).toBe(old.sessionId);
        // The copy starts with the window worked out.
        timer({ WORKFLOW_PROJECTS: projects });
        expect(called()).toContain(`--resume ${old.sessionId}`);
        expect(called()).toContain("--autocompact 192000");
      } finally {
        rmSync(summary, { force: true });
        clean();
      }
    },
  );

  it("a chat started with its window is never replaced", { timeout: 60_000 }, () => {
    const { dir, rows, old, state, queue, ends, startLines, mark, clean } = takeover("95000000");
    const hook = hookOf(dir, join(dir, "claude"));
    const projects = join(dir, "projects");
    const transcript = join(transcriptsDir(dir, projects), `${old.sessionId}.jsonl`);
    try {
      writeFileSync(rows, JSON.stringify([old]));
      writeFileSync(state, JSON.stringify({ agent: "assistant", window: 180_000 }));
      transcriptAt(transcript, 190_000);
      expect(hook("stop", old.sessionId, { transcript_path: transcript })).toBe("");
      expect(queue(["start", "--agent", "assistant"], { WORKFLOW_PROJECTS: projects })).toContain(
        "Test Assistant [95000000] is open: send it the message.",
      );
      // Under four fifths of the project file's window, with no compactions measured: kept,
      // since only a window worked out from compactions replaces one (Codex C6).
      writeFileSync(state, JSON.stringify({ agent: "assistant", window: 100_000 }));
      expect(queue(["start", "--agent", "assistant"], { WORKFLOW_PROJECTS: projects })).toContain(
        "Test Assistant [95000000] is open: send it the message.",
      );
      expect(mark()).toBeNull();
      writeFileSync(state, JSON.stringify({ agent: "assistant", window: 180_000 }));
      // Another session's timer leaves it too.
      queue(["end", "--timer", String(Date.now()), "95100000-aaaa-0000-0000-000000000000"], {
        WORKFLOW_PROJECTS: projects,
      });
      expect(ends()).toEqual([]);
      expect(mark()).toBeNull();
      expect(startLines()).toEqual([]);
      // A Claude Code with no --autocompact: no copy is armed for a chat with no window (Codex C2).
      const home = temp("queue-home-");
      mkdirSync(join(home, ".local", "bin"), { recursive: true });
      writeFileSync(join(home, "2.1.200"), "");
      symlinkSync(join(home, "2.1.200"), join(home, ".local", "bin", "claude"));
      try {
        writeFileSync(state, JSON.stringify({ agent: "assistant" }));
        expect(
          hook(
            "stop",
            old.sessionId,
            { transcript_path: transcript },
            { HOME: home, STUB_VERSION: "2.1.200" },
          ),
        ).toBe("");
        expect(ends()).toEqual([]);
        expect(mark()).toBeNull();
      } finally {
        rmSync(home, { recursive: true, force: true });
      }
    } finally {
      clean();
    }
  });

  it(
    "an earlier assistant chat passes on what reaches it and is stopped",
    { timeout: 60_000 },
    () => {
      const { dir, rows, old, queue, timer, lines, ends, startLines, mark, clean } =
        takeover("96000000");
      const hook = hookOf(dir, join(dir, "claude"));
      // The record's chat started before the earlier one, so the record decides, not the order.
      const open = {
        ...old,
        sessionId: "96100000-aaaa-0000-0000-000000000000",
        pid: 2000,
        startedAt: 500,
      };
      const socks = join(dir, "socks");
      mkdirSync(socks);
      writeFileSync(join(socks, "2000.sock"), "");
      try {
        writeFileSync(rows, JSON.stringify([old, open]));
        writeFileSync(
          join(dir, ".claude", "assistant.json"),
          JSON.stringify({ sessionId: open.sessionId, at: Date.now() }),
        );
        const said = (prompt: string, extra: Record<string, string> = {}) =>
          contextOf(hook("prompt", old.sessionId, { prompt }, { WORKFLOW_SOCKS: socks, ...extra }));
        const closed = `Test Assistant [96100000] is the open assistant chat, and this one is not: send it what this prompt brought, as it came, in one SendMessage to \`uds:${join(socks, "2000.sock")}\`, and do nothing else.`;
        const built =
          '<cross-session-message from="uds:/tmp/x.sock" from-name="Executor">\nBuilt: plans/q.md.\n</cross-session-message>';
        expect(said(built)).toBe(closed);
        // The queue check's message is passed on too.
        expect(
          said(
            '<cross-session-message from="uds:/tmp/q.sock">\nQueue check, for the assistant: plans/a.md\'s executor is not running.\n</cross-session-message>',
          ),
        ).toBe(closed);
        // No address found: it does nothing with the message.
        expect(said(built, { WORKFLOW_SOCKS: join(dir, "none") })).toBe(
          "Test Assistant [96100000] is the open assistant chat, and this one is not: do nothing with what this prompt brought, and end the turn.",
        );
        // The open chat's own prompt is its own.
        expect(contextOf(hook("prompt", open.sessionId, { prompt: "Hi" }))).toBe("");
        // Its stop arms the timer, which stops it; the record's chat is untouched.
        expect(hook("stop", old.sessionId)).toBe("");
        expect(ends()).toHaveLength(1);
        expect(ends()[0]).toBeLessThan(Date.now() + 30_000);
        // The list unread when it fires: tried again ten minutes on (Codex C5).
        timer({ WORKFLOW_CLAUDE: "/bin/false" });
        expect(ends()).toHaveLength(2);
        expect(ends()[1]).toBeGreaterThan(Date.now() + 9 * 60_000);
        expect(lines()).not.toContain(old.sessionId);
        timer();
        expect(lines()).toContain(old.sessionId);
        expect(lines()).not.toContain(open.sessionId);
        const openState = JSON.parse(readFileSync(stateFile(open.sessionId), "utf8"));
        expect(mark()).toBeNull();
        expect(openState.end).toBeUndefined();
        expect(startLines()).toEqual([]);
        // Busy, its timer comes back a minute on.
        rmSync(join(dir, "stops.log"), { force: true });
        writeFileSync(rows, JSON.stringify([{ ...old, status: "busy" }, open]));
        timer();
        expect(lines()).not.toContain(old.sessionId);
        expect(ends()[0]).toBeGreaterThan(Date.now() + 50_000);
        expect(queue([])).toContain("Test Assistant [96100000]");
      } finally {
        rmSync(stateFile(open.sessionId), { force: true });
        clean();
      }
    },
  );

  it(
    "an idle earlier assistant chat is stopped by another session's end timer",
    { timeout: 60_000 },
    () => {
      const { dir, rows, old, queue, lines, clean } = takeover("97000000");
      const open = {
        ...old,
        sessionId: "97100000-aaaa-0000-0000-000000000000",
        pid: 2000,
        startedAt: 500,
      };
      try {
        writeFileSync(rows, JSON.stringify([old, open]));
        writeFileSync(
          join(dir, ".claude", "assistant.json"),
          JSON.stringify({ sessionId: open.sessionId, at: Date.now() }),
        );
        // Named without --now, it is ended too, since another is the open chat.
        expect(queue(["end", "97000000"])).toBe(
          "Ended Test Assistant [97000000]: Test Assistant [97100000] is the open chat.\n",
        );
        rmSync(join(dir, "stops.log"), { force: true });
        // An executor's timer, the session gone, sweeps it.
        queue(["end", "--timer", String(Date.now()), "97200000-aaaa-0000-0000-000000000000"]);
        expect(lines()).toContain(old.sessionId);
        expect(lines()).not.toContain(open.sessionId);
        // Stopped, plans' assistant line names one chat.
        writeFileSync(rows, JSON.stringify([{ ...old, pid: undefined, status: undefined }, open]));
        expect(queue([])).toMatch(/\nThe assistant: Test Assistant \[97100000\], idle\.\n/);
      } finally {
        clean();
      }
    },
  );

  it(
    "plans start --agent assistant beside a chat over its ceiling arms the copy and says so",
    { timeout: 60_000 },
    () => {
      const { dir, rows, old, state, queue, ends, startLines, mark, clean } = takeover("98000000");
      const projects = join(dir, "projects");
      try {
        writeFileSync(rows, JSON.stringify([old]));
        writeFileSync(state, JSON.stringify({ agent: "assistant" }));
        transcriptAt(join(transcriptsDir(dir, projects), `${old.sessionId}.jsonl`), 190_000);
        expect(queue(["start", "--agent", "assistant"], { WORKFLOW_PROJECTS: projects })).toContain(
          "Test Assistant [98000000] is over its ceiling (190k of 180k): a copy of it with its window takes over once it is idle.",
        );
        expect(mark().sessionId).toBe(old.sessionId);
        expect(ends()).toHaveLength(1);
        expect(ends()[0]).toBeLessThan(Date.now() + 30_000);
        expect(startLines()).toEqual([]);
        // A built plan's message is still named, to the chat open until the copy (Codex C4).
        writeFileSync(
          join(dir, "plans", "q.md"),
          "# Q\n\nPlan only, 28 November 2026, for Javi.\n\n## Built, 28 November 2026\n\nPushed to test as commit 0123abcd.\n",
        );
        expect(
          queue(["start", "--agent", "assistant", "plans/q.md"], { WORKFLOW_PROJECTS: projects }),
        ).toContain(
          "a copy of it with its window takes over once it is idle.\nTest Assistant [98000000] is open: send it the message. Built: plans/q.md.",
        );
        expect(startLines()).toEqual([]);
      } finally {
        clean();
      }
    },
  );

  it("a chat to be copied never makes way for an earlier one", { timeout: 60_000 }, () => {
    // Codex C1: the record's chat, marked, beside an earlier idle chat.
    const { dir, rows, old, queue, lines, startLines, record, clean } = takeover("99100000");
    const open = {
      ...old,
      sessionId: "99200000-aaaa-0000-0000-000000000000",
      pid: 2000,
      startedAt: 500,
    };
    try {
      writeFileSync(rows, JSON.stringify([old, open]));
      writeFileSync(
        join(dir, ".claude", "assistant.json"),
        JSON.stringify({ sessionId: open.sessionId, at: Date.now() }),
      );
      writeFileSync(stateFile(open.sessionId), JSON.stringify({ agent: "assistant" }));
      writeFileSync(
        join(dir, ".claude", "assistant.copy.json"),
        JSON.stringify({ sessionId: open.sessionId, at: Date.now(), pid: null }),
      );
      queue(["end", "--timer", String(Date.now()), open.sessionId]);
      // The copy is started first, then the marked chat stopped, and the earlier one by the sweep.
      expect(startLines()).toHaveLength(1);
      expect(record().sessionId).toMatch(/^stub-/);
      expect(lines().filter((line) => line === open.sessionId)).toHaveLength(1);
      expect(lines().filter((line) => line === old.sessionId)).toHaveLength(1);
    } finally {
      rmSync(stateFile(open.sessionId), { force: true });
      clean();
    }
  });

  // A chat opened before the copy runs older hooks, which clear a mark in its
  // state at his prompt and re-arm its state's timer.
  it(
    "an old chat's prompt and stop hooks leave the copy's mark and timer alone",
    { timeout: 60_000 },
    () => {
      const { dir, rows, old, state, timer, lines, ends, startLines, mark, called, clean } =
        takeover("99300000");
      const hook = hookOf(dir, join(dir, "claude"));
      const transcript = join(dir, "transcript.jsonl");
      try {
        writeFileSync(rows, JSON.stringify([old]));
        writeFileSync(state, JSON.stringify({ agent: "assistant" }));
        transcriptAt(transcript, 190_000);
        expect(hook("stop", old.sessionId, { transcript_path: transcript })).toBe("");
        expect(ends()).toHaveLength(1);
        expect(mark()).toEqual({ sessionId: old.sessionId, at: ends()[0], pid: null });
        // Its timer is in no state an older hook kills or re-arms (Codex C4).
        expect(JSON.parse(readFileSync(state, "utf8")).end).toBeUndefined();
        // The old hooks: his prompt cleared its state's mark, a stop re-armed its state's timer.
        writeFileSync(
          state,
          JSON.stringify({ agent: "assistant", end: { pid: 999_999, at: Date.now() + 3_600_000 } }),
        );
        // The copy's timer fires: the copy takes over, and says so once.
        timer();
        expect(startLines()).toHaveLength(1);
        expect(called().split("this is the assistant chat from now on.")).toHaveLength(2);
        expect(lines().filter((line) => line === old.sessionId)).toHaveLength(1);
        expect(mark()).toBeNull();
      } finally {
        clean();
      }
    },
  );

  it(
    "a planner's prompt hook arms the copy for an open assistant over its ceiling with no window",
    { timeout: 60_000 },
    () => {
      const { dir, rows, old, state, ends, startLines, mark, clean } = takeover("99400000");
      const hook = hookOf(dir, join(dir, "claude"));
      const projects = join(dir, "projects");
      const planner = {
        ...old,
        sessionId: "99410000-aaaa-0000-0000-000000000000",
        name: "Test Planner 1",
        pid: 2000,
      };
      const executor = { ...planner, sessionId: "99420000-aaaa-0000-0000-000000000000" };
      const transcript = join(transcriptsDir(dir, projects), `${old.sessionId}.jsonl`);
      try {
        writeFileSync(rows, JSON.stringify([old, planner, executor]));
        writeFileSync(state, JSON.stringify({ agent: "assistant" }));
        transcriptAt(transcript, 190_000);
        const prompt = (one: typeof planner, agent: string) =>
          hook(
            "prompt",
            one.sessionId,
            { agent_type: agent, prompt: "Go on." },
            { WORKFLOW_PROJECTS: projects },
          );
        prompt(planner, "workflow:planner");
        expect(mark()?.sessionId).toBe(old.sessionId);
        expect(ends()).toHaveLength(1);
        expect(ends()[0]).toBeLessThan(Date.now() + 30_000);
        expect(startLines()).toEqual([]);
        // An executor's prompt too.
        rmSync(join(dir, ".claude", "assistant.copy.json"));
        prompt(executor, "workflow:executor");
        expect(mark()?.sessionId).toBe(old.sessionId);
        // With its window, or under its ceiling, nothing is armed.
        rmSync(join(dir, ".claude", "assistant.copy.json"));
        writeFileSync(state, JSON.stringify({ agent: "assistant", window: 180_000 }));
        prompt(planner, "workflow:planner");
        writeFileSync(state, JSON.stringify({ agent: "assistant" }));
        transcriptAt(transcript, 120_000);
        prompt(planner, "workflow:planner");
        expect(mark()).toBeNull();
      } finally {
        for (const one of [planner, executor]) rmSync(stateFile(one.sessionId), { force: true });
        clean();
      }
    },
  );

  it(
    "two chats over their ceilings keep the one mark until it is settled",
    { timeout: 60_000 },
    () => {
      // Codex C1: no record, so the mark would rank its chat second and pass to the other.
      const { dir, rows, old, state, ends, mark, clean } = takeover("99600000");
      const hook = hookOf(dir, join(dir, "claude"));
      const projects = join(dir, "projects");
      const other = { ...old, sessionId: "99610000-aaaa-0000-0000-000000000000", pid: 2000 };
      const planner = {
        ...old,
        sessionId: "99620000-aaaa-0000-0000-000000000000",
        name: "Test Planner 1",
        pid: 3000,
      };
      try {
        writeFileSync(rows, JSON.stringify([old, other, planner]));
        for (const one of [old, other]) {
          writeFileSync(stateFile(one.sessionId), JSON.stringify({ agent: "assistant" }));
          transcriptAt(join(transcriptsDir(dir, projects), `${one.sessionId}.jsonl`), 190_000);
        }
        const prompt = () =>
          hook(
            "prompt",
            planner.sessionId,
            { agent_type: "workflow:planner", prompt: "Go on." },
            { WORKFLOW_PROJECTS: projects },
          );
        prompt();
        const first = mark().sessionId;
        for (let i = 0; i < 2; i++) prompt();
        expect(mark().sessionId).toBe(first);
        expect(
          readFileSync(join(dir, "stops.log"), "utf8")
            .split("\n")
            .filter((line) => line.startsWith("end ") && !line.startsWith(`end ${first} `)),
        ).toEqual([]);
      } finally {
        for (const one of [other, planner]) rmSync(stateFile(one.sessionId), { force: true });
        clean();
      }
    },
  );

  it("the closed chat's line names the open chat's short id", { timeout: 60_000 }, () => {
    const { dir, rows, old, clean } = takeover("99500000");
    const hook = hookOf(dir, join(dir, "claude"));
    // Opened by hand after the record's chat: the newest of the name is not the open one.
    const open = { ...old, sessionId: "99510000-aaaa-0000-0000-000000000000", pid: 2000 };
    const later = { ...old, sessionId: "99520000-aaaa-0000-0000-000000000000", startedAt: 9000 };
    const socks = join(dir, "socks");
    mkdirSync(socks);
    writeFileSync(join(socks, "2000.sock"), "");
    try {
      writeFileSync(rows, JSON.stringify([old, open, later]));
      writeFileSync(
        join(dir, ".claude", "assistant.json"),
        JSON.stringify({ sessionId: open.sessionId, at: Date.now() }),
      );
      const prompt =
        '<cross-session-message from="uds:/tmp/x.sock" from-name="Executor">\nBuilt: plans/q.md.\n</cross-session-message>';
      const said = (extra: Record<string, string>) =>
        contextOf(hook("prompt", later.sessionId, { prompt }, extra));
      expect(said({ WORKFLOW_SOCKS: join(dir, "none") })).toBe(
        "Test Assistant [99510000] is the open assistant chat, and this one is not: do nothing with what this prompt brought, and end the turn.",
      );
      expect(said({ WORKFLOW_SOCKS: socks })).toBe(
        `Test Assistant [99510000] is the open assistant chat, and this one is not: send it what this prompt brought, as it came, in one SendMessage to \`uds:${join(socks, "2000.sock")}\`, and do nothing else.`,
      );
    } finally {
      rmSync(stateFile(later.sessionId), { force: true });
      rmSync(stateFile(open.sessionId), { force: true });
      clean();
    }
  });

  // The record follows him.
  it("a chat he writes in becomes the open assistant chat", { timeout: 60_000 }, () => {
    const { dir, rows, old, timer, lines, ends, record, stateNow, clean } = takeover("96200000");
    const hook = hookOf(dir, join(dir, "claude"));
    const mine = {
      ...old,
      sessionId: "96210000-aaaa-0000-0000-000000000000",
      kind: "interactive",
      status: "busy",
      pid: 2000,
      startedAt: 2000,
    };
    try {
      writeFileSync(rows, JSON.stringify([old, mine]));
      writeFileSync(
        join(dir, ".claude", "assistant.json"),
        JSON.stringify({ sessionId: old.sessionId, at: Date.now() }),
      );
      const said = contextOf(hook("prompt", mine.sessionId, { prompt: "What is waiting?" }));
      expect(record()).toMatchObject({ sessionId: mine.sessionId, by: "owner" });
      expect(said).toContain(
        "Javi wrote in this chat, so it is the open assistant chat from now on, in place of Test Assistant [96200000], whose last turn was at ",
      );
      expect(said).toContain(
        `That chat is being stopped. Read "In place of another chat" in ${join(here, "..", "docs", "handing-on.md")} and do as it says.`,
      );
      expect(said).toContain(" The end of what was said there:");
      const after = JSON.parse(readFileSync(stateFile(mine.sessionId), "utf8")).after;
      expect(after).toMatchObject({ sessionId: old.sessionId, why: "taken", left: false });
      // The older chat, a background one, is marked and stopped twenty seconds on.
      expect(stateNow().closing).toBeTruthy();
      expect(ends()).toHaveLength(1);
      expect(ends()[0]).toBeLessThan(Date.now() + 30_000);
      // The line is given once.
      expect(contextOf(hook("prompt", mine.sessionId, { prompt: "And?" }))).not.toContain(
        "wrote in this chat",
      );
      timer();
      expect(lines()).toContain(old.sessionId);
    } finally {
      rmSync(stateFile(mine.sessionId), { force: true });
      clean();
    }
  });

  it("a hand-opened chat he leaves is left running", { timeout: 60_000 }, () => {
    const { dir, rows, old, ends, record, clean } = takeover("96300000");
    const hook = hookOf(dir, join(dir, "claude"));
    const left = { ...old, kind: "interactive", pid: 2000 };
    const mine = { ...old, sessionId: "96310000-aaaa-0000-0000-000000000000", pid: 3000 };
    const socks = join(dir, "socks");
    mkdirSync(socks);
    for (const pid of [2000, 3000]) writeFileSync(join(socks, `${pid}.sock`), "");
    try {
      writeFileSync(rows, JSON.stringify([left, mine]));
      writeFileSync(
        join(dir, ".claude", "assistant.json"),
        JSON.stringify({ sessionId: left.sessionId, at: Date.now() }),
      );
      const said = contextOf(
        hook("prompt", mine.sessionId, { prompt: "Hi" }, { WORKFLOW_SOCKS: socks }),
      );
      expect(record()).toMatchObject({ sessionId: mine.sessionId, by: "owner" });
      expect(said).toContain(
        "That chat is still running: the queue stops only the chats it started.",
      );
      expect(JSON.parse(readFileSync(stateFile(mine.sessionId), "utf8")).after.left).toBe(true);
      expect(ends()).toEqual([]);
      expect(existsSync(stateFile(left.sessionId))).toBe(false);
      // A worker's message there is passed on; his own words take the record back.
      expect(
        contextOf(
          hook(
            "prompt",
            left.sessionId,
            {
              prompt:
                '<cross-session-message from="uds:/tmp/x.sock">\nBuilt: plans/q.md.\n</cross-session-message>',
            },
            { WORKFLOW_SOCKS: socks },
          ),
        ),
      ).toContain(`SendMessage to \`uds:${join(socks, "3000.sock")}\``);
      expect(record().sessionId).toBe(mine.sessionId);
      expect(
        contextOf(
          hook("prompt", left.sessionId, { prompt: "Back here." }, { WORKFLOW_SOCKS: socks }),
        ),
      ).toContain("Javi wrote in this chat, so it is the open assistant chat from now on");
      expect(record().sessionId).toBe(left.sessionId);
    } finally {
      for (const one of [left, mine]) rmSync(stateFile(one.sessionId), { force: true });
      clean();
    }
  });

  it("a worker's message in another chat is passed to the open one", { timeout: 60_000 }, () => {
    const { dir, rows, old, record, clean } = takeover("96400000");
    const hook = hookOf(dir, join(dir, "claude"));
    const open = { ...old, sessionId: "96410000-aaaa-0000-0000-000000000000", pid: 2000 };
    const byHand = {
      ...old,
      sessionId: "96420000-aaaa-0000-0000-000000000000",
      kind: "interactive",
      pid: 3000,
    };
    const socks = join(dir, "socks");
    mkdirSync(socks);
    writeFileSync(join(socks, "2000.sock"), "");
    const built =
      '<cross-session-message from="uds:/tmp/x.sock" from-name="Test Executor 1 (lab)">\nBuilt: plans/q.md.\n</cross-session-message>';
    try {
      writeFileSync(rows, JSON.stringify([old, open, byHand]));
      writeFileSync(
        join(dir, ".claude", "assistant.json"),
        JSON.stringify({ sessionId: open.sessionId, at: Date.now() }),
      );
      for (const one of [old, byHand])
        expect(
          contextOf(hook("prompt", one.sessionId, { prompt: built }, { WORKFLOW_SOCKS: socks })),
          one.kind,
        ).toBe(
          `Test Assistant [96410000] is the open assistant chat, and this one is not: send it what this prompt brought, as it came, in one SendMessage to \`uds:${join(socks, "2000.sock")}\`, and do nothing else.`,
        );
      expect(record().sessionId).toBe(open.sessionId);
      // Its own task's notice is its own work.
      expect(
        contextOf(
          hook(
            "prompt",
            byHand.sessionId,
            { prompt: "<task-notification>\n<task-id>b1</task-id>\n</task-notification>" },
            { WORKFLOW_SOCKS: socks },
          ),
        ),
      ).not.toContain("is the open assistant chat");
    } finally {
      for (const one of [open, byHand]) rmSync(stateFile(one.sessionId), { force: true });
      clean();
    }
  });

  // The assistant chat in Paseo, with a script in `paseo`'s place.
  describe("with assistant: paseo", () => {
    /**
     * A takeover project whose setup file has the key, unless `key` is empty,
     * and a `paseo` that logs its calls, `front` in its project file. `run`
     * records the chat `fresh` as agent-new, with its label, and lists it;
     * `STUB_PASEO=down` fails every call but `--version`, `silent` records and
     * lists nothing, `stuck` is `silent` and archives nothing, `refused` fails
     * `run` alone, `cut` records the chat and prints no id, and `taken` records
     * it, unlisted, as the open assistant chat. The chat's record has the
     * workspace `run` was given, else `wks-new`, one it adds with no name.
     * `late` refuses `run` like `lost`, its chat opened all the same.
     * `lost` knows no workspace `run` is given, `unnamed` refuses every new
     * name, and `hung` answers none until the project's folder is gone.
     */
    const paseoProject = (first: string, key = "assistant: paseo\n", front = "") => {
      const made = takeover(first, front);
      const { dir, old, rows } = made;
      const home = join(dir, "paseo-home");
      const calls = join(dir, "paseo.log");
      const socks = join(dir, "socks");
      const fresh = `${first.slice(0, 4)}ffff-aaaa-0000-0000-000000000000`;
      const mine = {
        ...old,
        sessionId: `${first.slice(0, 4)}1111-aaaa-0000-0000-000000000000`,
        name: "test-ee",
        kind: "interactive",
        pid: 2000,
        startedAt: 2000,
      };
      mkdirSync(join(home, "agents", "repo"), { recursive: true });
      mkdirSync(socks);
      writeFileSync(join(socks, "2000.sock"), "");
      if (key) writeFileSync(join(dir, ".claude", "workflow.local.md"), `---\n${key}---\n`);
      writeFileSync(
        join(dir, ".claude", "settings.local.json"),
        JSON.stringify({
          agent: "workflow:assistant",
          permissions: { defaultMode: "acceptEdits" },
        }),
      );
      const paseoRecord = (id: string, sessionId: string, more: object = {}) =>
        writeFileSync(
          join(home, "agents", "repo", `${id}.json`),
          JSON.stringify({
            ...{ id, title: "Mine", workspaceId: "wks-1" },
            ...{ persistence: { provider: "claude", sessionId }, ...more },
          }),
        );
      const spaces = join(home, "projects", "workspaces.v2.json");
      mkdirSync(dirname(spaces), { recursive: true });
      writeFileSync(spaces, "[]");
      /** Paseo's one workspace, `wks-1`, of this project's folder. */
      const workspace = (title: string | null) =>
        writeFileSync(
          spaces,
          JSON.stringify([
            {
              ...{ workspaceId: "wks-1", cwd: dir, title, archivedAt: null },
              createdAt: "2026-12-26T10:00:00.000Z",
            },
          ]),
        );
      writeFileSync(
        join(dir, "paseo"),
        `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(args) + "\\n");
if (args[0] === "--version") process.exit(0);
const stub = process.env.STUB_PASEO;
if (stub === "refused" && args[0] === "run") {
  console.error(JSON.stringify({ error: { code: "X", message: "Provider claude is not available" } }));
  process.exit(1);
}
if (stub === "down") process.exit(1);
const spaces = ${JSON.stringify(spaces)};
const given = args.includes("--workspace") ? args[args.indexOf("--workspace") + 1] : "";
if ((stub === "lost" || stub === "late") && given) {
  if (stub === "late") fs.writeFileSync(${JSON.stringify(join(home, "agents", "repo", "agent-new.json"))}, JSON.stringify({ id: "agent-new", workspaceId: given, title: "Test Assistant", cwd: ${JSON.stringify(dir)}, createdAt: new Date().toISOString(), labels: { workflow: "assistant" }, persistence: null }));
  console.error(JSON.stringify({ error: { code: "WORKSPACE_NOT_FOUND", message: "Workspace not found: " + given } }));
  process.exit(1);
}
const renames = args[0] === "workspace" || args[0] === "agent";
if (stub === "unnamed" && renames) process.exit(1);
if (stub === "hung" && renames) setInterval(() => fs.existsSync(${JSON.stringify(dir)}) || process.exit(), 50);
else if (args[0] === "workspace") {
  const all = JSON.parse(fs.readFileSync(spaces, "utf8"));
  all.find((one) => one.workspaceId === args[2]).title = args[3];
  fs.writeFileSync(spaces, JSON.stringify(all));
} else if (args[0] === "agent") {
  const file = ${JSON.stringify(join(home, "agents", "repo"))} + "/" + args[2] + ".json";
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), title: args[4] }));
}
if (stub === "stuck" && args[0] === "archive") process.exit(1);
if (args[0] === "run") {
  if (!["silent", "stuck"].includes(stub)) {
    if (!given) fs.writeFileSync(spaces, JSON.stringify([...JSON.parse(fs.readFileSync(spaces, "utf8")), { workspaceId: "wks-new", cwd: args[args.indexOf("--cwd") + 1], title: null, createdAt: new Date().toISOString(), archivedAt: null }]));
    fs.writeFileSync(${JSON.stringify(join(home, "agents", "repo", "agent-new.json"))}, JSON.stringify({ id: "agent-new", workspaceId: given || "wks-new", title: args[args.indexOf("--title") + 1], cwd: args[args.indexOf("--cwd") + 1], createdAt: new Date().toISOString(), labels: Object.fromEntries([args[args.indexOf("--label") + 1].split("=")]), persistence: { provider: "claude", sessionId: ${JSON.stringify(fresh)} } }));
    if (stub === "cut") process.exit(1);
    if (stub === "taken") fs.writeFileSync(${JSON.stringify(join(dir, ".claude", "assistant.json"))}, JSON.stringify({ sessionId: ${JSON.stringify(fresh)}, at: Date.now(), by: "owner" }));
    const all = JSON.parse(fs.readFileSync(${JSON.stringify(rows)}, "utf8"));
    if (stub !== "taken") all.push({ sessionId: ${JSON.stringify(fresh)}, name: "test-ff", kind: "interactive", status: "busy", pid: 3000, cwd: ${JSON.stringify(dir)} });
    fs.writeFileSync(${JSON.stringify(rows)}, JSON.stringify(all));
  }
  // What renderJson prints of toRunResult, at Paseo's v0.22.4.
  console.log(JSON.stringify({ agentId: "agent-new", status: "created", provider: "claude", cwd: ${JSON.stringify(dir)}, title: "Test Assistant" }, null, 2));
}
`,
      );
      chmodSync(join(dir, "paseo"), 0o755);
      const env = {
        // Not this machine's own settings, which may name an agent.
        HOME: join(dir, "home"),
        WORKFLOW_PASEO: join(dir, "paseo"),
        PASEO_HOME: home,
        WORKFLOW_SOCKS: socks,
        WORKFLOW_PROJECTS: join(dir, "projects"),
      };
      const hook = hookOf(dir, join(dir, "claude"));
      const stateOf = (id: string) => JSON.parse(readFileSync(stateFile(id), "utf8"));
      const opened = (id: string, at = Date.now(), by = "") => {
        writeFileSync(
          stateFile(mine.sessionId),
          JSON.stringify({
            agent: "assistant",
            paseo: { agentId: id, root: dir, ...(by ? { by } : {}) },
          }),
        );
        writeFileSync(
          join(dir, ".claude", "assistant.json"),
          JSON.stringify({ sessionId: mine.sessionId, at, ...(by ? { paseo: id } : {}) }),
        );
      };
      /** `mine`'s transcript, its last turn `minutes` ago. */
      const quiet = (minutes: number) => {
        const file = join(transcriptsDir(dir, env.WORKFLOW_PROJECTS), `${mine.sessionId}.jsonl`);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(
          file,
          `${JSON.stringify({ type: "assistant", timestamp: new Date(Date.now() - minutes * 60_000).toISOString(), message: { model: "claude-opus-5-5", usage: { input_tokens: 50_000 } } })}\n`,
        );
      };
      const paseoCalls = (): string[][] =>
        existsSync(calls)
          ? readFileSync(calls, "utf8")
              .trim()
              .split("\n")
              .map((line) => JSON.parse(line))
          : [];
      /** Every chat gone, and the start log with them, so a start is no repeat. */
      const gone = () => {
        writeFileSync(rows, "[]");
        rmSync(join(dir, ".claude", "starts.log"), { force: true });
      };
      return {
        ...made,
        mine,
        gone,
        fresh,
        env,
        socks,
        paseoRecord,
        workspace,
        /** The commands that gave a name, and the workspaces' names now. */
        named: (): string[][] =>
          paseoCalls().filter(([word]) => word === "workspace" || word === "agent"),
        titles: (): (string | null)[] =>
          JSON.parse(readFileSync(spaces, "utf8")).map(
            (one: { title: string | null }) => one.title,
          ),
        stateOf,
        opened,
        quiet,
        prompt: (
          id: string,
          prompt: string,
          extra: Record<string, string> = {},
          input: Record<string, string> = {},
        ) => contextOf(hook("prompt", id, { prompt, ...input }, { ...env, ...extra })),
        start: (args: string[] = [], extra: Record<string, string> = {}) =>
          made.queue(["start", "--agent", "assistant", ...args], { ...env, ...extra }),
        /** `plans chat`, its output and its exit status. */
        chat: (args: string[], extra: Record<string, string> = {}) => {
          const ran = spawnSync("node", [join(here, "plan-queue.mjs"), "chat", ...args], {
            encoding: "utf8",
            env: { ...made.env(), ...env, ...extra },
          });
          return { said: ran.stdout, refused: ran.stderr, status: ran.status };
        },
        paseoCalls,
        clean: () => {
          for (const id of [mine.sessionId, fresh]) rmSync(stateFile(id), { force: true });
          made.clean();
        },
      };
    };

    it("a Paseo chat he writes in becomes the open assistant chat", { timeout: 60_000 }, () => {
      const p = paseoProject("97100000");
      try {
        writeFileSync(p.rows, JSON.stringify([p.old, p.mine]));
        writeFileSync(
          join(p.dir, ".claude", "assistant.json"),
          JSON.stringify({ sessionId: p.old.sessionId, at: Date.now() }),
        );
        p.paseoRecord("agent-mine", p.mine.sessionId);
        expect(p.prompt(p.mine.sessionId, "What is waiting?")).toContain(
          "Javi wrote in this chat, so it is the open assistant chat from now on, in place of Test Assistant [97100000]",
        );
        expect(p.record()).toMatchObject({ sessionId: p.mine.sessionId, by: "owner" });
        expect(p.stateOf(p.mine.sessionId).paseo).toEqual({
          ...{ agentId: "agent-mine", root: p.dir, first: "What is waiting?" },
          // Paseo's file does not hold its workspace yet, which counts as a try.
          tries: 1,
        });
        p.timer(p.env);
        expect(p.lines()).toContain(p.old.sessionId);
        writeFileSync(p.rows, JSON.stringify([p.mine]));
        expect(p.queue([], p.env)).toMatch(/\nThe assistant: test-ee \[97101111\]/);
        // Paseo's own variable says it before its record does.
        rmSync(stateFile(p.mine.sessionId));
        p.prompt(p.mine.sessionId, "And?", { PASEO_AGENT_ID: "agent-env" });
        expect(p.stateOf(p.mine.sessionId).paseo).toEqual({
          ...{ agentId: "agent-env", root: p.dir, first: "And?" },
          // Paseo has no record of it yet, which counts as a try.
          tries: 1,
        });
      } finally {
        p.clean();
      }
    });

    it("a Paseo chat is no assistant chat without the key", { timeout: 60_000 }, () => {
      const p = paseoProject("97200000", "");
      try {
        writeFileSync(p.rows, JSON.stringify([p.old, p.mine]));
        writeFileSync(
          join(p.dir, ".claude", "assistant.json"),
          JSON.stringify({ sessionId: p.old.sessionId, at: Date.now() }),
        );
        p.paseoRecord("agent-mine", p.mine.sessionId);
        expect(p.prompt(p.mine.sessionId, "Hi", { PASEO_AGENT_ID: "agent-mine" })).toBe("");
        expect(p.record().sessionId).toBe(p.old.sessionId);
        expect(p.stateOf(p.mine.sessionId)).not.toHaveProperty("paseo");
        expect(p.queue([], p.env)).toContain("\nThe assistant: Test Assistant [97200000]");
        // With none open, the start is the Claude app's, with no word of Paseo.
        writeFileSync(p.rows, "[]");
        const said = p.start();
        expect(said).toContain("Test Assistant was opened for Javi.");
        expect(said).not.toContain("Paseo did not");
        expect(p.paseoCalls()).toEqual([]);
      } finally {
        p.clean();
      }
    });

    it("a Paseo chat of a checkout inside this one is not this one's", { timeout: 60_000 }, () => {
      const p = paseoProject("97250000");
      try {
        writeFileSync(p.rows, JSON.stringify([p.mine]));
        writeFileSync(
          stateFile(p.mine.sessionId),
          JSON.stringify({
            agent: "assistant",
            paseo: { agentId: "agent-mine", root: join(p.dir, "inner") },
          }),
        );
        expect(p.queue([], p.env)).not.toContain("test-ee");
      } finally {
        p.clean();
      }
    });

    it("a start names the open Paseo chat", { timeout: 60_000 }, () => {
      const p = paseoProject("97300000");
      try {
        writeFileSync(p.rows, JSON.stringify([p.mine]));
        writeFileSync(
          join(p.dir, "plans", "x.md"),
          "# X\n\nPlan only, 25 December 2026, for Javi; the executor builds it.\n\n## Built, 25 December 2026, commit abc1234\n",
        );
        p.opened("agent-mine");
        p.quiet(1);
        expect(p.start(["plans/x.md"])).toContain(
          "test-ee [97301111] is open: send it the message.",
        );
        expect(p.paseoCalls()).toEqual([]);
        expect(addressOf(p.mine, [p.mine], p.socks)).toBe(`uds:${join(p.socks, "2000.sock")}`);
      } finally {
        p.clean();
      }
    });

    it("a start opens the assistant chat through Paseo", { timeout: 60_000 }, () => {
      const p = paseoProject("97400000");
      try {
        const dry = p.start(["--dry"]);
        expect(dry).toContain('Would run: paseo "run" "--provider" "claude" "--cwd"');
        const said = p.start();
        // Named as the other chats send to it.
        expect(said).toContain("test-ff [9740ffff] was opened for Javi.");
        expect(said).not.toContain("Paseo did not");
        const ran = p.paseoCalls().filter(([word]) => word === "run");
        expect(ran).toHaveLength(1);
        expect(ran[0].slice(0, -1)).toEqual([
          ...["run", "--provider", "claude", "--cwd", p.dir, "--title", "Test Assistant"],
          ...["--label", "workflow=assistant", "--mode", "acceptEdits", "--no-wait", "--json"],
        ]);
        expect(ran[0].at(-1)).toMatch(/^Opened for Javi/);
        expect(p.called()).not.toContain("--bg");
        expect(p.record()).toMatchObject({ sessionId: p.fresh, paseo: "agent-new" });
        expect(p.stateOf(p.fresh)).toMatchObject({
          agent: "assistant",
          paseo: { agentId: "agent-new", root: p.dir, by: "queue" },
        });
        expect(p.stateOf(p.fresh)).not.toHaveProperty("window");
        expect(JSON.parse(p.startLines()[0]).id).toBe(p.fresh);
        // Paseo closed its process after an hour: the next one archives it.
        p.gone();
        p.start([], { STUB_PASEO: "down" });
        expect(p.lines()).toContain("paseo agent-new");
      } finally {
        p.clean();
      }
    });

    /** `paseo run`'s arguments for `plans chat --paseo`, the prompt left out. */
    const hisChat = (dir: string, title: string, thinking: string[] = []) => [
      ...["run", "--provider", "claude", "--cwd", dir, "--title", title],
      ...["--label", "workflow=chat", ...thinking, "--mode", "acceptEdits", "--no-wait", "--json"],
    ];
    const runs = (p: ReturnType<typeof paseoProject>) =>
      p.paseoCalls().filter(([word]) => word === "run");

    it("plans chat --paseo opens the chat through Paseo", { timeout: 60_000 }, () => {
      const p = paseoProject("99100000", "");
      const worded = paseoProject("99200000", "", "mcp:\n  - .mcp/a.json\ninherits:\n  - rules\n");
      try {
        const { said, status } = p.chat(["--paseo"]);
        expect(status).toBe(0);
        expect(said).toMatch(/^Running: paseo "run" .*\nTest Assistant was opened in Paseo\.\n$/);
        expect(runs(p)).toHaveLength(1);
        expect(runs(p)[0].slice(0, -1)).toEqual(hisChat(p.dir, "Test Assistant"));
        expect(runs(p)[0].at(-1)).toMatch(/^Opened for Javi by plans chat: nothing is handed over/);
        expect(p.stateOf(p.fresh)).toEqual({
          agent: "assistant",
          paseo: { agentId: "agent-new", root: p.dir, by: "chat" },
        });
        // Neither a chat of claude's nor the open one, until he writes in it.
        expect(p.called()).not.toContain("--agent");
        expect(p.record()).toBeNull();
        expect(p.startLines()).toEqual([]);

        writeFileSync(join(worded.dir, ".claude", "settings.assistant.json"), "{}\n");
        const second = worded.chat(["--paseo", "what", "is waiting"]);
        expect(runs(worded)[0].at(-1)).toBe("what is waiting");
        expect(second.said).toContain(
          "\nTest Assistant was opened in Paseo.\nThe chat opened without this project's mcp, inherits, .claude/settings.assistant.json: Paseo's command takes none of them.\n",
        );
      } finally {
        p.clean();
        worded.clean();
      }
    });

    it(
      "a chat opened by plans chat --paseo he writes in becomes the open assistant chat",
      { timeout: 60_000 },
      () => {
        const p = paseoProject("99300000", "");
        const mark = { agentId: "agent-new", root: p.dir, by: "chat" };
        try {
          writeFileSync(p.rows, JSON.stringify([p.old]));
          writeFileSync(
            join(p.dir, ".claude", "assistant.json"),
            JSON.stringify({ sessionId: p.old.sessionId, at: Date.now() }),
          );
          p.chat(["--paseo"]);
          // Its opening line is its own to answer, though another chat is open.
          const opening = runs(p)[0].at(-1) || "";
          expect(p.prompt(p.fresh, opening)).toMatch(/^This chat runs in Paseo\. .*says\.$/);
          expect(p.record().sessionId).toBe(p.old.sessionId);
          // A worker's message is passed on to the open one until he writes here.
          expect(p.prompt(p.fresh, "Built: plans/x.md.")).toContain("Test Assistant [99300000]");
          expect(p.prompt(p.fresh, "What is waiting?")).toContain(
            "Javi wrote in this chat, so it is the open assistant chat from now on",
          );
          expect(p.record()).toMatchObject({ sessionId: p.fresh, by: "owner" });
          // The one before it is gone.
          writeFileSync(
            p.rows,
            JSON.stringify(
              JSON.parse(readFileSync(p.rows, "utf8")).filter(
                (row: { sessionId: string }) => row.sessionId !== p.old.sessionId,
              ),
            ),
          );
          expect(p.queue([], p.env)).toMatch(/\nThe assistant: test-ff \[9930ffff\]/);
          // A worker is told how to reach it, its name being no "Test Assistant".
          const planner = "99302222-aaaa-0000-0000-000000000000";
          writeFileSync(
            stateFile(planner),
            JSON.stringify({ agent: "planner", retired: true, plans: [] }),
          );
          expect(p.prompt(planner, "Hi", {}, { agent_type: "workflow:planner" })).toContain(
            "by one message (to the chat plans start --agent assistant names)",
          );
          rmSync(stateFile(planner), { force: true });
          // Its own hook writes the mark, from the label in Paseo's record.
          rmSync(stateFile(p.fresh));
          p.prompt(p.fresh, "And?", { PASEO_AGENT_ID: "agent-new" });
          expect(p.stateOf(p.fresh).paseo).toMatchObject(mark);
          // Another chat he writes in takes its place, and this one is left as it is.
          const rows = JSON.parse(readFileSync(p.rows, "utf8"));
          writeFileSync(p.rows, JSON.stringify([...rows, p.old]));
          const real = { WORKFLOW_STOP_LOG: "", WORKFLOW_CHECK_LOG: join(p.dir, "check.log") };
          expect(p.prompt(p.old.sessionId, "Hi", real)).toContain("in place of test-ff [9930ffff]");
          expect(p.record()).toMatchObject({ sessionId: p.old.sessionId, by: "owner" });
          // Its process closed by Paseo, the next to take over leaves it too.
          writeFileSync(
            join(p.dir, ".claude", "assistant.json"),
            JSON.stringify({ sessionId: p.fresh, at: Date.now(), by: "owner" }),
          );
          writeFileSync(p.rows, JSON.stringify([p.old]));
          p.prompt(p.old.sessionId, "And?", real);
          expect(p.record().sessionId).toBe(p.old.sessionId);
          expect(p.paseoCalls().filter(([word]) => word === "archive")).toEqual([]);
        } finally {
          p.clean();
        }
      },
    );

    it("plans chat --paseo opens the maker in a compact project", { timeout: 60_000 }, () => {
      const p = paseoProject("99400000", "", "form: compact\n");
      try {
        writeFileSync(
          join(p.dir, ".claude", "settings.local.json"),
          JSON.stringify({ agent: "workflow:maker", permissions: { defaultMode: "acceptEdits" } }),
        );
        const { said, status } = p.chat(["--paseo", "Change slide 3"]);
        expect(status).toBe(0);
        expect(said).toContain("\nTest Maker was opened in Paseo.\n");
        expect(runs(p)).toEqual([
          [...hisChat(p.dir, "Test Maker", ["--thinking", "high"]), "Change slide 3"],
        ]);
        expect(existsSync(stateFile(p.fresh))).toBe(false);
      } finally {
        p.clean();
      }
    });

    it("plans chat --paseo says why Paseo opened no chat", { timeout: 60_000 }, () => {
      const p = paseoProject("99500000", "");
      const none = (why: string, cure: string) =>
        `Paseo did not open the chat (${why}), so none was opened. ${cure}\n`;
      try {
        expect(p.chat(["--paseo"], { WORKFLOW_PASEO: "/nowhere/paseo" })).toMatchObject({
          said: none(
            "the paseo command is not found",
            "Install Paseo from https://paseo.sh, or run plans chat without --paseo.",
          ),
          status: 1,
        });
        expect(p.chat(["--paseo"], { STUB_PASEO: "down" })).toMatchObject({
          said: none(
            "paseo does not answer",
            "Start Paseo with paseo daemon start, or run plans chat without --paseo.",
          ),
          status: 1,
        });
        const settings = join(p.dir, ".claude", "settings.local.json");
        const before = readFileSync(settings, "utf8");
        writeFileSync(settings, JSON.stringify({ agent: "theirs" }));
        expect(p.chat(["--paseo"])).toMatchObject({
          said: none("agent setting is not workflow:assistant", "Run plans chat without --paseo."),
          status: 1,
        });
        expect(runs(p)).toEqual([]);
        writeFileSync(settings, before);
        const silent = p.chat(["--paseo"], { STUB_PASEO: "silent", WORKFLOW_STOP_LOG: "" });
        expect(silent.status).toBe(1);
        expect(silent.said).toMatch(/^Running: paseo /);
        expect(silent.said.endsWith(none("no session after 10 seconds", "Try again."))).toBe(true);
        expect(p.paseoCalls().at(-1)).toEqual(["archive", "--force", "agent-new"]);
        expect(p.called()).not.toContain("--agent");
      } finally {
        p.clean();
      }
    });

    it("plans chat --paseo says when a chat may be open after all", { timeout: 60_000 }, () => {
      const p = paseoProject("99900000", "");
      const archived = () => p.paseoCalls().filter(([word]) => word === "archive");
      const unsure =
        "\nPaseo may have opened the chat, but did not confirm it. Look for it in Paseo before you try again.\n";
      const run = (STUB_PASEO: string) =>
        p.chat(["--paseo", "Hi"], { STUB_PASEO, WORKFLOW_STOP_LOG: "" });
      try {
        // Paseo refused this chat, and answers all else.
        const refused = run("refused");
        expect(refused.status).toBe(1);
        expect(refused.said).toContain(
          "\nPaseo did not open the chat (paseo run failed: Provider claude is not available), so none was opened. Try again, or run plans chat without --paseo.\n",
        );
        // No id came back: the one found may be another terminal's, so it is left.
        const cut = run("cut");
        expect([cut.status, cut.said.endsWith(unsure)]).toEqual([1, true]);
        expect(archived()).toEqual([]);
        rmSync(join(p.env.PASEO_HOME, "agents", "repo", "agent-new.json"));
        // One he wrote in already is open, listed or not.
        const taken = run("taken");
        expect([
          taken.status,
          taken.said.endsWith("\nTest Assistant was opened in Paseo.\n"),
        ]).toEqual([0, true]);
        expect(archived()).toEqual([]);
        // The stub's archive refuses a chat its record holds as not archived.
        rmSync(join(p.dir, ".claude", "assistant.json"));
        const stuck = run("stuck");
        expect([stuck.status, stuck.said.endsWith(unsure)]).toEqual([1, true]);
        expect(archived()).toEqual([["archive", "--force", "agent-new"]]);
      } finally {
        p.clean();
      }
    });

    it("plans chat --paseo --dry prints the command", { timeout: 60_000 }, () => {
      const p = paseoProject("99600000", "");
      try {
        const words = [...hisChat(p.dir, "Test Assistant"), "Hi"].map((a) => JSON.stringify(a));
        for (const args of [
          ["--paseo", "--dry", "Hi"],
          ["Hi", "--dry", "--paseo"],
        ])
          expect(p.chat(args)).toMatchObject({
            said: `Would run: paseo ${words.join(" ")}\n`,
            status: 0,
          });
        const refused = p.chat(["--paseo", "--model", "x"]);
        expect(refused).toMatchObject({ said: "", status: 2 });
        expect(refused.refused).toMatch(
          /^plans: plans chat --paseo takes a first message and no option of claude's: plans chat --paseo \[--dry\] \[message\]\.\n/,
        );
        expect(p.paseoCalls()).toEqual([]);
      } finally {
        p.clean();
      }
    });

    it("plans chat without --paseo is unchanged by the key", { timeout: 60_000 }, () => {
      const keyed = paseoProject("99700000");
      const plain = paseoProject("99800000", "");
      try {
        for (const p of [keyed, plain]) {
          const words = '"--agent" "workflow:assistant" "Hi"';
          expect(p.chat(["--dry", "Hi"]).said).toBe(`Would run: claude ${words}\n`);
          expect(p.chat(["Hi"]).said).toContain(`Running: claude ${words}\n`);
          expect(p.called()).toContain("--agent workflow:assistant Hi");
          expect(p.paseoCalls()).toEqual([]);
        }
      } finally {
        keyed.clean();
        plain.clean();
      }
    });

    const RENAME = ["workspace", "rename", "wks-1", "Test Assistant"];

    it("the next chat opens in the open chat's workspace", { timeout: 60_000 }, () => {
      const p = paseoProject("90100000");
      try {
        p.opened("agent-mine", Date.now(), "queue");
        p.paseoRecord("agent-mine", p.mine.sessionId, { workspaceId: "wks-1" });
        p.workspace("My own row");
        expect(p.start(["--dry"])).toContain(
          '"--title" "Test Assistant" "--workspace" "wks-1" "--label"',
        );
        expect(p.start()).toContain("test-ff [9010ffff] was opened for Javi.");
        expect(runs(p)).toHaveLength(1);
        expect(runs(p)[0].slice(5, 10)).toEqual([
          ...["--title", "Test Assistant", "--workspace", "wks-1", "--label"],
        ]);
        // His name for the row stays.
        p.prompt(p.fresh, "Hi");
        expect(p.stateOf(p.fresh).paseo).toEqual({
          ...{ agentId: "agent-new", root: p.dir, by: "queue", named: true },
        });
        expect([p.named(), p.titles()]).toEqual([[], ["My own row"]]);
      } finally {
        p.clean();
      }
    });

    it("a new workspace is named at the chat's first prompt", { timeout: 60_000 }, async () => {
      const p = paseoProject("90200000");
      const rename = ["workspace", "rename", "wks-new", "Test Assistant"];
      try {
        p.start();
        expect(runs(p)[0]).not.toContain("--workspace");
        expect(p.titles()).toEqual([null]);
        // Its first prompt can come before the start has written the record.
        rmSync(join(p.dir, ".claude", "assistant.json"));
        p.prompt(p.fresh, runs(p)[0].at(-1) || "");
        await vi.waitFor(() => expect(p.titles()).toEqual(["Test Assistant"]), 20_000);
        p.prompt(p.fresh, "Hi");
        expect(p.stateOf(p.fresh).paseo).toMatchObject({ tries: 1, named: true });
        expect(p.named()).toEqual([rename]);
      } finally {
        p.clean();
      }
    });

    it("a workspace Paseo refuses is left out", { timeout: 60_000 }, () => {
      const p = paseoProject("90300000");
      try {
        p.opened("agent-mine", Date.now(), "queue");
        p.paseoRecord("agent-mine", p.mine.sessionId, { workspaceId: "wks-1" });
        p.workspace("Test Assistant");
        const said = p.start([], { STUB_PASEO: "lost" });
        expect(said).toContain("test-ff [9030ffff] was opened for Javi.");
        expect(said).not.toContain("Paseo did not");
        const [first, second, ...more] = runs(p);
        expect(first.slice(7, 9)).toEqual(["--workspace", "wks-1"]);
        expect(second).toEqual([...first.slice(0, 7), ...first.slice(9)]);
        expect(more).toEqual([]);
        // One its records hold after all is not opened a second time.
        p.gone();
        rmSync(join(p.env.PASEO_HOME, "agents", "repo", "agent-new.json"));
        p.opened("agent-mine", Date.now(), "queue");
        p.start([], { STUB_PASEO: "late" });
        expect(runs(p)).toHaveLength(3);
      } finally {
        p.clean();
      }
    });

    it("plans chat --paseo opens in the assistant's workspace", { timeout: 60_000 }, () => {
      const p = paseoProject("90400000", "");
      try {
        p.opened("agent-mine", Date.now(), "chat");
        p.paseoRecord("agent-mine", p.mine.sessionId, { workspaceId: "wks-1" });
        p.workspace("Test Assistant");
        const words = '"--title" "Test Assistant" "--workspace" "wks-1" "--label" "workflow=chat"';
        expect(p.chat(["--paseo", "--dry", "Hi"]).said).toContain(words);
        const { said, status } = p.chat(["--paseo", "Hi"]);
        expect([status, said.includes(words)]).toEqual([0, true]);
        expect(runs(p)).toHaveLength(1);
        expect(runs(p)[0].slice(7, 9)).toEqual(["--workspace", "wks-1"]);
      } finally {
        p.clean();
      }
    });

    it("a chat he opens is named, and a name of his own is kept", { timeout: 90_000 }, async () => {
      const update = ["agent", "update", "agent-mine", "--name", "Test Assistant"];
      for (const [first, workspace, chat, commands] of [
        ["90500000", null, "Test Assistant", [RENAME]],
        ["90600000", "What is waiting?", "What is waiting?", [RENAME, update]],
        ["90700000", "My own row", "Mine", []],
      ] as [string, string | null, string, string[][]][]) {
        const p = paseoProject(first);
        try {
          writeFileSync(p.rows, JSON.stringify([p.old, p.mine]));
          writeFileSync(
            join(p.dir, ".claude", "assistant.json"),
            JSON.stringify({ sessionId: p.old.sessionId, at: Date.now() }),
          );
          p.paseoRecord("agent-mine", p.mine.sessionId, { workspaceId: "wks-1", title: chat });
          p.workspace(workspace);
          p.prompt(p.mine.sessionId, "\n  What is\twaiting?\nTell me all.");
          expect(p.record().sessionId).toBe(p.mine.sessionId);
          // Two commands run side by side, so in either order.
          await vi.waitFor(
            () => expect(p.named().map(String).toSorted()).toEqual(commands.map(String).toSorted()),
            20_000,
          );
          const mark = p.stateOf(p.mine.sessionId).paseo;
          expect(mark).toMatchObject(commands.length ? { tries: 1 } : { named: true });
          const shown = commands.length ? "Test Assistant" : workspace;
          await vi.waitFor(() => expect(p.titles()).toEqual([shown]), 20_000);
        } finally {
          p.clean();
        }
      }
    });

    it("a later prompt is not taken for a chat's first", { timeout: 60_000 }, () => {
      const p = paseoProject("90500000");
      try {
        // Paseo's record holds the chat only once he has named its row.
        writeFileSync(p.rows, JSON.stringify([p.mine]));
        p.prompt(p.mine.sessionId, "What is waiting?");
        p.paseoRecord("agent-mine", p.mine.sessionId);
        p.workspace("Review");
        p.prompt(p.mine.sessionId, "Review");
        expect(p.stateOf(p.mine.sessionId).paseo).toEqual({
          ...{ agentId: "agent-mine", root: p.dir, named: true },
        });
        expect([p.named(), p.titles()]).toEqual([[], ["Review"]]);
      } finally {
        p.clean();
      }
    });

    it("a chat that is not the open one is not named", { timeout: 60_000 }, () => {
      const p = paseoProject("90800000");
      const unnamed = () => {
        const { tries, named } = p.stateOf(p.mine.sessionId).paseo;
        expect([tries, named, p.named()]).toEqual([undefined, undefined, []]);
      };
      try {
        writeFileSync(p.rows, JSON.stringify([p.old, p.mine]));
        p.paseoRecord("agent-mine", p.mine.sessionId, { workspaceId: "wks-1" });
        p.workspace(null);
        for (const by of ["", "queue"]) {
          p.opened("agent-mine", Date.now(), by);
          writeFileSync(
            stateFile(p.mine.sessionId),
            JSON.stringify({ ...p.stateOf(p.mine.sessionId), closing: { at: Date.now() } }),
          );
          writeFileSync(
            join(p.dir, ".claude", "assistant.json"),
            JSON.stringify({ sessionId: p.old.sessionId, at: Date.now() }),
          );
          expect(p.prompt(p.mine.sessionId, "Built: plans/x.md.")).toContain(
            "Test Assistant [90800000]",
          );
          unnamed();
          // Its own task's notice is not passed on, and names it no more.
          p.prompt(p.mine.sessionId, "<task-notification>done</task-notification>");
          unnamed();
        }
      } finally {
        p.clean();
      }
    });

    it("a name Paseo refuses is tried three times", { timeout: 60_000 }, async () => {
      const p = paseoProject("90900000");
      const tried = (times: number) =>
        vi.waitFor(() => expect(p.named()).toEqual(Array(times).fill(RENAME)), 20_000);
      const say = (STUB_PASEO: string) => p.prompt(p.mine.sessionId, "Hi", { STUB_PASEO });
      try {
        writeFileSync(p.rows, JSON.stringify([p.mine]));
        p.paseoRecord("agent-mine", p.mine.sessionId, { workspaceId: "wks-1" });
        p.workspace(null);
        expect(say("unnamed")).toMatch(/^This chat runs in Paseo\. .*says\.$/);
        await tried(1);
        // One that never answers holds no prompt.
        expect(say("hung")).toBe("");
        await tried(2);
        expect(say("unnamed")).toBe("");
        await tried(3);
        const { paseo } = p.stateOf(p.mine.sessionId);
        expect(paseo).toMatchObject({ tries: 3, named: true });
        expect(say("")).toBe("");
        expect(p.stateOf(p.mine.sessionId).paseo).toEqual(paseo);
        expect([p.named().length, p.titles()]).toEqual([3, [null]]);
      } finally {
        p.clean();
      }
    });

    it("an archive that fails is tried again at the next end timer", { timeout: 60_000 }, () => {
      const p = paseoProject("97900000");
      // Paseo is called, and not the log: what is archived is in its calls.
      const real = { WORKFLOW_STOP_LOG: "", WORKFLOW_CHECK_LOG: join(p.dir, "check.log") };
      const kept = join(p.dir, ".claude", "assistant.archive.json");
      const archived = () => p.paseoCalls().filter(([word]) => word === "archive");
      try {
        p.opened("agent-mine", Date.now(), "queue");
        p.paseoRecord("agent-mine", p.mine.sessionId);
        p.start([], { ...real, STUB_PASEO: "down" });
        expect(JSON.parse(readFileSync(kept, "utf8"))).toEqual({ ids: ["agent-mine"] });
        writeFileSync(p.rows, "[]");
        p.timer(p.env);
        expect(existsSync(kept)).toBe(false);
        expect(p.lines()).toContain("paseo agent-mine");
        expect(archived()).toEqual([["archive", "--force", "agent-mine"]]);
      } finally {
        p.clean();
      }
    });

    it("a start falls back to the Claude app", { timeout: 120_000 }, () => {
      const p = paseoProject("97500000");
      const line = (why: string) =>
        ` Paseo did not open the assistant chat (${why}), so it was opened in the Claude app.\n`;
      try {
        expect(p.start([], { STUB_PASEO: "down" })).toContain(line("paseo does not answer"));
        expect(p.called()).toContain("--remote-control Test Assistant");
        expect(p.record()).not.toHaveProperty("paseo");
        p.gone();
        expect(p.start([], { STUB_PASEO: "silent" })).toContain(
          line("no session after 10 seconds"),
        );
        // The chat Paseo made for nothing is archived again.
        expect(p.lines()).toContain("paseo agent-new");
        p.gone();
        writeFileSync(join(p.dir, ".claude", "settings.local.json"), "{}");
        const before = p.paseoCalls().length;
        expect(p.start()).toContain(line("agent setting is not workflow:assistant"));
        expect(p.paseoCalls()).toHaveLength(before);
      } finally {
        p.clean();
      }
    });

    it("a start reads the agent from the shared settings", { timeout: 60_000 }, () => {
      const p = paseoProject("97550000");
      try {
        writeFileSync(join(p.dir, ".claude", "settings.local.json"), "{}");
        writeFileSync(
          join(p.dir, ".claude", "settings.json"),
          JSON.stringify({ agent: "workflow:assistant" }),
        );
        expect(p.start()).not.toContain("Paseo did not");
        expect(p.paseoCalls().filter(([word]) => word === "run")).toHaveLength(1);
        expect(p.record()).toMatchObject({ sessionId: p.fresh, paseo: "agent-new" });
      } finally {
        p.clean();
      }
    });

    it("a replaced Paseo chat the queue started is archived", { timeout: 60_000 }, () => {
      for (const [first, by] of [
        ["97600000", "queue"],
        ["97700000", ""],
      ]) {
        const p = paseoProject(first);
        try {
          writeFileSync(p.rows, JSON.stringify([p.mine]));
          p.opened("agent-mine", Date.now(), by);
          p.quiet(70);
          const said = p.start();
          expect(said).toContain(
            by
              ? `test-ee [${p.mine.sessionId.slice(0, 8)}] was stopped: quiet since `
              : "The queue stops only chats it started, so this one is left running.",
          );
          expect(p.record().sessionId).toBe(p.fresh);
          expect(p.lines().filter((line) => line.startsWith("paseo "))).toEqual(
            by ? ["paseo agent-mine"] : [],
          );
          expect(p.stateOf(p.fresh).after.stopped).toBe(Boolean(by));
        } finally {
          p.clean();
        }
      }
    });

    it("a Paseo chat is told once where its rules are", { timeout: 60_000 }, () => {
      const p = paseoProject("97800000");
      const line = `This chat runs in Paseo. Read "A chat in Paseo" in ${join(here, "..", "docs", "handing-on.md")} and do as it says.`;
      try {
        writeFileSync(p.rows, JSON.stringify([p.mine]));
        p.paseoRecord("agent-mine", p.mine.sessionId);
        expect(p.prompt(p.mine.sessionId, "Hi")).toBe(line);
        expect(p.prompt(p.mine.sessionId, "And?")).toBe("");
        // With the line of a chat it takes the place of, after that one.
        rmSync(stateFile(p.mine.sessionId));
        writeFileSync(p.rows, JSON.stringify([p.old, p.mine]));
        writeFileSync(
          join(p.dir, ".claude", "assistant.json"),
          JSON.stringify({ sessionId: p.old.sessionId, at: Date.now() }),
        );
        const both = p.prompt(p.mine.sessionId, "Hi");
        expect(both).toMatch(/^Javi wrote in this chat/);
        expect(both.endsWith(`\n\n${line}`)).toBe(true);
      } finally {
        p.clean();
      }
    });

    describe("a Paseo chat in another mode than the queue's", () => {
      const line = `Messages from other chats are held: this chat runs in auto, theirs in bypassPermissions. Do as "A chat in Paseo" in ${join(here, "..", "docs", "handing-on.md")} says of it.`;
      /** A Paseo project whose person's settings give `bypassPermissions`, and a prompt in a mode. */
      const inMode = (first: string, key?: string) => {
        const p = paseoProject(first, key);
        const local = join(p.dir, ".claude", "settings.local.json");
        writeFileSync(local, JSON.stringify({ agent: "workflow:assistant" }));
        mkdirSync(join(p.env.HOME, ".claude"), { recursive: true });
        writeFileSync(
          join(p.env.HOME, ".claude", "settings.json"),
          JSON.stringify({ permissions: { defaultMode: "bypassPermissions" } }),
        );
        writeFileSync(p.rows, JSON.stringify([p.mine]));
        const say = (mode = "", prompt = "Hi") =>
          p.prompt(
            p.mine.sessionId,
            prompt,
            { PASEO_AGENT_ID: "" },
            mode ? { permission_mode: mode } : {},
          );
        return { ...p, say };
      };

      it("is told once that messages to it are held", { timeout: 60_000 }, () => {
        const p = inMode("98100000");
        try {
          p.paseoRecord("agent-mine", p.mine.sessionId);
          const first = p.say("auto");
          expect(first).toMatch(/^This chat runs in Paseo\./);
          expect(first.endsWith(`\n\n${line}`)).toBe(true);
          expect(p.say("auto")).toBe("");
        } finally {
          p.clean();
        }
      });

      it("is told again after a prompt in the queue's mode", { timeout: 60_000 }, () => {
        const p = inMode("98200000");
        try {
          p.paseoRecord("agent-mine", p.mine.sessionId);
          expect(p.say("auto")).toContain(line);
          expect(p.say("bypassPermissions")).toBe("");
          expect(p.say("auto")).toBe(line);
        } finally {
          p.clean();
        }
      });

      it(
        "is told with his own prompt, and again when the queue's mode changes",
        {
          timeout: 60_000,
        },
        () => {
          const p = inMode("98600000");
          try {
            p.paseoRecord("agent-mine", p.mine.sessionId);
            expect(p.say("auto", "<task-notification>done</task-notification>")).not.toContain(
              "Messages from other chats",
            );
            expect(p.say("auto")).toBe(line);
            writeFileSync(
              join(p.env.HOME, ".claude", "settings.json"),
              JSON.stringify({ permissions: { defaultMode: "acceptEdits" } }),
            );
            expect(p.say("auto")).toBe(line.replace("bypassPermissions", "acceptEdits"));
          } finally {
            p.clean();
          }
        },
      );

      it(
        "is not told without a mode, outside Paseo or without the key",
        { timeout: 60_000 },
        () => {
          const none = inMode("98300000");
          const outside = inMode("98400000");
          const keyless = inMode("98500000", "");
          try {
            none.paseoRecord("agent-mine", none.mine.sessionId);
            expect(none.say()).toMatch(/^This chat runs in Paseo\. .*says\.$/);
            expect(outside.say("auto")).not.toContain("Messages from other chats");
            keyless.paseoRecord("agent-mine", keyless.mine.sessionId);
            expect(keyless.say("auto")).not.toContain("Messages from other chats");
          } finally {
            for (const p of [none, outside, keyless]) p.clean();
          }
        },
      );
    });
  });

  it(
    "a launch with an unreadable ~/.local/bin/claude reads claude --version and leaves out --autocompact under 2.1.221",
    { timeout: 60_000 },
    () => {
      // A home with no ~/.local/bin/claude, and a launch binary of each version.
      const home = temp("queue-home-");
      const bin = temp("queue-bin-");
      const binary = (name: string, body: string) => {
        const file = join(bin, name);
        writeFileSync(file, `#!/bin/sh\n${body}\n`);
        chmodSync(file, 0o755);
        return file;
      };
      const dir = fixture("Version");
      const dry = (claude: string) =>
        execFileSync(
          "node",
          [join(here, "plan-queue.mjs"), "start", "--dry", "--agent", "assistant"],
          {
            encoding: "utf8",
            env: {
              ...process.env,
              HOME: home,
              CLAUDE_PROJECT_DIR: dir,
              CLAUDE_CODE_SESSION_ID: "",
              WORKFLOW_CLAUDE: claude,
              WORKFLOW_LIVE: "[]",
              WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
              WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
            },
          },
        );
      try {
        const old = dry(binary("old", 'echo "2.1.200 (Claude Code)"'));
        expect(old).toContain("Would run: claude");
        expect(old).not.toContain("--autocompact");
        expect(dry(binary("new", 'echo "2.1.300 (Claude Code)"'))).toContain(
          '"--autocompact" "180000"',
        );
        // Unread, the flag is still passed.
        expect(dry(binary("failing", "exit 1"))).toContain('"--autocompact" "180000"');
        // A link to a newer version is not the binary the launch runs (Codex C3).
        mkdirSync(join(home, ".local", "bin"), { recursive: true });
        writeFileSync(join(home, "2.1.300"), "");
        symlinkSync(join(home, "2.1.300"), join(home, ".local", "bin", "claude"));
        expect(dry(binary("older", 'echo "2.1.200 (Claude Code)"'))).not.toContain("--autocompact");
        expect(dry(binary("silent", "true"))).toContain('"--autocompact" "180000"');
      } finally {
        for (const one of [home, bin, dir]) rmSync(one, { recursive: true, force: true });
      }
    },
  );

  // The agent file carries the workflow.
  describe("a start prompt names the work", () => {
    it("is one line: the path and what it is", () => {
      expect(plannerPrompt("plans/x.md")).toBe("Plan plans/x.md: it is a brief.");
      const plans = [
        { state: "ready", path: "plans/a.md" },
        { state: "ready", path: "plans/b.md" },
      ];
      expect(startPrompt(["plans/a.md"], plans)).toBe("Build plans/a.md.");
      expect(startPrompt(["plans/x.md"], [{ state: "handed", path: "plans/x.md" }])).toBe(
        'Resume plans/x.md from its "Handing over" section.',
      );
      expect(assistantPrompt("plans/x.md")).toBe("Built: plans/x.md.");
      expect(githubPrompt("plans/github/4.md")).toBe("GitHub: plans/github/4.md.");
    });

    it("reads the planner's prompt inside a message's wrapper", () => {
      const wrapped = `<cross-session-message from="uds:/tmp/x.sock" from-name="Assistant">\n${plannerPrompt("plans/x.md")}\n</cross-session-message>`;
      expect(PLANNER_PROMPT.exec(wrapped)?.[1]).toBe("plans/x.md");
    });
  });

  it("has the executor send the Built: message the queue opens the assistant on", () => {
    const executor = readFileSync(join(here, "..", "agents", "executor.md"), "utf8");
    expect(executor.replace(/\s+/g, " ")).toContain(`\`${assistantPrompt("plans/<x>.md")}\``);
  });

  it("reads a brief being planned only while its session lives", () => {
    const text = brief(
      "26 October 2026",
      `\n## Planning, 26 October 2026 10:40, session ${ids.p2}\n`,
    );
    expect(stateOf(text, { live: [ids.p2] })).toMatchObject({
      state: "planning",
      session: ids.p2,
      since: "26 October 2026 10:40",
    });
    expect(stateOf(text, { live: ["other"] })).toMatchObject({ state: "brief", stale: true });
  });

  it("lists the briefs oldest first, and the queue's planner with its question", () => {
    put("q-old-brief.md", brief("24 October 2026"));
    put(
      "q-taken.md",
      brief("25 October 2026", `\n## Planning, 26 October 2026 10:40, session ${ids.p2}\n`),
    );
    put(
      "q-late.md",
      brief("26 October 2026", `\n## Planning, 26 October 2026 09:00, session ${ids.gone}\n`),
    );
    const out = listWith([
      {
        sessionId: ids.p2,
        name: "Planner 2",
        status: "waiting",
        waitingFor: "input needed",
        kind: "background",
        cwd: repo,
      },
      { sessionId: ids.javi, name: "Planner", status: "busy", kind: "interactive", cwd: repo },
    ]);
    expect(out).toMatch(
      /\nThe planner: Planner 2 \[22222222\], waiting for input, planning plans\/q-taken\.md\.\n/,
    );
    expect(out).not.toContain("33333333");
    const group = out.slice(out.indexOf("Briefs, oldest first"));
    expect(group.indexOf("q-old-brief.md")).toBeLessThan(group.indexOf("q-taken.md"));
    expect(group.indexOf("q-taken.md")).toBeLessThan(group.indexOf("q-late.md"));
    expect(group).toMatch(/q-old-brief\.md +brief, 24 October/);
    expect(group).toMatch(/q-taken\.md +Planner 2, since 26 October 2026 10:40/);
    expect(group).toMatch(
      /q-late\.md +brief, 26 October \(a Planning line from a session that is gone\)/,
    );
  });

  it("says none alive with no planner of the queue's", () => {
    expect(listWith([])).toMatch(/\nThe planner: none alive\.\n/);
  });

  it("names planners by their own count and refuses only beside an executor", () => {
    const log = [{ at: 0, name: "Executor 7" }];
    expect(canStart({ kind: "planner", log })).toMatchObject({ start: true, name: "Planner 1" });
    expect(canStart({ log })).toMatchObject({ start: true, name: "Executor 8" });
    const planner = {
      kind: "planner" as const,
      sessionId: "33330000-0000-0000-0000-000000000000",
      id: "",
      name: "Planner 3",
      status: "busy",
      where: "checkout",
      branch: "",
      holdsLock: false,
      retired: false,
      on: "plans/x.md",
    };
    // A busy planner with room takes the brief at its Stop hook, and nothing is
    // sent.
    const now = Date.UTC(2026, 10, 6, 4, 25);
    const until = new Date(now + 30 * 60_000).toTimeString().slice(0, 5);
    expect(
      canStart({ kind: "planner", sessions: [planner], brief: "plans/next.md", now }),
    ).toMatchObject({
      wait: true,
      why: `Planner 3 [33330000] is busy, planning plans/x.md, with room for plans/next.md (no context known): its Stop hook names the next brief waiting, so nothing is sent. It has until ${until} to take it; then a fresh planner is started on it.`,
    });
    // An executor's lock does not hold a planner back.
    expect(
      canStart({ kind: "planner", lock: { sessionId: "e", released: false } as never }),
    ).toMatchObject({ start: true });
  });

  it("counts only planner starts for a planner's quick-death rule", () => {
    const now = Date.now();
    const log = [
      { at: now - 60_000, name: "Planner 2" },
      { at: now - 30_000, name: "Executor 9" },
    ];
    expect(canStart({ kind: "planner", log, now })).toMatchObject({ refuse: true });
    expect(canStart({ kind: "planner", log, now })).toMatchObject({
      why: expect.stringContaining("The last planner (Planner 2)"),
    });
    expect(canStart({ log: [{ at: now - 60_000, name: "Planner 2" }], now })).toMatchObject({
      start: true,
    });
  });

  it("starts a planner on the oldest brief at high effort, or says nothing waits", () => {
    const agents = join(repo, ".claude", "agents");
    mkdirSync(agents, { recursive: true });
    const env = {
      ...process.env,
      CLAUDE_PROJECT_DIR: repo,
      WORKFLOW_STARTS_LOG: join(repo, ".claude", "starts-planner.log"),
      WORKFLOW_USAGE_FILE: join(repo, ".claude", "usage.json"),
    };
    const dry = () =>
      execFileSync("node", [join(here, "plan-queue.mjs"), "start", "--agent", "planner", "--dry"], {
        encoding: "utf8",
        env,
      });
    try {
      writeFileSync(join(agents, "planner.md"), "---\nname: planner\neffort: high\n---\n\nBody.\n");
      put("q-old-brief.md", brief("24 October 2026"));
      const out = dry();
      expect(out).toContain('"--agent" "workflow:planner" "--effort" "high"');
      expect(out).toContain('"--bg" "--name" "Test Planner 1 (lab)"');
      expect(out).not.toContain('"--remote-control"');
      expect(out).toContain(JSON.stringify(plannerPrompt("plans/q-old-brief.md")));
      for (const name of ["q-old-brief.md", "q-taken.md", "q-late.md"])
        rmSync(join(plansDir(), name), { force: true });
      expect(dry().trim()).toBe("Nothing is waiting in the queue.");
      put("q-ready.md", "# Ready\n\nPlan only, 26 October 2026, for Javi.\n");
      const onPlan = execFileSync(
        "node",
        [join(here, "plan-queue.mjs"), "start", "--agent", "planner", "--dry", "plans/q-ready.md"],
        { encoding: "utf8", env },
      );
      expect(onPlan.trim()).toBe(
        "plans/q-ready.md is not a brief waiting for a planner; plans shows the briefs.",
      );
    } finally {
      rmSync(agents, { recursive: true, force: true });
    }
  });

  // The executor's rule, for briefs.
  it("keeps a planner under its ceiling on the oldest waiting brief, one over it for a brief that shares nothing on the oldest it has room for, and retires a tired one", () => {
    const now = Date.now();
    const usage = (k: number) => ({ context: k * 1000, at: now });
    // A planner here: fresh start 35k, 70 turns, Fable.
    const inputs = {
      planner: { sessions: 21, start: 35_000, turns: 70, model: "claude-fable-5-1" },
    };
    const older = { path: "plans/older.md", shared: 0 };
    const newer = { path: "plans/newer.md", shared: 100_000 };
    expect(decidePlannerStop({ waiting: [older, newer] })).toMatchObject({
      refuse: true,
      told: ["plans/older.md"],
    });
    expect((decidePlannerStop({ waiting: [older, newer] }) as { reason: string }).reason).toContain(
      "A brief is waiting and this session can take it: plans/older.md (no context known).",
    );
    expect(
      decidePlannerStop({ waiting: [older, newer], usage: usage(200), now, inputs }),
    ).toMatchObject({ refuse: true, told: ["plans/newer.md"] });
    expect(decidePlannerStop({ waiting: [older], usage: usage(200), now, inputs })).toMatchObject({
      retire: true,
      why: expect.stringContaining("over the ceiling of 75k worked out here"),
    });
    expect(
      decidePlannerStop({ waiting: [older, newer], usage: usage(500), now, inputs }),
    ).toMatchObject({ retire: true });
    // Nothing waiting: alive, idle and unretired.
    expect(decidePlannerStop({ waiting: [] })).toBeNull();
    expect(decidePlannerStop({ waiting: [older], current: { path: "plans/x.md" } })).toBeNull();
    expect(decidePlannerStop({ waiting: [older], paused: true })).toBeNull();
    expect(decidePlannerStop({ waiting: [older], retired: true })).toBeNull();
    // A brief named once and not taken goes to a fresh planner at the next Stop.
    expect(decidePlannerStop({ waiting: [older], told: ["plans/older.md"] })).toEqual({
      retire: true,
      declined: true,
    });
  });

  it("tells a planner what the brief it is handed looks related to, once", () => {
    const dir = mkdtempSync(join(tmpdir(), "planner-related-"));
    const id = `planner-related-${process.pid}`;
    try {
      execFileSync("git", ["init", "-q"], { cwd: dir });
      mkdirSync(join(dir, ".claude"), { recursive: true });
      mkdirSync(join(dir, "plans"), { recursive: true });
      writeFileSync(
        join(dir, ".claude", "workflow.md"),
        "---\nname: Rel\nbranch: test\nland: pull-request\n---\n",
      );
      writeFileSync(
        join(dir, "plans", "b.md"),
        brief("30 October 2026", "\nWhere to look: scripts/plan-queue.mjs.\n"),
      );
      // A plan of this queue's own holds topic shown, #24's head branch.
      writeFileSync(
        join(dir, "plans", "mine.md"),
        "# Mine\n\nPlan only, 30 October 2026, for Javi.\n\nLands: topic shown.\n\n## What was asked\n",
      );
      const bin = join(dir, ".bin");
      mkdirSync(bin);
      writeFileSync(
        join(bin, "gh"),
        `#!/bin/sh\n[ -e "$(dirname "$0")/gh.off" ] && exit 1\necho '[{"number":31,"title":"Pictures kept","author":{"login":"anton"},"headRefName":"pictures","files":[{"path":"plugins/workflow/scripts/plan-queue.mjs"}]},{"number":24,"title":"Shown","author":{"login":"javi"},"headRefName":"shown","files":[{"path":"plugins/workflow/scripts/plan-queue.mjs"}]}]'\n`,
      );
      chmodSync(join(bin, "gh"), 0o755);
      const prompt = (text: string) =>
        execFileSync("node", [join(here, "plan-queue.mjs"), "prompt"], {
          input: JSON.stringify({ session_id: id, agent_type: "planner", prompt: text }),
          encoding: "utf8",
          env: {
            ...process.env,
            CLAUDE_PROJECT_DIR: dir,
            WORKFLOW_LIVE: "[]",
            PATH: `${bin}:${process.env.PATH}`,
          },
        });
      // `gh` unread: nothing said, and the brief is looked up again on its next prompt.
      writeFileSync(join(bin, "gh.off"), "");
      expect(prompt(plannerPrompt("plans/b.md"))).not.toContain("The brief looks related to:");
      rmSync(join(bin, "gh.off"));
      const first = prompt(plannerPrompt("plans/b.md"));
      expect(first).toContain(
        'The brief looks related to:\\nlooks related to #31 \\"Pictures kept\\" (anton; both name plugins/workflow/scripts/plan-queue.mjs)',
      );
      // The queue's own pull request names its topic, which a `Lands` line needs to land in it.
      expect(first).toContain(
        'looks related to #24 \\"Shown\\" (this queue\'s, plans/mine.md, topic shown; both name plugins/workflow/scripts/plan-queue.mjs)',
      );
      // The table in the context reads nothing: the line is the brief's only.
      expect(first.match(/looks related to #31/g)).toHaveLength(1);
      expect(prompt(plannerPrompt("plans/b.md"))).not.toContain("The brief looks related to:");
      expect(prompt("How is it going?")).not.toContain("The brief looks related to:");
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(stateFile(id), { force: true });
    }
  });

  it("a brief's paths take plans/ and .claude/; the executor's rule does not", () => {
    const own = "Read `scripts/hooks/plan-queue.mjs` and `.claude/agents/planner.md`.";
    expect(briefPaths(own)).toEqual(["scripts/hooks/plan-queue.mjs", ".claude/agents/planner.md"]);
    // A root file by its bare name; a number or an abbreviation is not a name.
    expect(briefPaths("Read CLAUDE.md and README.md, e.g. the rules in 5.1.")).toEqual([
      "CLAUDE.md",
      "README.md",
    ]);
    // A root name of more than one dot, or a dotfile, whole (/code-review).
    expect(briefPaths("See vitest.config.ts, .mcp.json and tsconfig.base.json.")).toEqual([
      "vitest.config.ts",
      ".mcp.json",
      "tsconfig.base.json",
    ]);
    // The executor's rule stays narrow: plans/ and .claude/ are not its paths.
    expect(pathsIn("plans/a.md and .claude/agents/planner.md")).toEqual([]);
  });

  it("says what a planner holds", () => {
    const one = {
      kind: "planner" as const,
      sessionId: "53593045-0000",
      id: "",
      name: "Planner 7",
      status: "busy",
      where: "checkout",
      branch: "",
      holdsLock: false,
      retired: false,
      on: "plans/x.md",
      holds: ["plans/a.md", "plans/b.md"],
    };
    expect(describeSession(one)).toBe(
      "Planner 7 [53593045], busy, planning plans/x.md, holds plans/a.md and plans/b.md",
    );
    expect(describeSession({ ...one, on: "", holds: ["plans/a.md"] })).toBe(
      "Planner 7 [53593045], busy, holds plans/a.md",
    );
    expect(describeSession({ ...one, retired: true, status: "idle" })).toBe(
      "Planner 7 [53593045], idle, retired, its plans plans/a.md and plans/b.md",
    );
    expect(describeSession({ ...one, retired: true, holds: ["plans/a.md"] })).toBe(
      "Planner 7 [53593045], busy, retired, its plan plans/a.md",
    );
  });

  // A retired planner keeps one write.
  it("lets a retired planner edit its own plan and its sketch folder, and nothing else", () => {
    const base = "/repo";
    const may = (toolName: string, filePath: string, brief = "plans/x.md") =>
      plannerMayEdit({ plans: brief ? [brief] : [], toolName, filePath, base });
    // Any plan the planner wrote.
    const plans = ["plans/a.md", "plans/b.md"];
    expect(plannerMayEdit({ plans, toolName: "Edit", filePath: "plans/b.md", base })).toBe(true);
    expect(plannerMayEdit({ plans, toolName: "Write", filePath: "plans/a/s.svg", base })).toBe(
      true,
    );
    expect(plannerMayEdit({ plans, toolName: "Edit", filePath: "plans/c.md", base })).toBe(false);
    expect(may("Edit", "plans/x.md")).toBe(true);
    expect(may("Edit", "/repo/plans/x.md")).toBe(true);
    expect(may("Write", "plans/x/sketch.md")).toBe(true);
    expect(may("MultiEdit", "/repo/plans/x/a/b.svg")).toBe(true);
    expect(may("Edit", "plans/y.md")).toBe(false);
    expect(may("Edit", "plans/x.md.bak")).toBe(false);
    expect(may("Edit", "plans/xy/sketch.md")).toBe(false);
    expect(may("Edit", "docs/editor.md")).toBe(false);
    expect(may("Edit", "plans/x.md", "")).toBe(false);
    expect(may("Bash", "plans/x.md")).toBe(false);
  });

  // Only the owner marks a pull request ready, on GitHub.
  it("refuses every session's `gh pr ready` without `--undo`, and no quoted mention of it", () => {
    for (const command of [
      "gh pr ready 12",
      "cd x && gh pr ready 12",
      // Compound commands, wrappers, a continued line and a comment (Codex, /code-review).
      "(gh pr ready 12)",
      "if true; then gh pr ready 12; fi",
      "for n in 12 13; do gh pr ready $n; done",
      "echo $(gh pr ready 12)",
      "env gh pr ready 12",
      "/usr/bin/gh pr ready 12",
      "gh pr \\\nready 12",
      "gh pr ready 12 # --undo is only for reverting",
      "cat > body.md <<EOF\nit's done\nEOF\ngh pr ready 12",
      "gh api graphql -f query='mutation{markPullRequestReadyForReview(input:{}){clientMutationId}}'",
    ])
      expect(marksReady(command), command).toBe(true);
    for (const command of [
      "gh pr ready 12 --undo",
      "gh pr ready 12 --undo=true",
      'git commit -m "never gh pr ready"',
      "gh pr view 12",
      "cat <<'EOF'\ngh pr ready 12\nEOF",
    ])
      expect(marksReady(command), command).toBe(false);
    const tool = (agent_type: string, command: string) =>
      run(join(here, "plan-queue.mjs"), ["tool"], {
        session_id: `ready-${agent_type}-${process.pid}`,
        agent_type,
        tool_name: "Bash",
        tool_input: { command },
      });
    for (const agent of ["executor", "assistant", "planner"]) {
      const refused = tool(agent, "cd x && gh pr ready 12");
      expect(refused).toContain('"permissionDecision":"deny"');
      expect(refused).toContain(
        "Marking a pull request ready for review is its owner's step on GitHub (the Ready for review button), never an agent's.",
      );
      expect(tool(agent, "gh pr ready 12 --undo")).not.toContain('"permissionDecision":"deny"');
    }
  });

  it("refuses a retired planner every write but an Edit of its own plan", () => {
    const id = `retired-planner-${process.pid}`;
    mkdirSync(join(repo, "plans"), { recursive: true });
    writeFileSync(
      join(repo, "plans", "late.md"),
      "# Late\n\nPlan only, 26 October 2026, for Javi.\n\n## Decisions for Javi\n\n1. **One.**\n",
    );
    const retire = (planned: boolean) =>
      writeFileSync(
        stateFile(id),
        JSON.stringify({
          agent: "planner",
          brief: "plans/late.md",
          retired: true,
          plans: planned ? ["plans/late.md"] : [],
        }),
      );
    retire(true);
    const tool = (tool_name: string, tool_input: object) =>
      run(join(here, "plan-queue.mjs"), ["tool"], {
        session_id: id,
        agent_type: "planner",
        tool_name,
        tool_input,
      });
    try {
      expect(tool("Edit", { file_path: join(repo, "plans", "late.md") })).toBe("");
      const other = tool("Edit", { file_path: join(repo, "plans", "other.md") });
      expect(other).toContain('"permissionDecision":"deny"');
      expect(other).toContain(
        String.raw`Only the following is still allowed. Until an executor starts building this session's plan, plans/late.md: editing that plan and the files in plans/late/ (with Edit or Write), and running \"plans start plans/late.md\". With no end: running \"plans gh\" commands.`,
      );
      const heredoc = tool("Bash", { command: "cat >> plans/late.md <<'EOF'\nDecided\nEOF" });
      expect(heredoc).toContain('"permissionDecision":"deny"');
      // Retired at a usage limit with the brief unfinished: the next
      // planner's plan is not this session's to write, even once it is a plan.
      retire(false);
      expect(tool("Edit", { file_path: join(repo, "plans", "late.md") })).toContain(
        '"permissionDecision":"deny"',
      );
      // Once an executor writes its Building line, the plan is its, retired
      // planner or not.
      retire(true);
      writeFileSync(
        join(repo, "plans", "late.md"),
        "# Late\n\n## Building, 26 October 2026, session abcdef12-0000\n\nPlan only, 26 October 2026, for Javi.\n",
      );
      const taken = tool("Edit", { file_path: join(repo, "plans", "late.md") });
      expect(taken).toContain('"permissionDecision":"deny"');
      expect(taken).toContain("the plan is the executor's now");
      expect(taken).toContain("plans/late.md was taken by session abcdef12 on 26 October 2026");
      // The state and the rule's heading in the agent file, nothing restated.
      expect(taken).toContain('(your agent file, \\"A change to a taken plan\\")');
      expect(taken).not.toContain("For the assistant's chat");
      writeFileSync(
        stateFile(id),
        JSON.stringify({ agent: "planner", brief: "plans/late.md", retired: false }),
      );
      const live = tool("Edit", { file_path: join(repo, "plans", "late.md") });
      expect(live).toContain("the plan is the executor's now");
      expect(live).toContain('(your agent file, \\"A change to a taken plan\\")');
      expect(live).not.toContain("For the assistant's chat");
    } finally {
      rmSync(stateFile(id), { force: true });
    }
  });

  it("refuses a retired planner that wrote no plan in one sentence", () => {
    const id = `retired-planner-none-${process.pid}`;
    writeFileSync(
      stateFile(id),
      JSON.stringify({ agent: "planner", brief: "plans/cut-off.md", retired: true, plans: [] }),
    );
    try {
      const out = run(join(here, "plan-queue.mjs"), ["tool"], {
        session_id: id,
        agent_type: "planner",
        tool_name: "Edit",
        tool_input: { file_path: join(repo, "plans", "cut-off.md") },
      });
      expect(JSON.parse(out).hookSpecificOutput.permissionDecisionReason).toBe(
        "This session is retired: its plans are in the queue. Do not plan again; say so, and stop.",
      );
    } finally {
      rmSync(stateFile(id), { force: true });
    }
  });

  it("lets a planner edit any plan it wrote and its sketch folders, and refuses the taken one only", () => {
    const id = `two-plans-${process.pid}`;
    mkdirSync(join(repo, "plans"), { recursive: true });
    put("mine.md", "# Mine\n\nPlan only, 27 October 2026, for Javi.\n");
    put(
      "gone-to-build.md",
      "# Gone\n\n## Building, 27 October 2026, session abcdef12-0000\n\nPlan only, 27 October 2026, for Javi.\n",
    );
    const tool = (file: string) =>
      run(join(here, "plan-queue.mjs"), ["tool"], {
        session_id: id,
        agent_type: "planner",
        tool_name: "Edit",
        tool_input: { file_path: join(repo, "plans", file) },
      });
    try {
      for (const retired of [false, true]) {
        writeFileSync(
          stateFile(id),
          JSON.stringify({
            agent: "planner",
            retired,
            plans: ["plans/mine.md", "plans/gone-to-build.md"],
          }),
        );
        expect(tool("mine.md")).toBe("");
        expect(tool("mine/sketch.svg")).toBe("");
        expect(tool("gone-to-build.md")).toContain("the plan is the executor's now");
      }
      expect(tool("someone-else.md")).toContain(
        String.raw`Only the following is still allowed. For each of this session's plans, plans/mine.md and plans/gone-to-build.md, until an executor starts building that plan: editing it and the files in its folder (with Edit or Write), and running \"plans start\" on it. With no end: running \"plans gh\" commands.`,
      );
      // A follow-up the planner writes itself joins its own plans as it is written.
      writeFileSync(
        stateFile(id),
        JSON.stringify({ agent: "planner", retired: false, plans: ["plans/gone-to-build.md"] }),
      );
      const write = run(join(here, "plan-queue.mjs"), ["tool"], {
        session_id: id,
        agent_type: "planner",
        tool_name: "Write",
        tool_input: {
          file_path: join(repo, "plans", "gone-to-build-follow-up.md"),
          content: "# More\n\nPlan only, 30 October 2026, for Javi.\n",
        },
      });
      expect(write).toBe("");
      expect(JSON.parse(readFileSync(stateFile(id), "utf8")).plans).toEqual([
        "plans/gone-to-build.md",
        "plans/gone-to-build-follow-up.md",
      ]);
      expect(tool("gone-to-build.md")).toContain(
        '(your agent file, \\"A change to a taken plan\\")',
      );
    } finally {
      rmSync(stateFile(id), { force: true });
    }
  });

  // Codex, 27 October: the brief named at Stop is the one in hand, so its plan joins the list.
  it("records the plan a planner writes over the brief its Stop hook named", () => {
    const id = `continuing-${process.pid}`;
    put("first-plan.md", "# First\n\nPlan only, 27 October 2026, for Javi.\n");
    put("next-brief.md", brief("27 October 2026"));
    writeFileSync(
      stateFile(id),
      JSON.stringify({
        agent: "planner",
        brief: "plans/first-plan.md",
        plans: [],
        handed: ["plans/first-plan.md"],
      }),
    );
    const env = {
      WORKFLOW_LIVE: JSON.stringify([
        { sessionId: id, name: "Planner 9", kind: "background", cwd: repo },
      ]),
    };
    const stop = () =>
      run(join(here, "plan-queue.mjs"), ["stop"], { session_id: id, agent_type: "planner" }, env);
    const releaseHeld = executorHeld();
    try {
      const said = stop();
      expect(said).toContain('"decision":"block"');
      const named = /can take it: (plans\/[^\s]+\.md) \(/.exec(said)![1];
      let state = JSON.parse(readFileSync(stateFile(id), "utf8"));
      expect(state.plans).toEqual(["plans/first-plan.md"]);
      expect(state.brief).toBe(named);
      // The plan is written over the brief, its Planning line gone, before the next Stop.
      writeFileSync(join(repo, named), "# Next\n\nPlan only, 27 October 2026, for Javi.\n");
      stop();
      state = JSON.parse(readFileSync(stateFile(id), "utf8"));
      expect(state.plans).toEqual(["plans/first-plan.md", named]);
    } finally {
      releaseHeld();
      rmSync(stateFile(id), { force: true });
    }
  });

  // Two planners never plan one brief.
  it("never names at a stop a brief sent by message to another live planner, and names it at the holder's", () => {
    const id = `stopping-${process.pid}`;
    const holder = `holding-${process.pid}`;
    const files = [id, holder].map((one) => stateFile(one));
    const deferred = join(repo, ".claude", "handed.deferred");
    put("own-plan.md", "# Own\n\nPlan only, 6 November 2026, for Javi.\n");
    put("sent-brief.md", brief("6 November 2026"));
    const fresh = () => {
      for (const file of files)
        writeFileSync(
          file,
          JSON.stringify({
            agent: "planner",
            brief: "plans/own-plan.md",
            plans: [],
            handed: ["plans/own-plan.md"],
          }),
        );
    };
    const env = {
      WORKFLOW_LIVE: JSON.stringify([
        { sessionId: id, name: "Planner 9", kind: "background", cwd: repo },
        { sessionId: holder, name: "Planner 10", kind: "background", cwd: repo },
      ]),
    };
    const stop = (session: string) =>
      run(
        join(here, "plan-queue.mjs"),
        ["stop"],
        { session_id: session, agent_type: "planner" },
        env,
      );
    const named = (said: string) => /can take it: (plans\/[^\s]+\.md) \(/.exec(said)?.[1] || "";
    const releaseHeld = executorHeld();
    try {
      fresh();
      const first = named(stop(id));
      expect(first).not.toBe("");
      // The brief it would name is sent by message to the other planner.
      writeFileSync(
        deferred,
        JSON.stringify({
          until: Date.now() + ANSWER_WINDOW,
          pid: null,
          paths: [first],
          leases: {
            [first]: {
              until: Date.now() + ANSWER_WINDOW,
              why: "handed to Planner 10 [holding-] at 10:25 by message",
              holder,
              held: true,
            },
          },
        }),
      );
      fresh();
      expect(named(stop(id))).not.toBe(first);
      // The planner it was sent to takes it.
      fresh();
      expect(named(stop(holder))).toBe(first);
    } finally {
      releaseHeld();
      for (const file of [...files, deferred]) rmSync(file, { force: true });
    }
  });

  it(
    "a planner's stop that retires it starts the next on the brief leased to it, and leaves it no lease",
    { timeout: 60_000 },
    () => {
      const dir = fixture("Leased");
      const id = "a1b2c3d4-bbbb-4000-8000-000000000000";
      const claude = fakeClaude(dir, { prefix: "leased" });
      const rows = join(dir, "rows.json");
      writeFileSync(
        rows,
        JSON.stringify([
          {
            sessionId: id,
            name: "Leased Planner 4",
            kind: "background",
            status: "busy",
            pid: 1,
            cwd: dir,
          },
        ]),
      );
      // An executor holds the lock, so no stop starts one.
      writeFileSync(
        join(dir, ".claude", "executor.1.lock"),
        JSON.stringify({ sessionId: "held", pid: process.pid, released: false }),
      );
      const write = (file: string, text: string, minutes: number) => {
        const at = new Date(Date.now() - minutes * 60_000);
        writeFileSync(join(dir, "plans", file), text);
        utimesSync(join(dir, "plans", file), at, at);
      };
      write("own.md", "# Own\n\nPlan only, 6 November 2026, for Javi.\n", 30);
      write("older.md", brief("6 November 2026"), 20);
      write("newer.md", brief("6 November 2026"), 10);
      const deferred = join(dir, ".claude", "handed.deferred");
      const until = Date.now() + ANSWER_WINDOW;
      writeFileSync(
        deferred,
        JSON.stringify({
          until,
          pid: null,
          paths: ["plans/older.md"],
          leases: {
            "plans/older.md": {
              until,
              why: "handed to Leased Planner 4 [a1b2c3d4] at 10:25 by message",
              holder: id,
              held: true,
            },
          },
        }),
      );
      const transcript = join(dir, "transcript.jsonl");
      transcriptAt(transcript, 400_000);
      writeFileSync(
        stateFile(id),
        JSON.stringify({ agent: "planner", brief: "plans/own.md", plans: ["plans/own.md"] }),
      );
      try {
        const said = run(
          join(here, "plan-queue.mjs"),
          ["stop"],
          { session_id: id, agent_type: "planner", transcript_path: transcript, cwd: dir },
          {
            WORKFLOW_ROOT: dir,
            CLAUDE_PROJECT_DIR: dir,
            WORKFLOW_CLAUDE: claude,
            WORKFLOW_LIVE: "",
            WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
            WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
          },
        );
        expect(said).toContain("Retired: its context is 400k tokens");
        expect(said).toContain("was started on: plans/older.md");
        const { leases } = JSON.parse(readFileSync(deferred, "utf8"));
        const fresh = JSON.parse(readFileSync(rows, "utf8")).find(
          (row: { sessionId: string }) => row.sessionId !== id,
        );
        expect(leases["plans/older.md"]).toMatchObject({ holder: fresh.sessionId, by: "start" });
        expect(
          Object.values(leases).map((one) => (one as { holder: string }).holder),
        ).not.toContain(id);
      } finally {
        // The lease's timer, which may have ended by itself.
        try {
          process.kill(JSON.parse(readFileSync(deferred, "utf8")).pid);
        } catch {
          // None is running.
        }
        rmSync(stateFile(id), { force: true });
      }
    },
  );

  it("a planner's stop never names a twin brief", () => {
    const id = `twin-stop-${process.pid}`;
    const twin = (other: string) =>
      brief("25 October 2026", `\nTwin: plans/${other}.md, planned apart.\n`);
    put("twin-own-plan.md", "# Own\n\nPlan only, 6 November 2026, for Javi.\n");
    put("apart-a.md", twin("apart-b"));
    put("apart-b.md", twin("apart-a"));
    const env = {
      WORKFLOW_LIVE: JSON.stringify([
        { sessionId: id, name: "Planner 9", kind: "background", cwd: repo },
      ]),
    };
    const stop = () => {
      writeFileSync(
        stateFile(id),
        JSON.stringify({
          agent: "planner",
          brief: "plans/twin-own-plan.md",
          plans: [],
          handed: ["plans/twin-own-plan.md"],
        }),
      );
      return run(
        join(here, "plan-queue.mjs"),
        ["stop"],
        { session_id: id, agent_type: "planner" },
        env,
      );
    };
    const named = (said: string) => /can take it: (plans\/[^\s]+\.md) \(/.exec(said)?.[1] || "";
    const releaseHeld = executorHeld();
    try {
      expect(named(stop())).not.toMatch(/apart-[ab]\.md/);
      // The same briefs with no Twin line: the oldest is named.
      put("apart-a.md", brief("25 October 2026"));
      put("apart-b.md", brief("25 October 2026"));
      expect(named(stop())).toBe("plans/apart-a.md");
    } finally {
      releaseHeld();
      for (const name of ["twin-own-plan.md", "apart-a.md", "apart-b.md"])
        rmSync(join(plansDir(), name), { force: true });
      rmSync(stateFile(id), { force: true });
    }
  });

  it("a planner started on a twin is told to plan apart", () => {
    const id = `twin-prompt-${process.pid}`;
    const twin = (other: string) =>
      brief("6 November 2026", `\nTwin: plans/${other}.md, planned apart.\n`);
    put("apart-p-a.md", twin("apart-p-b"));
    put("apart-p-b.md", twin("apart-p-a"));
    writeFileSync(stateFile(id), JSON.stringify({ agent: "planner", plans: [] }));
    try {
      const out = run(
        join(here, "plan-queue.mjs"),
        ["prompt"],
        {
          session_id: id,
          agent_type: "planner",
          prompt: "Plan plans/apart-p-a.md: it is a brief.",
        },
        { WORKFLOW_LIVE: "[]" },
      );
      const context = JSON.parse(out).hookSpecificOutput.additionalContext;
      expect(context).toContain(
        "plans/apart-p-a.md is one of two copies of one brief, planned apart: another planner is planning the other copy, plans/apart-p-b.md, and neither of you sees the other's work. Do not open plans/apart-p-b.md, the folder plans/apart-p-b/ or that planner's chat, and send that planner no message. You write your plan into plans/apart-p-a.md, in place of the brief: keep the line \"Twin: plans/apart-p-b.md, planned apart.\" in the plan, where the brief has it. Once your plan is written, run plans start on it as you would on any plan; the answer will be that the plan is held, which means not built until Javi has chosen one of the two plans. If the plan has an Issue line, post nothing on that issue until Javi has chosen.",
      );
    } finally {
      for (const name of ["apart-p-a.md", "apart-p-b.md"])
        rmSync(join(plansDir(), name), { force: true });
      rmSync(stateFile(id), { force: true });
    }
  });

  it("says a plan is taken by a Building, Built, Handing over or Resumed line", () => {
    const head = "# X\n\nPlan only, 26 October 2026, for Javi.\n\n";
    expect(planTaken(`# X\n\n## Building, 26 October 2026, session a\n\n${head}`)).toBe(true);
    expect(planTaken(`${head}## Built, 26 October 2026\n\nCommit 1234abcd.\n`)).toBe(true);
    expect(planTaken(`# X\n\n## Handing over, 26 October 2026\n\nStep in hand: 2\n`)).toBe(true);
    expect(planTaken(`# X\n\n## Resumed, 26 October 2026, session a, at step 2\n`)).toBe(true);
    expect(planTaken(head)).toBe(false);
    // Every plan has its own "Building it" section, which is not an executor's line.
    expect(planTaken(`${head}## Building it\n\nOne branch.\n\n## Built-in parts\n`)).toBe(false);
    expect(planTaken("# B\n\nBrief for the planner, 26 October 2026.\n")).toBe(false);
    expect(planTaken("")).toBe(false);
  });

  it("names who took a plan: the live executor, the session, or the built commit", () => {
    const building = "# X\n\n## Building, 26 October 2026, session b92bfc2b-9684\n";
    const live = [{ sessionId: "b92bfc2b-9684", name: "Executor 5" }];
    expect(whoTook(building, live)).toBe("Executor 5 [b92bfc2b] on 26 October 2026");
    expect(whoTook(building, [])).toBe("session b92bfc2b on 26 October 2026");
    // A short line names the live executor too.
    const short = "# X\n\n## Building, 26 October 2026, session b92bfc2b\n";
    expect(whoTook(short, live)).toBe("Executor 5 [b92bfc2b] on 26 October 2026");
    expect(
      whoTook(
        "# X\n\nPlan only, 26 October 2026, for Javi.\n\n## Built, 26 October 2026\n\nBranch x, commit 1234abcd on `test`.\n",
      ),
    ).toBe("built, commit 1234abcd");
    expect(whoTook("# X\n\nPlan only, 26 October 2026.\n")).toBe("");
    expect(
      whoTook(
        "# X\n\nPlan only, 26 October 2026, for Javi.\n\n## Built, 28 October 2026\n\nPull request #21 (https://github.com/o/r/pull/21) to test from branch x, commit 61c4a812; open.\n",
      ),
    ).toBe("built, pull request #21");
    // A fix pushed straight, and a topic waiting.
    const head = "# X\n\nPlan only, 30 October 2026, for Javi.\n\n## Built, 30 October 2026\n\n";
    expect(
      whoTook(`${head}Pushed straight to test as a fix, commit 61c4a812; checks.yml green.\n`),
    ).toBe("built, straight to test");
    // The branch the Built line names, not the project file's today.
    expect(
      whoTook(`${head}Pushed straight to main as a fix, commit 61c4a812; no run to read.\n`),
    ).toBe("built, straight to main");
    expect(
      whoTook(
        `${head}On topic pictures, commit 61c4a812, branch pushed; its pull request waits.\n`,
      ),
    ).toBe("built, on topic pictures");
  });

  it("tells a planner where each of its plans stands", () => {
    const head = "# X\n\nPlan only, 26 October 2026, for Javi.\n";
    const texts: Record<string, string> = {
      "plans/own.md": head,
      "plans/taken.md": `# X\n\n## Building, 26 October 2026, session abcdef12\n${head}`,
      "plans/built.md": `${head}\n## Built, 26 October 2026\n\nCommit 1234abcd.\n`,
      "plans/dropped.md": `${head}\n## Dropped, 30 October 2026\n\nDropped on Javi's word: #31 already decides it.\n`,
      "plans/gone.md": "",
    };
    const said = plannerContext(
      { plans: Object.keys(texts), retired: false },
      null,
      (path) => texts[path],
    );
    // One line per plan, the state alone.
    const lines = said.split("\n");
    expect(lines).toHaveLength(5);
    expect(lines).toContain("plans/own.md is in the queue and still yours.");
    expect(lines).toContain(
      "plans/taken.md was taken by session abcdef12 on 26 October 2026: it is the executor's.",
    );
    expect(said).toContain("plans/built.md is built, commit 1234abcd");
    expect(lines).toContain("plans/dropped.md is dropped (30 October 2026): nothing to build.");
    expect(lines).toContain("plans/gone.md is no longer in plans/.");
    for (const line of lines) expect(line.length).toBeLessThan(160);
    expect(said).not.toContain("This session may take the next brief");
    expect(said).not.toContain("a follow-up plan you write yourself");
    const retired = plannerContext({ plans: ["plans/own.md"], retired: true }, null, () => head);
    expect(retired).toBe(
      "plans/own.md is in the queue and still yours.\nThis session is retired: it plans nothing more.",
    );
  });

  // The follow-up a planner writes itself is its own.
  it("adds a new plan a planner writes to its own, never a brief and never when retired", () => {
    const plan = "# Y\n\nPlan only, 30 October 2026, for Javi; the executor builds it.\n";
    const brief = "# Z\n\nBrief for the planner, 30 October 2026, by the assistant with Javi.\n";
    const state = { plans: ["plans/x.md"], brief: "", retired: false };
    expect(noteWritten(state, "plans/x-follow-up.md", plan)).toMatchObject({
      plans: ["plans/x.md", "plans/x-follow-up.md"],
    });
    expect(noteWritten(state, "plans/z.md", brief)).toBe(state);
    expect(noteWritten(state, "plans/x.md", plan)).toBe(state);
    expect(noteWritten(state, "", plan)).toBe(state);
    const retired = { ...state, retired: true };
    expect(noteWritten(retired, "plans/x-follow-up.md", plan)).toBe(retired);
  });

  it("stops the queue's retired planner of a taken plan, and no other chat", () => {
    const live = [
      { sessionId: "p2", name: "Planner 2", kind: "background" },
      { sessionId: "p4", name: "Planner 4", kind: "background" },
      { sessionId: "pj", name: "Planner", kind: "interactive" },
    ];
    const states: Record<string, object> = {
      p2: { agent: "planner", retired: true, plans: ["plans/x.md"] },
      p4: { agent: "planner", retired: true, plans: ["plans/y.md"] },
      pj: { agent: "planner", retired: true, plans: ["plans/x.md"] },
    };
    const stopped: string[] = [];
    const written: Record<string, { stopAsked?: number }> = {};
    const options = {
      stateFor: (id: string) => ({ ...states[id], ...written[id] }),
      stop: (id: string) => stopped.push(id),
      write: (path: string, value: object) => {
        written[basename(path).replace(/^workflow-queue-|\.json$/g, "")] = value;
      },
      now: 1_000_000,
    };
    stopPlannersOn("plans/x.md", live, options);
    expect(stopped).toEqual(["p2"]);
    // Asked once: the executor's sweep on its next stop does not ask again.
    stopPlannersOn("plans/x.md", live, options);
    expect(stopped).toEqual(["p2"]);
  });

  it("stops a retired planner only when every plan of its own is taken", () => {
    const live = [{ sessionId: "p7", name: "Planner 7", kind: "background" }];
    const taken = "# A\n\n## Building, 27 October 2026, session e\n";
    const own = "# B\n\nPlan only, 27 October 2026.\n";
    const run = (state: object, b: string) => {
      const stopped: string[] = [];
      stopPlannersOn("plans/a.md", live, {
        stateFor: () => state as never,
        textOf: (path: string) => (path === "plans/a.md" ? taken : b),
        stop: (id: string) => stopped.push(id),
        write: () => {},
        now: 1,
      });
      return stopped;
    };
    const two = { agent: "planner", plans: ["plans/a.md", "plans/b.md"] };
    expect(run({ ...two, retired: true }, own)).toEqual([]);
    expect(run({ ...two, retired: true }, taken)).toEqual(["p7"]);
    // A plan dropped on Javi's word is done with, as a taken one is.
    const dropped = `${own}\n## Dropped, 30 October 2026\n\nDropped on Javi's word: #31 already decides it.\n`;
    expect(run({ ...two, retired: true }, dropped)).toEqual(["p7"]);
    const sweep: string[] = [];
    stopTakenPlanners(live, {
      stateFor: () => ({ ...two, retired: true }) as never,
      textOf: (path: string) => (path === "plans/a.md" ? dropped : taken),
      stop: (id: string) => sweep.push(id),
      write: () => {},
      now: 1,
    });
    expect(sweep).toEqual(["p7"]);
    // An unretired planner is the warm context the next brief goes to.
    expect(run({ ...two, retired: false }, taken)).toEqual([]);
  });

  it("stops the retired planners when the next planner starts, and no one else", () => {
    const live = [
      { sessionId: "r1", name: "Planner 2", kind: "background" },
      { sessionId: "r2", name: "Planner 3", kind: "background" },
      { sessionId: "a1", name: "Planner 4", kind: "background" },
      { sessionId: "j1", name: "Planner", kind: "interactive" },
    ];
    const states: Record<string, object> = {
      r1: { agent: "planner", retired: true },
      r2: { agent: "planner", retired: true },
      a1: { agent: "planner" },
      j1: { agent: "planner", retired: true },
    };
    const stopped: string[] = [];
    stopRetiredPlanners(live, {
      except: "r2",
      stateFor: (id: string) => states[id] as never,
      stop: (id: string) => stopped.push(id),
    });
    expect(stopped).toEqual(["r1"]);
  });

  it("sweeps the retired planners whose plan is taken, by the hook's own rule", () => {
    const live = [
      { sessionId: "p5", name: "Planner 5", kind: "background" },
      { sessionId: "p6", name: "Planner 6", kind: "background" },
    ];
    const states: Record<string, object> = {
      p5: { agent: "planner", retired: true, plans: ["plans/a.md"] },
      p6: { agent: "planner", retired: true, plans: ["plans/b.md"] },
    };
    const texts: Record<string, string> = {
      "plans/a.md": "# A\n\n## Building, 26 October 2026, session e\n\n## Building it\n",
      "plans/b.md": "# B\n\nPlan only, 26 October 2026.\n\n## Building it\n",
    };
    const stopped: string[] = [];
    stopTakenPlanners(live, {
      stateFor: (id: string) => states[id] as never,
      textOf: (path: string) => texts[path],
      stop: (id: string) => stopped.push(id),
      write: () => {},
      now: 1,
    });
    expect(stopped).toEqual(["p5"]);
  });

  it("stops a retired planner when its executor writes the Building line", () => {
    const executor = `executor-wrote-${process.pid}`;
    const planner = `planner-wrote-${process.pid}`;
    const plannerState = stateFile(planner);
    const log = join(repo, ".claude", "stops.log");
    mkdirSync(join(repo, ".claude"), { recursive: true });
    mkdirSync(join(repo, "plans"), { recursive: true });
    rmSync(log, { force: true });
    writeFileSync(
      plannerState,
      JSON.stringify({ agent: "planner", retired: true, plans: ["plans/taken.md"] }),
    );
    writeFileSync(
      join(repo, "plans", "taken.md"),
      `# T\n\n## Building, 26 October 2026, session ${executor}\n\nPlan only, 26 October 2026.\n`,
    );
    const env = {
      WORKFLOW_STOP_LOG: log,
      WORKFLOW_LIVE: JSON.stringify([
        { sessionId: planner, id: "bg-planner", name: "Planner 2", kind: "background", cwd: repo },
      ]),
    };
    const wrote = (file: string) =>
      run(
        join(here, "plan-queue.mjs"),
        ["wrote"],
        {
          session_id: executor,
          agent_type: "executor",
          tool_name: "Edit",
          tool_input: { file_path: join(repo, file) },
        },
        env,
      );
    try {
      expect(wrote("docs/editor.md")).toBe("");
      expect(existsSync(log)).toBe(false);
      expect(wrote("plans/taken.md")).toBe("");
      expect(readFileSync(log, "utf8")).toBe("bg-planner\n");
    } finally {
      rmSync(plannerState, { force: true });
      rmSync(log, { force: true });
    }
  });

  it("names the chats on an older Claude Code, and nothing when all match", () => {
    const rows = [
      { sessionId: "4bc43b44-0000", name: "Planner", pid: 1 },
      { sessionId: "14efb0df-0000", name: "project-b4", pid: 2 },
      { sessionId: "049920c4-0000", name: "Executor 4", pid: 3 },
      { sessionId: "deadbeef-0000", name: "Gone", pid: 4 },
    ];
    const versions: Record<number, string> = { 1: "2.1.306", 2: "2.1.306", 3: "2.1.310", 4: "" };
    const versionOf = (pid?: number) => versions[pid ?? 0] ?? "";
    expect(versionLine(rows, { installed: "2.1.310", versionOf })).toBe(
      "Claude Code 2.1.310 is installed; Planner [4bc43b44] and project-b4 [14efb0df] run 2.1.306: a chat picks the new version up when it is restarted (claude --resume <id>).",
    );
    expect(versionLine(rows.slice(2), { installed: "2.1.310", versionOf })).toBe("");
  });
});
