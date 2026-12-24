import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { measureFile } from "../../plugins/workflow/scripts/cost.mjs";
import {
  ceilingFor,
  reuseInputs,
  REUSE_REFRESH,
  refreshLater,
  costCommand,
  hookRun,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import { here } from "./helpers";

// plans/adaptive-reuse.md, part 1: the inputs measured into a cached summary.
describe("the reuse inputs are cached", () => {
  const session = (agent: string, start: number, turns: number) =>
    [
      JSON.stringify({ type: "agent-setting", agentSetting: `workflow:${agent}` }),
      ...Array.from({ length: turns }, (_, i) =>
        JSON.stringify({
          type: "assistant",
          timestamp: `2026-11-0${1 + i}T10:00:00Z`,
          message: {
            id: `m${i}`,
            model: "claude-opus-5-5",
            usage: {
              input_tokens: 0,
              cache_creation_input_tokens: start + i * 1000,
              output_tokens: 1,
            },
          },
        }),
      ),
      "",
    ].join("\n");

  it("from a hook with no summary reads no transcript, and the ceiling is the default, said so", () => {
    const base = mkdtempSync(join(tmpdir(), "reuse-"));
    try {
      const dir = join(base, "-checkout");
      mkdirSync(dir);
      for (const name of ["a", "b", "c", "d", "e"])
        writeFileSync(join(dir, `${name}.jsonl`), session("executor", 50_000, 3));
      const file = join(base, "reuse", "-checkout.json");
      const reads: string[] = [];
      const read = (path: string) => {
        reads.push(path);
        return measureFile(path);
      };
      for (const mode of ["prompt", "tool", "stop", "wrote"]) {
        const cachedOnly = hookRun(["node", "plan-queue.mjs", mode]);
        expect(cachedOnly).toBe(true);
        const inputs = reuseInputs({ cachedOnly, dir, file, read });
        expect(inputs).toEqual({});
        const verdict = ceilingFor({ kind: "executor", inputs });
        expect(verdict.history).toBe(false);
        expect(verdict.why).toBe("the ceiling of 200k (no history yet: today's numbers)");
      }
      expect(reads).toEqual([]);
      expect(existsSync(file)).toBe(false);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it("from a hook takes a summary older than the hour as it is and reads nothing", () => {
    const base = mkdtempSync(join(tmpdir(), "reuse-"));
    try {
      const dir = join(base, "-checkout");
      mkdirSync(dir);
      writeFileSync(join(dir, "a.jsonl"), session("planner", 30_000, 3));
      const file = join(base, "reuse", "-checkout.json");
      const t0 = Date.parse("2026-11-06T12:00:00Z");
      const measured = reuseInputs({ refresh: true, now: t0, dir, file, read: measureFile });
      writeFileSync(join(dir, "a.jsonl"), session("planner", 30_000, 6));
      writeFileSync(join(dir, "b.jsonl"), session("planner", 40_000, 3));
      let reads = 0;
      const inputs = reuseInputs({
        cachedOnly: hookRun(["node", "plan-queue.mjs", "stop"]),
        now: t0 + 3 * REUSE_REFRESH,
        dir,
        file,
        read: () => (reads++, null),
      });
      expect(reads).toBe(0);
      expect(inputs).toEqual(measured);
      expect(JSON.parse(readFileSync(file, "utf8")).measuredAt).toBe(t0);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it("plans and plans start from the command line measure an hour-old summary and write it", () => {
    for (const mode of [undefined, "list", "start", "cost"])
      expect(hookRun(["node", "plan-queue.mjs", ...(mode ? [mode] : [])])).toBe(false);
    const base = mkdtempSync(join(tmpdir(), "reuse-"));
    try {
      const dir = join(base, "-checkout");
      mkdirSync(dir);
      writeFileSync(join(dir, "a.jsonl"), session("planner", 30_000, 3));
      const file = join(base, "reuse", "-checkout.json");
      const t0 = Date.parse("2026-11-06T12:00:00Z");
      reuseInputs({ refresh: true, now: t0, dir, file, read: measureFile });
      writeFileSync(join(dir, "b.jsonl"), session("planner", 40_000, 3));
      const reads: string[] = [];
      const read = (path: string) => (reads.push(basename(path)), measureFile(path));
      const now = t0 + REUSE_REFRESH + 1;
      const inputs = reuseInputs({
        cachedOnly: hookRun(["node", "x", "start"]),
        now,
        dir,
        file,
        read,
      });
      expect(reads).toEqual(["b.jsonl"]);
      expect(inputs.planner?.sessions).toBe(2);
      expect(JSON.parse(readFileSync(file, "utf8")).measuredAt).toBe(now);

      // `plans` itself, run as the command is: the summary written under the data folder.
      const checkout = join(base, "checkout");
      mkdirSync(join(checkout, ".claude"), { recursive: true });
      execFileSync("git", ["init", "-q"], { cwd: checkout });
      writeFileSync(join(checkout, ".claude", "workflow.md"), "---\nname: Docs\n---\n");
      const projects = join(base, "projects");
      const folder = join(projects, checkout.replace(/[^a-zA-Z0-9]/g, "-"));
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, "a.jsonl"), session("planner", 30_000, 3));
      const data = join(base, "data");
      const env = {
        ...process.env,
        WORKFLOW_ROOT: checkout,
        CLAUDE_PROJECT_DIR: checkout,
        WORKFLOW_PROJECTS: projects,
        WORKFLOW_DATA: data,
        WORKFLOW_LIVE: "[]",
      };
      execFileSync("node", [join(here, "plan-queue.mjs")], {
        cwd: checkout,
        env,
        encoding: "utf8",
      });
      const summary = JSON.parse(
        readFileSync(join(data, "reuse", `${basename(folder)}.json`), "utf8"),
      );
      expect(Object.keys(summary.rows)).toEqual(["a"]);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  describe("a hook refreshes the summary in the background", () => {
    const t0 = Date.parse("2026-11-06T12:00:00Z");
    const setUp = () => {
      const base = mkdtempSync(join(tmpdir(), "reuse-"));
      const dir = join(base, "-checkout");
      mkdirSync(dir);
      writeFileSync(join(dir, "a.jsonl"), session("planner", 30_000, 3));
      const file = join(base, "reuse", "-checkout.json");
      const spawned: string[][] = [];
      let reads = 0;
      /** One hook's read, at `now`, as `reuseNow` makes it with a stub spawner. */
      const hookAt = (now: number) =>
        reuseInputs({
          cachedOnly: hookRun(["node", "plan-queue.mjs", "stop"]),
          now,
          dir,
          file,
          read: () => (reads++, null),
          stale: (summary: string) =>
            refreshLater(summary, {
              now,
              spawner: (_bin: string, args: string[]) => spawned.push(args),
            }),
        });
      return { base, dir, file, spawned, reads: () => reads, hookAt };
    };

    it("with no summary, or one an hour old, starts one plans cost and goes on with what it holds", () => {
      const none = setUp();
      try {
        expect(none.hookAt(t0)).toEqual({});
        expect(none.spawned).toHaveLength(1);
        expect(none.spawned[0].slice(-2)).toEqual(["cost", "--summary"]);
        expect(none.spawned[0][0]).toMatch(/plan-queue\.mjs$/);
        expect(none.reads()).toBe(0);
        expect(existsSync(none.file.replace(/\.json$/, ".refreshing"))).toBe(true);
      } finally {
        rmSync(none.base, { recursive: true, force: true });
      }
      const old = setUp();
      try {
        const measured = reuseInputs({ refresh: true, now: t0, dir: old.dir, file: old.file });
        expect(old.hookAt(t0 + REUSE_REFRESH)).toEqual(measured);
        expect(old.spawned).toHaveLength(1);
        expect(old.reads()).toBe(0);
      } finally {
        rmSync(old.base, { recursive: true, force: true });
      }
    });

    it("plans cost --summary refreshes the reuse inputs alone and prints nothing", () => {
      const calls: string[] = [];
      const printed: string[] = [];
      costCommand(["--summary"], {
        measureAll: () => (calls.push("measure"), []),
        refreshInputs: (opts: { refresh?: boolean }) => (
          calls.push(`reuseInputs refresh=${opts.refresh}`),
          {}
        ),
        write: (text: string) => printed.push(text),
      });
      expect(calls).toEqual(["reuseInputs refresh=true"]);
      expect(printed).toEqual([]);
    });

    it("two hooks at once start one refresh", () => {
      const run = setUp();
      try {
        // The first hook's marker is created; the second, at the same moment, finds it.
        run.hookAt(t0);
        run.hookAt(t0);
        expect(run.spawned).toHaveLength(1);
      } finally {
        rmSync(run.base, { recursive: true, force: true });
      }
    });

    it("a marker under an hour old starts nothing, the summary still old; one an hour old starts again", () => {
      const run = setUp();
      try {
        run.hookAt(t0);
        run.hookAt(t0 + REUSE_REFRESH - 1);
        expect(run.spawned).toHaveLength(1);
        expect(existsSync(run.file)).toBe(false);
        run.hookAt(t0 + REUSE_REFRESH);
        expect(run.spawned).toHaveLength(2);
        const marker = run.file.replace(/\.json$/, ".refreshing");
        expect(readFileSync(marker, "utf8")).toBe(String(t0 + REUSE_REFRESH));
        expect(readdirSync(dirname(marker))).toEqual(["-checkout.refreshing"]);
      } finally {
        rmSync(run.base, { recursive: true, force: true });
      }
    });

    it("with a summary under the hour, starts nothing", () => {
      const run = setUp();
      try {
        reuseInputs({ refresh: true, now: t0, dir: run.dir, file: run.file });
        run.hookAt(t0 + REUSE_REFRESH - 1);
        expect(run.spawned).toEqual([]);
        expect(run.reads()).toBe(0);
      } finally {
        rmSync(run.base, { recursive: true, force: true });
      }
    });
  });

  it("keeps a changed transcript's row when it cannot be read", () => {
    const base = mkdtempSync(join(tmpdir(), "reuse-"));
    try {
      const dir = join(base, "-checkout");
      mkdirSync(dir);
      writeFileSync(join(dir, "a.jsonl"), session("executor", 50_000, 3));
      const file = join(base, "reuse", "-checkout.json");
      const t0 = Date.parse("2026-11-06T12:00:00Z");
      const first = reuseInputs({ refresh: true, now: t0, dir, file, read: measureFile });
      expect(first.executor?.sessions).toBe(1);
      const kept = JSON.parse(readFileSync(file, "utf8")).rows.a;
      writeFileSync(join(dir, "a.jsonl"), session("executor", 50_000, 5));
      const after = reuseInputs({ refresh: true, now: t0 + 1000, dir, file, read: () => null });
      expect(after.executor).toEqual(first.executor);
      // Its old stat too, so the next refresh reads the transcript again.
      expect(JSON.parse(readFileSync(file, "utf8")).rows).toEqual({ a: kept });
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it("measures each transcript once, then only the changed, and a hook within the hour none", () => {
    const base = mkdtempSync(join(tmpdir(), "reuse-"));
    try {
      const dir = join(base, "-checkout");
      mkdirSync(dir);
      writeFileSync(join(dir, "a.jsonl"), session("planner", 30_000, 3));
      writeFileSync(join(dir, "b.jsonl"), session("planner", 40_000, 5));
      writeFileSync(join(dir, "c.jsonl"), session("executor", 50_000, 2));
      const file = join(base, "reuse", "-checkout.json");
      let reads: string[] = [];
      const read = (path: string) => {
        reads.push(basename(path));
        return measureFile(path);
      };
      const t0 = Date.parse("2026-11-06T12:00:00Z");
      const inputs = reuseInputs({ refresh: true, now: t0, dir, file, read });
      expect(reads.sort()).toEqual(["a.jsonl", "b.jsonl", "c.jsonl"]);
      const summary = JSON.parse(readFileSync(file, "utf8"));
      expect(Object.keys(summary.rows).sort()).toEqual(["a", "b", "c"]);
      for (const key of [
        "id",
        "mtime",
        "size",
        "agent",
        "model",
        "turns",
        "startContext",
        "endContext",
      ])
        expect(summary.rows.a).toHaveProperty(key);
      expect(summary.measuredAt).toBe(t0);
      expect(inputs.planner).toEqual({
        sessions: 2,
        start: 35_000,
        turns: 4,
        model: "claude-opus-5-5",
      });
      expect(inputs.executor).toEqual({
        sessions: 1,
        start: 50_000,
        turns: 2,
        model: "claude-opus-5-5",
      });
      expect(summary.inputs).toEqual(inputs);

      // Nothing changed: a stat per file, no transcript read.
      reads = [];
      reuseInputs({ refresh: true, now: t0 + 1000, dir, file, read });
      expect(reads).toEqual([]);

      // One grown: it alone is read again.
      writeFileSync(join(dir, "b.jsonl"), session("planner", 40_000, 7));
      reads = [];
      // From a hook within the hour of measuredAt: none read, even with b changed.
      expect(reuseInputs({ now: t0 + 30 * 60_000, dir, file, read })).toEqual(
        JSON.parse(readFileSync(file, "utf8")).inputs,
      );
      expect(reads).toEqual([]);
      // plans cost refreshes: b alone.
      const after = reuseInputs({ refresh: true, now: t0 + 31 * 60_000, dir, file, read });
      expect(reads).toEqual(["b.jsonl"]);
      expect(after.planner.turns).toBe(5);
      // A hook past the hour measures too.
      writeFileSync(join(dir, "c.jsonl"), session("executor", 50_000, 4));
      reads = [];
      reuseInputs({ now: t0 + 120 * 60_000, dir, file, read });
      expect(reads).toEqual(["c.jsonl"]);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it("gives no inputs for a missing folder", () => {
    const base = mkdtempSync(join(tmpdir(), "reuse-"));
    try {
      expect(
        reuseInputs({ refresh: true, dir: join(base, "none"), file: join(base, "r.json") }),
      ).toEqual({});
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
