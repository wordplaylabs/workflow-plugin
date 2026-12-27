import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { groupTold } from "../../plugins/workflow/scripts/chat-logs.mjs";
import { groupFor, pathsIn, startPrompt } from "../../plugins/workflow/scripts/plan-queue.mjs";
import { here, temp, g, stateFile, fakeClaude } from "./helpers";

// Small plans of one area, a glob of the project file's `areas`, are handed to
// one executor together, four at most (decisions.md#plans-built-together).
describe("small plans of one area are built together", () => {
  const AREAS = 'areas:\n  - "apps/forum/**"\n  - "apps/maker/**"\n';
  const FRONT = `executors: 2\nland: pull-request\n${AREAS}sensitive:\n  - "**/auth/**"\n`;
  /** A plan that changes `files`; a fix of the day unless `lands` says else, `head` above its first section. */
  const fix = (
    files = "apps/forum/a.ts",
    { lands = "Lands: fix.", head = "", kind = "Short plan" } = {},
  ) =>
    `# A fix\n\n${kind}, 26 December 2026, for Javi.\n${lands}\n\n${head}## The change\n\nChange ${files}.\n`;

  /** A checkout with `front` in its project file, the files its plans name and `plans`, oldest first, and a `claude` whose calls are logged. */
  const pool = (plans: Record<string, string>, front = FRONT, status = "busy") => {
    const dir = temp("group-");
    g(dir, "init", "-q");
    mkdirSync(join(dir, ".claude"));
    writeFileSync(
      join(dir, ".claude", "workflow.md"),
      `---\nname: Group\nbranch: test\n${front}---\n`,
    );
    writeFileSync(join(dir, ".gitignore"), "plans/\n.claude/worktrees/\n");
    // The two a case names in a plan it writes later, too.
    const named = pathsIn(Object.values(plans).join("\n"));
    for (const file of ["apps/forum/a.ts", "apps/forum/b.ts", ...named]) {
      mkdirSync(join(dir, dirname(file)), { recursive: true });
      writeFileSync(join(dir, file), "");
    }
    g(dir, "add", ".");
    g(dir, "commit", "-q", "-m", "one");
    g(dir, "update-ref", "refs/remotes/origin/test", "HEAD");
    mkdirSync(join(dir, "plans"));
    Object.entries(plans).forEach(([file, text], i) => {
      writeFileSync(join(dir, "plans", file), text);
      const at = new Date(Date.now() - (20 - i) * 60_000);
      utimesSync(join(dir, "plans", file), at, at);
    });
    const rows = join(dir, ".claude", "rows.json");
    const calls = join(dir, ".claude", "calls.log");
    writeFileSync(calls, "");
    const script = fakeClaude(temp("group-claude-"), {
      prefix: "group",
      numbered: true,
      status,
      rows,
      calls,
      whole: true,
    });
    const { WORKFLOW_LIVE: _, ...rest } = process.env;
    const queue = (args: string[], input: object = {}) =>
      execFileSync("node", [join(here, "plan-queue.mjs"), ...args], {
        input: JSON.stringify(input),
        encoding: "utf8",
        env: {
          ...rest,
          CLAUDE_PROJECT_DIR: dir,
          WORKFLOW_ROOT: dir,
          WORKFLOW_CLAUDE: script,
          WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
          WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
          WORKFLOW_STOP_LOG: join(dir, ".claude", "stops.log"),
        },
      });
    /** The first prompts of the chats started, in order. */
    const prompts = () =>
      [...readFileSync(calls, "utf8").matchAll(/--bg .*?((?:Build|Resume) plans\/.*)$/gm)].map(
        (m) => m[1],
      );
    const read = (): { sessionId: string; name: string }[] =>
      JSON.parse(readFileSync(rows, "utf8"));
    const tree = (n: number) => join(dir, ".claude", "worktrees", `executor-${n}`);
    const text = (file: string) => readFileSync(join(dir, "plans", file), "utf8");
    const line = (id: string) => `## Building, 26 December 2026, session ${id}\n\n`;
    /** What the tool hook answers a session's Building line in `file`, written when it is let through. */
    const take = (file: string, id: string, n = 1) => {
      const edit = {
        file_path: join(dir, "plans", file),
        old_string: "# A fix\n\n",
        new_string: `# A fix\n\n${line(id)}`,
      };
      const out = queue(["tool"], {
        session_id: id,
        agent_type: "workflow:executor",
        cwd: tree(n),
        tool_name: "Edit",
        tool_input: edit,
      });
      const refused = out ? JSON.parse(out).hookSpecificOutput?.permissionDecisionReason || "" : "";
      if (!refused)
        writeFileSync(edit.file_path, text(file).replace(edit.old_string, edit.new_string));
      return refused;
    };
    const stop = (id: string, n = 1) => {
      writeFileSync(stateFile(id), JSON.stringify({ agent: "executor" }));
      const out = queue(["stop"], { session_id: id, agent_type: "executor", cwd: tree(n) });
      return out ? JSON.parse(out) : {};
    };
    return { dir, queue, prompts, read, tree, text, take, stop, rows };
  };

  it("three fixes of one area go to one executor", { timeout: 60_000 }, () => {
    const one = pool({
      "a.md": fix("apps/forum/a.ts"),
      "b.md": fix("apps/forum/b.ts and docs/forum.md"),
      "x.md": fix("apps/maker/x.ts"),
      "c.md": fix("apps/forum/c.ts"),
    });
    expect(one.queue(["start"])).toContain(
      "Group Executor 1 (lab) was started on: plans/a.md, plans/b.md, plans/c.md, in executor-1.",
    );
    expect(one.prompts()).toEqual([
      "Build plans/a.md, plans/b.md and plans/c.md together, as a group.",
    ]);
    // Without land: pull-request a short plan is the small one.
    const push = pool(
      {
        "a.md": fix("apps/forum/a.ts", { lands: "" }),
        "b.md": fix("apps/forum/b.ts", { lands: "", kind: "Plan only" }),
        "c.md": fix("apps/forum/c.ts", { lands: "" }),
      },
      AREAS,
    );
    push.queue(["start"]);
    expect(push.prompts()).toEqual(["Build plans/a.md and plans/c.md together, as a group."]);
  });

  it("a group is four plans at most", { timeout: 60_000 }, () => {
    const names = ["a", "b", "c", "d", "e", "f"];
    const one = pool(
      Object.fromEntries(names.map((name) => [`${name}.md`, fix(`apps/forum/${name}.ts`)])),
    );
    one.queue(["start"]);
    one.queue(["start"]);
    expect(one.prompts()).toEqual([
      "Build plans/a.md, plans/b.md, plans/c.md and plans/d.md together, as a group.",
      "Build plans/e.md and plans/f.md together, as a group.",
    ]);
  });

  it("a plan with no other of its area is built alone, at once", { timeout: 60_000 }, () => {
    const one = pool({ "a.md": fix("apps/forum/a.ts"), "x.md": fix("apps/maker/x.ts") });
    one.queue(["start"]);
    expect(one.prompts()).toEqual(["Build plans/a.md."]);
  });

  it("a project without areas builds one plan at a time", { timeout: 60_000 }, () => {
    const one = pool(
      { "a.md": fix("apps/forum/a.ts"), "b.md": fix("apps/forum/b.ts") },
      "executors: 2\nland: pull-request\n",
    );
    one.queue(["start"]);
    one.queue(["start"]);
    expect(one.prompts()).toEqual(["Build plans/a.md.", "Build plans/b.md."]);
  });

  // Each is the oldest or put first, so it is the one handed out, and then the
  // two ordinary fixes go together: it joined neither start.
  it.each([
    ["a First line", fix(undefined, { head: "First: 26 December 2026 10:00:00.\n\n" })],
    [
      "an Issue line",
      fix(undefined, { head: "Issue: #4.\n\n## Ready, 26 December 2026\n\nYes.\n\n" }),
    ],
    [
      "a Taken out of a group section",
      fix(undefined, {
        head: "## Taken out of a group, 26 December 2026\n\nBuilt with plans/b.md, which was pushed without it.\n\n",
      }),
    ],
    [
      "a Handing over section",
      fix(undefined, {
        head: "## Handing over, 26 December 2026\n\nStep in hand: 2, on branch `fixes-z`.\n\n",
      }),
    ],
    ["a file on a sensitive path", fix("apps/forum/auth/login.ts")],
    ["files in two areas", fix("apps/forum/z.ts and apps/maker/z.ts")],
    ["a topic", fix(undefined, { lands: "Lands: topic forum-search." })],
    ["a fix that lands now", fix(undefined, { lands: "Lands: fix, now." })],
  ])(
    "a plan that is not small, or is held apart, is built alone: %s",
    { timeout: 60_000 },
    (what, text) => {
      const one = pool({ "z.md": text, "a.md": fix(), "b.md": fix() });
      const row = one
        .queue(["list"])
        .split("\n")
        .find((said) => said.startsWith("  plans/z.md"));
      expect(row).toMatch(what === "a Handing over section" ? /handed over/i : /Short plan/);
      one.queue(["start"]);
      one.queue(["start"]);
      expect(one.prompts()).toEqual([
        what === "a Handing over section"
          ? 'Resume plans/z.md from its "Handing over" section.'
          : "Build plans/z.md.",
        "Build plans/a.md and plans/b.md together, as a group.",
      ]);
    },
  );

  it("the Stop hook names a group", { timeout: 60_000 }, () => {
    const one = pool({ "z.md": fix("src/z.ts") });
    one.queue(["start"]);
    const [{ sessionId: id }] = one.read();
    writeFileSync(join(one.dir, "plans", "z.md"), "# Gone\n");
    writeFileSync(join(one.dir, "plans", "a.md"), fix("apps/forum/a.ts"));
    writeFileSync(join(one.dir, "plans", "b.md"), fix("apps/forum/b.ts"));
    expect(one.stop(id).reason).toBe(
      "Plans are waiting and this session can take them as a group: plans/a.md and plans/b.md (no context known). Build them together next.",
    );
    // Both are its own to take, and no other start's.
    expect(one.queue(["start", "--dry"])).toMatch(
      /^plans\/a\.md is Group Executor 1 \(lab\)'s \[group-0-\], taken at \d\d:\d\d: leave it\./,
    );
    expect(one.take("a.md", id)).toBe("");
    expect(one.take("b.md", id)).toBe("");
  });

  // `plans times` and the other reports tell a group by these words alone.
  it("the reports read the words that name a group", { timeout: 60_000 }, () => {
    const paths = ["plans/a.md", "plans/b.md", "plans/c.md"];
    const names = ["a.md", "b.md", "c.md"];
    expect(groupTold(startPrompt(paths, []))).toEqual(names);
    expect(groupTold(startPrompt(paths, [{ path: "plans/a.md", state: "handed" }]))).toEqual(names);
    const one = pool({ "z.md": fix("src/z.ts") });
    one.queue(["start"]);
    const [{ sessionId: id }] = one.read();
    writeFileSync(join(one.dir, "plans", "z.md"), "# Gone\n");
    for (const name of names) writeFileSync(join(one.dir, "plans", name), fix("apps/forum/a.ts"));
    expect(groupTold(`Stop hook feedback:\n${one.stop(id).reason}`)).toEqual(names);
  });

  it("plans shows the group an executor builds", { timeout: 60_000 }, () => {
    const one = pool({
      "a.md": fix("apps/forum/a.ts"),
      "b.md": fix("apps/forum/b.ts"),
      "c.md": fix("apps/forum/c.ts"),
    });
    one.queue(["start"]);
    const [{ sessionId: id }] = one.read();
    expect(one.queue(["list"])).toMatch(
      /\n {2}plans\/b\.md [^\n]*, Group Executor 1 \(lab\) takes it in a group, since \d\d:\d\d/,
    );
    writeFileSync(join(one.dir, "plans", "d.md"), fix("apps/forum/d.ts"));
    for (const file of ["a.md", "b.md", "c.md"]) expect(one.take(file, id), file).toBe("");
    // One written since is no plan of the group it was given.
    expect(one.take("d.md", id)).toBe(
      "plans/d.md is not taken: this session is building plans/a.md, and an executor builds one plan or one group at a time.",
    );
    expect(one.queue(["list"])).toMatch(
      /\n {2}1 {2}Group Executor 1 [^\n]*in executor-1[^\n]*, building plans\/a\.md, plans\/b\.md and plans\/c\.md together/,
    );
  });

  it("a group handed over is resumed together", { timeout: 60_000 }, () => {
    const over = (step: string, branch = "fixes-a") =>
      `## Handing over, 26 December 2026\n\nStep in hand: ${step}\n\nOn branch \`${branch}\` in worktree \`executor-1\`.\n\n`;
    const one = pool({
      "a.md": fix("apps/forum/a.ts", { head: over("2") }),
      "b.md": fix("apps/forum/b.ts", { head: over("1") }),
      "c.md": fix("apps/forum/c.ts", { head: over("1", "fixes-c") }),
    });
    one.queue(["start"]);
    expect(one.prompts()).toEqual([
      'Resume plans/a.md and plans/b.md, one group, from their "Handing over" sections.',
    ]);
  });

  // In the middle of a rebase no branch is checked out, and the hand-overs name the group.
  it("a group cut off on no branch is resumed together", { timeout: 60_000 }, () => {
    const one = pool({ "a.md": fix("apps/forum/a.ts"), "b.md": fix("apps/forum/b.ts") });
    one.queue(["start"]);
    const [{ sessionId: id }] = one.read();
    one.take("a.md", id);
    one.take("b.md", id);
    one.queue(["end", id, "--now"]);
    expect(one.text("a.md")).toContain("on branch `(unknown)` in worktree `executor-1`");
    expect(one.prompts().at(-1)).toBe(
      'Resume plans/a.md and plans/b.md, one group, from their "Handing over" sections.',
    );
  });

  // Taken, a plan was not declined: out of its group, it is named to its session again.
  it("a plan taken out is named to the session that took it out", { timeout: 60_000 }, () => {
    const one = pool({ "z.md": fix("src/z.ts") });
    one.queue(["start"]);
    const [{ sessionId: id }] = one.read();
    writeFileSync(join(one.dir, "plans", "z.md"), "# Gone\n");
    writeFileSync(join(one.dir, "plans", "a.md"), fix("apps/forum/a.ts"));
    writeFileSync(join(one.dir, "plans", "b.md"), fix("apps/forum/b.ts"));
    expect(one.stop(id).reason).toContain("as a group: plans/a.md and plans/b.md");
    for (const file of ["a.md", "b.md"]) {
      expect(one.take(file, id)).toBe("");
      one.queue(["wrote"], {
        session_id: id,
        agent_type: "executor",
        cwd: one.tree(1),
        tool_name: "Edit",
        tool_input: { file_path: join(one.dir, "plans", file) },
      });
    }
    writeFileSync(join(one.dir, "plans", "a.md"), "# Gone\n");
    writeFileSync(
      join(one.dir, "plans", "b.md"),
      fix("apps/forum/b.ts", {
        head: "## Taken out of a group, 26 December 2026\n\nBuilt with plans/a.md, which went on without it.\n\n",
      }),
    );
    const told = one.queue(["stop"], {
      session_id: id,
      agent_type: "executor",
      cwd: one.tree(1),
    });
    expect(JSON.parse(told).reason).toContain(
      "A plan is waiting and this session can take it: plans/b.md",
    );
  });

  // A group's executor cut off leaves none of its plans behind.
  it("a group's chat ended by the queue hands over every plan", { timeout: 60_000 }, () => {
    const started = () => {
      const one = pool({ "a.md": fix("apps/forum/a.ts"), "b.md": fix("apps/forum/b.ts") });
      one.queue(["start"]);
      const [{ sessionId: id }] = one.read();
      g(one.tree(1), "switch", "-q", "-c", "fixes-a");
      one.take("a.md", id);
      one.take("b.md", id);
      return { ...one, id };
    };
    const resumed =
      'Resume plans/a.md and plans/b.md, one group, from their "Handing over" sections.';
    const limit = started();
    limit.queue(["cutoff"], {
      session_id: limit.id,
      agent_type: "executor",
      cwd: limit.tree(1),
      error: "rate_limit",
    });
    const ended = started();
    ended.queue(["end", ended.id, "--now"]);
    expect(ended.prompts().at(-1)).toBe(resumed);
    for (const one of [limit, ended])
      for (const file of ["a.md", "b.md"]) {
        expect(one.text(file)).toMatch(/^## Handing over, .*[\s\S]*branch `fixes-a`/m);
        expect(one.text(file)).not.toContain("## Building,");
        // Resumed alone too, a plan's next executor learns of the others' work.
        expect(one.text(file)).toContain(
          `This plan was built in a group with plans/${file === "a.md" ? "b.md" : "a.md"}, whose work may be in the same worktree.`,
        );
      }
    // One stopped for a change leaves the group, and the other goes on.
    const change = started();
    change.queue(["change", "plans/a.md"]);
    expect(change.text("a.md")).toContain("## Stopped, ");
    expect(change.text("b.md")).toMatch(/^## Handing over, /m);
    expect(change.text("b.md")).toContain("in a group with plans/a.md");
    expect(change.prompts().at(-1)).toBe('Resume plans/b.md from its "Handing over" section.');
  });

  it("an idle executor with room is sent the group's one prompt", { timeout: 60_000 }, () => {
    const one = pool({ "z.md": fix("src/z.ts") }, FRONT, "idle");
    one.queue(["start"]);
    const [{ sessionId: id }] = one.read();
    // Its start's claim is over, and its plan gone.
    writeFileSync(join(one.dir, "plans", "z.md"), "# Gone\n");
    writeFileSync(join(one.dir, ".claude", "executor.claims.json"), "{}");
    const rows = one.read().map((row) => ({ ...row, status: "idle", pid: process.pid }));
    writeFileSync(one.rows, JSON.stringify(rows));
    writeFileSync(join(one.dir, "plans", "a.md"), fix("apps/forum/a.ts"));
    writeFileSync(join(one.dir, "plans", "b.md"), fix("apps/forum/b.ts"));
    expect(one.queue(["start"])).toMatch(
      /is idle with room for plans\/a\.md and plans\/b\.md \([^\n]*\): send it the plans with SendMessage, one message: Build plans\/a\.md and plans\/b\.md together, as a group\. It has until \d\d:\d\d to take them; then a fresh executor is started on them\./,
    );
    expect(one.take("a.md", id)).toBe("");
    expect(one.take("b.md", id)).toBe("");
  });

  // What a plan's names stand for, by the repository's files (decisions.md#plan-files-are-real).
  describe("a plan's files are the repository's", () => {
    const small = (name: string, files: string) => ({
      path: `plans/${name}.md`,
      state: "ready",
      kind: "Short plan",
      text: fix(files, { lands: "" }),
    });
    const forum = small("forum", "apps/forum/other.ts");
    const maker = small("maker", "apps/maker/other.ts");
    /** The other plans a fix naming `files` is grouped with, `repo` the repository's files. */
    const joined = (files: string, repo: string[]) =>
      groupFor(small("z", files), [forum, maker], {
        areas: ["apps/forum/**", "apps/maker/**"],
        sensitive: ["**/auth/**"],
        repo: ["apps/forum/other.ts", "apps/maker/other.ts", ...repo],
      })
        .slice(1)
        .map((one) => one.path);

    it("a name that is no file is left out of a plan's area", () => {
      const names = "`apps/forum/Composer.tsx`, `Composer.tsx` and `page.route`";
      expect(joined(names, ["apps/forum/Composer.tsx"])).toEqual([forum.path]);
    });

    it("a name one file ends with stands for that file", () => {
      expect(joined("`Composer.tsx`", ["apps/forum/Composer.tsx"])).toEqual([forum.path]);
      expect(joined("`Composer.tsx`", ["apps/forum/auth/Composer.tsx"])).toEqual([]);
    });

    it("a file a plan adds, named by its whole path, counts", () => {
      expect(joined("apps/forum/new.ts", [])).toEqual([forum.path]);
      // In a folder with files beneath it alone, in a new folder of another
      // area, and under a folder the repository lacks (/code-review).
      expect(joined("apps/new.ts and apps/forum/a.ts", ["apps/forum/a.ts"])).toEqual([]);
      expect(joined("apps/maker/export/csv.ts and apps/forum/a.ts", ["apps/forum/a.ts"])).toEqual(
        [],
      );
      expect(joined("lib/new.ts and apps/forum/a.ts", ["apps/forum/a.ts"])).toEqual([forum.path]);
    });

    it("a plan that names no file of the repository is built alone", () => {
      expect(joined("`page.route` and `Missing.tsx`", [])).toEqual([]);
    });

    it("a name several files end with is left out, and holds the plan apart when one of them is sensitive", () => {
      const names = "apps/forum/a.ts and `index.ts`";
      const files = ["apps/forum/a.ts", "apps/forum/index.ts"];
      expect(joined(names, [...files, "apps/maker/index.ts"])).toEqual([forum.path]);
      expect(joined(names, [...files, "apps/forum/auth/index.ts"])).toEqual([]);
      // Named by its path too, the name is said of that one.
      expect(
        joined(`${names} of apps/forum/index.ts`, [...files, "apps/forum/auth/index.ts"]),
      ).toEqual([forum.path]);
    });

    it("a path in a folder whose name begins with a dot counts", () => {
      const names = "apps/forum/a.ts and `.github/workflows/checks.yml`";
      expect(joined(names, ["apps/forum/a.ts"])).toEqual([forum.path]);
      expect(joined(names, ["apps/forum/a.ts", ".github/workflows/checks.yml"])).toEqual([]);
    });

    // Codex C2, C3, C4 and C6, and /code-review.
    it.each([
      ["with brackets", "`apps/auth/[id]/route.ts`", "apps/auth/[id]/route.ts"],
      ["written from ./", "`./apps/auth/a.ts`", "apps/auth/a.ts"],
      ["at the root with no ending", "`Makefile`", "Makefile"],
      ["at the root that begins with a dot", "`.env.production`", ".env.production"],
    ])("a file of the repository %s counts", (_, name, file) => {
      const forumFile = "apps/forum/a.ts";
      expect(joined(`${forumFile} and ${name}`, [forumFile, file])).toEqual([]);
    });

    it("a folder whose name has a dot is no new file", () => {
      expect(joined("`apps/forum/v1.2`", ["apps/forum/v1.2/Makefile"])).toEqual([]);
    });

    it("a file a merge left unsettled, listed once a side, is one file", () => {
      const file = "apps/forum/Composer.tsx";
      expect(joined("`Composer.tsx`", [file, file, file])).toEqual([forum.path]);
    });
  });
});
