import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  landsOf,
  landsWords,
  landsUnread,
  inThisRepo,
  ownRows,
  takeLock,
  openPulls,
  ownOf,
  pushedBranches,
  relatedLines,
  relatedOf,
  roomIn,
  relatedWork,
  stopRetiredPlanners,
  stateOf,
  today,
  fixesBranch,
  fixesTitle,
  ownersDay,
  shellWrites,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import { here, temp, g, stateFile, fixture, fakeClaude, withOrigin } from "./helpers";

/**
 * **The faults the reviews found in the copied queue, closed**
 * (plans/queue-faults-carried-over.md), each against fixture projects.
 */
describe("the queue's faults, closed", () => {
  const pids: number[] = [];
  afterAll(() => {
    for (const pid of pids) {
      try {
        process.kill(pid);
      } catch {
        // Gone already.
      }
    }
  });
  const queue = "plan-queue.mjs";
  const runIn = (dir: string, args: string[], env: Record<string, string> = {}, input?: object) =>
    execFileSync("node", [join(here, queue), ...args], {
      input: input ? JSON.stringify(input) : "",
      encoding: "utf8",
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, WORKFLOW_LIVE: "[]", ...env },
    });

  /**
   * **An unknown word fails** (plans/unknown-subcommand-fails.md): a step
   * written for a newer copy must not pass on an older one having run nothing.
   */
  describe("a word plans does not know", () => {
    const usageStart = "plans                 the queue";
    const spawnIn = (dir: string, args: string[], env: Record<string, string> = {}) =>
      spawnSync("node", [join(here, queue), ...args], {
        input: "",
        encoding: "utf8",
        env: { ...process.env, CLAUDE_PROJECT_DIR: dir, WORKFLOW_LIVE: "[]", ...env },
      });

    it("When plans nosuchword runs, then it exits 2, names the word on stderr and prints nothing on stdout", () => {
      const dir = fixture("Unknown");
      for (const word of ["nosuchword", ""]) {
        const done = spawnIn(dir, [word]);
        expect(done.status).toBe(2);
        expect(done.stdout).toBe("");
        const [first, second] = done.stderr.split("\n");
        expect(first).toBe(`plans: unknown command "${word}"`);
        expect(second.startsWith(usageStart)).toBe(true);
      }
    });

    it("When plans start --agent nobody runs, then it exits 2, names the agent on stderr and starts nothing", () => {
      const dir = fixture("Tester");
      writeFileSync(
        join(dir, "plans", "x.md"),
        "# X\n\nPlan only, 24 November 2026, for Javi; the executor builds it.\n",
      );
      const ran = join(dir, "ran");
      const stub = fakeClaude(temp("tester-claude-"), { calls: ran });
      const done = spawnIn(dir, ["start", "--agent", "nobody", "plans/x.md"], {
        WORKFLOW_CLAUDE: stub,
      });
      expect(done.status).toBe(2);
      expect(done.stdout).toBe("");
      expect(done.stderr.split("\n")[0]).toBe('plans: unknown agent "nobody"');
      expect(done.stderr).toContain(
        "plans start --agent planner <brief>   start a planner on a brief",
      );
      // A value left out or empty is not taken for the executor.
      for (const args of [
        ["start", "plans/x.md", "--agent"],
        ["start", "--agent", "", "plans/x.md"],
      ]) {
        const empty = spawnIn(dir, args, { WORKFLOW_CLAUDE: stub });
        expect(empty.status).toBe(2);
        expect(empty.stdout).toBe("");
        expect(empty.stderr.split("\n")[0]).toBe('plans: unknown agent ""');
      }
      expect(existsSync(ran)).toBe(false);
    });

    /** A project with a plan, a starts log holding one line and a claude that records any call. */
    const startable = (name: string) => {
      const dir = fixture(name);
      writeFileSync(
        join(dir, "plans", "x.md"),
        "# X\n\nPlan only, 24 November 2026, for Javi; the executor builds it.\n",
      );
      const log = join(dir, ".claude", "starts.log");
      writeFileSync(log, `${JSON.stringify({ at: 1, name: "Old Executor 1 (lab)" })}\n`);
      const ran = join(dir, "ran");
      const env = {
        WORKFLOW_CLAUDE: fakeClaude(temp(`${name.toLowerCase()}-claude-`), { calls: ran }),
        WORKFLOW_STARTS_LOG: log,
      };
      const before = readFileSync(log, "utf8");
      const nothingStarted = () => {
        expect(readFileSync(log, "utf8")).toBe(before);
        expect(existsSync(ran)).toBe(false);
      };
      return { dir, env, nothingStarted };
    };
    /** Exit 2, stdout empty, the line first on stderr and the usage after it. */
    const refused = (done: ReturnType<typeof spawnSync>, line: string) => {
      expect(done.status).toBe(2);
      expect(done.stdout).toBe("");
      const [first, second] = String(done.stderr).split("\n");
      expect(first).toBe(line);
      expect(second.startsWith(usageStart)).toBe(true);
    };

    it("When plans start --dryy runs, then it exits 2, names the option on stderr and starts nothing", () => {
      const { dir, env, nothingStarted } = startable("Option");
      for (const args of [
        ["start", "--dryy"],
        ["start", "--dryy", "plans/x.md"],
        ["start", "plans/x.md", "--dryy"],
      ])
        refused(spawnIn(dir, args, env), 'plans: unknown option "--dryy"');
      nothingStarted();
    });

    it("When plans start --owner-said has no words, or a path or a flag in their place, then it exits 2 and starts nothing", () => {
      const { dir, env, nothingStarted } = startable("Needs");
      for (const args of [
        ["start", "plans/x.md", "--owner-said"],
        ["start", "--owner-said", "  ", "plans/x.md"],
        ["start", "--owner-said", "--dry", "plans/x.md"],
        ["start", "--owner-said", "plans/x.md"],
        ["start", "--owner-said", "plans/my plan.md"],
      ])
        refused(
          spawnIn(dir, args, env),
          "plans: plans start --owner-said needs what Javi said, in quotes, before the path.",
        );
      nothingStarted();
    });

    // plans/two-takers-on-one-brief.md
    it("When plans start --twice is given a plan, two paths, a twin or a brief whose copy exists, then it exits 2 and copies nothing", () => {
      const dir = fixture("Twice");
      const put = (name: string, text: string) => writeFileSync(join(dir, "plans", name), text);
      const brief = (more = "") =>
        `# B\n\nBrief for the planner, 5 December 2026, by the assistant with Javi.\n${more}\n## What was asked\n\nX.\n`;
      put("x.md", "# X\n\nPlan only, 24 November 2026, for Javi; the executor builds it.\n");
      put("b.md", brief());
      put("c.md", brief());
      put("c-b.md", brief());
      put("t-a.md", brief("\nTwin: plans/t-b.md, planned apart.\n"));
      put("d.md", `${brief()}\n## Dropped, 5 December 2026\n\nNot wanted.\n`);
      put("l.md", brief());
      // A brief a planner was just started on, before its Planning line (Codex C5).
      writeFileSync(
        join(dir, ".claude", "handed.deferred"),
        JSON.stringify({
          until: Date.now() + 30 * 60_000,
          pid: null,
          paths: ["plans/l.md"],
          leases: {
            "plans/l.md": {
              until: Date.now() + 30 * 60_000,
              holder: "twice-started-planner",
              held: true,
              by: "start",
              started: Date.now(),
              name: "Twice Planner 1 (lab)",
            },
          },
        }),
      );
      const listing = () => readdirSync(join(dir, "plans")).sort();
      const before = listing();
      const ran = join(dir, "ran");
      const env = { WORKFLOW_CLAUDE: fakeClaude(temp("twice-claude-"), { calls: ran }) };
      const lead =
        "plans: plans start --twice copies one brief for two planners. The command needs --agent planner and the path of a brief that no planner is planning or has planned.";
      const twice = (...args: string[]) => spawnIn(dir, ["start", "--twice", ...args], env);
      refused(
        twice("--agent", "planner", "plans/x.md"),
        `${lead} plans/x.md is a plan. Nothing was copied or started.`,
      );
      refused(
        twice("--agent", "planner", "plans/b.md", "plans/c.md"),
        `${lead} Two paths were given. Nothing was copied or started.`,
      );
      refused(
        twice("plans/b.md"),
        `${lead} --agent planner was not given. Nothing was copied or started.`,
      );
      refused(
        twice("--agent", "planner", "plans/t-a.md"),
        `${lead} plans/t-a.md is one of two copies already. Nothing was copied or started.`,
      );
      refused(
        twice("--agent", "planner", "plans/d.md"),
        `${lead} plans/d.md is dropped. Nothing was copied or started.`,
      );
      refused(
        twice("--agent", "planner", "plans/l.md"),
        `${lead} plans/l.md is a brief Twice Planner 1 (lab) is planning. Nothing was copied or started.`,
      );
      refused(
        twice("--agent", "planner", "plans/none.md"),
        `${lead} plans/none.md is not in plans/. Nothing was copied or started.`,
      );
      refused(
        twice("--agent", "planner", "plans/c.md"),
        "plans: plans start --twice would write plans/c-b.md, and a file of that name is already in plans/. Nothing was copied or started.",
      );
      expect(listing()).toEqual(before);
      expect(existsSync(ran)).toBe(false);
    });

    it("When plans hold has no name, no -- and command, a --wait that is no number or a word too many, then it exits 2 saying which", () => {
      const dir = fixture("Hold");
      const ran = join(dir, "ran");
      const touch = ["--", "sh", "-c", `touch ${ran}`];
      for (const [args, line] of [
        [[], "plans: plans hold needs a resource's name."],
        [touch, "plans: plans hold needs a resource's name."],
        [["--wait", "5", ...touch], "plans: plans hold needs a resource's name."],
        [["Big", ...touch], "plans: plans hold needs a resource's name."],
        [["browser"], "plans: plans hold needs -- and the command to run."],
        [["browser", "--"], "plans: plans hold needs -- and the command to run."],
        [["browser", "sh", "-c", "true"], "plans: plans hold needs -- and the command to run."],
        [
          ["browser", "--wait", "soon", ...touch],
          "plans: plans hold --wait takes minutes, a number.",
        ],
        [["browser", "--wait", "", ...touch], "plans: plans hold --wait takes minutes, a number."],
        [["browser", "--wait"], "plans: plans hold --wait takes minutes, a number."],
        [
          ["browser", "--wait", "1e309", ...touch],
          "plans: plans hold --wait takes minutes, a number.",
        ],
        [["--wait", "browser", ...touch], "plans: plans hold --wait takes minutes, a number."],
        [["browser", "--", ""], "plans: plans hold needs -- and the command to run."],
        [["browser", "extra", ...touch], "plans: plans hold takes one resource's name before --."],
        [["browser", "--typo", ...touch], 'plans: unknown option "--typo"'],
      ] as [string[], string][])
        refused(spawnIn(dir, ["hold", ...args]), line);
      expect(existsSync(ran)).toBe(false);
      expect(readdirSync(join(dir, ".claude")).filter((f) => f.includes(".hold."))).toEqual([]);
    });

    it("When plans or plans help runs, then it exits 0 with the queue or the usage on stdout", () => {
      const dir = fixture("Known");
      const listed = spawnIn(dir, []);
      expect(listed.status).toBe(0);
      expect(listed.stdout).not.toBe("");
      expect(listed.stdout.startsWith(usageStart)).toBe(false);
      for (const word of ["help", "--help", "-h"]) {
        const done = spawnIn(dir, [word]);
        expect(done.status).toBe(0);
        expect(done.stdout.startsWith(usageStart)).toBe(true);
        expect(done.stderr).toBe("");
      }
    });
  });

  describe("the read-only list", () => {
    it("takes substitution, eval, sort -o, --output, git branch -D and node as writing", () => {
      for (const command of [
        "echo $(touch x)",
        "echo `rm x`",
        "git branch -D feat",
        "cat a | sort -o a",
        "git log --output=x",
        "eval ls",
        "node --input-type=module -e 1",
        "find . -execdir rm {} +",
      ])
        expect(shellWrites(command), command).toBe(true);
    });
    it("reads git with -C or --no-pager, and git branch listing", () => {
      for (const command of [
        "git -C sub status",
        "git --no-pager log",
        "git branch --show-current",
        "git branch -a",
        "git branch",
      ])
        expect(shellWrites(command), command).toBe(false);
    });

    // plans/collaborating-when-claude-writes-the-code.md, part 2 and its tests.
    it("ranks related work by files in common, a pull request first, three at most, by suffix", () => {
      const pull = (number: number, files: string[], headRefName = `h${number}`) => ({
        number,
        title: `P${number}`,
        author: "anton",
        headRefName,
        files,
      });
      const qs = "plugins/workflow/scripts/plan-queue.mjs";
      const doc = "plugins/workflow/docs/workflow.md";
      const found = relatedWork(["scripts/plan-queue.mjs", "docs/workflow.md"], {
        pulls: [pull(1, [doc]), pull(2, [qs, doc]), pull(3, ["README.md"]), pull(4, [qs])],
        branches: [
          { name: "b-two", author: "henry", title: "B", files: [qs, doc] },
          { name: "b-one", author: "henry", title: "C", files: [doc] },
        ],
      });
      expect(found.map((one) => one.number ?? one.name)).toEqual([2, "b-two", 1]);
      expect(found[0]).toMatchObject({ kind: "pull", files: [qs, doc], own: "" });
      expect(found[1]).toMatchObject({ kind: "branch", title: "B", author: "henry" });
      // Nothing in common: nothing.
      expect(relatedWork(["apps/x.tsx"], { pulls: [pull(1, [doc])] })).toEqual([]);
      // A named path is no suffix of a file it only ends like.
      expect(relatedWork(["workflow.md"], { pulls: [pull(1, ["docs/myworkflow.md"])] })).toEqual(
        [],
      );
      // This queue's, by number or by its topic's branch.
      const own = new Map<number | string, string>([
        [1, "plans/one.md"],
        ["h4", "plans/four.md"],
      ]);
      expect(
        relatedWork(["docs/workflow.md", "scripts/plan-queue.mjs"], {
          pulls: [pull(1, [doc]), pull(4, [qs])],
          own,
        }).map((one) => one.own),
      ).toEqual(["plans/one.md", "plans/four.md"]);
    });

    it("reads the Related line under the header, past a status section, and nowhere else", () => {
      const head = "# P\n\nPlan only, 30 October 2026, for Javi.\n\nLands: topic x.\n";
      const of = (line: string) => relatedOf(`${head}${line}\n\n## What was asked\n`);
      expect(of("Related: #31.")).toEqual([{ kind: "pull", number: 31 }]);
      expect(of("Related: #31 and branch a-b.")).toEqual([
        { kind: "pull", number: 31 },
        { kind: "branch", name: "a-b" },
      ]);
      expect(of("Related: branch a-b.")).toEqual([{ kind: "branch", name: "a-b" }]);
      expect(of("Related: #3, #4 and\nbranch a-b")).toHaveLength(3);
      // Another person's branch in Git's shape, the line's full stop not its name's.
      expect(of("Related: #31 and branch fix/pictures-v1.2.")).toEqual([
        { kind: "pull", number: 31 },
        { kind: "branch", name: "fix/pictures-v1.2" },
      ]);
      // A bare `Related:` does not take the next line's issue reference.
      expect(of("Related:\n#5 is another thing.")).toBeNull();
      expect(of("")).toBeNull();
      expect(
        relatedOf(
          `# P\n\n## Building, 30 October 2026, session abc\n\nPlan only, 30 October 2026.\n\nRelated: #31.\n`,
        ),
      ).toEqual([{ kind: "pull", number: 31 }]);
      expect(relatedOf(`${head}\n## What was asked\n\nRelated: #31.\n`)).toBeNull();
      expect(relatedOf(`${head}\n\`\`\`\nRelated: #31.\n\`\`\`\n\n## What was asked\n`)).toBeNull();
      // A brief's, under its header line.
      expect(
        stateOf(
          "# B\n\nBrief for the planner, 30 October 2026, by the assistant with Javi.\n\nRelated: #7.\n\n## What was asked\n",
        ),
      ).toMatchObject({ state: "brief", relatedTo: [{ kind: "pull", number: 7 }] });
    });

    it("words related lines with the queue's own, two files and the rest counted", () => {
      const plans = [
        { path: "plans/mine.md", state: "built", pr: 24, topic: "", lands: { name: "shown" } },
        { path: "plans/next.md", state: "ready", lands: { kind: "topic", name: "next" } },
      ];
      expect(ownOf(plans as never)).toEqual(
        new Map<number | string, string>([
          [24, "plans/mine.md"],
          ["shown", "plans/mine.md"],
          ["next", "plans/next.md"],
        ]),
      );
      const text = "Change a/x.mjs, a/y.mjs, a/z.mjs and b/w.md.";
      const lines = relatedLines(text, plans as never, {
        pulls: [
          {
            number: 31,
            title: "Pictures kept",
            author: "anton",
            headRefName: "pictures",
            files: ["a/x.mjs", "a/y.mjs", "a/z.mjs"],
          },
          { number: 24, title: "Shown", author: "javi", headRefName: "shown", files: ["b/w.md"] },
        ],
        branches: [{ name: "next", author: "javi", title: "Next step", files: ["b/w.md"] }],
      });
      // A plan's own topic is never related to it.
      expect(
        relatedLines(
          text,
          plans as never,
          {
            pulls: [],
            branches: [{ name: "next", author: "javi", title: "Next step", files: ["b/w.md"] }],
          },
          { topic: "next" },
        ),
      ).toEqual([]);
      expect(lines).toEqual([
        'looks related to #31 "Pictures kept" (anton; both name a/x.mjs, a/y.mjs and 1 more)',
        'looks related to #24 "Shown" (this queue\'s, plans/mine.md, topic shown; both name b/w.md)',
        'looks related to branch next, "Next step" (this queue\'s, plans/next.md; both name b/w.md)',
      ]);
      // The day's fixes pull request is the queue's own but no topic to land in.
      expect(
        relatedLines(text, [{ path: "plans/fix.md", state: "built", pr: 40 }] as never, {
          pulls: [
            {
              number: 40,
              title: "Fixes",
              author: "javi",
              headRefName: "fixes-2026-11-07",
              files: ["b/w.md"],
            },
          ],
        }),
      ).toEqual(['looks related to #40 "Fixes" (this queue\'s, plans/fix.md; both name b/w.md)']);
    });

    it("prints related lines under briefs and ready plans in the pull request mode only", () => {
      const write = (dir: string) => {
        writeFileSync(
          join(dir, "plans", "brief.md"),
          "# B\n\nBrief for the planner, 30 October 2026, by the assistant with Javi.\n\n## What was asked\n\nChange scripts/plan-queue.mjs.\n",
        );
        writeFileSync(
          join(dir, "plans", "ready.md"),
          "# R\n\nPlan only, 30 October 2026, for Javi.\n\nLands: topic shown.\nRelated: #31.\n\n## What was asked\n\nChange docs/workflow.md.\n",
        );
        writeFileSync(
          join(dir, "plans", "earlier.md"),
          "# E\n\nPlan only, 29 October 2026, for Javi.\n\nLands: topic earlier.\n\n## Built, 29 October 2026\n\nPull request #33 (https://github.com/o/r/pull/33) to test from branch earlier, commit 61c4a812; open.\n",
        );
      };
      const pulls = [
        {
          number: 31,
          title: "Pictures kept",
          author: "anton",
          headRefName: "pictures",
          files: ["plugins/workflow/scripts/plan-queue.mjs"],
        },
        {
          number: 32,
          title: "Shown",
          author: "javi",
          headRefName: "shown",
          files: ["plugins/workflow/docs/workflow.md"],
        },
        {
          number: 33,
          title: "Earlier",
          author: "javi",
          headRefName: "earlier",
          files: ["plugins/workflow/docs/workflow.md"],
        },
      ];
      const listed = (dir: string, readers: object | null, related = true) =>
        execFileSync(
          "node",
          [
            "--input-type=module",
            "-e",
            `import { list } from ${JSON.stringify(join(here, queue))};
             console.log(list({ live: [], related: ${related}, readers: JSON.parse(process.env.READERS) }));`,
          ],
          {
            encoding: "utf8",
            env: { ...process.env, CLAUDE_PROJECT_DIR: dir, READERS: JSON.stringify(readers) },
          },
        );
      const dir = fixture("Related", "land: pull-request\n");
      write(dir);
      const out = listed(dir, { pulls, branches: [] });
      expect(out).toMatch(
        /plans\/brief\.md +brief, 30 October\n    looks related to #31 "Pictures kept" \(anton; both name plugins\/workflow\/scripts\/plan-queue\.mjs\)\n/,
      );
      expect(out).toMatch(
        /plans\/ready\.md +Plan only, 30 October, topic shown, related: #31\n    looks related to #33 "Earlier" \(this queue's, plans\/earlier\.md, topic earlier; both name plugins\/workflow\/docs\/workflow\.md\)\n/,
      );
      // Its own topic's pull request is not related to it.
      expect(out).not.toContain("#32");
      // `gh` unread: said once, under the first row, and the branches still read.
      const unread = listed(dir, {
        pulls: null,
        branches: [{ name: "x-y", author: "henry", title: "T", files: ["docs/workflow.md"] }],
      });
      expect(unread.match(/related work not read \(gh\)/g)).toHaveLength(1);
      expect(unread).toMatch(/brief, 30 October\n    related work not read \(gh\)\n/);
      expect(unread).toContain(
        'looks related to branch x-y, "T" (henry; both name docs/workflow.md)',
      );
      // Off with related: false, and in the push mode.
      expect(listed(dir, { pulls, branches: [] }, false)).not.toContain("looks related");
      const pushMode = fixture("RelatedPush");
      write(pushMode);
      const pushed = listed(pushMode, { pulls, branches: [] });
      expect(pushed).not.toContain("looks related");
      expect(pushed).not.toContain("related: #31");
    });

    it("reads no related work in a hook's table", () => {
      const dir = fixture("RelatedHook", "land: pull-request\n");
      writeFileSync(
        join(dir, "plans", "ready.md"),
        "# R\n\nPlan only, 30 October 2026, for Javi.\n\n## What was asked\n\nChange docs/workflow.md.\n",
      );
      const bin = temp("queue-gh-related-");
      const log = join(bin, "calls.log");
      writeFileSync(join(bin, "gh"), `#!/bin/sh\necho "$*" >> ${log}\nexit 1\n`);
      chmodSync(join(bin, "gh"), 0o755);
      const env = { PATH: `${bin}:${process.env.PATH}` };
      const said = runIn(dir, ["prompt"], env, {
        session_id: `related-hook-${process.pid}`,
        agent_type: "executor",
        cwd: join(dir, ".claude", "worktrees", "executor-1"),
        prompt: "Build the plans.",
      });
      expect(said).toContain("plans/ready.md");
      expect(said).not.toContain("related work not read");
      expect(existsSync(log) ? readFileSync(log, "utf8") : "").not.toContain("files");
      // The command reads it.
      const listed = runIn(dir, ["list"], env);
      expect(listed).toContain("related work not read (gh)");
      expect(readFileSync(log, "utf8")).toContain("number,title,author,headRefName,files");
    });

    it("reads the open pull requests' files, and the pushed branches past the branch", () => {
      const calls: string[][] = [];
      expect(
        openPulls({
          run: ((_: string, args: string[]) => {
            calls.push(args);
            return JSON.stringify([
              {
                number: 31,
                title: "T",
                author: { login: "anton" },
                headRefName: "pictures",
                files: [{ path: "a/b.md", additions: 1 }],
              },
            ]);
          }) as never,
        }),
      ).toEqual([
        { number: 31, title: "T", author: "anton", headRefName: "pictures", files: ["a/b.md"] },
      ]);
      expect(calls[0]).toContain("number,title,author,headRefName,files");
      expect(
        openPulls({
          run: (() => {
            throw new Error("no gh");
          }) as never,
        }),
      ).toBeNull();
      const now = Date.UTC(2026, 9, 30);
      const day = 24 * 60 * 60;
      const at = (days: number) => String(now / 1000 - days * day);
      const refs = [
        `origin\tsha\t${at(0)}\tjavi\tHEAD`,
        `origin/test\tsha\t${at(0)}\tjavi\tthe branch`,
        `origin/main\tsha\t${at(0)}\tjavi\tmain`,
        `origin/pictures\tsha\t${at(1)}\tanton\ta pull request's head`,
        `origin/kept\tsha\t${at(2)}\tanton\tKept`,
        `origin/merged\tsha\t${at(3)}\tjavi\tMerged`,
        `origin/squashed\tc0ffee\t${at(2)}\tjavi\tSquashed`,
        `origin/old\tsha\t${at(31)}\thenry\tOld`,
        ...Array.from(
          { length: 25 },
          (_, i) => `origin/many-${i}\tsha\t${at(4)}\thenry\tMany ${i}`,
        ),
      ].join("\n");
      const seen: string[][] = [];
      const run = (args: string[]) => {
        seen.push(args);
        if (args[0] === "fetch") throw new Error("offline");
        if (args[0] === "for-each-ref") return refs;
        if (args[0] === "diff") return args[2].endsWith("/merged") ? "" : "docs/x.md\n";
        throw new Error(args.join(" "));
      };
      const merged = new Map([["squashed", "c0ffee"]]);
      const branches = pushedBranches({ run, base: "test", heads: ["pictures"], merged, now });
      expect(seen[0]).toEqual(["fetch", "--prune", "--quiet", "origin"]);
      expect(branches[0]).toEqual({
        name: "kept",
        author: "anton",
        title: "Kept",
        files: ["docs/x.md"],
      });
      const names = branches.map((one) => one.name);
      for (const gone of ["HEAD", "test", "main", "pictures", "merged", "squashed", "old"])
        expect(names).not.toContain(gone);
      // Twenty read, the merged one among them and dropped.
      expect(names).toHaveLength(19);
      expect(seen.filter((args) => args[0] === "diff")).toHaveLength(20);
      expect(seen.find((args) => args[0] === "diff")?.[2]).toBe("origin/test...origin/kept");
      // No fetch when asked, and nothing read past the deadline.
      seen.length = 0;
      pushedBranches({ run, base: "test", now, fetch: false });
      expect(seen[0][0]).toBe("for-each-ref");
      seen.length = 0;
      expect(pushedBranches({ run, base: "test", now, deadline: Date.now() - 1 })).toEqual([]);
      expect(seen.filter((args) => args[0] === "diff")).toHaveLength(0);
    });
  });

  describe("stateOf", () => {
    // plans/dropped-plan-state.md: the Lands line is read on a dropped plan too.
    it("reads a dropped plan with its Lands line", () => {
      const text =
        "# P\n\nPlan only, 30 October 2026, for Javi.\n\nLands: fix.\n\n## Dropped, 30 October 2026\n\nDropped on Javi's word: folded into plans/x.md.\n";
      expect(stateOf(text)).toMatchObject({
        state: "dropped",
        lands: { kind: "fix", now: false },
        droppedDay: "30 October 2026",
        why: "folded into plans/x.md",
      });
    });

    // plans/pull-requests-by-topic.md, part 1 and part 6.
    it("reads the Lands line under the header, and none as null", () => {
      const head = "# P\n\nPlan only, 30 October 2026, for Javi.\n\n";
      const lands = (line: string) => stateOf(`${head}${line}\n\n## What was asked\n`)?.lands;
      expect(lands("Lands: fix.")).toEqual({ kind: "fix", now: false });
      expect(lands("Lands: fix, now.")).toEqual({ kind: "fix", now: true });
      // plans/merged-pr-refreshes-the-rest.md, part 4.
      expect(landsOf(`${head}Lands: refresh.\n`)).toEqual({ kind: "refresh" });
      expect(landsWords({ kind: "refresh" })).toBe("a refresh");
      expect(landsUnread(`${head}Lands: refresh.\n`)).toBe(false);
      // plans/topic-opens-when-nothing-waits.md: a topic is its name, and the
      // marks written before 26 November are read and mean nothing.
      expect(lands("Lands: topic x.")).toEqual({ kind: "topic", name: "x" });
      expect(lands("Lands: topic x; lands in #7.")).toEqual({ kind: "topic", name: "x", into: 7 });
      expect(lands("Lands: topic x; stacked on #7.")).toEqual({
        kind: "topic",
        name: "x",
        stackedOn: 7,
      });
      expect(lands("Lands: topic x, waiting.")).toEqual({ kind: "topic", name: "x" });
      expect(lands("Lands: topic x, ready; lands in #7.")).toEqual({
        kind: "topic",
        name: "x",
        into: 7,
      });
      expect(lands("Lands: topic pictures, ready.")).toEqual({ kind: "topic", name: "pictures" });
      expect(landsWords({ kind: "topic", name: "x", into: 7 })).toBe("topic x, lands in #7");
      expect(lands("")).toBeNull();
      // Hand-wrapped, or with its full stop left off.
      expect(lands("Lands: topic pull-requests-by-topic,\nwaiting.")).toEqual({
        kind: "topic",
        name: "pull-requests-by-topic",
      });
      expect(lands("Lands: topic pull-requests-by-topic")).toEqual({
        kind: "topic",
        name: "pull-requests-by-topic",
      });
      expect(lands("Lands: fix")).toEqual({ kind: "fix", now: false });
      // plans/lands-line-suffix.md: the pull request it lands in, or is stacked
      // on, after the topic's name, where agents write it.
      expect(lands("Lands: topic headless-ui; lands in #52.")).toEqual({
        kind: "topic",
        name: "headless-ui",
        into: 52,
      });
      expect(lands("Lands: topic ai-client; stacked on #52.")).toEqual({
        kind: "topic",
        name: "ai-client",
        stackedOn: 52,
      });
      expect(lands("Lands: topic x, waiting; lands\nin #7")).toEqual({
        kind: "topic",
        name: "x",
        into: 7,
      });
      expect(lands("Lands: topic x, someday.")).toBeNull();
      expect(lands("Lands: topic Bad Name, ready.")).toBeNull();
      expect(lands("Lands: fix; lands in #52.")).toBeNull();
      // An example quoted in a fence is not the plan's line (/code-review).
      expect(lands("```\nLands: topic headless-ui.\n```")).toBeNull();
      // A Lands line inside a later section is not the plan's.
      expect(stateOf(`${head}## What was asked\n\nLands: fix.\n`)?.lands).toBeNull();
      // Past a status section written above the header.
      expect(
        stateOf(
          `# P\n\n## Building, 30 October 2026, session abc\n\nPlan only, 30 October 2026.\n\nLands: fix.\n`,
        )?.lands,
      ).toEqual({ kind: "fix", now: false });
    });

    // plans/pull-requests-small-and-plain.md, part 1.
    it("reads a Lands line that lands in a pull request as its fix", () => {
      const head = "# P\n\nPlan only, 27 November 2026, for Javi.\n\n";
      const text = (line: string) => `${head}${line}\n\n## What was asked\n`;
      expect(landsOf(text("Lands: topic x; lands in #7 as its fix."))).toEqual({
        kind: "topic",
        name: "x",
        into: 7,
        fix: true,
      });
      expect(landsOf(text("Lands: topic x; lands in #7 as\nits fix"))).toEqual({
        kind: "topic",
        name: "x",
        into: 7,
        fix: true,
      });
      // Written before 28 November 2026, it means lands in #7 now.
      expect(landsWords({ kind: "topic", name: "x", into: 7, fix: true })).toBe(
        "topic x, lands in #7",
      );
      // A stacked plan is never the fix of the pull request it is stacked on.
      expect(landsOf(text("Lands: topic x; stacked on #7 as its fix."))).toBeNull();
      expect(landsUnread(text("Lands: topic x; stacked on #7 as its fix."))).toBe(true);
      expect(landsUnread(text("Lands: topic x; lands in #7 as its fix."))).toBe(false);
    });

    // plans/fewer-pull-requests-no-closes-lines.md, part 1.
    it("counts a pull request's plans and lands the next one in it, whatever it holds", () => {
      const topic = (name: string, more: Record<string, unknown> = {}) => ({
        kind: "topic",
        name,
        ...more,
      });
      const built = (name: string, pr = 9) => ({
        path: `plans/${name}.md`,
        kind: "Plan only",
        state: "built",
        pr,
        lands: topic("big"),
      });
      const plan = (name: string, state: string, lands: unknown) => ({
        path: `plans/${name}.md`,
        kind: "Plan only",
        state,
        lands,
      });
      const ask = plan("ask", "ready", topic("big", { into: 9 }));
      const four = ["b1", "b2", "b3", "b4"].map((name) => built(name));
      const thirty = Array.from({ length: 30 }, (_, i) => built(`b${i + 1}`));
      const room = (plans: unknown[], path = "plans/ask.md", number = 9) =>
        roomIn(plans as never, number, path);
      // Four built in #9: it lands in #9.
      expect(room([...four, ask])).toEqual({
        named: true,
        holds: four.map((one) => one.path),
        lands: { kind: "in", name: "big" },
      });
      // Thirty built, and topics stacked on it: it lands in #9 all the same.
      const side = (name: string) => plan(name, "ready", topic("side", { stackedOn: 9 }));
      expect(room([...thirty, side("s1"), side("s2"), ask])).toEqual({
        named: true,
        holds: thirty.map((one) => one.path),
        lands: { kind: "in", name: "big" },
      });
      // A line written as its fix before 28 November 2026 lands in it as any other.
      expect(
        room([...thirty, { ...ask, lands: topic("big", { into: 9, fix: true }) }]).lands,
      ).toEqual({ kind: "in", name: "big" });
      // A plan being built counts no waiting plan; a waiting plan counts them.
      const waiting = plan("w1", "ready", topic("big"));
      expect(room([...four, waiting, { ...ask, state: "building" }]).holds).toEqual(
        four.map((one) => one.path),
      );
      expect(room([...four, waiting, ask]).holds).toEqual([
        ...four.map((one) => one.path),
        "plans/w1.md",
      ]);
      for (const state of ["planned", "handed", "building"])
        expect(room([...four, { ...waiting, state }, ask]).holds).toContain("plans/w1.md");
      // A handed plan is mid-build, so it counts for a plan being built too (/code-review).
      expect(
        room([...four, { ...waiting, state: "handed" }, { ...ask, state: "building" }]).holds,
      ).toContain("plans/w1.md");
      // It lands on the pull request's topic, the line to write.
      expect(room([...four, plan("ask", "ready", null)]).lands).toEqual({
        kind: "in",
        name: "big",
      });
      // A plan of a stacked topic's own pull request, stacked on its base, counts there (Codex C4).
      const sideBuilt = ["t1", "t2", "t3", "t4"].map((name) => ({
        ...built(name, 12),
        lands: topic("side", { stackedOn: 9 }),
      }));
      expect(
        room([...sideBuilt, plan("t5", "ready", topic("side", { stackedOn: 9 }))], "", 12).holds,
      ).toHaveLength(5);
      // A plan stacked on a pull request says nothing of whose it is (Codex C6).
      expect(
        room([plan("on", "ready", topic("adapter", { stackedOn: 250 }))], "plans/next.md", 250),
      ).toMatchObject({ named: false, holds: [] });
      // Not counted: a dropped plan, a brief, a Lands: fix. plan and the asking plan.
      expect(
        room([
          ...four,
          plan("d1", "dropped", topic("big", { into: 9 })),
          { path: "plans/br.md", kind: "Brief", state: "brief", lands: topic("big") },
          plan("f1", "ready", { kind: "fix", now: false }),
          plan("r1", "ready", { kind: "refresh" }),
          ask,
        ]).holds,
      ).toEqual(four.map((one) => one.path));
      // A waiting plan of #9's topic with no suffix is counted; one that says lands in #12 is not.
      expect(
        room([
          ...four,
          plan("w2", "ready", topic("big")),
          plan("w3", "ready", topic("big", { into: 12 })),
          ask,
        ]).holds,
      ).toEqual([...four.map((one) => one.path), "plans/w2.md"]);
      // With no path, the count only; a number no plan names is not the queue's.
      expect(roomIn([...thirty, waiting] as never, 9)).toEqual({
        named: true,
        holds: [...thirty.map((one) => one.path), "plans/w1.md"],
        lands: null,
      });
      expect(room([...four, ask], "plans/ask.md", 10)).toMatchObject({ named: false, holds: [] });
    });

    it("reads a fix pushed straight, a topic waiting, and a pull request opened or joined later", () => {
      const head = "# P\n\nPlan only, 30 October 2026, for Javi.\n\n## Built, 30 October 2026\n\n";
      expect(
        stateOf(`${head}Pushed straight to test as a fix, commit 61c4a812; image.yml green.\n`),
      ).toMatchObject({ state: "built", fix: true, topic: "", sha: "61c4a812", pr: 0 });
      const waiting = `${head}On topic pictures, commit 61c4a812, branch pushed; its pull request waits.\n`;
      expect(stateOf(waiting)).toMatchObject({ fix: false, topic: "pictures", pr: 0 });
      expect(
        stateOf(
          waiting.replace(
            "waits.\n",
            "waits.\nPull request #22 (https://github.com/o/r/pull/22) opened 30 October 2026 with plans/x.md.\n",
          ),
        ),
      ).toMatchObject({ topic: "pictures", pr: 22 });
      expect(
        stateOf(
          `${head}Pull request #22 (https://github.com/o/r/pull/22) joined, commit 61c4a812; open.\n`,
        ),
      ).toMatchObject({ pr: 22, sha: "61c4a812" });
      expect(
        stateOf(
          `${head}Pull request #23 (https://github.com/o/r/pull/23) of the day's fixes, commit 61c4a812; open.\n`,
        ),
      ).toMatchObject({ pr: 23, sha: "61c4a812" });
    });

    it("reads the pull request a Built section names, and none as 0", () => {
      const head = "# P\n\nPlan only, 28 October 2026, for Javi.\n\n## Built, 28 October 2026\n\n";
      expect(
        stateOf(
          `${head}Pull request #21 (https://github.com/o/r/pull/21) to test from branch x, commit 61c4a812; open.\n`,
        ),
      ).toMatchObject({ state: "built", sha: "61c4a812", pr: 21 });
      expect(stateOf(`${head}Branch x, commit 61c4a812 on test.\n`)).toMatchObject({
        state: "built",
        sha: "61c4a812",
        pr: 0,
      });
    });

    it("reads a plan that names the brief it replaced as a plan", () => {
      const text =
        "# A plan\n\nPlan only, 27 October 2026, for Javi.\nIt replaces the brief (Brief for the planner, 27 October 2026).\n";
      expect(text.split("\n")[3]).toContain("Brief for the planner");
      expect(stateOf(text)).toMatchObject({ state: "ready" });
    });
    it("reads a handed-over branch name whole, dots and all", () => {
      const handed = (line: string) =>
        stateOf(
          `# P\n\n## Handing over, 27 October 2026\n\nStep in hand: 3\n\n${line}\n\nPlan only, 27 October 2026.\n`,
        );
      expect(handed("On branch `feat/v1.2`.")).toMatchObject({ branch: "feat/v1.2" });
      expect(handed("On branch feat/v1.2.")).toMatchObject({ branch: "feat/v1.2" });
      expect(handed("On branch feat/v1.2, then the push.")).toMatchObject({ branch: "feat/v1.2" });
      expect(handed("The work is on branch queue-faults")).toMatchObject({
        branch: "queue-faults",
      });
    });
  });

  it("refuses the first stop on a red run, and lets a continued stop pass", () => {
    const dir = fixture("Run", "run: checks.yml\n");
    writeFileSync(join(dir, "README"), "one\n");
    g(dir, "add", ".");
    g(dir, "commit", "-q", "-m", "one");
    const sha = g(dir, "rev-parse", "HEAD");
    const bin = temp("queue-gh-");
    writeFileSync(
      join(bin, "gh"),
      `#!/bin/sh\necho '[{"databaseId":7,"status":"completed","conclusion":"failure","headSha":"${sha}"}]'\n`,
    );
    chmodSync(join(bin, "gh"), 0o755);
    const env = { PATH: `${bin}:${process.env.PATH}` };
    const stop = (active: boolean) =>
      runIn(dir, ["stop"], env, {
        session_id: `red-run-${process.pid}`,
        agent_type: "executor",
        stop_hook_active: active,
      });
    const first = stop(false);
    expect(first).toContain('"decision":"block"');
    expect(first).toContain("(7) is failed");
    expect(stop(true)).toBe("");
    // A later turn's first stop refuses again.
    expect(stop(false)).toContain("(7) is failed");
  });

  it("lists a plan built as a pull request by its number and state, and one pushed by its commit", () => {
    const dir = fixture("Listed", "land: pull-request\n");
    const day = today();
    writeFileSync(
      join(dir, "plans", "by-pull.md"),
      `# A\n\nPlan only, 28 October 2026, for Javi.\n\n## Built, ${day}\n\nPull request #21 (https://github.com/o/r/pull/21) to test from branch x, commit 61c4a812; draft.\n`,
    );
    // plans/owner-reviews-before-anyone-else.md: a draft waits on its owner, read off `isDraft`.
    writeFileSync(
      join(dir, "plans", "ready-pull.md"),
      `# C\n\nPlan only, 28 October 2026, for Javi.\n\n## Built, ${day}\n\nPull request #22 (https://github.com/o/r/pull/22) to test from branch z, commit 71c4a812; draft.\n`,
    );
    writeFileSync(
      join(dir, "plans", "merged-pull.md"),
      `# D\n\nPlan only, 28 October 2026, for Javi.\n\n## Built, ${day}\n\nPull request #23 (https://github.com/o/r/pull/23) to test from branch w, commit 81c4a812; draft.\n`,
    );
    writeFileSync(
      join(dir, "plans", "pushed.md"),
      `# B\n\nPlan only, 28 October 2026, for Javi.\n\n## Built, ${day}\n\nBranch y, commit 1234abcd on test.\n`,
    );
    const bin = temp("queue-gh-list-");
    writeFileSync(
      join(bin, "gh"),
      `#!/bin/sh\nif [ "$1 $2 $3 $4" = "pr list --state all" ]; then echo '[{"number":21,"state":"OPEN","isDraft":true},{"number":22,"state":"OPEN","isDraft":false},{"number":23,"state":"MERGED","isDraft":false}]'; else exit 1; fi\n`,
    );
    chmodSync(join(bin, "gh"), 0o755);
    const listed = runIn(dir, ["list"], { PATH: `${bin}:${process.env.PATH}` });
    expect(listed).toMatch(/plans\/by-pull\.md\s+#21, draft\n/);
    expect(listed).toMatch(/plans\/ready-pull\.md\s+#22, open\n/);
    expect(listed).toMatch(/plans\/merged-pull\.md\s+#23, merged\n/);
    expect(listed).toMatch(/plans\/pushed\.md\s+1234abcd, on test/);
    // No `gh` on the PATH: the number alone.
    const empty = temp("queue-no-gh-");
    for (const tool of ["git", "node"])
      execFileSync("ln", [
        "-s",
        execFileSync("which", [tool], { encoding: "utf8" }).trim(),
        join(empty, tool),
      ]);
    const bare = runIn(dir, ["list"], { PATH: empty });
    expect(bare).toMatch(/plans\/by-pull\.md\s+#21\n/);
  });

  // plans/topic-opens-when-nothing-waits.md, part 3: each topic waiting for a
  // pull request says why, and one with none to open is not listed.
  it("lists a fix pushed straight, a waiting topic and the Ready plans' landings", () => {
    const dir = fixture("Topics", "land: pull-request\n");
    const day = today();
    const built = (name: string, title: string, line: string) =>
      writeFileSync(
        join(dir, "plans", name),
        `# ${title}\n\nPlan only, 30 October 2026, for Javi.\n\n## Built, ${day}\n\n${line}\n`,
      );
    built("fix.md", "F", "Pushed straight to test as a fix, commit 61c4a812; checks.yml green.");
    built(
      "refresh.md",
      "R",
      "Refreshed: #43 at 1a2b3c4d, #44 at 2b3c4d5e; left: #38, another person's.",
    );
    built(
      "x.md",
      "X",
      "On topic pictures, commit 1234abcd, branch pushed; its pull request waits.",
    );
    built(
      "y.md",
      "Y",
      "On topic opened, commit 2234abcd, branch pushed; its pull request waits.\nPull request #22 (https://github.com/o/r/pull/22) opened 30 October 2026 with plans/z.md.",
    );
    const ready = (name: string, line: string) =>
      writeFileSync(
        join(dir, "plans", name),
        `# R\n\nPlan only, 30 October 2026, for Javi.\n\n${line}\n\n## What was asked\n`,
      );
    ready("ready-topic.md", "Lands: topic pictures.");
    ready("ready-fix.md", "Lands: fix, now.");
    ready("ready-refresh.md", "Lands: refresh.");
    ready("no-line.md", "");
    // Nothing queued for it, and the day's fixes.
    built("r.md", "C", "On topic colours, commit 5234abcd, branch pushed; its pull request waits.");
    built(
      "f.md",
      "D",
      "On topic fixes-2026-11-27, commit 6234abcd, branch pushed; its pull request waits.",
    );
    // A topic opened by the plan that opened it alone: its Lands line names it.
    writeFileSync(
      join(dir, "plans", "w.md"),
      `# W\n\nPlan only, 30 October 2026, for Javi.\n\n## Built, ${day}\n\nOn topic shown, commit 3234abcd, branch pushed; its pull request waits.\n`,
    );
    writeFileSync(
      join(dir, "plans", "v.md"),
      `# V\n\nPlan only, 30 October 2026, for Javi.\n\nLands: topic shown.\n\n## Built, ${day}\n\nPull request #24 (https://github.com/o/r/pull/24) to test from branch shown, commit 4234abcd; open.\n`,
    );
    const empty = temp("queue-no-gh-topics-");
    for (const tool of ["git", "node"])
      execFileSync("ln", [
        "-s",
        execFileSync("which", [tool], { encoding: "utf8" }).trim(),
        join(empty, tool),
      ]);
    const listed = runIn(dir, ["list"], { PATH: empty });
    expect(listed).toMatch(/plans\/fix\.md\s+61c4a812, on test, a fix\n/);
    expect(listed).toMatch(/plans\/refresh\.md\s+a refresh\n/);
    expect(listed).toMatch(/plans\/ready-refresh\.md\s+Plan only, 30 October, a refresh\n/);
    expect(listed).toMatch(/plans\/x\.md\s+topic pictures, its pull request waits\n/);
    expect(listed).toMatch(/plans\/y\.md\s+#22\n/);
    expect(listed).toContain("\nTopics waiting for a pull request\n");
    expect(listed).toContain(
      "\n  pictures: plans/x.md; opens once plans/ready-topic.md is built\n",
    );
    expect(listed).toContain(
      "\n  colours: plans/r.md; nothing is queued for it, so the next plan's start opens it\n",
    );
    expect(listed).toContain(
      '\n  fixes-2026-11-27: plans/f.md; small fixes with no pull request yet: one is opened the next time any plan starts to be built; run "plans fixes" for the new pull request\'s branch and title\n',
    );
    expect(listed).not.toContain("opened: plans/y.md");
    expect(listed).not.toContain("shown: plans/w.md");
    expect(listed).toMatch(/plans\/no-line\.md\s+Plan only, 30 October, topic no-line\n/);
    expect(listed).toMatch(/plans\/ready-topic\.md\s+Plan only, 30 October, topic pictures\n/);
    expect(listed).toMatch(/plans\/ready-fix\.md\s+Plan only, 30 October, a fix, now\n/);
    expect(listed).not.toContain("Lands line not read");
    // plans/lands-line-suffix.md: the pull request after the state keeps the
    // topic, and a line the queue cannot read is said, not taken for the file.
    ready("headless-ui-controls.md", "Lands: topic headless-ui; lands in #52.");
    ready("ai-client-stack.md", "Lands: topic ai-client; stacked on #52.");
    ready("bad-name.md", "Lands: topic Bad Name.");
    const suffixed = runIn(dir, ["list"], { PATH: empty });
    // plans/related-plans-share-a-pull-request.md: the row says where it lands.
    expect(suffixed).toMatch(
      /plans\/headless-ui-controls\.md\s+Plan only, 30 October, topic headless-ui, lands in #52\n/,
    );
    expect(suffixed).toMatch(
      /plans\/ai-client-stack\.md\s+Plan only, 30 October, topic ai-client, stacked on #52\n/,
    );
    expect(suffixed).toContain("Lands line not read: plans/bad-name.md\n");
    expect(suffixed).not.toMatch(/Lands line not read: .*plans\/(?:headless|ai-client|ready)/);
    // Two queued: both named.
    ready("ready-topic-2.md", "Lands: topic pictures.");
    expect(runIn(dir, ["list"], { PATH: empty })).toContain(
      "  pictures: plans/x.md; opens once plans/ready-topic.md and plans/ready-topic-2.md are built\n",
    );
    // plans/fewer-pull-requests-no-closes-lines.md, part 1: five built wait
    // for what is queued as any topic does.
    for (const name of ["big1.md", "big2.md", "big3.md", "big4.md", "big5.md"])
      built(name, "B", "On topic big, commit 7234abcd, branch pushed; its pull request waits.");
    ready("big-next.md", "Lands: topic big.");
    expect(runIn(dir, ["list"], { PATH: empty })).toContain(
      "\n  big: plans/big1.md, plans/big2.md, plans/big3.md, plans/big4.md, plans/big5.md; opens once plans/big-next.md is built\n",
    );
    // A topic with no pull request to open: its row says so, and it waits for nothing.
    built(
      "x.md",
      "X",
      "On topic pictures, commit 1234abcd, branch pushed; its pull request waits.\nNo pull request: branch pictures is gone from origin.",
    );
    const none = runIn(dir, ["list"], { PATH: empty });
    expect(none).toMatch(/plans\/x\.md\s+topic pictures, no pull request\n/);
    expect(none).not.toContain("  pictures: plans/x.md");
    // plans/stacked-merged-parent-gaps.md, part 3: stacked on a parent closed without merging,
    // its branch gone, the two lines take the topic off the waiting list.
    built(
      "closed.md",
      "K",
      "On topic after-closed, commit 9234abcd, branch pushed; no pull request.\nNo pull request: #31, which topic after-closed is stacked on, was closed without merging and its branch is gone.",
    );
    const closed = runIn(dir, ["list"], { PATH: empty });
    expect(closed).toMatch(/plans\/closed\.md\s+topic after-closed, no pull request\n/);
    expect(closed).not.toContain("  after-closed: plans/closed.md");
    // Outside the pull request mode the line means nothing, so it is not said (Codex).
    const pushMode = fixture("TopicsPush");
    writeFileSync(
      join(pushMode, "plans", "bad-name.md"),
      "# R\n\nPlan only, 30 October 2026, for Javi.\n\nLands: topic Bad Name.\n\n## What was asked\n",
    );
    expect(runIn(pushMode, ["list"], { PATH: empty })).not.toContain("Lands line not read");
  });

  // plans/fixes-part-two-same-day.md: plans fixes says the owner's day, the
  // day's branch, its pull request or the title one opens with, and each fixes
  // branch left without one.
  describe("plans fixes", () => {
    let stub: string;
    beforeAll(() => {
      stub = temp("fixes-gh-");
      // gh pr list: the pulls STUB_PULLS gives the --head, [] for any other;
      // with STUB_FAIL, gh's failure.
      writeFileSync(
        join(stub, "gh"),
        `#!/usr/bin/env node
const args = process.argv.slice(2);
if (process.env.STUB_FAIL) {
  process.stderr.write("HTTP 502: Bad Gateway (https://api.github.com/graphql)\\n");
  process.exit(1);
}
const head = args[args.indexOf("--head") + 1];
const pulls = JSON.parse(process.env.STUB_PULLS || "{}");
process.stdout.write(JSON.stringify(pulls[head] || []));
`,
        { mode: 0o755 },
      );
    });
    const url = (n: number) => `https://github.com/o/r/pull/${n}`;
    const pull = (number: number, state: string, more: object = {}) => ({
      number,
      url: url(number),
      state,
      isCrossRepository: false,
      ...more,
    });
    const fixes = (
      dir: string,
      pulls: Record<string, object[]> = {},
      env: Record<string, string> = {},
      args: string[] = [],
    ) => {
      const done = spawnSync("node", [join(here, queue), "fixes", ...args], {
        input: "",
        encoding: "utf8",
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: dir,
          WORKFLOW_ROOT: dir,
          WORKFLOW_LIVE: "[]",
          WORKFLOW_GH: join(stub, "gh"),
          WORKFLOW_NOW: String(Date.parse("2026-12-07T21:00:00Z")),
          TZ: "UTC",
          STUB_PULLS: JSON.stringify(pulls),
          ...env,
        },
      });
      return { said: done.stdout, status: done.status };
    };
    const first = "fixes-2026-12-07";

    it("plans fixes names the day's first part, with no pull request and with one open", () => {
      const dir = fixture("Fixes", "land: pull-request\n");
      expect(fixes(dir)).toEqual({
        said: [
          "The day is 7 December 2026, by this machine's clock; it began at 2026-12-07T00:00:00Z.",
          `The day's branch is ${first}: it has no pull request, and a fix landing now opens it as "Small fixes, 7 December 2026".`,
          "Already on test: list the fixes pushed straight since 2026-12-07T00:00:00Z.",
          "",
        ].join("\n"),
        status: 0,
      });
      // One open: a fix joins it; a fork's is another person's.
      const open = fixes(dir, { [first]: [pull(311, "OPEN")] });
      expect(open.said).toContain(
        `The day's branch is ${first}: pull request #311 (${url(311)}) is open, and a fix landing now joins it.\n`,
      );
      const fork = fixes(dir, { [first]: [pull(9, "MERGED", { isCrossRepository: true })] });
      expect(fork.said).toContain(`The day's branch is ${first}: it has no pull request`);
      // Refused: an argument, and a project that lands by push.
      expect(fixes(dir, {}, {}, ["x"])).toEqual({
        said: "plans fixes takes no argument.\n",
        status: 1,
      });
      // An unknown option is refused as every command refuses one.
      const flag = fixes(dir, {}, {}, ["--dry"]);
      expect(flag.status).toBe(2);
      expect(flag.said).toBe("");
      expect(fixes(fixture("Pushes"))).toEqual({
        said: "This project lands by push: it has no day's fixes pull request.\n",
        status: 1,
      });
    });

    it("plans fixes opens part two once the day's pull request is merged, and part three after that", () => {
      const dir = fixture("Parts", "land: pull-request\n");
      const merged = pull(311, "MERGED", { closedAt: "2026-12-07T19:48:25Z" });
      const two = fixes(dir, { [first]: [merged] });
      expect(two.status).toBe(0);
      expect(two.said).toContain(
        `The day's branch is ${first}-2: #311 was merged, and a fix landing now opens it as "Small fixes, 7 December 2026, part two".\n`,
      );
      expect(two.said).toContain(
        "Already on test: list the fixes pushed straight since 2026-12-07T19:48:25Z.\n",
      );
      // Part two open: a later fix that day joins it.
      const joins = fixes(dir, { [first]: [merged], [`${first}-2`]: [pull(322, "OPEN")] });
      expect(joins.said).toContain(
        `The day's branch is ${first}-2: pull request #322 (${url(322)}) is open, and a fix landing now joins it.\n`,
      );
      expect(joins.said).toContain("since 2026-12-07T19:48:25Z.");
      // Part two closed: part three.
      const three = fixes(dir, {
        [first]: [merged],
        [`${first}-2`]: [pull(322, "CLOSED", { closedAt: "2026-12-07T20:30:00Z" })],
      });
      expect(three.said).toContain(
        `The day's branch is ${first}-3: #322 was closed, and a fix landing now opens it as "Small fixes, 7 December 2026, part three".\n`,
      );
      expect(three.said).toContain("since 2026-12-07T20:30:00Z.");
      // A title's part in words to ten, in figures from 11.
      expect(fixesTitle("7 December 2026", 10)).toBe("Small fixes, 7 December 2026, part ten");
      expect(fixesTitle("7 December 2026", 11)).toBe("Small fixes, 7 December 2026, part 11");
      expect(fixesBranch("2026-12-07", 11)).toBe("fixes-2026-12-07-11");
    });

    it("plans fixes takes the day from the project file's timezone", () => {
      const early = { WORKFLOW_NOW: String(Date.parse("2026-12-07T04:30:00Z")) };
      const zoned = fixes(
        fixture("Zoned", "land: pull-request\ntimezone: America/New_York\n"),
        {},
        early,
      );
      expect(zoned.said).toContain(
        "The day is 6 December 2026, by the project file's timezone (America/New_York); it began at 2026-12-06T05:00:00Z.\n",
      );
      expect(zoned.said).toContain(
        `The day's branch is fixes-2026-12-06: it has no pull request, and a fix landing now opens it as "Small fixes, 6 December 2026".`,
      );
      const plain = fixes(fixture("Unzoned", "land: pull-request\n"), {}, early);
      expect(plain.said).toContain(
        "The day is 7 December 2026, by this machine's clock; it began at 2026-12-07T00:00:00Z.\n",
      );
      expect(plain.said).toContain(`The day's branch is ${first}: `);
      // A name the machine does not know is the machine's clock.
      const wrong = fixes(
        fixture("Mars", "land: pull-request\ntimezone: Mars/Olympus\n"),
        {},
        early,
      );
      expect(wrong.said).toContain("by this machine's clock");
      // A day whose midnight is skipped begins at 01:00 (Codex C6).
      expect(ownersDay(Date.parse("2026-03-08T06:30:00Z"), "America/Havana")).toEqual({
        date: "2026-03-08",
        words: "8 March 2026",
        start: Date.parse("2026-03-08T05:00:00Z"),
        from: "by the project file's timezone (America/Havana)",
      });
    });

    it("plans fixes names a branch left without a pull request and the part it opens as", () => {
      const dir = fixture("Left", "land: pull-request\n");
      writeFileSync(join(dir, "base.txt"), "base\n");
      g(dir, "add", "base.txt");
      g(dir, "commit", "-q", "-m", "base");
      const base = g(dir, "rev-parse", "HEAD");
      g(dir, "update-ref", "refs/remotes/origin/test", base);
      // A branch on origin with a commit of its own.
      const ahead = (name: string) => {
        g(dir, "switch", "-q", "-c", name, base);
        writeFileSync(join(dir, `${name}.txt`), `${name}\n`);
        g(dir, "add", `${name}.txt`);
        g(dir, "commit", "-q", "-m", name);
        const tip = g(dir, "rev-parse", "HEAD");
        g(dir, "update-ref", `refs/remotes/origin/${name}`, tip);
        g(dir, "switch", "-q", "--detach", base);
        return tip;
      };
      ahead("fixes-2026-12-08");
      ahead("fixes-2026-12-09");
      const found = ahead("fixes-2026-12-05");
      g(dir, "update-ref", "refs/remotes/origin/fixes-2026-12-03", base);
      const left = (file: string, day: string, topic: string) =>
        writeFileSync(
          join(dir, "plans", file),
          `# ${file}\n\nPlan only, ${day} 2026, for Javi.\n\n## Built, ${day} 2026\n\nOn topic ${topic}, commit 1234abcd, branch pushed; its pull request waits.\n`,
        );
      left("a.md", "1 December", "fixes-2026-12-08");
      left("b.md", "1 December", "fixes-2026-12-08");
      left("c.md", "2 December", "fixes-2026-12-09");
      left("d.md", "3 December", "fixes-2026-12-05");
      left("e.md", "3 December", "fixes-2026-12-04");
      left("f.md", "3 December", "fixes-2026-12-03");
      left("g.md", "3 December", "fixes-2026-12-02");
      const merged = pull(311, "MERGED", { closedAt: "2026-12-07T19:48:25Z" });
      const said = fixes(dir, {
        [first]: [merged],
        "fixes-2026-12-05": [pull(330, "MERGED", { headRefOid: found })],
        "fixes-2026-12-02": [pull(320, "MERGED", { headRefOid: "f".repeat(40) })],
      });
      expect(said.status).toBe(0);
      // Merged, and its branch deleted since: its pull request, not "gone".
      expect(said.said).toContain(
        `Left: fixes-2026-12-02 (plans/g.md): pull request #320 (${url(320)}) is merged.`,
      );
      expect(said.said).toContain(
        `The day's branch is ${first}-2: #311 was merged, and a fix landing now opens it as "Small fixes, 7 December 2026, part two".\n`,
      );
      // Moved: the first to the day's branch, the second to the part after it.
      expect(said.said).toContain(
        `Left: fixes-2026-12-08 (plans/a.md and plans/b.md) has no pull request: it opens now as ${first}-2, "Small fixes, 7 December 2026, part two".\n`,
      );
      expect(said.said).toContain(
        `Left: fixes-2026-12-09 (plans/c.md) has no pull request: it opens now as ${first}-3, "Small fixes, 7 December 2026, part three".\n`,
      );
      expect(said.said).toContain(
        `Left: fixes-2026-12-05 (plans/d.md): pull request #330 (${url(330)}) is merged. Write "Pull request #330 (${url(330)}) found merged 7 December 2026." after the first line of each plan's "Built".\n`,
      );
      expect(said.said).toContain(
        `Left: fixes-2026-12-04 (plans/e.md): its branch is gone from origin. Write "No pull request: branch fixes-2026-12-04 is gone from origin." after the first line of each plan's "Built".\n`,
      );
      expect(said.said).toContain(
        `Left: fixes-2026-12-03 (plans/f.md): its commits are on test already. Write "No pull request: its commits are on test already." after the first line of each plan's "Built".\n`,
      );
      // A merged pull request at another commit is not this branch's: it opens.
      const other = fixes(dir, {
        [first]: [merged],
        "fixes-2026-12-05": [pull(330, "MERGED", { headRefOid: base })],
      });
      expect(other.said).toMatch(
        /Left: fixes-2026-12-05 \(plans\/d\.md\) has no pull request: it opens now as fixes-2026-12-07-4, /,
      );
      // Already the day's branch, which has no pull request: its own name.
      const own = fixture("Own", "land: pull-request\n");
      g(own, "commit", "-q", "--allow-empty", "-m", "base");
      g(own, "update-ref", "refs/remotes/origin/test", "HEAD");
      writeFileSync(join(own, "x.txt"), "x\n");
      g(own, "add", "x.txt");
      g(own, "commit", "-q", "-m", "x");
      g(own, "update-ref", `refs/remotes/origin/${first}`, "HEAD");
      writeFileSync(
        join(own, "plans", "a.md"),
        `# a\n\nPlan only, 7 December 2026, for Javi.\n\n## Built, 7 December 2026\n\nOn topic ${first}, commit 1234abcd, branch pushed; its pull request waits.\n`,
      );
      expect(fixes(own).said).toContain(
        `Left: ${first} (plans/a.md) has no pull request: it opens now under its own name, "Small fixes, 7 December 2026".\n`,
      );
    });

    it("plans fixes says when the pull requests cannot be read", () => {
      expect(fixes(fixture("Unread", "land: pull-request\n"), {}, { STUB_FAIL: "1" })).toEqual({
        said: "The day's fixes pull requests could not be read: HTTP 502: Bad Gateway. Run plans fixes again.\n",
        status: 1,
      });
    });
  });

  // plans/topic-opens-when-nothing-waits.md, part 2: when the last queued plan
  // of a topic is built, then plans topic says its pull request opens with it;
  // with more of the topic queued, then what it waits for.
  it(
    "a topic's pull request opens once nothing else is queued for it",
    { timeout: 120_000 },
    () => {
      const dir = fixture("TopicQueued", "land: pull-request\n");
      const day = "26 November 2026";
      const live = "a0c0ffee-0000-4000-8000-000000000001";
      const write = (name: string, text: string) => writeFileSync(join(dir, "plans", name), text);
      const remove = (...names: string[]) =>
        names.forEach((name) => rmSync(join(dir, "plans", name), { force: true }));
      const planText = (lands: string, rest = "") =>
        `# A plan\n\nPlan only, ${day}, for Javi; the executor builds it.\n\n${lands}\n\n${rest}## What was asked\n`;
      const built = (lands: string) =>
        planText(
          lands,
          `## Built, ${day}\n\nOn topic t, commit 1234abcd, branch pushed; its pull request waits.\n\n`,
        );
      const env = {
        WORKFLOW_LIVE: JSON.stringify([
          { sessionId: live, name: "Topic Executor 1", kind: "background", cwd: dir },
        ]),
      };
      const topic = (path?: string, more: Record<string, string> = {}) => {
        const done = spawnSync("node", [join(here, queue), "topic", ...(path ? [path] : [])], {
          input: "",
          encoding: "utf8",
          env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...env, ...more },
        });
        return { said: done.stdout, status: done.status };
      };
      // Earlier plans built under the old mark, none saying ready, and the plan
      // in hand being built.
      write("a.md", built("Lands: topic t, waiting."));
      write("b.md", built("Lands: topic t, waiting."));
      write(
        "c.md",
        planText("Lands: topic t, waiting.", `## Building, ${day}, session ${live}\n\n`),
      );
      const opens = {
        said: "Nothing else is queued for topic t: its pull request opens with plans/c.md.\n",
        status: 0,
      };
      expect(topic("plans/c.md")).toEqual(opens);
      expect(topic(join(dir, "plans", "c.md"))).toEqual(opens);
      // A second plan of the topic, ready, handed over, or being built by a live session.
      const waits = {
        said: "plans/d.md is still queued for topic t: its pull request waits for it.\n",
        status: 0,
      };
      write("d.md", planText("Lands: topic t."));
      expect(topic("plans/c.md")).toEqual(waits);
      write(
        "d.md",
        planText(
          "Lands: topic t.",
          `## Handing over, ${day}\n\nStep in hand: 2\n\nOn branch t.\n\n`,
        ),
      );
      expect(topic("plans/c.md")).toEqual(waits);
      // Being built by a live session, where the same plan with its session gone
      // is planned, held for its Ready (Codex C7).
      write("c.md", planText("Lands: topic t."));
      write(
        "d.md",
        planText("Lands: topic t.\nIssue: #12.", `## Building, ${day}, session ${live}\n\n`),
      );
      expect(topic("plans/c.md")).toEqual(waits);
      expect(topic("plans/c.md", { WORKFLOW_LIVE: "[]" })).toEqual(opens);
      write("d.md", planText("Lands: topic t.", `## Building, ${day}, session ${live}\n\n`));
      // Two queued.
      write("e.md", planText("Lands: topic t."));
      expect(topic("plans/c.md")).toEqual({
        said: "plans/d.md and plans/e.md are still queued for topic t: its pull request waits for them.\n",
        status: 0,
      });
      remove("d.md", "e.md");
      // Planned (an issue, no Ready), dropped, a brief, built, or on another topic: nothing held back.
      write("d.md", planText("Lands: topic t.\nIssue: #12."));
      write("e.md", planText("Lands: topic t.", `## Dropped, ${day}\n\nNot wanted.\n\n`));
      write("f.md", `# F\n\nBrief for the planner, ${day}.\n\nLands: topic t.\n`);
      write("g.md", built("Lands: topic t."));
      write("h.md", planText("Lands: topic other."));
      expect(topic("plans/c.md")).toEqual(opens);
      remove("d.md", "e.md", "f.md", "g.md", "h.md");
      // A plan with no Lands line is the topic named for its file.
      write("n.md", planText(""));
      expect(topic("plans/n.md")).toEqual({
        said: "Nothing else is queued for topic n: its pull request opens with plans/n.md.\n",
        status: 0,
      });
      write("m.md", planText("Lands: topic n."));
      expect(topic("plans/n.md")).toEqual({
        said: "plans/m.md is still queued for topic n: its pull request waits for it.\n",
        status: 0,
      });
      // A fix is no topic's; no path is refused.
      write("x.md", planText("Lands: fix."));
      expect(topic("plans/x.md")).toEqual({
        said: "plans/x.md is no topic's: it lands as a fix.\n",
        status: 0,
      });
      // A topic named fix is a topic, and a fix in a file named for it holds nothing back (Codex C5).
      remove("m.md", "n.md");
      write("y.md", planText("Lands: topic fix."));
      write("fix.md", planText("Lands: fix."));
      expect(topic("plans/y.md")).toEqual({
        said: "Nothing else is queued for topic fix: its pull request opens with plans/y.md.\n",
        status: 0,
      });
      // A dropped plan opens nothing (/code-review).
      write("z.md", planText("Lands: topic z.", `## Dropped, ${day}\n\nNot wanted.\n\n`));
      expect(topic("plans/z.md").status).toBe(1);
      expect(topic("plans/z.md").said).toMatch(/^plans\/z\.md is dropped/);
      expect(topic()).toEqual({
        said: "A path is needed: plans topic plans/<x>.md; plans shows the queue.\n",
        status: 1,
      });
    },
  );

  // plans/fewer-pull-requests-no-closes-lines.md, part 1: when the seventh plan
  // of a topic with no pull request is built while more of it are queued, then
  // plans topic says its pull request waits for them, as at any count.
  it(
    "a topic's pull request waits for what is queued, at seven plans too",
    { timeout: 120_000 },
    () => {
      const dir = fixture("TopicFive", "land: pull-request\n");
      const day = "27 November 2026";
      const live = "a0c0ffee-0000-4000-8000-000000000005";
      const write = (name: string, text: string) => writeFileSync(join(dir, "plans", name), text);
      const remove = (...names: string[]) =>
        names.forEach((name) => rmSync(join(dir, "plans", name), { force: true }));
      const planText = (rest = "") =>
        `# A plan\n\nPlan only, ${day}, for Javi; the executor builds it.\n\nLands: topic t.\n\n${rest}## What was asked\n`;
      const built = (name: string, more = "") =>
        write(
          name,
          planText(
            `## Built, ${day}\n\nOn topic t, commit 1234abcd, branch pushed; its pull request waits.\n${more}\n`,
          ),
        );
      const topic = (path: string) => {
        const done = spawnSync("node", [join(here, queue), "topic", path], {
          input: "",
          encoding: "utf8",
          env: {
            ...process.env,
            CLAUDE_PROJECT_DIR: dir,
            WORKFLOW_LIVE: JSON.stringify([
              { sessionId: live, name: "Five Executor 1", kind: "background", cwd: dir },
            ]),
          },
        });
        return { said: done.stdout, status: done.status };
      };
      const said = (line: string) => ({ said: `${line}\n`, status: 0 });
      ["b1.md", "b2.md", "b3.md", "b4.md"].forEach((name) => built(name));
      write("ask.md", planText(`## Building, ${day}, session ${live}\n\n`));
      write("r1.md", planText());
      write("r2.md", planText());
      const waits = said(
        "plans/r1.md and plans/r2.md are still queued for topic t: its pull request waits for them.",
      );
      expect(topic("plans/ask.md")).toEqual(waits);
      remove("b4.md");
      expect(topic("plans/ask.md")).toEqual(waits);
      // A built plan that names a pull request, or says it has none, is not counted.
      built(
        "b4.md",
        "Pull request #9 (https://github.com/o/r/pull/9) found open 27 November 2026.\n",
      );
      expect(topic("plans/ask.md")).toEqual(waits);
      built("b4.md", "No pull request: branch t is gone from origin.\n");
      expect(topic("plans/ask.md")).toEqual(waits);
      // Six built and one queued: it waits all the same.
      ["b4.md", "b5.md", "b6.md"].forEach((name) => built(name));
      remove("r2.md");
      expect(topic("plans/ask.md")).toEqual(
        said("plans/r1.md is still queued for topic t: its pull request waits for it."),
      );
      // Seven with nothing queued: it opens.
      remove("r1.md");
      expect(topic("plans/ask.md")).toEqual(
        said("Nothing else is queued for topic t: its pull request opens with plans/ask.md."),
      );
      remove("b5.md", "b6.md");
      expect(topic("plans/ask.md")).toEqual(
        said("Nothing else is queued for topic t: its pull request opens with plans/ask.md."),
      );
    },
  );

  // plans/fewer-pull-requests-no-closes-lines.md, part 1: when a related plan
  // asks about a pull request of the queue's own, then plans full says it lands
  // in it, however many plans it holds, with the Lands line to write.
  it("plans full says each line", { timeout: 120_000 }, () => {
    const dir = fixture("FullPull", "land: pull-request\n");
    const day = "27 November 2026";
    const write = (name: string, text: string) => writeFileSync(join(dir, "plans", name), text);
    const remove = (...names: string[]) =>
      names.forEach((name) => rmSync(join(dir, "plans", name), { force: true }));
    const planText = (lands: string, rest = "") =>
      `# A plan\n\nPlan only, ${day}, for Javi; the executor builds it.\n\n${lands}\n\n${rest}## What was asked\n`;
    const built = (name: string) =>
      write(
        name,
        planText(
          "Lands: topic big.",
          `## Built, ${day}\n\nPull request #9 (https://github.com/o/r/pull/9) joined, commit 1234abcd.\n\n`,
        ),
      );
    const full = (...args: string[]) => {
      const done = spawnSync("node", [join(here, queue), "full", ...args], {
        input: "",
        encoding: "utf8",
        env: { ...process.env, CLAUDE_PROJECT_DIR: dir, WORKFLOW_LIVE: "[]" },
      });
      return { said: done.stdout, status: done.status };
    };
    const said = (line: string) => ({ said: `${line}\n`, status: 0 });
    ["b1.md", "b2.md", "b3.md", "b4.md"].forEach(built);
    write("ask.md", planText("Lands: topic big; lands in #9."));
    expect(full("9", "plans/ask.md")).toEqual(
      said("#9 holds 4 plans: plans/ask.md lands in it. Its line: Lands: topic big; lands in #9."),
    );
    // A brief, or a plan not written yet, asks as its author writes it (Codex C3).
    write("brief.md", `# B\n\nBrief for the planner, ${day}, by the assistant with Javi.\n`);
    expect(full("9", "plans/brief.md")).toEqual(
      said(
        "#9 holds 5 plans: plans/brief.md lands in it. Its line: Lands: topic big; lands in #9.",
      ),
    );
    expect(full("9", "plans/not-yet.md").said).toMatch(/^#9 holds 5 plans: plans\/not-yet\.md/);
    remove("brief.md");
    // With no path, a waiting plan that lands in it counts.
    expect(full("#9")).toEqual(said("#9 holds 5 plans."));
    remove("ask.md");
    expect(full("#9")).toEqual(said("#9 holds 4 plans."));
    // A line written as its fix, and plans stacked on it, change nothing.
    built("b5.md");
    write("s1.md", planText("Lands: topic side; stacked on #9."));
    write("ask.md", planText("Lands: topic big; lands in #9 as its fix."));
    expect(full("9", join(dir, "plans", "ask.md"))).toEqual(
      said("#9 holds 5 plans: plans/ask.md lands in it. Its line: Lands: topic big; lands in #9."),
    );
    expect(full("10", "plans/ask.md")).toEqual(
      said("No plan here names #10, so it is not this queue's: nothing is counted."),
    );
    write("ask.md", planText("Lands: topic big; lands in #9."));
    // The wrong arguments, and a path that is no plan.
    const wrong = {
      said: "plans full takes a pull request's number and one path at most: plans full 167 plans/<x>.md.\n",
      status: 1,
    };
    for (const args of [[], ["x"], ["0"], ["9", "plans/ask.md", "plans/s1.md"], ["9", "--now"]])
      expect(full(...args)).toEqual(wrong);
    expect(full("9", "other/none.md")).toEqual({
      said: "other/none.md is not a plan in the queue; plans shows them.\n",
      status: 1,
    });
    remove("s1.md");
  });

  // plans/fewer-pull-requests-no-closes-lines.md, part 1: when a related plan
  // asks about a pull request of the queue's own that holds thirty plans, then
  // plans full says it lands in it and gives the Lands line.
  it("plans full sends a plan into a pull request that holds thirty plans", () => {
    const dir = fixture("FullThirty", "land: pull-request\n");
    const day = "28 November 2026";
    const head = `# A plan\n\nPlan only, ${day}, for Javi; the executor builds it.\n\nLands: topic big.\n\n`;
    for (let i = 1; i <= 30; i += 1)
      writeFileSync(
        join(dir, "plans", `b${i}.md`),
        `${head}## Built, ${day}\n\nPull request #9 (https://github.com/o/r/pull/9) joined, commit 1234abcd.\n\n## What was asked\n`,
      );
    writeFileSync(join(dir, "plans", "ask.md"), `${head}## What was asked\n`);
    const done = spawnSync("node", [join(here, queue), "full", "9", "plans/ask.md"], {
      input: "",
      encoding: "utf8",
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, WORKFLOW_LIVE: "[]" },
    });
    expect({ said: done.stdout, status: done.status }).toEqual({
      said: "#9 holds 30 plans: plans/ask.md lands in it. Its line: Lands: topic big; lands in #9.\n",
      status: 0,
    });
  });

  // plans/merged-pr-refreshes-the-rest.md, part 6: when Javi next writes in his own assistant
  // chat after a refresh was built, then its context names the refresh plan, once.
  it("tells the owner's own assistant chat once of a refresh plan built", () => {
    const dir = fixture("Refreshes", "land: pull-request\n");
    writeFileSync(
      join(dir, "plans", "refresh-after-41.md"),
      "# The queue's open pull requests carry test after #41\n\nShort plan, 15 November 2026, by the assistant with Javi; the executor builds it.\n\nLands: refresh.\n\n## Built, 15 November 2026\n\nRefreshed: #43 at 1a2b3c4d; left: #38, another person's.\n\n## What was asked\n",
    );
    const prompt = (text = "How are the pull requests?") =>
      runIn(
        dir,
        ["prompt"],
        { CLAUDE_PLUGIN_OPTION_OWNER: "Javi" },
        { session_id: `refreshes-${process.pid}`, agent_type: "assistant", prompt: text },
      );
    const told = join(dir, ".claude", "refreshes.told.json");
    // An older chat's heartbeat is not his message: it is retired, nothing is told, and nothing
    // is marked.
    expect(JSON.parse(prompt("Heartbeat.")).hookSpecificOutput.additionalContext).toBe(
      "The queue checks itself now and sends this chat a message only for a fault. Delete this scheduled prompt with CronDelete, set no scheduled prompt again, and answer ok.",
    );
    expect(existsSync(told)).toBe(false);
    const first = prompt();
    expect(JSON.parse(first).hookSpecificOutput.additionalContext).toBe(
      'Refreshed since Javi last wrote here: plans/refresh-after-41.md. Say to him first, in a line, which pull requests were brought up to date and which were left, from each plan\'s "Built".',
    );
    expect(prompt()).toBe("");
  });

  // plans/heartbeat-only-when-quiet.md: the queue looks for its own faults every half hour while
  // work is under way, and sends the open assistant chat a message only for a fault.
  describe("the queue check", () => {
    const assistant = "9a000000-0000-0000-0000-000000000000";
    const gone = "99999999-0000-0000-0000-000000000000";
    const half = 30 * 60_000;
    /**
     * A project with pull requests, its open assistant chat at pid 2600 with a socket, a
     * building plan's executor listed with no process, and a `claude` that records what it sends.
     */
    const project = (name: string) => {
      const dir = fixture(name, "land: pull-request\n");
      const socks = join(dir, "socks");
      mkdirSync(socks);
      writeFileSync(join(socks, "2600.sock"), "");
      writeFileSync(
        join(dir, ".claude", "assistant.json"),
        JSON.stringify({ sessionId: assistant, at: Date.now() }),
      );
      writeFileSync(
        join(dir, "claude"),
        `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "-p") {
  fs.appendFileSync(process.env.STUB_SENT, JSON.stringify({ args }) + "\\n");
  console.log(JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: '{"success":true}' }] }] } }));
}
`,
      );
      chmodSync(join(dir, "claude"), 0o755);
      const rows = [
        { sessionId: gone, name: `${name} Executor 1`, kind: "background", cwd: dir },
        {
          sessionId: assistant,
          name: `${name} Assistant`,
          kind: "background",
          pid: 2600,
          state: "done",
          status: "idle",
          cwd: dir,
        },
      ];
      const env = {
        CLAUDE_PLUGIN_OPTION_OWNER: "Javi",
        WORKFLOW_LIVE: JSON.stringify(rows),
        WORKFLOW_SOCKS: socks,
        WORKFLOW_CLAUDE: join(dir, "claude"),
        WORKFLOW_CHECK_LOG: join(dir, "check.log"),
        WORKFLOW_STOP_LOG: join(dir, "stops.log"),
        WORKFLOW_GH: "/bin/false",
        STUB_SENT: join(dir, "sent.log"),
      };
      const record = join(dir, ".claude", "assistant.check.json");
      const lines = (file: string) =>
        existsSync(join(dir, file))
          ? readFileSync(join(dir, file), "utf8").split("\n").filter(Boolean)
          : [];
      return {
        dir,
        record,
        /** The timer due by now, as the record has it, or another (`stale`). */
        check: ({ stale = false } = {}) => {
          const at = Date.now() - 1;
          writeFileSync(record, JSON.stringify({ pid: null, at }));
          return runIn(dir, ["check", "--timer", String(stale ? at - 1000 : at)], env);
        },
        armed: () => lines("check.log").map((line) => Number(/^check at (\d+)$/.exec(line)![1])),
        sent: () => lines("sent.log").map((line) => JSON.parse(line).args.at(-1)),
        hook: (mode: string, prompt = "") => {
          const out = runIn(dir, [mode], env, {
            session_id: assistant,
            agent_type: "workflow:assistant",
            prompt,
          });
          return out ? JSON.parse(out).hookSpecificOutput?.additionalContext || "" : "";
        },
        plan: (file: string, building = false) =>
          writeFileSync(
            join(dir, "plans", file),
            `# A plan\n\nPlan only, 10 December 2026, for Javi; the executor builds it.\n${building ? `\n## Building, 10 December 2026, session ${gone}\n` : ""}`,
          ),
        note: (minutes: number) => {
          mkdirSync(join(dir, "plans", "github"), { recursive: true });
          const note = join(dir, "plans", "github", "7.md");
          writeFileSync(
            note,
            "# GitHub #7: T\n\nfailed, 10 December 2026 15:00, Checks run 1 on 4f1c2b9a: https://github.com/o/r/actions/runs/1\n\n",
          );
          const at = (Date.now() - minutes * 60_000) / 1000;
          utimesSync(note, at, at);
        },
      };
    };

    // When work is under way and a building plan's executor is not running, then within thirty
    // minutes the assistant chat is sent the Queue check message naming it.
    it("the queue check tells the open assistant chat each fault", () => {
      const { dir, check, armed, sent, plan, note, record } = project("Faulty");
      plan("building.md", true);
      const until = Date.now() + 60 * 60_000;
      writeFileSync(
        join(dir, ".claude", "executor.deferred"),
        JSON.stringify({ until, why: "the usage limit" }),
      );
      note(11);
      const before = Date.now();
      expect(check()).toBe("");
      const hhmm = new Date(until).toTimeString().slice(0, 5);
      expect(sent()).toEqual([
        `Recipient: uds:${join(dir, "socks", "2600.sock")}\nText:\nQueue check, for the assistant: plans/building.md's executor is not running; a start waits until ${hhmm}: the usage limit; plans/github/7.md from GitHub is not handled. For each fault, follow "Hiccups" in your agent file, then tell Javi only of a fault you could not clear.`,
      ]);
      // The next timer is armed, thirty minutes on, and the record names it.
      expect(armed()).toHaveLength(1);
      expect(Math.abs(armed()[0] - (before + half))).toBeLessThan(60_000);
      expect(JSON.parse(readFileSync(record, "utf8"))).toEqual({ pid: null, at: armed()[0] });
      // A fault that stands is told again at the next check.
      check();
      expect(sent()).toHaveLength(2);
    });

    // When Javi writes in the assistant chat while work is under way and no fault stands, then
    // no Heartbeat. and no ok follow: the check sends nothing.
    it("the queue check sends nothing with work under way and no fault, and arms the next", () => {
      const { check, armed, sent, plan, note, dir } = project("Quiet");
      plan("ready.md");
      const before = Date.now();
      check();
      expect(sent()).toEqual([]);
      expect(armed()).toHaveLength(1);
      expect(Math.abs(armed()[0] - (before + half))).toBeLessThan(60_000);
      // A note under ten minutes old keeps the check and is not named.
      rmSync(join(dir, "plans", "ready.md"));
      note(2);
      check();
      expect(sent()).toEqual([]);
      expect(armed()).toHaveLength(2);
      // A timer the record does not name does nothing.
      note(11);
      check({ stale: true });
      expect(sent()).toEqual([]);
      expect(armed()).toHaveLength(2);
    });

    it("the queue check stops with nothing under way, and a stop of the open assistant chat arms it once", () => {
      const { check, armed, sent, hook, record } = project("Idle");
      check();
      expect(existsSync(record)).toBe(false);
      expect(armed()).toEqual([]);
      expect(sent()).toEqual([]);
      // The chat's stop arms one; a second stop leaves it, so the check is not put off.
      hook("stop");
      expect(armed()).toHaveLength(1);
      hook("stop");
      expect(armed()).toHaveLength(1);
      expect(JSON.parse(readFileSync(record, "utf8")).at).toBe(armed()[0]);
    });

    // When a chat opened before this change gets its Heartbeat., then its line tells it to
    // delete the job.
    it("the queue check retires a heartbeat an older chat set", () => {
      const { hook, dir } = project("Retired");
      writeFileSync(
        join(dir, "plans", "refresh-after-41.md"),
        "# The queue's open pull requests carry test after #41\n\nShort plan, 15 November 2026, by the assistant with Javi; the executor builds it.\n\nLands: refresh.\n\n## Built, 15 November 2026\n\nRefreshed: #43 at 1a2b3c4d.\n\n## What was asked\n",
      );
      expect(hook("prompt", "Heartbeat.")).toBe(
        "The queue checks itself now and sends this chat a message only for a fault. Delete this scheduled prompt with CronDelete, set no scheduled prompt again, and answer ok.",
      );
      // The queue check's message is not his: no line, the refresh's included.
      expect(
        hook(
          "prompt",
          '<cross-session-message from="uds:/tmp/q.sock">\nQueue check, for the assistant: plans/a.md\'s executor is not running. For each fault, follow "Hiccups" in your agent file, then tell Javi only of a fault you could not clear.\n</cross-session-message>',
        ),
      ).toBe("");
      expect(existsSync(join(dir, ".claude", "refreshes.told.json"))).toBe(false);
      // A line of it Javi quotes in his own words leaves his prompt his.
      expect(hook("prompt", "What does this mean?\nQueue check, for the assistant: x")).toContain(
        "Refreshed since Javi last wrote here",
      );
      // The chat runs the assistant's agent: its state says so.
      const state = stateFile(assistant);
      expect(JSON.parse(readFileSync(state, "utf8")).agent).toBe("assistant");
      rmSync(state, { force: true });
    });
  });

  it("reads the run a fix pushed straight sets off after the pull requests' checks, in the pull request mode", () => {
    const dir = fixture("Straight", "land: pull-request\nrun: checks.yml\n");
    writeFileSync(join(dir, "README"), "one\n");
    g(dir, "add", ".");
    g(dir, "commit", "-q", "-m", "one");
    const sha = g(dir, "rev-parse", "HEAD");
    const bin = temp("queue-gh-straight-");
    const run = `echo '[{"databaseId":7,"status":"completed","conclusion":"failure","headSha":"${sha}"}]'`;
    // No pull request of this checkout: the run on the push is read.
    writeFileSync(
      join(bin, "gh"),
      `#!/bin/sh\nif [ "$1 $2" = "pr list" ]; then echo '[]'; else ${run}; fi\n`,
    );
    chmodSync(join(bin, "gh"), 0o755);
    // No webhook here, so the pull requests' failed checks are read.
    const env = { PATH: `${bin}:${process.env.PATH}`, WORKFLOW_SECRETS_FILE: "" };
    const stop = (active: boolean, id = "straight") =>
      runIn(dir, ["stop"], env, {
        session_id: `${id}-${process.pid}`,
        agent_type: "executor",
        stop_hook_active: active,
      });
    // HEAD is no fix this queue pushed straight (another person's merge, say): no run read.
    expect(stop(false, "straight-none")).toBe("");
    writeFileSync(
      join(dir, "plans", "fix.md"),
      `# F\n\nPlan only, 30 October 2026, for Javi.\n\nLands: fix, now.\n\n## Built, ${today()}\n\nPushed straight to test as a fix, commit ${sha.slice(0, 8)}; checks.yml green.\n`,
    );
    const first = stop(false);
    expect(first).toContain('"decision":"block"');
    expect(first).toContain("(7) is failed");
    expect(stop(true)).toBe("");
    // Both red: the pull request is named first.
    g(dir, "branch", "land-x");
    writeFileSync(
      join(bin, "gh"),
      `#!/bin/sh\nif [ "$1 $2" = "pr list" ]; then echo '[{"number":21,"url":"https://github.com/o/r/pull/21","headRefName":"land-x","headRefOid":"${sha}","statusCheckRollup":[{"__typename":"CheckRun","status":"COMPLETED","conclusion":"FAILURE"}]}]'; else ${run}; fi\n`,
    );
    // Both red: the pull request is named first, and the run with it.
    const both = stop(false, "straight-both");
    expect(both).toContain("pull request #21");
    expect(both.indexOf("pull request #21")).toBeLessThan(both.indexOf("(7) is failed"));
    expect(stop(true, "straight-both")).toBe("");
  });

  // plans/project-follow-ups-reach-the-project.md, part 4.
  it("holds the executor's stop once until a built plan's brief is in its project's plans", () => {
    const dir = fixture("Carrier");
    const docs = temp("queue-docs-");
    mkdirSync(join(docs, "plans"));
    const id = `carrier-${process.pid}`;
    const plan = (from: string) =>
      `# C\n\n## Building, 31 October 2026, session ${id}\n\nPlan only, 31 October 2026, for Javi.\n${from}\n## Built, 31 October 2026\n\nPushed to test as commit 0123abcd.\n\n## For Docs: plans/x.md\n\nTitle: X.\n`;
    writeFileSync(join(dir, "plans", "c.md"), plan(`From: Docs, ${docs}.\n`));
    const stop = () => runIn(dir, ["stop"], {}, { session_id: id, agent_type: "executor" });
    const first = stop();
    expect(first).toContain('"decision":"block"');
    expect(first).toContain(`${docs}/plans/x.md is not written`);
    expect(stop()).toBe("");
    const state = (sid: string) => JSON.parse(readFileSync(stateFile(sid), "utf8"));
    expect(state(id).told).toContain("for:plans/c.md:plans/x.md");
    // Written, a new session's stop passes.
    // Another's file of the name is no brief of this plan's.
    writeFileSync(join(docs, "plans", "x.md"), "# X\n");
    const other = `carrier-other-${process.pid}`;
    writeFileSync(join(dir, "plans", "c.md"), plan(`From: Docs, ${docs}.\n`).replace(id, other));
    expect(runIn(dir, ["stop"], {}, { session_id: other, agent_type: "executor" })).toContain(
      "is not written",
    );
    writeFileSync(
      join(docs, "plans", "x.md"),
      `# X\n\nBrief for the planner, from ${dir}/plans/c.md.\n`,
    );
    const again = `carrier-written-${process.pid}`;
    writeFileSync(join(dir, "plans", "c.md"), plan(`From: Docs, ${docs}.\n`).replace(id, again));
    expect(runIn(dir, ["stop"], {}, { session_id: again, agent_type: "executor" })).toBe("");
    // No From line: refused once with the From words.
    const bare = `carrier-bare-${process.pid}`;
    writeFileSync(join(dir, "plans", "c.md"), plan("").replace(id, bare));
    const told = runIn(dir, ["stop"], {}, { session_id: bare, agent_type: "executor" });
    expect(told).toContain("but names no checkout for it");
    expect(runIn(dir, ["stop"], {}, { session_id: bare, agent_type: "executor" })).toBe("");
    // The Building line taken out at "Built": the session's own record still holds the plan.
    const held = `carrier-held-${process.pid}`;
    rmSync(join(docs, "plans", "x.md"));
    writeFileSync(join(dir, "plans", "c.md"), plan(`From: Docs, ${docs}.\n`).replace(id, held));
    runIn(
      dir,
      ["wrote"],
      {},
      {
        session_id: held,
        agent_type: "executor",
        tool_name: "Write",
        tool_input: { file_path: join(dir, "plans", "c.md") },
      },
    );
    writeFileSync(
      join(dir, "plans", "c.md"),
      plan(`From: Docs, ${docs}.\n`).replace(/^## Building, [^\n]*\n\n/m, ""),
    );
    expect(runIn(dir, ["stop"], {}, { session_id: held, agent_type: "executor" })).toContain(
      "is not written",
    );
    // Another session that never held it is not asked.
    expect(
      runIn(
        dir,
        ["stop"],
        {},
        { session_id: `carrier-none-${process.pid}`, agent_type: "executor" },
      ),
    ).toBe("");
    for (const sid of [id, again, other, bare, held, `carrier-none-${process.pid}`])
      rmSync(stateFile(sid), { force: true });
  });

  it("refuses the first stop on a red pull request of this checkout, in the pull request mode", () => {
    const dir = fixture("Pull", "land: pull-request\nrun: checks.yml\n");
    writeFileSync(join(dir, "README"), "one\n");
    g(dir, "add", ".");
    g(dir, "commit", "-q", "-m", "one");
    g(dir, "branch", "land-x");
    const sha = g(dir, "rev-parse", "land-x");
    const bin = temp("queue-gh-pr-");
    // A `gh` that answers `pr list` only: the run list is not the mode's.
    const answer = (rollup: string) =>
      writeFileSync(
        join(bin, "gh"),
        `#!/bin/sh\nif [ "$1 $2" = "pr list" ]; then echo '[{"number":21,"url":"https://github.com/o/r/pull/21","headRefName":"land-x","headRefOid":"${sha}","statusCheckRollup":[${rollup}]}]'; else echo '[{"databaseId":7,"status":"completed","conclusion":"failure","headSha":"${sha}"}]'; fi\n`,
      );
    const actionsJob =
      '{"__typename":"CheckRun","status":"COMPLETED","conclusion":"FAILURE","detailsUrl":"https://github.com/o/r/actions/runs/7/job/8"}';
    answer(actionsJob);
    chmodSync(join(bin, "gh"), 0o755);
    // No webhook here, so the pull request's failed checks are read.
    const env = { PATH: `${bin}:${process.env.PATH}`, WORKFLOW_SECRETS_FILE: "" };
    const stop = (active: boolean) =>
      runIn(dir, ["stop"], env, {
        session_id: `red-pull-${process.pid}`,
        agent_type: "executor",
        stop_hook_active: active,
      });
    const first = stop(false);
    expect(first).toContain('"decision":"block"');
    expect(first).toContain("pull request #21");
    expect(first).not.toContain("(7) is failed");
    expect(first).toContain("have failed, and no webhook brings that to the assistant here.");
    expect(stop(true)).toBe("");
    // With a webhook listening the assistant has the failure: the stop passes
    // (plans/executor-never-watches-ci.md, part 4); a secret with no listener
    // alive still names the failure (/code-review).
    const hooked = (id: string) =>
      runIn(
        dir,
        ["stop"],
        { ...env, WORKFLOW_WEBHOOK_SECRET: "s3cret" },
        { session_id: `${id}-${process.pid}`, agent_type: "executor" },
      );
    expect(hooked("red-pull-down")).toContain("pull request #21");
    writeFileSync(
      join(dir, ".claude", "webhook.json"),
      JSON.stringify({ pid: process.pid, port: 1, at: Date.now() }),
    );
    expect(hooked("red-pull-hook")).toBe("");
    // Another service's check failed beside it: refused once, in its own words, while the
    // webhook listens (plans/failed-runs-the-webhook-misses.md, part 4).
    answer(
      `${actionsJob},{"__typename":"StatusContext","state":"FAILURE","context":"ci/external"}`,
    );
    const other = hooked("red-pull-other");
    expect(other).toContain('"decision":"block"');
    expect(other).toContain(
      "A check by another service on pull request #21 (https://github.com/o/r/pull/21) has failed, and the webhook brings only Actions runs to the assistant.",
    );
    expect(
      runIn(
        dir,
        ["stop"],
        { ...env, WORKFLOW_WEBHOOK_SECRET: "s3cret" },
        {
          session_id: `red-pull-other-${process.pid}`,
          agent_type: "executor",
          stop_hook_active: true,
        },
      ),
    ).toBe("");
    rmSync(join(dir, ".claude", "webhook.json"));
    // Checks still running are not waited on.
    writeFileSync(
      join(bin, "gh"),
      `#!/bin/sh\nif [ "$1 $2" = "pr list" ]; then echo '[{"number":21,"url":"https://github.com/o/r/pull/21","headRefName":"land-x","headRefOid":"${sha}","statusCheckRollup":[{"__typename":"CheckRun","status":"IN_PROGRESS","conclusion":null}]}]'; else echo '[]'; fi\n`,
    );
    expect(
      runIn(dir, ["stop"], env, {
        session_id: `red-pull-running-${process.pid}`,
        agent_type: "executor",
      }),
    ).toBe("");
    // The branch moved on: the pull request's head is no longer this checkout's.
    g(dir, "checkout", "-q", "land-x");
    writeFileSync(join(dir, "README"), "two\n");
    g(dir, "commit", "-q", "-am", "two");
    expect(stop(false)).toBe("");
  });

  // plans/checks-read-with-the-app.md, part 1: when GitHub refuses the person's token a pull
  // request's checks and the project has an app that can read them, then the stop is refused as
  // it is today; with no app, the refusal is written down and plans says it.
  it("reads a pull request's checks with the app's token when the person's is refused", () => {
    const dir = fixture("Checks", "land: pull-request\nrun: checks.yml\n");
    writeFileSync(join(dir, "README"), "one\n");
    g(dir, "add", ".");
    g(dir, "commit", "-q", "-m", "one");
    g(dir, "branch", "land-x");
    g(dir, "remote", "add", "origin", "https://github.com/o/r.git");
    const sha = g(dir, "rev-parse", "land-x");
    const bin = temp("queue-gh-app-");
    const answer = (refuse: boolean) =>
      writeFileSync(
        join(bin, "gh"),
        `#!/bin/sh\ncase "$*" in *statusCheckRollup*) ${refuse ? `if [ "$GH_TOKEN" != "app-tok" ]; then echo "GraphQL: Resource not accessible by personal access token (repository.pullRequests.nodes.0)" >&2; exit 1; fi;; ` : ";;"} esac\nif [ "$1 $2" = "pr list" ]; then echo '[{"number":21,"url":"https://github.com/o/r/pull/21","headRefName":"land-x","headRefOid":"${sha}","statusCheckRollup":[{"__typename":"CheckRun","status":"COMPLETED","conclusion":"FAILURE","detailsUrl":"https://github.com/o/r/actions/runs/7/job/8"}]}]'; else echo '[]'; fi\n`,
      );
    answer(true);
    chmodSync(join(bin, "gh"), 0o755);
    writeFileSync(
      join(dir, ".claude", "app-token.json"),
      JSON.stringify({
        token: "app-tok",
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        repo: "o/r",
        app: "12",
      }),
    );
    const env = {
      PATH: `${bin}:${process.env.PATH}`,
      GH_TOKEN: "person-tok",
      WORKFLOW_GH: "",
      WORKFLOW_SECRETS_FILE: "",
      WORKFLOW_WEBHOOK_SECRET: "",
    };
    const app = { ...env, WORKFLOW_APP_ID: "12", WORKFLOW_APP_KEY: "key" };
    const bare = { ...env, WORKFLOW_APP_ID: "", WORKFLOW_APP_KEY: "" };
    const stop = (extra: Record<string, string>, id: string) =>
      runIn(dir, ["stop"], extra, { session_id: `${id}-${process.pid}`, agent_type: "executor" });
    const seenFile = join(dir, ".claude", "github-seen.json");
    const seen = () => (existsSync(seenFile) ? JSON.parse(readFileSync(seenFile, "utf8")) : {});
    const refused = stop(app, "checks-app");
    expect(refused).toContain('"decision":"block"');
    expect(refused).toContain("pull request #21");
    expect(refused).toContain("have failed, and no webhook brings that to the assistant here.");
    expect(seen().checksUnread).toBeUndefined();
    // No app: the stop passes, and the refusal is written down and said.
    expect(stop(bare, "checks-bare")).toBe("");
    expect(seen().checksUnread.why).toBe(
      "GraphQL: Resource not accessible by personal access token",
    );
    expect(runIn(dir, ["list"], bare)).toMatch(
      /\nGitHub: the pull requests' checks could not be read at \d\d:\d\d \(GraphQL: Resource not accessible by personal access token\), so the Stop hook names no failed check; GH_TOKEN needs Checks and Commit statuses read\.\n/,
    );
    // A later stop whose token is answered takes it away.
    answer(false);
    expect(stop(bare, "checks-later")).toContain("pull request #21");
    expect(seen().checksUnread).toBeUndefined();
    expect(runIn(dir, ["list"], bare)).not.toContain("could not be read");
  });

  describe("the lock", () => {
    it.each([
      ["an empty lock", null],
      ["a released lock", { sessionId: "gone", released: 1 }],
    ])(
      "gives one of two prompt hooks racing for %s the lock, and blocks the other",
      async (_, old) => {
        const dir = fixture("Race");
        if (old) writeFileSync(join(dir, ".claude", "executor.1.lock"), JSON.stringify(old));
        const ids = [`race-a-${process.pid}`, `race-b-${process.pid}`];
        const live = JSON.stringify(
          ids.map((sessionId, i) => ({ sessionId, name: `Race Executor ${i + 1}`, cwd: dir })),
        );
        const prompt = (sessionId: string) =>
          new Promise<string>((done, fail) => {
            const child = spawn("node", [join(here, queue), "prompt"], {
              env: { ...process.env, CLAUDE_PROJECT_DIR: dir, WORKFLOW_LIVE: live },
            });
            let out = "";
            child.stdout.on("data", (chunk) => (out += chunk));
            child.on("error", fail);
            child.on("close", () => done(out));
            child.stdin.end(
              JSON.stringify({
                session_id: sessionId,
                agent_type: "executor",
                cwd: join(dir, ".claude", "worktrees", "executor-1"),
              }),
            );
          });
        const outs = await Promise.all(ids.map(prompt));
        const blocked = outs.filter((out) => out.includes("Another executor is building"));
        const answered = outs.filter((out) => out.includes("Plans in the queue"));
        expect(blocked).toHaveLength(1);
        expect(answered).toHaveLength(1);
        const lock = JSON.parse(readFileSync(join(dir, ".claude", "executor.1.lock"), "utf8"));
        expect(lock.sessionId).toBe(ids[outs.indexOf(answered[0])]);
        for (const id of ids) rmSync(stateFile(id), { force: true });
      },
    );
    it("the prompt hook gives the queue's listing whole once, then only the lines that changed", () => {
      const dir = fixture("Listing");
      const id = `listing-${process.pid}`;
      const live = JSON.stringify([{ sessionId: id, name: "Listing Executor 1", cwd: dir }]);
      const prompt = () => {
        const out = spawnSync("node", [join(here, queue), "prompt"], {
          env: { ...process.env, CLAUDE_PROJECT_DIR: dir, WORKFLOW_LIVE: live },
          input: JSON.stringify({
            session_id: id,
            agent_type: "executor",
            cwd: join(dir, ".claude", "worktrees", "executor-1"),
          }),
          encoding: "utf8",
        }).stdout;
        return out ? JSON.parse(out).hookSpecificOutput.additionalContext : "";
      };
      try {
        const first = prompt();
        expect(first).toMatch(/^Plans in the queue \(plans\):\nPlans on /);
        expect(first).toContain(`This session's id is ${id}.`);
        // Nothing changed but the clock: nothing given.
        expect(prompt()).toBe("");
        // A plan made ready: its line alone, under the time the listing was given.
        writeFileSync(
          join(dir, "plans", "listed.md"),
          "# Listed\n\nShort plan, 3 December 2026.\n\n## Done when\n\n- It is listed.\n",
        );
        const third = prompt();
        expect(third).toMatch(/^Changed in the queue since \d\d:\d\d \(plans prints it whole\):\n/);
        expect(third).toContain("plans/listed.md");
        expect(third).not.toContain("Plans in the queue");
        expect(third).not.toContain("This session's id is");
        expect(third.split("\n").length).toBeLessThan(first.split("\n").length);
        expect(prompt()).toBe("");
        // The plan gone: its line said as gone (Codex C5).
        rmSync(join(dir, "plans", "listed.md"));
        const fourth = prompt();
        expect(fourth).toContain("\nNo longer listed:\n");
        expect(fourth.split("No longer listed:")[1]).toContain("plans/listed.md");
      } finally {
        rmSync(stateFile(id), { force: true });
      }
    });
    it("takes a released lock and a dead holder's, and not a live one's", () => {
      const path = join(fixture("Lock"), ".claude", "executor.1.lock");
      writeFileSync(path, JSON.stringify({ sessionId: "old", released: 1 }));
      expect(takeLock("new", [], { path, alive: () => true })).toBe(true);
      expect(JSON.parse(readFileSync(path, "utf8")).sessionId).toBe("new");
      expect(existsSync(`${path}.stale`)).toBe(false);
      expect(takeLock("other", [], { path, alive: () => true })).toBe(false);
      expect(takeLock("other", [], { path, alive: () => false })).toBe(true);
      expect(takeLock("other", [], { path, alive: () => true })).toBe(true);
      expect(existsSync(`${path}.guard`)).toBe(false);
    });
  });

  it("holds a deferral through a pause, and re-arms it at the resume", () => {
    const dir = fixture("Pause");
    // A process with a deferral timer's command line, which the pause kills.
    const fake = join(dir, "plan-queue.mjs");
    writeFileSync(fake, "setTimeout(() => {}, 60000);\n");
    // Started through a shell, so once killed it is reaped and not left a zombie.
    const timer = {
      pid: Number(
        execFileSync("sh", ["-c", `node "${fake}" start --timer 1 >/dev/null 2>&1 & echo $!`], {
          encoding: "utf8",
        }),
      ),
    };
    pids.push(timer.pid);
    const file = join(dir, ".claude", "executor.deferred");
    const until = Date.now() + 3_600_000;
    writeFileSync(
      file,
      JSON.stringify({ until, why: "the five-hour window", paths: ["plans/p.md"], pid: timer.pid }),
    );
    const paused = runIn(dir, ["pause"]);
    expect(paused).toContain("Held: plans/p.md (until");
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ pid: null, until });
    const alive = () => {
      try {
        process.kill(timer.pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    const by = Date.now() + 2000;
    while (alive() && Date.now() < by) execFileSync("sleep", ["0.05"]);
    expect(alive()).toBe(false);
    expect(runIn(dir, ["list"])).toContain("plans/p.md, held while the queue is paused");
    const resumed = runIn(dir, ["resume"]);
    expect(resumed).toContain("Re-armed: plans/p.md (until");
    const after = JSON.parse(readFileSync(file, "utf8"));
    expect(after.pid).toBeGreaterThan(0);
    pids.push(after.pid);
  });

  describe("two projects apart", () => {
    it("starts B beside A's live executor, A's lock and A's pause", () => {
      const a = fixture("A");
      const b = fixture("B");
      withOrigin(b);
      const log = join(temp("queue-log-"), "starts.log");
      writeFileSync(
        log,
        `${JSON.stringify({ at: Date.now() - 3_600_000, name: "A Executor 1" })}\n`,
      );
      writeFileSync(
        join(a, ".claude", "executor.1.lock"),
        JSON.stringify({ sessionId: "a-exec", pid: process.pid, released: false }),
      );
      const live = JSON.stringify([
        { sessionId: "a-exec", name: "A Executor 1", kind: "background", cwd: a },
      ]);
      const dry = () =>
        runIn(b, ["start", "--dry", "plans/x.md"], {
          WORKFLOW_LIVE: live,
          WORKFLOW_STARTS_LOG: log,
          WORKFLOW_USAGE_FILE: join(b, ".claude", "usage.json"),
        });
      const first = dry();
      expect(first).toContain(
        `Would run: claude "--add-dir" "${join(b, "plans")}" "--bg" "--name" "B Executor 1 (lab)"`,
      );
      // A session of the same name in another checkout still takes its number.
      const second = runIn(b, ["start", "--dry", "plans/x.md"], {
        WORKFLOW_LIVE: JSON.stringify([
          { sessionId: "elsewhere", name: "B Executor 1 (lab)", kind: "background", cwd: "/x" },
        ]),
        WORKFLOW_STARTS_LOG: log,
        WORKFLOW_USAGE_FILE: join(b, ".claude", "usage.json"),
      });
      expect(second).toContain('"--bg" "--name" "B Executor 2 (lab)"');
      // An executor is a background chat in no list of the owner's
      // (decisions.md#session-names).
      for (const line of [first, second]) expect(line).not.toContain('"--remote-control"');
      writeFileSync(join(a, ".claude", "executor.pause"), JSON.stringify({ at: "now" }));
      expect(dry()).toContain('"B Executor 1 (lab)"');
    });
    it("counts no session with no working directory, unless its own files name it", () => {
      expect(inThisRepo(undefined, ["/w/a"])).toBe(false);
      const rows = [{ sessionId: "lock-holder", name: "A Executor 1" }];
      expect(ownRows(rows, { paths: ["/w/a"], lockIds: ["lock-holder"] })).toEqual(rows);
      expect(ownRows(rows, { paths: ["/w/b"] })).toEqual([]);
      expect(ownRows(rows, { paths: ["/w/b"], named: ["lock-holder"] })).toEqual(rows);
      // plans/short-session-id-is-live.md: named by a start of eight or more.
      const held = [{ sessionId: "abcd1234-0000", name: "A Executor 2" }];
      expect(ownRows(held, { paths: ["/w/b"], named: ["abcd1234"] })).toEqual(held);
      expect(ownRows(held, { paths: ["/w/b"], named: ["abcd123"] })).toEqual([]);
    });
    it("stops nothing of A's from B's rows", () => {
      const rows = [
        { sessionId: "a-planner", name: "A Planner 1", kind: "background", cwd: "/w/a" },
      ];
      const stopped: string[] = [];
      stopRetiredPlanners(ownRows(rows, { paths: ["/w/b"] }), {
        stateFor: () => ({ agent: "planner", retired: true }),
        stop: (id: string) => stopped.push(id),
      });
      expect(stopped).toEqual([]);
    });
  });

  describe("a start sees its session, or says why not", () => {
    /** A `claude` in place of the real one: `agents --json` from a file, `--bg` by `STUB`. */
    const stub = () => {
      const dir = temp("queue-claude-");
      return { script: fakeClaude(dir), rows: join(dir, "rows.json") };
    };
    const startIn = (dir: string, env: Record<string, string>, args = ["plans/x.md"]) => {
      withOrigin(dir);
      const { WORKFLOW_LIVE: _, ...rest } = process.env;
      return execFileSync("node", [join(here, queue), "start", ...args], {
        encoding: "utf8",
        env: {
          ...rest,
          CLAUDE_PROJECT_DIR: dir,
          WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
          WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
          ...env,
        },
      });
    };

    // plans/planner-falls-back-to-opus.md
    // The reset three calendar days after the real clock, at 05:00 UTC: a fixed
    // date would lapse and the limit with it (plans/model-limit-tests-dated.md).
    const resetDay = new Date(Date.now() + 3 * 86_400_000);
    const resets = Date.UTC(
      resetDay.getUTCFullYear(),
      resetDay.getUTCMonth(),
      resetDay.getUTCDate(),
      5,
    );
    const resetMonth = new Date(resets).toLocaleString("en", { month: "long", timeZone: "UTC" });
    const resetDate = new Date(resets).getUTCDate();
    const cutoffLine = (model: string) =>
      JSON.stringify({
        type: "assistant",
        apiError: "usage_limit_reached",
        message: {
          role: "assistant",
          model: "<synthetic>",
          content: [
            {
              type: "text",
              text: `You've hit your ${model} limit · resets ${resetMonth.slice(0, 3)} ${resetDate}, 5am (UTC). Run /usage-credits to continue or switch models with /model.`,
            },
          ],
        },
      }) + "\n";
    const cutOff = (
      dir: string,
      agent: string,
      id: string,
      transcript: string,
      env: Record<string, string>,
      mode = "cutoff",
    ) => {
      const path = join(dir, `${id}.jsonl`);
      writeFileSync(path, transcript);
      const { WORKFLOW_LIVE: _, ...rest } = process.env;
      return execFileSync("node", [join(here, queue), mode], {
        input: JSON.stringify({
          session_id: id,
          agent_type: agent,
          transcript_path: path,
          cwd: dir,
          ...(mode === "cutoff" ? { error: "rate_limit" } : {}),
        }),
        encoding: "utf8",
        env: {
          ...rest,
          CLAUDE_PROJECT_DIR: dir,
          WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
          WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
          ...env,
        },
      });
    };
    it(
      "a planner its model's own limit cut off is replaced at once by one on Opus, with or without its Planning line, and later planners start on Opus until the reset",
      { timeout: 60_000 },
      () => {
        for (const [i, planning] of [false, true].entries()) {
          const dir = fixture(`Fallback${i}`);
          withOrigin(dir);
          const id = `fallback-planner-${i}-${process.pid}`;
          const header =
            "# B\n\nBrief for the planner, 5 December 2026, by the assistant with Javi.\n\n";
          writeFileSync(
            join(dir, "plans", "b.md"),
            `${header}${planning ? `## Planning, 5 December 2026, session ${id}\n\n` : ""}What.\n`,
          );
          const calls = join(dir, "calls.log");
          const claudeDir = temp("queue-claude-");
          const script = fakeClaude(claudeDir, { calls, whole: true });
          const rows = join(claudeDir, "rows.json");
          const name = `Fallback${i} Planner 1 (lab)`;
          writeFileSync(
            rows,
            JSON.stringify([{ sessionId: id, name, kind: "background", cwd: dir, status: "idle" }]),
          );
          // Started a minute ago and cut off in its first turn: usage was the cause.
          writeFileSync(
            join(dir, ".claude", "starts.log"),
            JSON.stringify({ at: Date.now() - 60_000, name, plans: ["plans/b.md"] }) + "\n",
          );
          writeFileSync(
            stateFile(id),
            JSON.stringify({ agent: "planner", brief: "plans/b.md", plans: [] }),
          );
          const env = { WORKFLOW_CLAUDE: script, STUB_ROWS: rows };
          try {
            cutOff(dir, "planner", id, cutoffLine("Fable"), env, planning ? "cutoff" : "stop");
            const ran = readFileSync(calls, "utf8");
            expect(ran).toContain("--agent workflow:planner --model opus");
            expect(ran).toContain("plans/b.md");
            expect(readFileSync(join(dir, "plans", "b.md"), "utf8")).not.toContain("## Planning");
            expect(JSON.parse(readFileSync(stateFile(id), "utf8")).retired).toBe(true);
            const held = JSON.parse(readFileSync(join(dir, ".claude", "limits.json"), "utf8"));
            expect(held.fable.name).toBe("Fable");
            // A later planner's start falls back too, and `plans` says so.
            const listed = execFileSync(
              "node",
              [
                "--input-type=module",
                "-e",
                `import { list } from ${JSON.stringify(join(here, queue))}; console.log(list({ live: [] }));`,
              ],
              {
                encoding: "utf8",
                env: {
                  ...process.env,
                  CLAUDE_PROJECT_DIR: dir,
                  WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
                },
              },
            );
            const until = `The planner: none alive; on Opus until ${resetDate} ${resetMonth}, 05:00 UTC: Fable's limit is reached.`;
            expect(listed).toMatch(new RegExp(until.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
            // A later planner's start while the limit holds is on Opus too.
            writeFileSync(
              join(dir, "plans", "c.md"),
              "# C\n\nBrief for the planner, 5 December 2026, by the assistant with Javi.\n\nWhat.\n",
            );
            writeFileSync(join(dir, ".claude", "starts.log"), "");
            expect(startIn(dir, {}, ["--agent", "planner", "--dry", "plans/c.md"])).toContain(
              '"--agent" "workflow:planner" "--model" "opus"',
            );
            // Past the reset, the agent file's model again.
            held.fable.resets = Date.now() - 1000;
            writeFileSync(join(dir, ".claude", "limits.json"), JSON.stringify(held));
            const dry = startIn(dir, {}, ["--agent", "planner", "--dry", "plans/c.md"]);
            expect(dry).toContain('"--agent" "workflow:planner" "--effort"');
            expect(dry).not.toContain('"--model"');
          } finally {
            rmSync(stateFile(id), { force: true });
          }
        }
      },
    );
    it(
      "an executor its model's own limit cut off waits for the reset when that model is Opus, and an account's cutoff as before",
      { timeout: 60_000 },
      () => {
        for (const [i, line] of [cutoffLine("Opus"), ""].entries()) {
          const dir = fixture(`Waits${i}`);
          withOrigin(dir);
          const id = `waits-executor-${i}-${process.pid}`;
          writeFileSync(
            join(dir, "plans", "x.md"),
            `# X\n\n## Building, 5 December 2026, session ${id}\n\nPlan only, 5 December 2026, for Javi.\n`,
          );
          const calls = join(dir, "calls.log");
          const claudeDir = temp("queue-claude-");
          const script = fakeClaude(claudeDir, { calls, whole: true });
          const rows = join(claudeDir, "rows.json");
          writeFileSync(
            rows,
            JSON.stringify([
              { sessionId: id, name: `Waits${i} Executor 1 (lab)`, kind: "background", cwd: dir },
            ]),
          );
          writeFileSync(stateFile(id), JSON.stringify({ agent: "executor" }));
          try {
            cutOff(dir, "executor", id, line, { WORKFLOW_CLAUDE: script, STUB_ROWS: rows });
            // Nothing launched now: the start is deferred to a reset.
            expect(existsSync(calls) ? readFileSync(calls, "utf8") : "").not.toContain("--bg");
            const deferred = JSON.parse(
              readFileSync(join(dir, ".claude", "executor.deferred"), "utf8"),
            );
            expect(deferred.until).toBeGreaterThan(Date.now());
            if (i === 0) {
              expect(deferred.until).toBeGreaterThanOrEqual(resets);
              // An executor's own model held, a later start waits for its reset.
              const dry = startIn(dir, { WORKFLOW_CLAUDE: script, STUB_ROWS: rows }, [
                "--dry",
                "plans/x.md",
              ]);
              expect(dry).not.toContain('"--model"');
              expect(dry).toContain("Opus's limit is reached");
            }
          } finally {
            rmSync(stateFile(id), { force: true });
          }
        }
      },
    );
    it("says why an untrusted start did not start, and logs nothing", { timeout: 30_000 }, () => {
      const dir = fixture("Untrusted");
      const { script, rows } = stub();
      const said = startIn(dir, { WORKFLOW_CLAUDE: script, STUB_ROWS: rows, STUB: "untrusted" });
      expect(said).toMatch(
        /Untrusted Executor 1 \(lab\) was not started: Workspace not trusted\. .*, then retry; its output is in \.claude\/executor\.\d+\.started\./,
      );
      expect(existsSync(join(dir, ".claude", "starts.log"))).toBe(false);
    });
    it(
      "a start whose launcher prints a backgrounded line is said as started, though claude agents has no row yet",
      { timeout: 30_000 },
      () => {
        const dir = fixture("Backgrounded");
        const { script, rows } = stub();
        // A warning printed before the confirmation hides nothing (Codex C2).
        const said = startIn(dir, {
          WORKFLOW_CLAUDE: script,
          STUB_ROWS: rows,
          STUB: "backgrounded",
          STUB_WARNING: "A newer version is available.",
        });
        expect(said).not.toContain("was not started");
        expect(said).toContain("Backgrounded Executor 1 (lab) was started on: plans/x.md");
        expect(readFileSync(join(dir, ".claude", "starts.log"), "utf8")).toContain(
          '"name":"Backgrounded Executor 1 (lab)"',
        );
      },
    );
    it(
      "a backgrounded line naming another session is no confirmation of this start",
      { timeout: 30_000 },
      () => {
        // Another start's line in the same output file (Codex C1).
        const dir = fixture("Other");
        const { script, rows } = stub();
        const said = startIn(dir, {
          WORKFLOW_CLAUDE: script,
          STUB_ROWS: rows,
          STUB: "backgrounded",
          STUB_BG_NAME: "Other Executor 2 (lab)",
        });
        expect(said).toContain(
          "Other Executor 1 (lab) was not started: backgrounded · 1234abcd · Other Executor 2 (lab); its output is in .claude/executor.",
        );
        expect(existsSync(join(dir, ".claude", "starts.log"))).toBe(false);
      },
    );
    it("logs a start whose session appears", { timeout: 30_000 }, () => {
      const dir = fixture("Seen");
      const { script, rows } = stub();
      const said = startIn(dir, { WORKFLOW_CLAUDE: script, STUB_ROWS: rows });
      expect(said).toContain("Seen Executor 1 (lab) was started on: plans/x.md, in executor-1.");
      expect(readFileSync(join(dir, ".claude", "starts.log"), "utf8")).toContain(
        '"name":"Seen Executor 1 (lab)"',
      );
    });
    // plans/start-output-per-start.md: each start's output is its own file,
    // gone once the start is confirmed, kept and named when it is not.
    it("a confirmed start leaves no output file", { timeout: 60_000 }, () => {
      const outputs = (dir: string) =>
        readdirSync(join(dir, ".claude")).filter((file) => /^executor\.(.*\.)?started$/.test(file));
      const seen = fixture("Gone");
      const listed = stub();
      expect(startIn(seen, { WORKFLOW_CLAUDE: listed.script, STUB_ROWS: listed.rows })).toContain(
        "Gone Executor 1 (lab) was started on: plans/x.md, in executor-1.",
      );
      expect(outputs(seen)).toEqual([]);
      // Confirmed by claude --bg's line alone, as well.
      const printed = fixture("Printed");
      const bg = stub();
      expect(
        startIn(printed, { WORKFLOW_CLAUDE: bg.script, STUB_ROWS: bg.rows, STUB: "backgrounded" }),
      ).toContain("Printed Executor 1 (lab) was started on: plans/x.md");
      expect(outputs(printed)).toEqual([]);
    });
    it(
      "a start not confirmed for want of claude agents keeps its output file and names it",
      { timeout: 60_000 },
      () => {
        const dir = fixture("Unread");
        // The list is read before the start, and unread once it has launched.
        const stubDir = temp("unread-claude-");
        const script = join(stubDir, "claude");
        const launched = join(stubDir, "launched");
        writeFileSync(
          script,
          `#!/usr/bin/env node\nconst fs = require("node:fs");\nif (process.argv[2] === "agents") {\n  if (fs.existsSync(${JSON.stringify(launched)})) process.exit(1);\n  process.stdout.write("[]");\n  process.exit(0);\n}\nfs.writeFileSync(${JSON.stringify(launched)}, "");\nconsole.log("Starting.");\n`,
        );
        chmodSync(script, 0o755);
        const said = startIn(dir, { WORKFLOW_CLAUDE: script });
        const kept =
          /claude agents could not be read, so it is not confirmed; its output is in \.claude\/(executor\.\d+\.started)\./.exec(
            said,
          );
        expect(kept).not.toBeNull();
        expect(readFileSync(join(dir, ".claude", kept![1]), "utf8")).toContain("Starting.");
      },
    );
    // plans/agents-read-under-load.md
    it(
      "plans start starts no executor while claude agents cannot be read, and says so in one line",
      { timeout: 60_000 },
      () => {
        const dir = fixture("Blind");
        const calls = join(temp("blind-claude-"), "calls");
        const script = join(dirname(calls), "claude");
        writeFileSync(
          script,
          `#!/usr/bin/env node\nrequire("node:fs").appendFileSync(${JSON.stringify(calls)}, process.argv.slice(2).join(" ") + "\\n");\nif (process.argv[2] === "agents") process.exit(1);\nconsole.log("Started");\n`,
        );
        chmodSync(script, 0o755);
        const said = startIn(dir, { WORKFLOW_CLAUDE: script });
        // The checkout's own lines first, then the start's one.
        expect(said.trim().split("\n").at(-1)).toBe(
          "claude agents could not be read, so no executor is started: start again once plans lists the sessions.",
        );
        // Read twice, and nothing launched.
        const ran = readFileSync(calls, "utf8").trim().split("\n");
        expect(ran).toEqual(["agents --json", "agents --json"]);
        expect(existsSync(join(dir, ".claude", "starts.log"))).toBe(false);
      },
    );
    it(
      "a timer's executor start on an unread list is deferred to be tried again, not lost",
      { timeout: 60_000 },
      () => {
        const dir = fixture("Retry");
        const script = join(temp("retry-claude-"), "claude");
        writeFileSync(
          script,
          `#!/usr/bin/env node\nif (process.argv[2] === "agents") process.exit(1);\nconsole.log("Started");\n`,
        );
        chmodSync(script, 0o755);
        const said = startIn(dir, { WORKFLOW_CLAUDE: script }, [
          "--timer",
          String(Date.now()),
          "plans/x.md",
        ]);
        const deferred = JSON.parse(
          readFileSync(join(dir, ".claude", "executor.deferred"), "utf8"),
        );
        try {
          // A timer prints nothing; its deferral is the record.
          expect(said).toBe("");
          expect(deferred).toMatchObject({
            why: "claude agents could not be read",
            paths: ["plans/x.md"],
          });
          expect(deferred.until).toBeGreaterThan(Date.now() + 9 * 60_000);
          expect(existsSync(join(dir, ".claude", "starts.log"))).toBe(false);
        } finally {
          if (deferred.pid) process.kill(deferred.pid);
        }
      },
    );
    it(
      "claude agents answering in 12 seconds is read, by the start's reader and the listener's",
      { timeout: 120_000 },
      async () => {
        const dir = fixture("Slow");
        const stubDir = temp("slow-claude-");
        const script = join(stubDir, "claude");
        const row = {
          sessionId: "slow-1",
          name: "Slow Executor 1 (lab)",
          kind: "background",
          status: "busy",
          cwd: dir,
        };
        writeFileSync(
          script,
          `#!/usr/bin/env node\nif (process.argv[2] !== "agents") process.exit(0);\nsetTimeout(() => process.stdout.write(${JSON.stringify(JSON.stringify([row]))}), 12000);\n`,
        );
        chmodSync(script, 0o755);
        const reader = join(stubDir, "read.mjs");
        writeFileSync(
          reader,
          `import { liveSessions, liveSessionsLater } from ${JSON.stringify(join(here, queue))};
const now = liveSessions({ fresh: true });
// The listener's reader at the old 8 seconds, beside it at the new default.
const [later, old] = await Promise.all([liveSessionsLater(), liveSessionsLater(8000)]);
console.log(JSON.stringify({ now, later, old }));
`,
        );
        const { WORKFLOW_LIVE: _, WORKFLOW_ROOT: __, ...rest } = process.env;
        const out = await new Promise<string>((done, fail) =>
          execFile(
            "node",
            [reader],
            {
              encoding: "utf8",
              cwd: dir,
              env: { ...rest, CLAUDE_PROJECT_DIR: dir, WORKFLOW_CLAUDE: script },
            },
            (error, stdout) => (error ? fail(error) : done(stdout)),
          ),
        );
        const read = JSON.parse(out);
        expect(read.now.map((one: { sessionId: string }) => one.sessionId)).toEqual(["slow-1"]);
        expect(read.later.map((one: { sessionId: string }) => one.sessionId)).toEqual(["slow-1"]);
        expect(read.old).toBeNull();
      },
    );
    // plans/loop-guard-counts-failures.md, parts 2 to 4.
    describe("the owner's word past five executors with nothing built", () => {
      const words = "Yes, we should continue";
      const looping = "The last five executors ended with nothing built; something is looping.";
      /** A project whose log holds five executors within the hour, none built anything. */
      const looped = (name: string) => {
        const dir = fixture(name);
        const now = Date.now();
        writeFileSync(
          join(dir, ".claude", "starts.log"),
          [60, 50, 40, 30, 20]
            .map(
              (ago, i) =>
                `${JSON.stringify({ at: now - ago * 60_000, name: `${name} Executor ${i + 1} (lab)`, paths: ["plans/x.md"], five: 10, seven: 10 })}\n`,
            )
            .join(""),
        );
        return dir;
      };

      it("a dry run prints the refusal, and with his words what it would start", () => {
        const dir = looped("Dry");
        const { script, rows } = stub();
        const env = { WORKFLOW_CLAUDE: script, STUB_ROWS: rows };
        expect(startIn(dir, env, ["--dry", "plans/x.md"])).toContain(
          `${looping} Javi decides: a yes starts one more, by plans start --owner-said "<the words>".`,
        );
        const said = startIn(dir, env, ["--dry", "--owner-said", words, "plans/x.md"]);
        expect(said).toMatch(/^Would run: claude .*"Dry Executor 6 \(lab\)"/m);
        expect(said).toContain(`Would start on Javi's word, past: ${looping}`);
      });

      it("starts one more on his words and logs them", { timeout: 30_000 }, () => {
        const dir = looped("Said");
        const { script, rows } = stub();
        const said = startIn(dir, { WORKFLOW_CLAUDE: script, STUB_ROWS: rows }, [
          "--owner-said",
          ` ${words}\n `,
          "plans/x.md",
        ]);
        const sentence = `Javi said to start it ("${words}"), past: ${looping}`;
        expect(said).toContain("Said Executor 6 (lab) was started on: plans/x.md, in executor-1.");
        expect(said).toContain(sentence);
        const last = JSON.parse(
          readFileSync(join(dir, ".claude", "starts.log"), "utf8")
            .trim()
            .split("\n")
            .at(-1)!,
        );
        expect(last).toMatchObject({ name: "Said Executor 6 (lab)", said: words });
        expect(last.why).toContain(sentence);
      });

      it("a start deferred by usage keeps his words for the timer", { timeout: 30_000 }, () => {
        const dir = looped("Later");
        const { script, rows } = stub();
        const now = Date.now() / 1000;
        writeFileSync(
          join(dir, ".claude", "usage.json"),
          JSON.stringify({
            at: now,
            five_hour: { used_percentage: 90, resets_at: now + 3600 },
          }),
        );
        const said = startIn(dir, { WORKFLOW_CLAUDE: script, STUB_ROWS: rows }, [
          "--owner-said",
          words,
          "plans/x.md",
        ]);
        expect(said).toContain("Deferred until");
        const file = join(dir, ".claude", "executor.deferred");
        const deferred = JSON.parse(readFileSync(file, "utf8"));
        const pids = [deferred.pid];
        const cmdline = (pid: number) => readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0");
        try {
          expect(deferred).toMatchObject({ said: words, paths: ["plans/x.md"] });
          expect(cmdline(deferred.pid)).toEqual(expect.arrayContaining(["--owner-said", words]));
          // A second plan joins the deferral, and the word stays with it.
          startIn(dir, { WORKFLOW_CLAUDE: script, STUB_ROWS: rows }, ["plans/y.md"]);
          const both = JSON.parse(readFileSync(file, "utf8"));
          pids.push(both.pid);
          expect(both).toMatchObject({ said: words, paths: ["plans/x.md", "plans/y.md"] });
          // Started on his word with the window open again, x spends it: y
          // is left deferred without it, its timer re-armed with no word (Codex C2).
          writeFileSync(join(dir, ".claude", "usage.json"), JSON.stringify({ at: now }));
          expect(
            startIn(dir, { WORKFLOW_CLAUDE: script, STUB_ROWS: rows }, [
              "--owner-said",
              words,
              "plans/x.md",
            ]),
          ).toContain("Later Executor 6 (lab) was started on: plans/x.md, in executor-1.");
          const left = JSON.parse(readFileSync(file, "utf8"));
          pids.push(left.pid);
          expect(left.paths).toEqual(["plans/y.md"]);
          expect(left).not.toHaveProperty("said");
          expect(left.pid).not.toBe(both.pid);
          expect(cmdline(left.pid)).not.toContain("--owner-said");
          expect(cmdline(left.pid)).toContain("plans/y.md");
        } finally {
          for (const pid of pids)
            try {
              process.kill(pid);
            } catch {
              // Gone already.
            }
        }
      });
    });

    // plans/brief-lease-per-brief.md, part 1.
    it(
      "keeps a lease per brief: two entries, one timer at the earlier, and the file goes with the last",
      { timeout: 30_000 },
      () => {
        const dir = fixture("Leases");
        const file = join(dir, ".claude", "handed.deferred");
        const call = (code: string) =>
          execFileSync(
            "node",
            [
              "--input-type=module",
              "-e",
              `import * as q from ${JSON.stringify(join(here, queue))};\n${code}`,
            ],
            { encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: dir } },
          );
        const timers: number[] = [];
        const read = () => {
          const table = JSON.parse(readFileSync(file, "utf8"));
          timers.push(table.pid);
          return table;
        };
        const armedAt = (pid: number) =>
          readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").join(" ");
        const now = Date.now();
        const b = { until: now + 40 * 60_000, why: "waiting for B", holder: "h-b", held: false };
        const c = { until: now + 35 * 60_000, why: "handed to C", holder: "h-c", held: true };
        try {
          expect(call("console.log(JSON.stringify(q.leases()));").trim()).toBe("{}");
          call(`q.lease("plans/b.md", ${JSON.stringify(b)});`);
          call(`q.lease("plans/c.md", ${JSON.stringify(c)});`);
          // leases() reads both, each with its own until, why, holder and held.
          expect(JSON.parse(call("console.log(JSON.stringify(q.leases()));"))).toEqual({
            "plans/b.md": b,
            "plans/c.md": c,
          });
          // One timer, at the earlier until.
          const both = read();
          expect(both.paths).toEqual(["plans/b.md", "plans/c.md"]);
          expect(both.until).toBe(c.until);
          if (existsSync("/proc")) expect(armedAt(both.pid)).toContain(`--timer ${c.until} `);
          // Releasing one leaves the other, its timer at its own time.
          call(`q.releaseLease(["plans/c.md"]);`);
          const one = read();
          expect(one.leases).toEqual({ "plans/b.md": b });
          expect(one.until).toBe(b.until);
          if (existsSync("/proc")) expect(armedAt(one.pid)).toContain(`--timer ${b.until} `);
          // The last one takes the file with it.
          call(`q.releaseLease(["plans/b.md"]);`);
          expect(existsSync(file)).toBe(false);
        } finally {
          for (const pid of timers)
            try {
              process.kill(pid);
            } catch {
              // Gone already.
            }
        }
      },
    );
    // plans/briefs-reach-a-free-planner.md, parts 3 and 4, and
    // plans/brief-lease-per-brief.md, parts 1 and 2.
    it(
      "leases a brief left with a busy planner, ends the lease at its Planning line, and starts a fresh planner at its end",
      { timeout: 90_000 },
      () => {
        const dir = fixture("Lease");
        const brief = (title: string) =>
          `# ${title}\n\nBrief for the planner, 6 November 2026, by the assistant with Javi.\n\nWhat.\n`;
        writeFileSync(join(dir, "plans", "b.md"), brief("B"));
        writeFileSync(join(dir, "plans", "c.md"), brief("C"));
        const projects = temp("queue-lease-projects-");
        const row = (n: number, status: object) => ({
          sessionId: `lease-planner-${n}`,
          name: `Lease Planner ${n} (lab)`,
          kind: "background",
          cwd: dir,
          ...status,
        });
        const deferred = join(dir, ".claude", "handed.deferred");
        const env = {
          WORKFLOW_PROJECTS: projects,
          WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
          WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
          WORKFLOW_LIVE: JSON.stringify([row(1, { status: "busy" })]),
        };
        const timers: number[] = [];
        const read = () => {
          const table = JSON.parse(readFileSync(deferred, "utf8"));
          timers.push(table.pid);
          return table;
        };
        const at = (ms: number) => new Date(ms).toTimeString().slice(0, 5);
        const listed = () =>
          execFileSync(
            "node",
            [
              "--input-type=module",
              "-e",
              `import { list } from ${JSON.stringify(join(here, queue))};
             console.log(list({ live: [] }));`,
            ],
            { encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...env } },
          );
        // A lease's end brought forward, as the clock would bring it.
        const due = (path: string) => {
          const table = JSON.parse(readFileSync(deferred, "utf8"));
          table.leases[path].until = Date.now() - 1000;
          writeFileSync(deferred, JSON.stringify(table));
        };
        const { script, rows } = stub();
        const { WORKFLOW_LIVE: _, ...rest } = process.env;
        const timer = (paths: string[], live: object[]) => {
          writeFileSync(rows, JSON.stringify(live));
          return execFileSync(
            "node",
            [
              join(here, queue),
              "start",
              "--timer",
              String(Date.now() - 1000),
              "--agent",
              "planner",
              "--deferral",
              "handed",
              ...paths,
            ],
            {
              encoding: "utf8",
              env: {
                ...rest,
                ...env,
                WORKFLOW_LIVE: "",
                CLAUDE_PROJECT_DIR: dir,
                WORKFLOW_CLAUDE: script,
                STUB_ROWS: rows,
              },
            },
          );
        };
        try {
          // A dry run says the same line and writes nothing.
          const dry = runIn(dir, ["start", "--dry", "--agent", "planner", "plans/b.md"], env);
          expect(dry).toContain(
            "Lease Planner 1 (lab) [lease-pl] is busy, with room for plans/b.md (no context known): its Stop hook names the next brief waiting, so nothing is sent. It has until ",
          );
          expect(existsSync(deferred)).toBe(false);
          const before = Date.now();
          const said = runIn(dir, ["start", "--agent", "planner", "plans/b.md"], env);
          expect(said).toContain(
            "Lease Planner 1 (lab) [lease-pl] is busy, with room for plans/b.md",
          );
          const first = read();
          const b = first.leases["plans/b.md"];
          expect(first.paths).toEqual(["plans/b.md"]);
          expect(b).toMatchObject({ holder: "lease-planner-1", held: false });
          expect(b.why).toMatch(
            /^waiting for Lease Planner 1 \(lab\) \[lease-pl\] since \d\d:\d\d$/,
          );
          expect(b.until).toBeGreaterThanOrEqual(before + 30 * 60_000);
          expect(b.until).toBeLessThanOrEqual(Date.now() + 30 * 60_000);
          expect(said).toContain(`It has until ${at(b.until)}`);
          // A second brief, left with a second planner, idle: its own lease,
          // held by message, beside the first.
          const two = {
            ...env,
            WORKFLOW_LIVE: JSON.stringify([row(1, { status: "busy" }), row(2, { status: "idle" })]),
          };
          const saidC = runIn(dir, ["start", "--agent", "planner", "plans/c.md"], two);
          expect(saidC).toContain(
            "Lease Planner 2 (lab) [lease-pl] is idle with room for plans/c.md",
          );
          const both = read();
          const c = both.leases["plans/c.md"];
          expect(both.paths).toEqual(["plans/b.md", "plans/c.md"]);
          expect(both.leases["plans/b.md"]).toEqual(b);
          expect(c).toMatchObject({ holder: "lease-planner-2", held: true });
          expect(c.why).toMatch(
            /^handed to Lease Planner 2 \(lab\) \[lease-pl\] at \d\d:\d\d by message$/,
          );
          expect(saidC).toContain(`It has until ${at(c.until)}`);
          expect(both.until).toBe(b.until);
          // A brief sent by message is its holder's: named by path, refused.
          expect(runIn(dir, ["start", "--agent", "planner", "plans/c.md"], two)).toContain(
            `plans/c.md was sent to Lease Planner 2 (lab) [lease-pl] at ${at(c.until - 30 * 60_000)} and is its until ${at(c.until)}; plans shows the briefs.\n`,
          );
          // `plans` says who holds each and until when, a line per brief.
          const lines = listed();
          expect(lines).toContain(`Deferred until ${at(b.until)}: ${b.why}; plans/b.md\n`);
          expect(lines).toContain(`Deferred until ${at(c.until)}: ${c.why}; plans/c.md\n`);
          // b's end: its planner waits on a question, so a fresh planner is
          // started beside it on b alone (numbered by the live and the log,
          // where the second is gone), and c keeps its own lease.
          due("plans/b.md");
          expect(
            timer(
              ["plans/b.md", "plans/c.md"],
              [row(1, { status: "waiting", waitingFor: "input needed", state: "blocked" })],
            ),
          ).toBe("");
          expect(readFileSync(join(dir, ".claude", "starts.log"), "utf8")).toContain(
            '"name":"Lease Planner 2 (lab)","paths":["plans/b.md"]',
          );
          // Seen, the start leaves no output file of its own.
          expect(
            readdirSync(join(dir, ".claude")).filter((file) =>
              /^planner\.(.*\.)?started$/.test(file),
            ),
          ).toEqual([]);
          // b is leased to the planner started on it, from the start
          // (plans/planner-start-holds-its-brief.md); c keeps its own lease.
          const left = read();
          expect(left.leases).toEqual({
            "plans/c.md": c,
            "plans/b.md": expect.objectContaining({
              by: "start",
              name: "Lease Planner 2 (lab)",
              held: true,
            }),
          });
          expect(left.until).toBe(c.until);
          // c's end with its holder busy with room: the lease renews thirty
          // minutes, the same words with the new time, and `plans` names it.
          due("plans/c.md");
          const renewing = Date.now();
          expect(timer(["plans/c.md"], [row(2, { status: "busy" })])).toBe("");
          const renewed = read().leases["plans/c.md"];
          expect(renewed).toMatchObject({ holder: "lease-planner-2", held: false });
          expect(renewed.until).toBeGreaterThanOrEqual(renewing + 30 * 60_000);
          expect(renewed.why).toBe(
            `waiting for Lease Planner 2 (lab) [lease-pl] since ${at(renewed.until - 30 * 60_000)}`,
          );
          expect(listed()).toContain(
            `Deferred until ${at(renewed.until)}: ${renewed.why}; plans/c.md\n`,
          );
          expect(readFileSync(join(dir, ".claude", "starts.log"), "utf8")).not.toContain(
            '"paths":["plans/c.md"]',
          );
          // Its Planning line on c ends c's lease, and the file with it.
          writeFileSync(
            join(dir, "plans", "c.md"),
            `## Planning, 6 November 2026, session lease-planner-2\n\n${brief("C")}`,
          );
          runIn(dir, ["wrote"], env, {
            session_id: "lease-planner-2",
            agent_type: "planner",
            tool_name: "Edit",
            tool_input: { file_path: join(dir, "plans", "c.md") },
          });
          expect(Object.keys(read().leases)).toEqual(["plans/b.md"]);
        } finally {
          rmSync(deferred, { force: true });
          for (const pid of timers)
            try {
              process.kill(pid);
            } catch {
              // Gone already.
            }
          rmSync(projects, { recursive: true, force: true });
        }
      },
    );
    // plans/planner-start-holds-its-brief.md: a brief a fresh planner is
    // started on is its planner's from the start, so no second start takes it.
    describe("a brief a fresh planner is started on is its planner's", () => {
      const brief = (title: string) =>
        `# ${title}\n\nBrief for the planner, 2 December 2026, by the assistant with Javi.\n\nWhat.\n`;
      /** A project with a brief, a stub `claude`, and a start on the brief by path. */
      const begin = (name: string, more: Record<string, string> = {}, first = true) => {
        const dir = fixture(name);
        withOrigin(dir);
        writeFileSync(join(dir, "plans", "b.md"), brief("B"));
        const { script, rows } = stub();
        const env = {
          WORKFLOW_CLAUDE: script,
          STUB_ROWS: rows,
          WORKFLOW_LIVE: "",
          WORKFLOW_PROJECTS: temp("queue-started-lease-projects-"),
          WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
          WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
          ...more,
        };
        const { WORKFLOW_LIVE: _, ...rest } = process.env;
        const plans = (args: string[], input?: object) =>
          execFileSync("node", [join(here, queue), ...args], {
            input: input ? JSON.stringify(input) : "",
            encoding: "utf8",
            env: { ...rest, CLAUDE_PROJECT_DIR: dir, ...env },
          });
        const deferred = join(dir, ".claude", "handed.deferred");
        const timers: number[] = [];
        const table = () => {
          const read = JSON.parse(readFileSync(deferred, "utf8"));
          timers.push(read.pid);
          return read;
        };
        const said = first ? plans(["start", "--agent", "planner", "plans/b.md"]) : "";
        const end = () => {
          rmSync(deferred, { force: true });
          for (const pid of timers)
            try {
              process.kill(pid);
            } catch {
              // Gone already.
            }
        };
        const startsOn = (path: string) =>
          readFileSync(join(dir, ".claude", "starts.log"), "utf8")
            .split("\n")
            .filter((line) => line.includes(`"paths":["${path}"]`));
        return { dir, rows, plans, said, table, end, startsOn, deferred };
      };
      const at = (ms: number) => new Date(ms).toTimeString().slice(0, 5);
      /** A start's own line, after any line on the checkout's sync. */
      const last = (out: string) => out.trim().split("\n").pop();

      it(
        "plans start --agent planner leases the brief to the planner it starts, plans says so, and a second start by path is refused",
        { timeout: 60_000 },
        () => {
          const before = Date.now();
          const { rows, plans, said, table, end, startsOn } = begin("Started");
          try {
            expect(said).toContain("Started Planner 1 (lab) was started on: plans/b.md.");
            const id = JSON.parse(readFileSync(rows, "utf8"))[0].sessionId;
            const one = table().leases["plans/b.md"];
            expect(one).toMatchObject({
              holder: id,
              held: true,
              by: "start",
              name: "Started Planner 1 (lab)",
            });
            expect(one.started).toBeGreaterThanOrEqual(before);
            expect(one.until).toBe(one.started + 30 * 60_000);
            const words = `Started Planner 1 (lab) [${id.slice(0, 8)}] was started on it at ${at(one.started)}. Until ${at(one.until)} no other planner can be started on it; if Started Planner 1 (lab) has not written its Planning line in it by then, a new planner is started on it then, with no command needed.`;
            // plans says who was started on it, in place of a Deferred line.
            const listed = plans([]);
            expect(listed).toContain(`plans/b.md: ${words}\n`);
            expect(listed).not.toContain("Deferred until");
            // A second start by path is refused, by the same two sentences.
            expect(last(plans(["start", "--agent", "planner", "plans/b.md"]))).toBe(
              `No second planner was started on plans/b.md: ${words}`,
            );
            // One with no path finds nothing free.
            expect(last(plans(["start", "--agent", "planner"]))).toBe(
              "Nothing is waiting in the queue.",
            );
            expect(startsOn("plans/b.md")).toHaveLength(1);
          } finally {
            end();
          }
        },
      );

      // plans/two-takers-on-one-brief.md: two copies, each to a new planner.
      it(
        "plans start --twice copies a brief into two twins and starts a fresh planner on each, beside a live planner with room",
        { timeout: 60_000 },
        () => {
          const { dir, rows, plans, end, startsOn } = begin("Twice", {}, false);
          try {
            // An idle planner with room, alive: a brief would be sent to it.
            writeFileSync(
              rows,
              JSON.stringify([
                {
                  sessionId: "twice-idle-planner",
                  name: "Twice Planner 0 (lab)",
                  kind: "background",
                  status: "idle",
                  pid: 1,
                  cwd: dir,
                },
              ]),
            );
            const said = plans(["start", "--twice", "--agent", "planner", "plans/b.md"]);
            expect(existsSync(join(dir, "plans", "b.md"))).toBe(false);
            const textOf = (name: string) => readFileSync(join(dir, "plans", name), "utf8");
            expect(textOf("b-a.md")).toContain("\n\nTwin: plans/b-b.md, planned apart.\n");
            expect(textOf("b-b.md")).toContain("\n\nTwin: plans/b-a.md, planned apart.\n");
            expect(textOf("b-a.md").replace("b-b.md", "b-a.md")).toBe(textOf("b-b.md"));
            // A planner started on each, beside the idle one, and no message asked for.
            expect(said).toContain("was started on: plans/b-a.md.");
            expect(said).toContain("was started on: plans/b-b.md.");
            expect(said).toContain("Started beside Twice Planner 0 (lab)");
            expect(said).not.toContain("SendMessage");
            expect(startsOn("plans/b-a.md")).toHaveLength(1);
            expect(startsOn("plans/b-b.md")).toHaveLength(1);
            // plans lists both copies as twins.
            const listed = plans([]);
            expect(listed).toContain(", the other copy is plans/b-b.md");
            expect(listed).toContain(", the other copy is plans/b-a.md");
          } finally {
            end();
          }
        },
      );

      it(
        "replays 2 December: a retiring planner's stop starts nobody on a brief a fresh planner was started on 27 seconds before",
        { timeout: 60_000 },
        () => {
          const { dir, rows, plans, table, end, startsOn, deferred } = begin("Replay");
          const old = "0ld91a77-0000-0000-0000-000000000000";
          try {
            // The fresh planner was started 27 seconds ago, and is not yet
            // listed with a process.
            const read = table();
            read.leases["plans/b.md"].started -= 27_000;
            writeFileSync(deferred, JSON.stringify(read));
            // The retiring planner: its brief planned and gone from plans/,
            // its context 248k, listed beside the new one.
            writeFileSync(
              stateFile(old),
              JSON.stringify({ agent: "planner", brief: "plans/planned-before.md", plans: [] }),
            );
            const transcript = join(dir, "old.jsonl");
            writeFileSync(
              transcript,
              `${JSON.stringify({
                type: "assistant",
                timestamp: new Date().toISOString(),
                message: { usage: { input_tokens: 10, cache_read_input_tokens: 248_000 } },
              })}\n`,
            );
            const listed = JSON.parse(readFileSync(rows, "utf8"));
            writeFileSync(
              rows,
              JSON.stringify([
                ...listed,
                {
                  sessionId: old,
                  name: "Replay Planner 0 (lab)",
                  kind: "background",
                  status: "idle",
                  pid: 1,
                  cwd: dir,
                },
              ]),
            );
            const stop = plans(["stop"], {
              session_id: old,
              agent_type: "planner",
              transcript_path: transcript,
            });
            expect(stop).not.toContain("plans/b.md");
            // The hook judged the stop, with nothing waiting for it: its end is armed (Codex C7).
            expect(readFileSync(process.env.WORKFLOW_STOP_LOG as string, "utf8")).toContain(
              `end ${old} at `,
            );
            // Nor does another start take it.
            expect(last(plans(["start", "--agent", "planner"]))).toBe(
              "Nothing is waiting in the queue.",
            );
            // One planner on the brief, in the starts log and in plans.
            expect(startsOn("plans/b.md")).toHaveLength(1);
            expect(plans([]).match(/^plans\/b\.md: .* was started on it at /gm)).toHaveLength(1);
          } finally {
            rmSync(stateFile(old), { force: true });
            end();
          }
        },
      );

      it(
        "a planner's start whose launch fails leaves the brief unleased",
        { timeout: 60_000 },
        () => {
          const { said, end, deferred } = begin("Failed", { STUB: "untrusted" });
          try {
            expect(said).toContain("was not started");
            expect(existsSync(deferred)).toBe(false);
          } finally {
            end();
          }
        },
      );

      it("a Planning line ends the lease a start wrote", { timeout: 60_000 }, () => {
        const { dir, rows, plans, table, end, deferred } = begin("Planning");
        try {
          const id = JSON.parse(readFileSync(rows, "utf8"))[0].sessionId;
          expect(table().leases["plans/b.md"]).toMatchObject({ holder: id, by: "start" });
          writeFileSync(
            join(dir, "plans", "b.md"),
            `## Planning, 2 December 2026, session ${id}\n\n${brief("B")}`,
          );
          plans(["wrote"], {
            session_id: id,
            agent_type: "planner",
            tool_name: "Edit",
            tool_input: { file_path: join(dir, "plans", "b.md") },
          });
          expect(existsSync(deferred)).toBe(false);
        } finally {
          end();
        }
      });
    });
  });
});
