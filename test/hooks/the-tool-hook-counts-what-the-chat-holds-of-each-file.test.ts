import { execFile, execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ceilingFor,
  reuseInputs,
  transcriptsDir,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import { noteSeen, seenFile, seenIn, seenOf } from "../../plugins/workflow/scripts/seen.mjs";
import { here, made, stateFile, fixture } from "./helpers";

/**
 * **The tool hook counts what the chat holds of each file**
 * (plans/shared-file-share.md, part 1; plans/shared-count-fixes.md, part 1):
 * `seenIn`, this call's map from the hook's own input, characters over four;
 * `noteSeen` appends it to the session's log and `seenOf` sums the log.
 */
describe("the tool hook counts what the chat holds of each file", () => {
  let checkout = "";
  beforeAll(() => {
    checkout = mkdtempSync(join(tmpdir(), "seen-"));
    mkdirSync(join(checkout, "src"));
    writeFileSync(join(checkout, "src", "a.mjs"), "a\n");
    writeFileSync(join(checkout, "src", "b.mjs"), "b\n");
    writeFileSync(join(checkout, "CLAUDE.md"), "c\n");
  });
  afterAll(() => rmSync(checkout, { recursive: true, force: true }));
  const of = (input: object) => seenIn(input, { checkout });
  const chars = (n: number) => "x".repeat(n);

  it("a Read gives its text, an Edit its two strings, a MultiEdit its edits, a Write its content", () => {
    const read = of({
      tool_name: "Read",
      tool_input: { file_path: "src/a.mjs" },
      tool_response: { type: "text", file: { filePath: "src/a.mjs", content: chars(4000) } },
    });
    expect(read).toEqual({ "src/a.mjs": 1000 });
    // A response as plain text is counted as it is.
    expect(
      of({ tool_name: "Read", tool_input: { file_path: "src/a.mjs" }, tool_response: chars(400) }),
    ).toEqual({ "src/a.mjs": 100 });
    const edit = {
      tool_name: "Edit",
      tool_input: { file_path: "src/a.mjs", old_string: chars(400), new_string: chars(400) },
      tool_response: { originalFile: chars(100_000) },
    };
    expect(of(edit)).toEqual({ "src/a.mjs": 200 });
    const multi = {
      tool_name: "MultiEdit",
      tool_input: {
        file_path: "src/a.mjs",
        edits: [
          { old_string: chars(100), new_string: chars(300) },
          { old_string: chars(200), new_string: chars(200) },
        ],
      },
    };
    expect(of(multi)).toEqual({ "src/a.mjs": 200 });
    const write = {
      tool_name: "Write",
      tool_input: { file_path: "src/b.mjs", content: chars(2000) },
      tool_response: { filePath: "src/b.mjs", type: "create" },
    };
    expect(of(write)).toEqual({ "src/b.mjs": 500 });
  });

  it("seenOf sums the log's lines on one file, and passes over a line cut short", () => {
    const dir = mkdtempSync(join(tmpdir(), "seen-log-"));
    try {
      const id = "sum";
      noteSeen(id, { "src/a.mjs": 200 }, dir);
      noteSeen(id, { "src/a.mjs": 300, "src/b.mjs": 50 }, dir);
      noteSeen(id, {}, dir);
      expect(readFileSync(seenFile(id, dir), "utf8").split("\n")).toHaveLength(4);
      appendFileSync(seenFile(id, dir), '{"p":"src/b.mj');
      expect(seenOf(id, dir)).toEqual({ "src/a.mjs": 500, "src/b.mjs": 50 });
      expect(seenOf("none", dir)).toEqual({});
      // Nothing to append, no file.
      noteSeen("empty", {}, dir);
      expect(existsSync(seenFile("empty", dir))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("a Bash command's output is split among the files of the checkout it names, and nothing else counts", () => {
    const bash = (command: string, stdout: string, stderr = "") => ({
      tool_name: "Bash",
      tool_input: { command },
      tool_response: { stdout, stderr, interrupted: false, isImage: false },
    });
    expect(of(bash("cat src/a.mjs src/b.mjs", chars(6000), chars(2000)))).toEqual({
      "src/a.mjs": 1000,
      "src/b.mjs": 1000,
    });
    expect(of(bash("npm test", chars(8000)))).toEqual({});
    // A folder, a ref and a file not there are passed over.
    expect(of(bash("ls src/ && git diff origin/test...HEAD src/gone.mjs", chars(800)))).toEqual({});
    expect(of(bash(`sed -n 1,9p ${join(checkout, "src", "a.mjs")}`, chars(400)))).toEqual({
      "src/a.mjs": 100,
    });
    // A root file by its bare name.
    expect(of(bash("cat CLAUDE.md", chars(400)))).toEqual({ "CLAUDE.md": 100 });
    expect(of({ tool_name: "Grep", tool_input: { path: "src/a.mjs" } })).toEqual({});
    // A relative path is the call's cwd's.
    mkdirSync(join(checkout, "src", "inner"), { recursive: true });
    writeFileSync(join(checkout, "src", "inner", "c.mjs"), "c\n");
    const inner = { ...bash("cat inner/c.mjs", chars(400)), cwd: join(checkout, "src") };
    expect(of(inner)).toEqual({ "src/inner/c.mjs": 100 });
  });

  it("a worktree's file counts under the path the plans name it by", () => {
    const tree = join(checkout, ".claude", "worktrees", "exec-1");
    mkdirSync(join(tree, "src"), { recursive: true });
    writeFileSync(join(tree, "src", "a.mjs"), "a\n");
    const edit = (path: string) => ({
      tool_name: "Edit",
      cwd: tree,
      tool_input: { file_path: path, old_string: chars(200), new_string: chars(200) },
    });
    expect(of(edit(join(tree, "src", "a.mjs")))).toEqual({ "src/a.mjs": 100 });
    expect(of(edit("src/a.mjs"))).toEqual({ "src/a.mjs": 100 });
  });

  it("an absolute path inside the checkout counts under its relative path; one outside does not", () => {
    const outside = mkdtempSync(join(tmpdir(), "seen-out-"));
    try {
      writeFileSync(join(outside, "c.mjs"), "c\n");
      const read = (file_path: string) => ({
        tool_name: "Read",
        tool_input: { file_path },
        tool_response: { file: { content: chars(400) } },
      });
      expect(of(read(join(checkout, "src", "b.mjs")))).toEqual({ "src/b.mjs": 100 });
      expect(of(read(join(outside, "c.mjs")))).toEqual({});
      expect(of(read(join(checkout, "src")))).toEqual({});
      // An image or a PDF read is not text the chat holds.
      const image = {
        tool_name: "Read",
        tool_input: { file_path: "src/a.mjs" },
        tool_response: { type: "image", file: { base64: chars(40_000), type: "image/png" } },
      };
      expect(of(image)).toEqual({});
      const pdf = {
        tool_name: "Read",
        tool_input: { file_path: "src/a.mjs" },
        tool_response: { type: "pdf", file: { base64: chars(40_000) } },
      };
      expect(of(pdf)).toEqual({});
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("counts a response of 400 KB in under 50 ms", () => {
    const input = {
      tool_name: "Bash",
      tool_input: { command: "cat src/a.mjs" },
      tool_response: { stdout: chars(400_000), stderr: "" },
    };
    const t0 = performance.now();
    const seen = of(input);
    expect(performance.now() - t0).toBeLessThan(50);
    expect(seen).toEqual({ "src/a.mjs": 100_000 });
  });

  it("the executor's Stop hook says the share by what the chat holds, not the file's size", () => {
    const base = mkdtempSync(join(tmpdir(), "seen-stop-"));
    const ids: string[] = [];
    try {
      const dir = join(base, "checkout");
      mkdirSync(join(dir, ".claude"), { recursive: true });
      mkdirSync(join(dir, "plans"));
      mkdirSync(join(dir, "test"));
      execFileSync("git", ["init", "-q"], { cwd: dir });
      writeFileSync(join(dir, ".claude", "workflow.md"), "---\nname: Held\nbranch: test\n---\n");
      // A 332 KB test file, 83k tokens whole.
      writeFileSync(join(dir, "test", "hooks.test.ts"), "x".repeat(332_000));
      writeFileSync(
        join(dir, "plans", "p.md"),
        "# P\n\nPlan only, 6 November 2026, for Javi.\n\nChanges `test/hooks.test.ts`.\n",
      );
      // Five executors' transcripts, measured into the summary the hook reads.
      const projects = join(base, "projects");
      const data = join(base, "data");
      const folder = transcriptsDir(dir, projects);
      mkdirSync(folder, { recursive: true });
      for (const name of ["a", "b", "c", "d", "e"])
        writeFileSync(
          join(folder, `${name}.jsonl`),
          [
            JSON.stringify({ type: "agent-setting", agentSetting: "workflow:executor" }),
            ...Array.from({ length: 80 }, (_, i) =>
              JSON.stringify({
                type: "assistant",
                timestamp: new Date(Date.parse("2026-11-01T10:00:00Z") + i * 60_000).toISOString(),
                message: {
                  id: `m${i}`,
                  model: "claude-opus-5-5",
                  usage: { input_tokens: 0, cache_creation_input_tokens: 50_000 + i * 1000 },
                },
              }),
            ),
            "",
          ].join("\n"),
        );
      const inputs = reuseInputs({
        refresh: true,
        dir: folder,
        file: join(data, "reuse", `${basename(folder)}.json`),
      });
      // Under the ceiling with nothing shared, so both stops name the plan with why.
      const context = ceilingFor({ kind: "executor", inputs }).ceiling - 1000;
      const transcript = join(base, "t.jsonl");
      writeFileSync(
        transcript,
        `${JSON.stringify({
          type: "assistant",
          timestamp: new Date().toISOString(),
          message: { model: "claude-opus-5-5", usage: { input_tokens: context } },
        })}\n`,
      );
      const stop = (seen?: Record<string, number>[]) => {
        const id = `seen-stop-${ids.length}-${process.pid}`;
        ids.push(id);
        writeFileSync(stateFile(id), JSON.stringify({ agent: "executor" }));
        // The log's lines, as the tool hooks appended them.
        for (const map of seen || []) noteSeen(id, map);
        return execFileSync("node", [join(here, "plan-queue.mjs"), "stop"], {
          input: JSON.stringify({
            session_id: id,
            agent_type: "executor",
            transcript_path: transcript,
          }),
          encoding: "utf8",
          env: {
            ...process.env,
            CLAUDE_PROJECT_DIR: dir,
            WORKFLOW_LIVE: "[]",
            WORKFLOW_PROJECTS: projects,
            WORKFLOW_DATA: data,
          },
        });
      };
      const held = stop([{ "test/hooks.test.ts": 5_000 }, { "test/hooks.test.ts": 8_000 }]);
      expect(held).toContain("can take it: plans/p.md");
      expect(held).toContain("13k shared");
      expect(held).not.toContain("83k shared");
      expect(stop()).toContain("0k shared");
    } finally {
      rmSync(base, { recursive: true, force: true });
      for (const id of ids)
        for (const file of [`workflow-queue-${id}.json`, `workflow-seen-${id}.jsonl`])
          rmSync(join(tmpdir(), file), { force: true });
    }
  });

  describe("the tool hooks", () => {
    const project = () => {
      const dir = fixture("Seen");
      mkdirSync(join(dir, "src"));
      writeFileSync(join(dir, "src", "a.mjs"), "a\n");
      return dir;
    };
    const stateOf = (id: string) => {
      const file = stateFile(id);
      made.push(file);
      return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    };
    const logOf = (id: string) => {
      made.push(seenFile(id));
      return existsSync(seenFile(id)) ? seenOf(id) : null;
    };
    const env = (dir: string) => ({ ...process.env, CLAUDE_PROJECT_DIR: dir, WORKFLOW_LIVE: "[]" });
    const wrote = (dir: string, input: object) =>
      execFileSync("node", [join(here, "plan-queue.mjs"), "wrote"], {
        input: JSON.stringify(input),
        encoding: "utf8",
        env: env(dir),
      });
    const seen = (dir: string, input: object) =>
      execFileSync("node", [join(here, "seen.mjs")], {
        input: JSON.stringify(input),
        encoding: "utf8",
        env: env(dir),
      });
    const bash = { tool_name: "Bash", tool_input: { command: "cat src/a.mjs" } };
    const out = { tool_response: { stdout: "x".repeat(4000), stderr: "" } };
    const reading = (file_path: string, n = 4000) => ({
      tool_name: "Read",
      tool_input: { file_path },
      tool_response: { type: "text", file: { content: "x".repeat(n) } },
    });

    it("a planner's Read appends a line to its log; an assistant's and a subagent's append none", () => {
      const dir = project();
      const id = (who: string) => `seen-${who}-${process.pid}`;
      const read = reading("src/a.mjs");
      expect(
        seen(dir, { session_id: id("planner"), agent_type: "workflow:planner", ...read }),
      ).toBe("");
      expect(readFileSync(seenFile(id("planner")), "utf8")).toBe(
        `${JSON.stringify({ p: "src/a.mjs", t: 1000 })}\n`,
      );
      expect(logOf(id("planner"))).toEqual({ "src/a.mjs": 1000 });
      seen(dir, { session_id: id("assistant"), agent_type: "workflow:assistant", ...read });
      expect(logOf(id("assistant"))).toBeNull();
      seen(dir, { session_id: id("explore"), agent_type: "Explore", ...read });
      expect(logOf(id("explore"))).toBeNull();
      expect(stateOf(id("explore"))).toBeNull();
    });

    it("a planner's Bash through the wrote hook appends its lines and never writes the state", () => {
      const dir = project();
      const id = (who: string) => `seen-wrote-${who}-${process.pid}`;
      wrote(dir, { session_id: id("planner"), agent_type: "workflow:planner", ...bash, ...out });
      wrote(dir, { session_id: id("planner"), agent_type: "workflow:planner", ...bash, ...out });
      expect(logOf(id("planner"))).toEqual({ "src/a.mjs": 2000 });
      // The count never writes the state, so it never writes back over a field set meanwhile.
      expect(stateOf(id("planner"))?.seen).toBeUndefined();
      wrote(dir, {
        session_id: id("assistant"),
        agent_type: "workflow:assistant",
        ...bash,
        ...out,
      });
      expect(logOf(id("assistant"))).toBeNull();
      wrote(dir, { session_id: id("explore"), agent_type: "Explore", ...bash, ...out });
      expect(logOf(id("explore"))).toBeNull();
    });

    it("parallel tool hooks lose no count", async () => {
      const dir = project();
      const id = `seen-parallel-${process.pid}`;
      const names = Array.from({ length: 8 }, (_, i) => `src/f${i}.mjs`);
      for (const name of names) writeFileSync(join(dir, name), "x".repeat(4000));
      const run = (input: object) =>
        new Promise<void>((done, fail) => {
          const child = execFile("node", [join(here, "seen.mjs")], { env: env(dir) }, (error) =>
            error ? fail(error) : done(),
          );
          child.stdin?.end(JSON.stringify(input));
        });
      await Promise.all(
        names.map((name) =>
          run({ session_id: id, agent_type: "workflow:planner", ...reading(name) }),
        ),
      );
      expect(logOf(id)).toEqual(Object.fromEntries(names.map((name) => [name, 1000])));
    });

    it("a Read counts and takes nothing: no Building line is taken until the plan is edited", () => {
      const dir = project();
      const id = `seen-read-${process.pid}`;
      const plan = join(dir, "plans", "p.md");
      writeFileSync(
        plan,
        `# P\n\n## Building, 6 November 2026, session ${id}\n\nShort plan, 6 November 2026.\n`,
      );
      const read = { session_id: id, agent_type: "executor", ...reading(plan, 400) };
      expect(seen(dir, read)).toBe("");
      expect(logOf(id)).toEqual({ "plans/p.md": 100 });
      expect(stateOf(id)).toBeNull();
      // The same file edited is taken.
      wrote(dir, {
        ...read,
        tool_name: "Edit",
        tool_input: { file_path: plan, old_string: "a", new_string: "b" },
      });
      expect(stateOf(id).held).toEqual(["plans/p.md"]);
    });

    // Timed: tried up to three times, since a load spike rarely lasts three tries.
    it(
      "a Read of 400 KB costs a bare node start, and a 400 KB Bash response under 100 ms more than none",
      { retry: 2 },
      () => {
        const dir = project();
        const id = `seen-time-${process.pid}`;
        // A retry starts with no counts from the try before it.
        rmSync(seenFile(id), { force: true });
        rmSync(stateFile(id), { force: true });
        const best = (run: () => unknown) =>
          Math.min(
            ...[1, 2, 3, 4, 5].map(() => {
              const t0 = performance.now();
              run();
              return performance.now() - t0;
            }),
          );
        const node = best(() => execFileSync("node", ["-e", ""]));
        const read = best(() =>
          seen(dir, {
            session_id: id,
            agent_type: "workflow:planner",
            ...reading("src/a.mjs", 400_000),
          }),
        );
        // The wrote hook on the same output, with and without a file named: node,
        // the script's load and the stdin's parse, which every hook pays already.
        const bash = (command: string) => ({
          session_id: id,
          agent_type: "workflow:planner",
          tool_name: "Bash",
          tool_input: { command },
          tool_response: { stdout: "x".repeat(400_000), stderr: "" },
        });
        const bare = best(() => wrote(dir, bash("npm test")));
        const counted = best(() => wrote(dir, bash("cat src/a.mjs")));
        // Five Reads and five Bash runs, each adding the output's 100k tokens.
        expect(logOf(id)).toEqual({ "src/a.mjs": 1_000_000 });
        console.log(
          `seen.mjs on a 400 KB Read ${Math.round(read)} ms, node -e '' ${Math.round(node)} ms; wrote hook ${Math.round(counted)} ms counting, ${Math.round(bare)} ms not`,
        );
        expect(read - node).toBeLessThan(60);
        expect(counted - bare).toBeLessThan(100);
      },
    );
  });
});
