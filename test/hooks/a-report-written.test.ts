import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { here, temp, stateFile, fixture, queueStub } from "./helpers";

// plans/cross-project-assistant-opens.md: a message for another project's
// plans/report-wakes-assistant.md: a file a job writes tells the open assistant chat.
describe("a report written", () => {
  const { socks, chat, project, queue, linesOf, sent, quietProject, launchesOf, freshOf, stopsOf } =
    queueStub("reports-claude-");
  const at = (h: number, m = 0, s = 0) => new Date(2026, 10, 29, h, m, s).getTime();
  const clock = (t: number) => new Date(t).toTimeString().slice(0, 5);
  const KEY = 'reports:\n  prompt: /read-report\n  paths:\n    - "runs/**/report.md"\n';
  const NOTHING = "Reports: no file the reports key names was written since the last look.";
  const SPENT = "the chat is told of them with the next file the reports key names that is written";
  /** A file at `path` in the checkout, its modification time `t`. */
  const write = (dir: string, path: string, t: number) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), "# Report\n");
    utimesSync(join(dir, path), t / 1000, t / 1000);
  };
  const record = (dir: string) => {
    const file = join(dir, ".claude", "assistant.reports.json");
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  };
  const timers = (dir: string) =>
    linesOf(join(dir, "stops.log")).filter((line) => line.startsWith("reports at "));
  const look = (dir: string, now: number, extra: Record<string, string> = {}) =>
    queue(dir, ["reports"], now, extra);
  const first = (said: string) => said.split("\n")[0];
  const told = (dir: string, files: string) =>
    `Reports: Runs Assistant [${chat(dir).sessionId.slice(0, 8)}] was told of ${files}.`;
  const session = (dir: string, now: number, id = "reports-s1") =>
    queue(dir, ["session"], now, {
      INPUT: JSON.stringify({ session_id: id, source: "startup", hook_event_name: "SessionStart" }),
    });
  const reportsLineOf = (dir: string, now: number) =>
    queue(dir, ["list"], now)
      .split("\n")
      .find((line) => line.startsWith("The reports key: "));

  it("a file written after the key is read is told once", { timeout: 90_000 }, () => {
    const dir = project(KEY);
    expect(first(look(dir, at(9)))).toBe(NOTHING);
    expect(record(dir).since).toBe(at(9));
    write(dir, "runs/a/report.md", at(9, 2));
    expect(first(look(dir, at(9, 7)))).toBe(told(dir, "runs/a/report.md"));
    expect(sent(dir)).toHaveLength(1);
    const text = sent(dir)[0].split("\n");
    expect(text.slice(0, 3)).toEqual([
      `Recipient: uds:${join(socks, "111.sock")}`,
      "Text:",
      "Report: runs/a/report.md.",
    ]);
    expect(text[3]).toBe(
      `From this project's queue, not a person: the file named on the line above was written at 09:02 on 29 November, and a path under the project file's \`reports\` key matches it. Read "The daily prompt" in ${join(here, "..", "docs", "handing-on.md")} and do as it says of a \`Report:\` line.`,
    );
    // A chat the queue has not seen run the assistant's agent: the daily prompt's line for it.
    expect(text[4]).toContain('If your instructions hold no heading "What crosses chats"');
    expect(record(dir).told).toEqual({ "runs/a/report.md": at(9, 2) });
    // The next look: nothing.
    expect(first(look(dir, at(9, 14)))).toBe(NOTHING);
    expect(sent(dir)).toHaveLength(1);
    // Written again: told again.
    write(dir, "runs/a/report.md", at(9, 15));
    expect(first(look(dir, at(9, 21)))).toBe(told(dir, "runs/a/report.md"));
    expect(sent(dir)).toHaveLength(2);
  });

  it("a file there before the key was read is not told", { timeout: 60_000 }, () => {
    const dir = project(KEY);
    write(dir, "runs/a/report.md", at(8, 50));
    expect(first(look(dir, at(9)))).toBe(NOTHING);
    expect(first(look(dir, at(9, 7)))).toBe(NOTHING);
    expect(sent(dir)).toHaveLength(0);
    // A path added to the key later starts from when it was added.
    write(dir, "sweeps/a/summary.md", at(9, 8));
    writeFileSync(
      join(dir, ".claude", "workflow.md"),
      `---\nname: Runs\nbranch: test\n${KEY}    - "sweeps/**/summary.md"\n---\n`,
    );
    expect(first(look(dir, at(9, 10)))).toBe(NOTHING);
    write(dir, "sweeps/b/summary.md", at(9, 11));
    expect(first(look(dir, at(9, 17)))).toBe(told(dir, "sweeps/b/summary.md"));
    expect(sent(dir)).toHaveLength(1);
  });

  it("a file still being written waits a minute", { timeout: 60_000 }, () => {
    const dir = project(KEY);
    look(dir, at(9));
    write(dir, "runs/a/report.md", at(9, 6, 30));
    expect(first(look(dir, at(9, 7)))).toBe(
      "Reports: runs/a/report.md was written less than a minute ago; the chat is told once it has stood a minute unchanged.",
    );
    expect(sent(dir)).toHaveLength(0);
    expect(first(look(dir, at(9, 7, 30)))).toBe(told(dir, "runs/a/report.md"));
    expect(sent(dir)).toHaveLength(1);
  });

  it("the files of one look are one message, oldest first", { timeout: 60_000 }, () => {
    const dir = project(KEY);
    look(dir, at(9));
    write(dir, "runs/b/report.md", at(9, 1));
    write(dir, "runs/a/report.md", at(9, 2));
    expect(first(look(dir, at(9, 7)))).toBe(told(dir, "runs/b/report.md and 1 more"));
    expect(sent(dir)).toHaveLength(1);
    const two = sent(dir)[0].split("\n");
    expect(two[2]).toBe("Report: runs/b/report.md.");
    expect(two[3]).toContain(
      "matches it. Other files the key matches, written since the last `Report:` message: runs/a/report.md at 09:02 on 29 November. Read ",
    );
    for (let n = 0; n < 25; n++)
      write(dir, `runs/${String(n).padStart(2, "0")}/report.md`, at(9, 10, n));
    expect(first(look(dir, at(9, 14)))).toBe(told(dir, "runs/00/report.md and 24 more"));
    expect(sent(dir)).toHaveLength(2);
    const many = sent(dir)[1].split("\n");
    expect(many[2]).toBe("Report: runs/00/report.md.");
    expect(many[3]).toContain(
      "written since the last `Report:` message: runs/01/report.md at 09:10 on 29 November; runs/02/report.md",
    );
    expect(many[3]).toContain(
      "runs/19/report.md at 09:10 on 29 November. And 5 more files, not named in this message. Read ",
    );
    expect(many[3]).not.toContain("runs/20/");
  });

  it("with no chat open, or a cold one, a chat is opened on it", { timeout: 90_000 }, () => {
    const dir = project(KEY, []);
    look(dir, at(9));
    write(dir, "runs/a/report.md", at(9, 2));
    expect(look(dir, at(9, 7))).toContain("Reports: Runs Assistant was opened for Javi.");
    const launches = launchesOf(dir);
    expect(launches).toHaveLength(1);
    expect(launches[0].at(-1).split("\n")[0]).toBe("Report: runs/a/report.md.");
    // A chat opened as the assistant has its instructions: no line for one that has not.
    expect(launches[0].at(-1)).not.toContain("What crosses chats");
    expect(record(dir).last).toEqual({
      path: "runs/a/report.md",
      more: 0,
      at: at(9, 7),
      to: "Runs Assistant",
      how: "opened",
    });
    expect(sent(dir)).toHaveLength(0);
    look(dir, at(9, 14));
    expect(launchesOf(dir)).toHaveLength(1);
    // A cold chat: a fresh one is opened in its place, and the cold one sent nothing.
    const { dir: cold, id } = quietProject(KEY, 120);
    look(cold, at(9));
    write(cold, "runs/a/report.md", at(9, 2));
    look(cold, at(9, 7));
    expect(launchesOf(cold)).toHaveLength(1);
    expect(launchesOf(cold)[0].at(-1).split("\n")[0]).toBe("Report: runs/a/report.md.");
    expect(record(cold).last.how).toBe("opened");
    expect(sent(cold)).toHaveLength(0);
    expect(stopsOf(cold)).toContain(id);
    rmSync(stateFile(freshOf(cold)), { force: true });
    rmSync(stateFile(id), { force: true });
  });

  it(
    "a send that fails is tried again, five times at most, and afresh when a file is written",
    { timeout: 180_000 },
    () => {
      const dir = project(KEY);
      const id = chat(dir).sessionId.slice(0, 8);
      const why = "No agent named 'Runs' is reachable";
      look(dir, at(9));
      write(dir, "runs/a/report.md", at(9, 2));
      for (let n = 1; n <= 5; n++) {
        const now = at(9, 7 * n);
        expect(first(look(dir, now, { STUB_FAIL: "1" })), `try ${n}`).toBe(
          `Reports: Runs Assistant [${id}] could not be told of runs/a/report.md: ${why}; ${
            n < 5 ? `to be tried again at ${clock(now + 5 * 60_000)}` : SPENT
          }.`,
        );
        expect(record(dir).tried.tries, `try ${n}`).toBe(n);
      }
      expect(sent(dir)).toHaveLength(5);
      // A sixth look sends nothing.
      expect(first(look(dir, at(9, 42), { STUB_FAIL: "1" }))).toBe(
        `Reports: Runs Assistant [${id}] could not be told of runs/a/report.md: ${why}; ${SPENT}.`,
      );
      expect(sent(dir)).toHaveLength(5);
      // A file written: tried afresh, and the message names both.
      write(dir, "runs/b/report.md", at(9, 43));
      expect(first(look(dir, at(9, 49)))).toBe(told(dir, "runs/a/report.md and 1 more"));
      expect(sent(dir)).toHaveLength(6);
      expect(record(dir).tried).toBeUndefined();
      // A launch that fails, with no chat open, is counted the same way.
      const none = project(KEY, []);
      look(none, at(9));
      write(none, "runs/a/report.md", at(9, 2));
      for (let n = 1; n <= 5; n++) {
        const said = first(look(none, at(9, 7 * n), { STUB_BG_FAIL: "1" }));
        expect(said, `launch ${n}`).toContain(
          "Reports: no assistant chat is open and none could be opened: Runs Assistant was not started: Workspace not trusted",
        );
        expect(said, `launch ${n}`).toContain(
          n < 5
            ? "; to be tried again at "
            : "; one is opened for them with the next file the reports key names that is written.",
        );
      }
      look(none, at(9, 42), { STUB_BG_FAIL: "1" });
      expect(launchesOf(none)).toHaveLength(5);
      // A cold chat whose sends fail: a launch in its place at five looks, then none.
      const { dir: cold, id: coldId } = quietProject(KEY, 120);
      look(cold, at(9));
      write(cold, "runs/a/report.md", at(9, 2));
      for (let n = 1; n <= 6; n++) look(cold, at(9, 7 * n), { STUB_FAIL: "1", STUB_BG_FAIL: "1" });
      expect(launchesOf(cold)).toHaveLength(5);
      expect(sent(cold)).toHaveLength(5);
      rmSync(stateFile(coldId), { force: true });
    },
  );

  it(
    "a path with a space, .git, node_modules and .claude/worktrees are passed over",
    { timeout: 60_000 },
    () => {
      const dir = project('reports:\n  prompt: /read-report\n  paths:\n    - "**/report.md"\n');
      look(dir, at(9));
      for (const path of [
        "runs/a b/report.md",
        ".git/runs/report.md",
        "node_modules/m/report.md",
        ".claude/worktrees/executor-1/runs/report.md",
        "runs/ok/report.md",
      ])
        write(dir, path, at(9, 2));
      // A linked folder is not followed.
      const outside = temp("reports-outside-");
      write(outside, "report.md", at(9, 2));
      symlinkSync(outside, join(dir, "linked"));
      expect(first(look(dir, at(9, 7)))).toBe(told(dir, "runs/ok/report.md"));
      for (const passed of ["a b/", ".git/runs", "node_modules/m", "executor-1/runs", "linked/"])
        expect(sent(dir)[0], passed).not.toContain(passed);
    },
  );

  it("a chat's start, plans and a start arm the look once", { timeout: 90_000 }, () => {
    const dir = project(KEY);
    session(dir, at(9));
    expect(timers(dir)).toEqual([`reports at ${at(9, 5)}`]);
    expect(record(dir)).toMatchObject({ since: at(9), timer: { pid: null, at: at(9, 5) } });
    session(dir, at(9, 1), "reports-s2");
    queue(dir, ["list"], at(9, 2));
    queue(dir, ["start"], at(9, 3));
    expect(timers(dir)).toHaveLength(1);
    // The timer, at a time past: looks as plans reports does, printing nothing.
    // Its wait is by the real clock, so its time is a moment ago.
    write(dir, "runs/a/report.md", at(9, 3));
    expect(queue(dir, ["reports", "--timer", String(Date.now() - 1000)], at(9, 5))).toBe("");
    expect(sent(dir)).toHaveLength(1);
    // A timer over a minute past, as after a suspend, is replaced.
    queue(dir, ["list"], at(9, 7));
    expect(timers(dir).at(-1)).toBe(`reports at ${at(9, 12)}`);
    // A project file that loses the key loses the record.
    const file = join(dir, ".claude", "workflow.md");
    writeFileSync(file, "---\nname: Runs\nbranch: test\n---\n");
    queue(dir, ["list"], at(9, 8));
    expect(record(dir)).toBeNull();
    // Written again, the key starts afresh: a file there already is not told.
    writeFileSync(file, `---\nname: Runs\nbranch: test\n${KEY}---\n`);
    write(dir, "runs/b/report.md", at(9, 8, 30));
    session(dir, at(9, 9), "reports-s3");
    expect(record(dir).since).toBe(at(9, 9));
    expect(first(look(dir, at(9, 15)))).toBe(NOTHING);
    expect(sent(dir)).toHaveLength(1);
  });

  it("a pause holds the look and a resume makes it up", { timeout: 60_000 }, () => {
    const dir = project(KEY);
    session(dir, at(9));
    queue(dir, ["pause"], at(9, 1));
    expect(record(dir).timer).toBeUndefined();
    write(dir, "runs/a/report.md", at(9, 2));
    expect(first(look(dir, at(9, 5)))).toBe(
      "No file is looked for while the queue is paused; the assistant chat is told of one written meanwhile at the first look after the command plans resume is run.",
    );
    session(dir, at(9, 6), "reports-s2");
    expect(timers(dir)).toHaveLength(1);
    expect(sent(dir)).toHaveLength(0);
    queue(dir, ["resume"], at(9, 30));
    expect(timers(dir)).toEqual([`reports at ${at(9, 5)}`, `reports at ${at(9, 35)}`]);
    expect(first(look(dir, at(9, 35)))).toBe(told(dir, "runs/a/report.md"));
    expect(sent(dir)).toHaveLength(1);
  });

  it("plans says what was last told", { timeout: 90_000 }, () => {
    const dir = project(KEY);
    const lead =
      "The reports key: files matching runs/**/report.md are looked for every five minutes";
    expect(reportsLineOf(dir, at(9))).toBe(
      `${lead}, the chat was told of no file yet, next look at 09:05.`,
    );
    write(dir, "runs/a/report.md", at(9, 1));
    write(dir, "runs/b/report.md", at(9, 2));
    look(dir, at(9, 7));
    const toldWords =
      "Runs Assistant was last told at 09:07 on 29 November, of runs/a/report.md and 1 more";
    expect(reportsLineOf(dir, at(9, 8))).toBe(`${lead}, ${toldWords}, next look at 09:12.`);
    write(dir, "runs/c/report.md", at(9, 9));
    look(dir, at(9, 14), { STUB_FAIL: "1" });
    expect(reportsLineOf(dir, at(9, 15))).toBe(
      `${lead}, ${toldWords}, 1 file written that the chat was not told of: No agent named 'Runs' is reachable (1 try), to be tried again at 09:19.`,
    );
    queue(dir, ["pause"], at(9, 16));
    expect(reportsLineOf(dir, at(9, 16))).toBe(
      `${lead}, ${toldWords}, not looked for while the queue is paused.`,
    );
    // Opened for it, the paths cut at sixty characters.
    const opened = project(
      'reports:\n  prompt: /read-report\n  paths:\n    - "runs/**/report.md"\n    - "experiments/a-folder-with-a-long-name/**/final-report.md"\n',
      [],
    );
    look(opened, at(9));
    write(opened, "runs/a/report.md", at(9, 2));
    look(opened, at(9, 7));
    expect(queue(opened, ["list"], at(9, 8))).toContain(
      "The reports key: files matching runs/**/report.md, experiments/a-folder-with-a-long-name/**/… are looked for every five minutes, Runs Assistant was last told at 09:07 on 29 November, of runs/a/report.md, in a chat opened for that message, next look at 09:12.",
    );
    rmSync(stateFile(freshOf(opened)), { force: true });
  });

  it("plans check says a reports key it cannot use", { timeout: 60_000 }, () => {
    const check = (front: string) => {
      const dir = fixture("Runs", front);
      return spawnSync("node", [join(here, "plan-queue.mjs"), "check"], {
        encoding: "utf8",
        env: { ...process.env, CLAUDE_PROJECT_DIR: dir, WORKFLOW_ROOT: dir, WORKFLOW_LIVE: "[]" },
      });
    };
    expect(check(KEY).stdout).not.toContain("reports:");
    const scalar = check("reports: /read-report\n");
    expect(scalar.stdout).toContain(
      'reports: names no prompt and no path; write under reports a "prompt: <prompt>" line, a "paths:" line, and under paths one "- <path>" line for each path',
    );
    expect(scalar.status).toBe(1);
    const bad = check(
      "reports:\n  every: 5\n  paths:\n    - /etc/report.md\n    - runs/../report.md\n",
    );
    for (const line of [
      "reports: names no prompt, so the assistant chat is told of no file",
      "reports: paths: /etc/report.md is no path inside this checkout (the path begins with / or goes up a folder with ..), so no file matches it",
      "reports: paths: runs/../report.md is no path inside this checkout (the path begins with / or goes up a folder with ..), so no file matches it",
      "reports: every is not read; the key takes prompt and paths",
    ])
      expect(bad.stdout, line).toContain(line);
    expect(bad.stdout).not.toContain("names no path");
    expect(bad.status).toBe(1);
    const pathless = check("reports:\n  prompt: /read-report\n");
    expect(pathless.stdout).toContain(
      "reports: names no path, so the assistant chat is told of no file",
    );
    expect(pathless.status).toBe(1);
  });
});
