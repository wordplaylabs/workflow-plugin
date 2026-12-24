import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { here, made, stateFile, fakeClaude, withOrigin } from "./helpers";

/**
 * **Ready plans never wait with no executor** (plans/executor-takes-next-
 * ready-plan.md, part 2): a planner's or an assistant's stop, or the end
 * timer, starts one when plans are ready and none is alive, under the cheap
 * gate and the marker. A stub \`claude\` stands in: \`agents --json\` from a
 * file, \`--bg\` adds its row, and every call is logged, so a gate that reads
 * no sessions is seen to read none.
 */
describe("ready plans reach an executor", () => {
  const project = (name: string) => {
    const dir = mkdtempSync(join(tmpdir(), `queue-net-${name.toLowerCase()}-`));
    made.push(dir);
    execFileSync("git", ["init", "-q"], { cwd: dir });
    withOrigin(dir);
    mkdirSync(join(dir, ".claude"));
    mkdirSync(join(dir, "plans"));
    writeFileSync(join(dir, ".claude", "workflow.md"), `---\nname: ${name}\nbranch: test\n---\n`);
    for (const x of ["a", "b"])
      writeFileSync(
        join(dir, "plans", `${x}.md`),
        `# ${x}\n\nPlan only, 6 November 2026, for Javi.\n`,
      );
    const rows = join(dir, "rows.json");
    const calls = join(dir, "calls.log");
    const script = fakeClaude(dir, { prefix: "net", calls });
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
    const queue = (args: string[], input: object = {}, extra: Record<string, string> = {}) =>
      execFileSync("node", [join(here, "plan-queue.mjs"), ...args], {
        input: JSON.stringify(input),
        encoding: "utf8",
        env: { ...env, ...extra },
      });
    const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");
    return {
      dir,
      rows,
      queue,
      calls: () => read(calls),
      started: () =>
        read(starts)
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line)),
    };
  };
  const ownerStop = { session_id: "a0000000-0000-0000-0000-000000000000", agent_type: "assistant" };
  const why = "Plans were ready and no executor was alive.";

  it("a planner's stop with nothing of its own to do starts one", { timeout: 30_000 }, () => {
    const net = project("Plain");
    const id = "p7000000-0000-0000-0000-000000000000";
    writeFileSync(stateFile(id), JSON.stringify({ agent: "planner", plans: ["plans/a.md"] }));
    try {
      const said = net.queue(["stop"], { session_id: id, agent_type: "planner" });
      expect(JSON.parse(said).hookSpecificOutput.additionalContext).toContain(
        "Plain Executor 1 (lab) was started on: plans/a.md, in executor-1.",
      );
      expect(net.started()).toEqual([
        expect.objectContaining({
          name: "Plain Executor 1 (lab)",
          paths: ["plans/a.md"],
          why,
        }),
      ]);
      expect(existsSync(join(net.dir, ".claude", "executor.starting"))).toBe(false);
    } finally {
      rmSync(stateFile(id), { force: true });
    }
  });

  it("the owner's own assistant chat's stop starts one", { timeout: 30_000 }, () => {
    const net = project("Owner");
    const said = net.queue(["stop"], ownerStop);
    expect(JSON.parse(said).hookSpecificOutput.additionalContext).toContain(
      "Owner Executor 1 (lab) was started on: plans/a.md, in executor-1.",
    );
    expect(net.started()).toEqual([expect.objectContaining({ why })]);
  });

  it(
    "the end timer ending an idle executor with a ready plan starts one",
    { timeout: 30_000 },
    () => {
      const net = project("Timer");
      const exec = "e7000000-0000-0000-0000-000000000000";
      writeFileSync(
        net.rows,
        JSON.stringify([
          {
            sessionId: exec,
            id: "bg-t",
            name: "Timer Executor 1 (lab)",
            kind: "background",
            state: "done",
            status: "idle",
            cwd: net.dir,
          },
        ]),
      );
      writeFileSync(
        join(net.dir, ".claude", "executor.1.lock"),
        JSON.stringify({ sessionId: exec, pid: process.pid, released: false }),
      );
      try {
        expect(net.queue(["end", "--timer", String(Date.now() - 1), exec])).toBe("");
        expect(net.started()).toEqual([
          expect.objectContaining({
            name: "Timer Executor 2 (lab)",
            paths: ["plans/a.md"],
            why,
          }),
        ]);
      } finally {
        rmSync(stateFile(exec), { force: true });
      }
    },
  );

  // Codex C1 to C3 and the plan review: a stale marker is reclaimed, a lock
  // with no pid and a dead session's Building line are judged by the
  // sessions, and a stop where nothing was waiting after all says nothing.
  it(
    "reclaims a stale marker, and judges a pid-less lock and a dead session's Building line by the sessions",
    { timeout: 60_000 },
    () => {
      const stale = project("Stale");
      const marker = join(stale.dir, ".claude", "executor.starting");
      writeFileSync(marker, `${Date.now() - 3 * 60_000} 1`);
      expect(stale.queue(["stop"], ownerStop)).toContain("Stale Executor 1 (lab) was started on");
      expect(existsSync(marker)).toBe(false);

      const pidless = project("Pidless");
      writeFileSync(
        join(pidless.dir, ".claude", "executor.1.lock"),
        JSON.stringify({ sessionId: "gone", pid: null, released: false }),
      );
      expect(pidless.queue(["stop"], ownerStop)).toContain(
        "Pidless Executor 1 (lab) was started on",
      );

      const dead = project("Dead");
      for (const x of ["a", "b"]) rmSync(join(dead.dir, "plans", `${x}.md`));
      const building = (id: string) =>
        `# A\n\n## Building, 6 November 2026, session ${id}\n\nPlan only, 6 November 2026, for Javi.\n`;
      writeFileSync(join(dead.dir, "plans", "a.md"), building("d0000000-dead"));
      expect(dead.queue(["stop"], ownerStop)).toContain(
        "Dead Executor 1 (lab) was started on: plans/a.md, in executor-1.",
      );

      // The Building line's session alive, with the lock released: nothing waits, nothing is said.
      const alive = project("Alive");
      for (const x of ["a", "b"]) rmSync(join(alive.dir, "plans", `${x}.md`));
      writeFileSync(join(alive.dir, "plans", "a.md"), building("b0000000-live"));
      writeFileSync(
        alive.rows,
        JSON.stringify([
          {
            sessionId: "b0000000-live",
            name: "Alive Executor 1 (lab)",
            kind: "background",
            status: "busy",
            cwd: alive.dir,
          },
        ]),
      );
      expect(alive.queue(["stop"], ownerStop)).toBe("");
      expect(alive.started()).toEqual([]);
    },
  );

  it("starts nothing and reads no sessions beside a live lock, paused, while another hook starts one, deferred or asking", () => {
    const net = project("Held");
    const lock = join(net.dir, ".claude", "executor.1.lock");
    writeFileSync(lock, JSON.stringify({ sessionId: "live", pid: process.pid, released: false }));
    expect(net.queue(["stop"], ownerStop)).toBe("");
    rmSync(lock);
    const pause = join(net.dir, ".claude", "executor.pause");
    writeFileSync(pause, JSON.stringify({ at: "23:10" }));
    expect(net.queue(["stop"], ownerStop)).toBe("");
    rmSync(pause);
    const marker = join(net.dir, ".claude", "executor.starting");
    writeFileSync(marker, String(Date.now() - 60_000));
    expect(net.queue(["stop"], ownerStop)).toBe("");
    expect(existsSync(marker)).toBe(true);
    rmSync(marker);
    // A start already deferred to the reset, and plans whose planner is asking (/code-review).
    const deferred = join(net.dir, ".claude", "executor.deferred");
    writeFileSync(deferred, JSON.stringify({ until: Date.now() + 60 * 60_000, pid: 1, paths: [] }));
    expect(net.queue(["stop"], ownerStop)).toBe("");
    rmSync(deferred);
    writeFileSync(
      join(net.dir, ".claude", "asking.deferred"),
      JSON.stringify({
        until: Date.now() + 30 * 60_000,
        pid: null,
        paths: ["plans/a.md", "plans/b.md"],
      }),
    );
    expect(net.queue(["stop"], ownerStop)).toBe("");
    expect(net.calls()).toBe("");
    expect(net.started()).toEqual([]);
  });
});
