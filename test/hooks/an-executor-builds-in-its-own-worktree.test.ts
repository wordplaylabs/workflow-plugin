import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkoutOf } from "../../plugins/workflow/scripts/project.mjs";
import {
  closeRecord,
  decideStop,
  agentSettings,
  stateOf,
  today,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import { here, made, temp, g, stateFile, fakeClaude } from "./helpers";

describe("an executor builds in its own worktree", () => {
  /** A checkout with one commit as origin/test, a ready plan and a `claude` that records its starts. */
  const checkout = (name: string, ignores = "", separate = false) => {
    const dir = temp(`tree-${name.toLowerCase()}-`);
    g(
      dir,
      "init",
      "-q",
      ...(separate ? ["--separate-git-dir", join(temp("tree-git-"), "git")] : []),
    );
    mkdirSync(join(dir, ".claude"));
    mkdirSync(join(dir, "apps", "a"), { recursive: true });
    writeFileSync(join(dir, ".claude", "workflow.md"), `---\nname: ${name}\nbranch: test\n---\n`);
    writeFileSync(
      join(dir, ".gitignore"),
      `node_modules/\n.env\n.env.*\nplans/\n.claude/worktrees/\n${ignores}`,
    );
    writeFileSync(join(dir, "apps", "a", "index.js"), "\n");
    writeFileSync(join(dir, "README.md"), "\n");
    g(dir, "add", ".");
    g(dir, "commit", "-q", "-m", "one");
    g(dir, "update-ref", "refs/remotes/origin/test", "HEAD");
    mkdirSync(join(dir, "plans"));
    writeFileSync(join(dir, "plans", "x.md"), "# X\n\nPlan only, 24 November 2026, for Javi.\n");
    const rows = join(dir, ".claude", "rows.json");
    const script = fakeClaude(temp("tree-claude-"), { prefix: "tree", rows });
    const { WORKFLOW_LIVE: _, ...rest } = process.env;
    const env = {
      ...rest,
      CLAUDE_PROJECT_DIR: dir,
      WORKFLOW_ROOT: dir,
      WORKFLOW_CLAUDE: script,
      WORKFLOW_STARTS_LOG: join(dir, ".claude", "starts.log"),
      WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
    };
    const queue = (args: string[], input: object = {}, extra: Record<string, string> = {}) =>
      execFileSync("node", [join(here, "plan-queue.mjs"), ...args], {
        input: JSON.stringify(input),
        encoding: "utf8",
        env: { ...env, ...extra },
      });
    return { dir, tree: join(dir, ".claude", "worktrees", "executor-1"), rows, queue };
  };

  it("checkoutOf gives the checkout for a linked worktree, and the folder itself otherwise", () => {
    const repo = temp("tree-of-");
    g(repo, "init", "-q");
    g(repo, "commit", "-q", "--allow-empty", "-m", "one");
    const linked = join(repo, ".claude", "worktrees", "w");
    g(repo, "worktree", "add", "-q", "--detach", linked, "HEAD");
    expect(checkoutOf(linked)).toBe(repo);
    expect(checkoutOf(repo)).toBe(repo);
    const sub = join(repo, "sub");
    mkdirSync(sub);
    writeFileSync(join(sub, ".git"), "gitdir: ../.git/modules/sub\n");
    expect(checkoutOf(sub)).toBe(sub);
    const none = temp("tree-none-");
    expect(checkoutOf(none)).toBe(none);
  });

  it("checkoutOf reads a repository made with a separate git folder", () => {
    const repo = temp("tree-separate-");
    const elsewhere = join(temp("tree-gitdir-"), "git");
    g(repo, "init", "-q", "--separate-git-dir", elsewhere);
    g(repo, "commit", "-q", "--allow-empty", "-m", "one");
    const linked = join(repo, ".claude", "worktrees", "w");
    g(repo, "worktree", "add", "-q", "--detach", linked, "HEAD");
    expect(realpathSync(checkoutOf(linked))).toBe(realpathSync(repo));
    expect(checkoutOf(repo)).toBe(repo);
  });

  it("a dry start names --add-dir and the worktree, and makes nothing", () => {
    const one = checkout("Dry");
    const said = one.queue(["start", "--dry"]);
    expect(said).toContain(
      `Would run: claude "--add-dir" "${join(one.dir, "plans")}" "--settings" "${join(one.dir, ".claude", "executor.1.settings.json")}" "--bg"`,
    );
    expect(said).not.toContain('"--remote-control"');
    expect(said).toContain("Would run it in .claude/worktrees/executor-1.");
    expect(existsSync(one.tree)).toBe(false);
  });

  it("starts an executor and a planner with the queue's copy of their own settings file, and an assistant with its own or none", () => {
    const one = checkout("Agents");
    const executorFile = join(one.dir, ".claude", "settings.executor.json");
    const plannerFile = join(one.dir, ".claude", "settings.planner.json");
    writeFileSync(executorFile, '{"deniedMcpServers":[{"serverName":"claude.ai Example"}]}\n');
    writeFileSync(plannerFile, '{"deniedMcpServers":[{"serverName":"claude.ai Other"}]}\n');
    writeFileSync(
      join(one.dir, "plans", "y.md"),
      "# Y\n\nBrief for the planner, 24 November 2026.\n\n## What\n\nA change.\n",
    );
    // After the several-value flags, before --bg, so no value is read as a prompt.
    expect(one.queue(["start", "--dry", "plans/x.md"])).toContain(
      `Would run: claude "--add-dir" "${join(one.dir, "plans")}" "--settings" "${join(one.dir, ".claude", "executor.1.settings.json")}" "--bg"`,
    );
    expect(one.queue(["start", "--dry", "--agent", "planner", "plans/y.md"])).toContain(
      `Would run: claude "--settings" "${join(one.dir, ".claude", "planner.settings.json")}" "--bg"`,
    );
    // The assistant has no file: plans chat and its start pass none.
    const chat = one.queue(["chat", "--dry"]);
    expect(chat).toContain('"--agent" "workflow:assistant"');
    expect(chat).not.toContain("--settings");
    expect(one.queue(["start", "--dry", "--agent", "assistant"])).not.toContain("--settings");
    // Given one, plans chat passes it too.
    const assistantFile = join(one.dir, ".claude", "settings.assistant.json");
    writeFileSync(assistantFile, "{}\n");
    expect(one.queue(["chat", "--dry"])).toContain(
      `"--settings" "${assistantFile}" "--agent" "workflow:assistant"`,
    );
  });

  it(
    "Claude Code refuses an executor's and a planner's call that would ask a person",
    { timeout: 60_000 },
    () => {
      const one = checkout("Refuse");
      const at = (name: string) => join(one.dir, ".claude", name);
      const given = (name: string) => JSON.parse(readFileSync(at(name), "utf8"));
      writeFileSync(
        join(one.dir, "plans", "y.md"),
        "# Y\n\nBrief for the planner, 24 November 2026.\n\n## What\n\nA change.\n",
      );
      const start = (args: string[], extra: Record<string, string> = {}) => {
        writeFileSync(one.rows, "[]");
        rmSync(at("starts.log"), { force: true });
        rmSync(at("executor.claims.json"), { force: true });
        rmSync(at("handed.deferred"), { force: true });
        expect(one.queue(["start", ...args], {}, extra)).toContain("was started on");
      };
      // With no file of the person's, and with one that is no JSON object.
      start(["plans/x.md"]);
      expect(given("executor.1.settings.json")).toEqual({
        permissions: { denyInsteadOfPrompting: true },
      });
      expect(statSync(at("executor.1.settings.json")).mode & 0o777).toBe(0o600);
      writeFileSync(at("settings.planner.json"), "[1]\n");
      start(["--agent", "planner", "plans/y.md"]);
      expect(given("planner.settings.json")).toEqual({
        permissions: { denyInsteadOfPrompting: true },
      });
      expect(statSync(at("planner.settings.json")).mode & 0o777).toBe(0o600);
      // The person's own value stays, beside the rest of the file.
      const own = { permissions: { deny: ["WebSearch"], denyInsteadOfPrompting: false } };
      writeFileSync(at("settings.executor.json"), JSON.stringify(own));
      start(["plans/x.md"]);
      expect(given("executor.1.settings.json")).toEqual(own);
      // An older Claude Code gets the person's file, as it is.
      writeFileSync(one.rows, "[]");
      rmSync(at("starts.log"));
      rmSync(at("executor.claims.json"));
      expect(
        one.queue(["start", "--dry", "plans/x.md"], {}, { STUB_VERSION: "2.1.318" }),
      ).toContain(`"--settings" "${at("settings.executor.json")}" "--bg"`);
      expect(
        one.queue(["start", "--dry", "plans/x.md"], {}, { STUB_VERSION: "2.1.319" }),
      ).toContain(`"--settings" "${at("executor.1.settings.json")}" "--bg"`);
      expect(agentSettings("assistant", "", one.dir).args).toEqual([]);
    },
  );

  it(
    "an executor started on a plan that names a connector its settings file turns off is started with that connector on",
    { timeout: 30_000 },
    () => {
      const one = checkout("Lift");
      const calls = join(one.dir, ".claude", "calls.txt");
      const script = fakeClaude(temp("lift-claude-"), {
        prefix: "lift",
        rows: one.rows,
        calls,
        whole: true,
      });
      writeFileSync(
        join(one.dir, ".claude", "settings.executor.json"),
        JSON.stringify({
          deniedMcpServers: [
            { serverName: "claude.ai Example" },
            { serverName: "claude.ai Other" },
          ],
          permissions: {
            deny: [
              "mcp__claude_ai_Example",
              "mcp__claude_ai_Example__write",
              "mcp__claude_ai_Other",
              "Bash(rm:*)",
            ],
          },
          model: "sonnet",
        }),
      );
      writeFileSync(
        join(one.dir, "plans", "x.md"),
        "# X\n\nPlan only, 24 November 2026, for Javi.\n\nRead it with `mcp__claude_ai_Example__search`.\n",
      );
      const lifted = {
        deniedMcpServers: [{ serverName: "claude.ai Other" }],
        permissions: { deny: ["mcp__claude_ai_Other", "Bash(rm:*)"] },
        model: "sonnet",
      };
      const settingsOf = (text: string) => agentSettings("executor", text, one.dir, "/x.json");
      expect(settingsOf(readFileSync(join(one.dir, "plans", "x.md"), "utf8"))).toEqual({
        args: ["--settings", "/x.json"],
        lifted: ["claude.ai Example"],
        off: ["claude.ai Other"],
        given: lifted,
      });
      // Named by its server name, as `claude mcp list` prints it, too; never
      // inside a longer name or an address (Codex C4, /code-review).
      expect(settingsOf("Ask claude.ai Example for it.").lifted).toEqual(["claude.ai Example"]);
      expect(settingsOf("Ask claude.ai Examples, or claude.ai Example.com.").lifted).toEqual([]);
      // A dry start names the executor's own file, never the settings themselves.
      const own = join(one.dir, ".claude", "executor.1.settings.json");
      const dry = one.queue(["start", "--dry", "plans/x.md"]);
      expect(dry).toContain(`"--settings" "${own}" "--bg"`);
      expect(dry).not.toContain("Bash(rm:*)");
      expect(existsSync(own)).toBe(false);
      // The start writes it, and records the connector it was started without.
      expect(one.queue(["start", "plans/x.md"], {}, { WORKFLOW_CLAUDE: script })).toContain(
        "was started on: plans/x.md",
      );
      expect(readFileSync(calls, "utf8")).toContain(`--settings ${own} --bg`);
      expect(JSON.parse(readFileSync(own, "utf8"))).toEqual({
        ...lifted,
        permissions: { ...lifted.permissions, denyInsteadOfPrompting: true },
      });
      expect(statSync(own).mode & 0o777).toBe(0o600);
      const logged = readFileSync(join(one.dir, ".claude", "starts.log"), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      expect(logged.at(-1).off).toEqual(["claude.ai Other"]);
    },
  );

  it("a kept executor is retired before a plan that names a connector it was started without", () => {
    const plan = {
      path: "plans/b.md",
      text: "# B\n\nPlan only, 24 November 2026.\n\nCall `mcp__claude_ai_Example__fetch`.\n",
      shared: 0,
    };
    const usage = { context: 30_000, at: Date.now() };
    // Under its ceiling, it is kept for a plan that names nothing it lacks.
    expect(decideStop({ waiting: [plan], usage, off: ["claude.ai Other"] })).toMatchObject({
      refuse: true,
      kept: { paths: ["plans/b.md"] },
    });
    expect(decideStop({ waiting: [plan], usage, off: ["claude.ai Example"] })).toEqual({
      retire: true,
      paths: ["plans/b.md"],
      why: "it was started without the connector claude.ai Example, which plans/b.md needs. The queue starts a new executor on that plan by itself, with the connector on; there is nothing for you to do",
    });
  });

  it("plans check says a settings file by agent that is no JSON object", () => {
    const one = checkout("Check");
    const checked = () => {
      try {
        return { said: one.queue(["check"]), status: 0 };
      } catch (error) {
        const failed = error as { stdout?: string; status?: number };
        return { said: String(failed.stdout || ""), status: failed.status ?? 1 };
      }
    };
    const fault = (agent: string) =>
      `.claude/settings.${agent}.json is not a JSON object: chats started as the ${agent} get nothing from this file and keep the project's other settings.`;
    writeFileSync(join(one.dir, ".claude", "settings.executor.json"), "{}\n");
    expect(checked()).toMatchObject({ status: 0 });
    expect(checked().said).not.toContain("is not a JSON object");
    writeFileSync(join(one.dir, ".claude", "settings.executor.json"), "[]\n");
    writeFileSync(join(one.dir, ".claude", "settings.planner.json"), '{"deniedMcpServers": [\n');
    const both = checked();
    expect(both.said).toContain(fault("executor"));
    expect(both.said).toContain(fault("planner"));
    expect(both.said).not.toContain(fault("assistant"));
    expect(both.status).toBe(1);
  });

  it(
    "a start makes executor-1 at origin/test, links plans/, carries the .env files and starts the chat there",
    { timeout: 30_000 },
    () => {
      const one = checkout("Made");
      writeFileSync(join(one.dir, ".env"), "A=1\n");
      writeFileSync(join(one.dir, "apps", "a", ".env"), "B=1\n");
      mkdirSync(join(one.dir, "node_modules", "x"), { recursive: true });
      writeFileSync(join(one.dir, "node_modules", "x", ".env"), "C=1\n");
      expect(one.queue(["start"])).toContain("Made Executor 1 (lab) was started on: plans/x.md");
      const list = g(one.dir, "worktree", "list", "--porcelain");
      const entry = list.split("\n\n").find((block) => block.includes(one.tree)) || "";
      expect(entry).toContain(`HEAD ${g(one.dir, "rev-parse", "origin/test")}`);
      expect(entry).toContain("detached");
      expect(lstatSync(join(one.tree, "plans")).isSymbolicLink()).toBe(true);
      expect(realpathSync(join(one.tree, "plans"))).toBe(realpathSync(join(one.dir, "plans")));
      expect(g(one.tree, "status", "--porcelain")).toBe("");
      expect(readFileSync(join(one.tree, ".env"), "utf8")).toBe("A=1\n");
      expect(existsSync(join(one.tree, "apps", "a", ".env"))).toBe(true);
      expect(existsSync(join(one.tree, "node_modules", "x", ".env"))).toBe(false);
      const settings = JSON.parse(
        readFileSync(join(one.tree, ".claude", "settings.local.json"), "utf8"),
      );
      expect(settings.env.WORKFLOW_EXECUTOR).toBe("1");
      expect(JSON.parse(readFileSync(one.rows, "utf8"))[0].cwd).toBe(realpathSync(one.tree));
    },
  );

  // Pins what ensureTree does.
  it(
    "a change to the checkout's local settings reaches a kept worktree at its executor's next start",
    { timeout: 30_000 },
    () => {
      const one = checkout("Local", ".claude/settings.local.json\n");
      writeFileSync(join(one.dir, ".worktreeinclude"), ".claude/settings.local.json\n");
      const local = join(one.dir, ".claude", "settings.local.json");
      writeFileSync(local, '{"permissions":{"deny":["mcp__claude_ai_Example"]}}\n');
      one.queue(["start"]);
      const copy = join(one.tree, ".claude", "settings.local.json");
      expect(JSON.parse(readFileSync(copy, "utf8"))).toEqual({
        permissions: { deny: ["mcp__claude_ai_Example"] },
        env: { WORKFLOW_EXECUTOR: "1" },
      });
      // Edited in the checkout after the worktree's copy was written.
      writeFileSync(local, '{"deniedMcpServers":[{"serverName":"claude.ai Example"}]}\n');
      const later = new Date(Date.now() + 60_000);
      utimesSync(local, later, later);
      writeFileSync(one.rows, "[]");
      const claimsFile = join(one.dir, ".claude", "executor.claims.json");
      const table = JSON.parse(readFileSync(claimsFile, "utf8"));
      for (const held of Object.values(table) as { started?: number }[])
        if (held.started) held.started = Date.now() - 3 * 60_000;
      writeFileSync(claimsFile, JSON.stringify(table));
      one.queue(["start", "--owner-said", "start it again"]);
      expect(JSON.parse(readFileSync(copy, "utf8"))).toEqual({
        deniedMcpServers: [{ serverName: "claude.ai Example" }],
        env: { WORKFLOW_EXECUTOR: "1" },
      });
    },
  );

  it("a .worktreeinclude carries the files it lists and no others", { timeout: 30_000 }, () => {
    const one = checkout("Include", "config/local.json\n");
    writeFileSync(join(one.dir, ".worktreeinclude"), "config/local.json\n");
    mkdirSync(join(one.dir, "config"));
    writeFileSync(join(one.dir, "config", "local.json"), "{}\n");
    writeFileSync(join(one.dir, ".env"), "A=1\n");
    one.queue(["start"]);
    expect(existsSync(join(one.tree, "config", "local.json"))).toBe(true);
    expect(existsSync(join(one.tree, ".env"))).toBe(false);
  });

  // A project that keeps plans/ in git.
  /** The fixture with plans/ kept: plans/README.md and plans/x.md committed, origin/test moved there. */
  const keep = (one: ReturnType<typeof checkout>) => {
    writeFileSync(
      join(one.dir, ".gitignore"),
      "node_modules/\n.env\n.env.*\n.claude/worktrees/\nplans/*/before/\n",
    );
    writeFileSync(join(one.dir, "plans", "README.md"), "# Plans\n");
    g(one.dir, "add", ".gitignore");
    g(one.dir, "add", "-f", "plans/README.md", "plans/x.md");
    g(one.dir, "commit", "-q", "-m", "plans kept");
    g(one.dir, "update-ref", "refs/remotes/origin/test", "HEAD");
    return one;
  };
  /** A second start on the same number, its first session gone and its claim lapsed. */
  const again = (one: ReturnType<typeof checkout>) => {
    writeFileSync(one.rows, "[]");
    const claimsFile = join(one.dir, ".claude", "executor.claims.json");
    if (existsSync(claimsFile)) {
      const table = JSON.parse(readFileSync(claimsFile, "utf8"));
      for (const claim of Object.values(table) as { started?: number }[])
        if (claim.started) claim.started = Date.now() - 3 * 60_000;
      writeFileSync(claimsFile, JSON.stringify(table));
    }
    return one.queue(["start", "--owner-said", "start it again"]);
  };
  /** `git status --porcelain`, its first line's leading space kept. */
  const porcelain = (cwd: string, ...paths: string[]) =>
    execFileSync("git", ["status", "--porcelain", ...(paths.length ? ["--", ...paths] : [])], {
      cwd,
      encoding: "utf8",
    }).replace(/\n$/, "");
  const excludeLines = (one: ReturnType<typeof checkout>) =>
    readFileSync(join(one.dir, ".git", "info", "exclude"), "utf8")
      .split("\n")
      .filter((line) => line === "/plans" || line === "!/plans/");

  it(
    "when plans/ is kept in git, then a start makes the worktree without it and links the checkout's",
    { timeout: 30_000 },
    () => {
      const one = keep(checkout("Kept"));
      expect(one.queue(["start"])).toContain("Kept Executor 1 (lab) was started on: plans/x.md");
      expect(lstatSync(join(one.tree, "plans")).isSymbolicLink()).toBe(true);
      expect(realpathSync(join(one.tree, "plans"))).toBe(realpathSync(join(one.dir, "plans")));
      expect(porcelain(one.tree)).toBe("");
      const marks = g(one.tree, "ls-files", "-t", "--", "plans").split("\n");
      expect(marks).toEqual(["S plans/README.md", "S plans/x.md"]);
      expect(excludeLines(one)).toEqual(["/plans", "!/plans/"]);
      again(one);
      expect(excludeLines(one)).toEqual(["/plans", "!/plans/"]);
      expect(porcelain(one.tree)).toBe("");
      writeFileSync(join(one.dir, "plans", "new.md"), "# New\n");
      expect(porcelain(one.dir, "plans")).toBe("?? plans/new.md");
    },
  );

  it("a worktree made before plans/ was kept in git is brought over", { timeout: 30_000 }, () => {
    const one = checkout("Over");
    one.queue(["start"]);
    keep(one);
    expect(again(one)).toContain("was started on: plans/x.md, in executor-1.");
    expect(realpathSync(join(one.tree, "plans"))).toBe(realpathSync(join(one.dir, "plans")));
    expect(porcelain(one.tree)).toBe("");
    g(one.tree, "switch", "-q", "--detach", "origin/test");
    expect(lstatSync(join(one.tree, "plans")).isSymbolicLink()).toBe(true);
    expect(realpathSync(join(one.tree, "plans"))).toBe(realpathSync(join(one.dir, "plans")));
    expect(porcelain(one.tree)).toBe("");
    expect(readFileSync(join(one.dir, "plans", "x.md"), "utf8")).toContain("# X");
  });

  /** `plans add` run in `cwd`: what it said and its exit status. */
  const add = (one: ReturnType<typeof checkout>, cwd: string, ...paths: string[]) => {
    const { WORKFLOW_EXECUTOR: _, ...rest } = process.env;
    const number = cwd === join(one.dir, "plans") ? { WORKFLOW_EXECUTOR: "1" } : {};
    const done = spawnSync("node", [join(here, "plan-queue.mjs"), "add", ...paths], {
      cwd,
      encoding: "utf8",
      env: { ...rest, ...number, CLAUDE_PROJECT_DIR: one.dir, WORKFLOW_ROOT: one.dir },
    });
    return { said: done.stdout.trim(), status: done.status };
  };

  it(
    "plans add stages a plan from the checkout and the commit holds it",
    { timeout: 30_000 },
    () => {
      const one = keep(checkout("Add"));
      one.queue(["start"]);
      const plan = join(one.dir, "plans", "x.md");
      writeFileSync(plan, `${readFileSync(plan, "utf8")}\n## Built\n\nDone.\n`);
      expect(add(one, one.tree, "plans/x.md")).toEqual({
        said: "Staged from the checkout: plans/x.md; commit them.",
        status: 0,
      });
      g(one.tree, "commit", "-q", "-m", "x: Built");
      expect(g(one.tree, "show", "HEAD:plans/x.md")).toBe(readFileSync(plan, "utf8").trim());
      expect(porcelain(one.tree)).toBe("");
      // From inside the added plans/, which resolves into the checkout: the executor's number.
      expect(add(one, join(one.dir, "plans"), "x.md")).toEqual({
        said: "Nothing to commit: plans/x.md read in the checkout as on this branch.",
        status: 0,
      });
      mkdirSync(join(one.dir, "plans", "x", "before"), { recursive: true });
      writeFileSync(join(one.dir, "plans", "x", "sketch.md"), "# Sketch\n");
      writeFileSync(join(one.dir, "plans", "x", "before", "s.yml"), "a: 1\n");
      expect(add(one, one.tree, "plans/x")).toEqual({
        said: "Staged from the checkout: plans/x/sketch.md; commit them.",
        status: 0,
      });
      expect(g(one.tree, "ls-files", "--", "plans/x").split("\n")).toEqual(["plans/x/sketch.md"]);
      expect(add(one, one.tree, "plans/x/before/s.yml")).toEqual({
        said: "Not staged: plans/x/before/s.yml is ignored by git.",
        status: 1,
      });
      expect(g(one.tree, "ls-files", "--", "plans/x").split("\n")).toEqual(["plans/x/sketch.md"]);
    },
  );

  it("plans add says where it does nothing", { timeout: 30_000 }, () => {
    const one = keep(checkout("Nothing"));
    one.queue(["start"]);
    expect(add(one, one.dir, "plans/x.md")).toEqual({
      said: "plans add is run in an executor's worktree, and this is the checkout: nothing staged.",
      status: 1,
    });
    const usage = {
      said: "plans add takes paths under plans/: plans add plans/<x>.md.",
      status: 1,
    };
    expect(add(one, one.tree)).toEqual(usage);
    expect(add(one, one.tree, "README.md")).toEqual(usage);
    const plain = checkout("Plain");
    plain.queue(["start"]);
    expect(add(plain, plain.tree, "plans/x.md")).toEqual({
      said: "plans/ is not kept in git here: nothing to stage.",
      status: 0,
    });
    expect(g(plain.tree, "ls-files", "--", "plans")).toBe("");
  });

  it(
    "after a rebase stops on a plans file, plans add puts the link back and stages the checkout's copy",
    { timeout: 30_000 },
    () => {
      const one = keep(checkout("Rebase"));
      one.queue(["start"]);
      const plan = join(one.dir, "plans", "x.md");
      g(one.tree, "switch", "-q", "-c", "work");
      writeFileSync(plan, "# X\n\nMine.\n");
      add(one, one.tree, "plans/x.md");
      g(one.tree, "commit", "-q", "-m", "x: mine");
      // The branch changes the same plan elsewhere.
      const other = join(temp("tree-other-"), "other");
      g(one.dir, "worktree", "add", "-q", "--detach", other, "origin/test");
      writeFileSync(join(other, "plans", "x.md"), "# X\n\nTheirs.\n");
      g(other, "commit", "-q", "-am", "x: theirs");
      g(one.dir, "update-ref", "refs/remotes/origin/test", g(other, "rev-parse", "HEAD"));
      g(one.dir, "worktree", "remove", "--force", other);
      expect(() => g(one.tree, "rebase", "origin/test")).toThrow();
      expect(lstatSync(join(one.tree, "plans")).isSymbolicLink()).toBe(false);
      expect(readFileSync(plan, "utf8")).toBe("# X\n\nMine.\n");
      expect(add(one, one.tree, "plans/x.md")).toEqual({
        said: "Staged from the checkout: plans/x.md; commit them.",
        status: 0,
      });
      expect(realpathSync(join(one.tree, "plans"))).toBe(realpathSync(join(one.dir, "plans")));
      g(one.tree, "-c", "core.editor=true", "rebase", "--continue");
      expect(g(one.tree, "show", "HEAD:plans/x.md")).toBe("# X\n\nMine.");
      expect(g(one.tree, "show", "HEAD~1:plans/x.md")).toBe("# X\n\nTheirs.");
      expect(porcelain(one.tree)).toBe("");
    },
  );

  // The executor writes its record under the draft heading, its Building line
  // standing, and plans add closes it once it holds what the project's After
  // the push showed.
  /** A plan whose record is a draft: `body` under the draft heading, `taking` above the header. */
  const recorded = (
    body: string,
    taking = "## Building, 15 December 2026, session e0000000-0000-4000-8000-000000000001\n\n",
  ) =>
    `# X\n\n${taking}Plan only, 15 December 2026, for Javi.\n\n## What was asked\n\nA thing.\n\n## Draft of "Built", 15 December 2026\n\n${body}`;
  const notClosed = {
    after: (x: string) =>
      `Not closed: the draft of "Built" in plans/${x}.md has no line beginning "After the push:". Do what the project file's After the push asks, write the line with what each check showed, or "After the push: nothing to check.", then run plans add again.`,
    placeholder: (x: string) =>
      `Not closed: the draft of "Built" in plans/${x}.md still holds a placeholder (@@…@@) and names no commit after the word "commit" and no pull request. Fill it in, then run plans add again.`,
    both: (x: string) =>
      `Not closed: plans/${x}.md has a "Built" section and a draft of one. Keep one, then run plans add again.`,
  };

  it("plans add leaves a draft it cannot close, and says why", { timeout: 30_000 }, () => {
    const one = keep(checkout("Close"));
    one.queue(["start"]);
    const plan = join(one.dir, "plans", "x.md");
    const other = join(one.dir, "plans", "y.md");
    const refused = (text: string, said: string, also: string[] = []) => {
      writeFileSync(plan, text);
      // A plan that closes named first: still left as it read.
      expect(add(one, one.tree, ...also, "plans/x.md")).toEqual({ said, status: 1 });
      expect(readFileSync(plan, "utf8")).toBe(text);
      expect(g(one.tree, "diff", "--cached", "--name-only")).toBe("");
    };
    refused(
      recorded("Pushed to test as commit 1a2b3c4d.\n\nUsage: 1 session.\n"),
      notClosed.after("x"),
    );
    refused(
      recorded("Pushed to test as commit @@SHA@@.\n\nAfter the push: nothing to check.\n"),
      notClosed.placeholder("x"),
    );
    // A lead-in with no check after it says nothing (Codex C1).
    refused(
      recorded("Pushed to test as commit 1a2b3c4d.\n\nAfter the push: \n"),
      notClosed.after("x"),
    );
    refused(
      `${recorded("Pushed to test as commit 1a2b3c4d.\n\nAfter the push: nothing to check.\n")}\n## Built, 15 December 2026\n\nPushed to test as commit 1a2b3c4d.\n`,
      notClosed.both("x"),
    );
    // Every named plan's record or none: y closes, x does not, so y is left as it read.
    const closable = recorded(
      "Pushed to test as commit 1a2b3c4d.\n\nAfter the push: nothing to check.\n",
    );
    writeFileSync(other, closable);
    refused(recorded("Pushed to test as commit 1a2b3c4d.\n"), notClosed.after("x"), ["plans/y.md"]);
    expect(readFileSync(other, "utf8")).toBe(closable);
    // A draft shown in a fenced block is no record: a plan with "Built" is staged as before.
    const shown = `# X\n\nPlan only, 15 December 2026, for Javi.\n\n\`\`\`\n## Draft of "Built", 15 December 2026\n\`\`\`\n\n## Built, 15 December 2026\n\nPushed to test as commit 1a2b3c4d.\n`;
    writeFileSync(plan, shown);
    expect(add(one, one.tree, "plans/x.md")).toEqual({
      said: "Staged from the checkout: plans/x.md; commit them.",
      status: 0,
    });
    expect(readFileSync(plan, "utf8")).toBe(shown);
  });

  it("plans add closes a record where plans/ is not kept in git", { timeout: 30_000 }, () => {
    const plain = checkout("Plain");
    plain.queue(["start"]);
    const plan = join(plain.dir, "plans", "x.md");
    // A resumed plan: its Resumed heading is never taken out.
    const resumed =
      "## Resumed, 15 December 2026, session e0000000-0000-4000-8000-000000000002, at step 4\n\n";
    writeFileSync(
      plan,
      recorded(
        "Pushed to test as commit 1a2b3c4d.\n\nAfter the push: the service answers 200.\n\nUsage: 1 session.\n",
        `## Building, 15 December 2026, session e0000000-0000-4000-8000-000000000002\n\n${resumed}`,
      ),
    );
    expect(add(plain, plain.tree, "plans/x.md")).toEqual({
      said: "Closed the record of plans/x.md. plans/ is not kept in git here: nothing to stage.",
      status: 0,
    });
    const closed = readFileSync(plan, "utf8");
    expect(closed).toBe(
      recorded(
        "Pushed to test as commit 1a2b3c4d.\n\nAfter the push: the service answers 200.\n\nUsage: 1 session.\n",
        resumed,
      ).replace('## Draft of "Built", 15 December 2026', "## Built, 15 December 2026"),
    );
    expect(stateOf(closed).state).toBe("built");
    // A Building line shown in a fenced block is left as written (/code-review).
    const fenced = recorded(
      "Pushed to test as commit 1a2b3c4d.\n\nAfter the push: nothing to check.\n",
      "```\n## Building, 1 December 2026, session example\n```\n\n## Building, 15 December 2026, session e0000000-0000-4000-8000-000000000002\n\n",
    );
    expect(closeRecord(fenced)!.text).toBe(
      fenced
        .replace(
          "## Building, 15 December 2026, session e0000000-0000-4000-8000-000000000002\n\n",
          "",
        )
        .replace('## Draft of "Built"', "## Built"),
    );
    // Closed, it is a Built to stage: nothing more to close.
    expect(add(plain, plain.tree, "plans/x.md")).toEqual({
      said: "plans/ is not kept in git here: nothing to stage.",
      status: 0,
    });
  });

  it("in the middle of a rebase plans add stages a draft as it reads", { timeout: 30_000 }, () => {
    const one = keep(checkout("Rebasing"));
    one.queue(["start"]);
    const plan = join(one.dir, "plans", "x.md");
    g(one.tree, "switch", "-q", "-c", "work");
    writeFileSync(plan, "# X\n\nMine.\n");
    add(one, one.tree, "plans/x.md");
    g(one.tree, "commit", "-q", "-m", "x: mine");
    const other = join(temp("tree-other-"), "other");
    g(one.dir, "worktree", "add", "-q", "--detach", other, "origin/test");
    writeFileSync(join(other, "plans", "x.md"), "# X\n\nTheirs.\n");
    g(other, "commit", "-q", "-am", "x: theirs");
    g(one.dir, "update-ref", "refs/remotes/origin/test", g(other, "rev-parse", "HEAD"));
    g(one.dir, "worktree", "remove", "--force", other);
    expect(() => g(one.tree, "rebase", "origin/test")).toThrow();
    const draft = recorded(
      "Pushed to test as commit 1a2b3c4d.\n\nAfter the push: nothing to check.\n",
    );
    writeFileSync(plan, draft);
    expect(add(one, one.tree, "plans/x.md")).toEqual({
      said: 'Staged from the checkout: plans/x.md; commit them.\nA rebase is in progress here, so "plans add" staged plans/x.md unchanged and did not finish the record of the build in it, the section headed Draft of "Built". Once no rebase is in progress, run "plans add plans/x.md" again, which finishes that record.',
      status: 0,
    });
    expect(readFileSync(plan, "utf8")).toBe(draft);
    g(one.tree, "-c", "core.editor=true", "rebase", "--continue");
    expect(g(one.tree, "show", "HEAD:plans/x.md")).toBe(draft.trim());
  });

  it("a brief an executor writes shares nothing with it", { timeout: 30_000 }, () => {
    const one = checkout("Author");
    one.queue(["start"]);
    const session_id = JSON.parse(readFileSync(one.rows, "utf8"))[0].sessionId;
    made.push(stateFile(session_id));
    const tool = (tool_name: string, tool_input: object) =>
      one.queue(
        ["tool"],
        { session_id, agent_type: "executor", cwd: one.tree, tool_name, tool_input },
        { WORKFLOW_EXECUTOR: "1" },
      );
    const file_path = join(one.tree, "plans", "new.md");
    expect(tool("Write", { file_path, content: "# New\n" })).toBe("");
    expect(tool("Bash", { command: "cp README.md plans/other.md" })).toBe("");
    expect(JSON.parse(readFileSync(stateFile(session_id), "utf8")).authored).toEqual([
      "plans/new.md",
      "plans/other.md",
    ]);
  });

  it(
    "plans add closes the record when a finished rebase left REBASE_HEAD",
    { timeout: 30_000 },
    () => {
      const one = keep(checkout("Rebased"));
      one.queue(["start"]);
      g(one.tree, "update-ref", "REBASE_HEAD", "HEAD");
      const plan = join(one.dir, "plans", "x.md");
      writeFileSync(
        plan,
        recorded("Pushed to test as commit 1a2b3c4d.\n\nAfter the push: nothing to check.\n"),
      );
      expect(add(one, one.tree, "plans/x.md")).toEqual({
        said: "Closed the record of plans/x.md. Staged from the checkout: plans/x.md; commit them.",
        status: 0,
      });
      expect(stateOf(readFileSync(plan, "utf8")).state).toBe("built");
      // Where git does not keep plans/, a rebase holds no plan: the record is closed.
      const plain = checkout("Unkept");
      plain.queue(["start"]);
      mkdirSync(g(plain.tree, "rev-parse", "--path-format=absolute", "--git-path", "rebase-merge"));
      writeFileSync(
        join(plain.dir, "plans", "x.md"),
        recorded("Pushed to test as commit 1a2b3c4d.\n\nAfter the push: nothing to check.\n"),
      );
      expect(add(plain, plain.tree, "plans/x.md").said).toBe(
        "Closed the record of plans/x.md. plans/ is not kept in git here: nothing to stage.",
      );
    },
  );

  // Done when 1 to 5: Executors 37, 44 and 45 of a project pushed, wrote
  // "Built" with the deploy still running and were retired at that stop.
  it(
    "an executor waiting on its deploy keeps its plan until plans add closes the record",
    { timeout: 60_000 },
    () => {
      const one = keep(checkout("Deploy"));
      writeFileSync(
        join(one.dir, "plans", "x.md"),
        "# X\n\nPlan only, 24 November 2026, for Javi.\n\n## Built, 24 November 2026\n\nPushed to test as commit 0123abcd.\n",
      );
      writeFileSync(
        join(one.dir, "plans", "a.md"),
        "# A\n\nPlan only, 15 December 2026, for Javi.\n",
      );
      writeFileSync(
        join(one.dir, "plans", "b.md"),
        "# B\n\nPlan only, 15 December 2026, for Javi; it rests on plans/a.md.\n",
      );
      expect(one.queue(["start", "plans/a.md"])).toContain("was started on: plans/a.md");
      const [row] = JSON.parse(readFileSync(one.rows, "utf8"));
      const id = row.sessionId;
      g(one.tree, "switch", "-q", "-c", "a-work");
      writeFileSync(join(one.tree, "a.js"), "1\n");
      g(one.tree, "add", "a.js");
      g(one.tree, "commit", "-q", "-m", "a: the work");
      const sha = g(one.tree, "rev-parse", "--short=8", "HEAD");
      const plan = join(one.dir, "plans", "a.md");
      const draft = `# A\n\n## Building, 15 December 2026, session ${id}\n\nPlan only, 15 December 2026, for Javi.\n\n## Draft of "Built", ${today()}\n\nPushed to test as commit ${sha}.\n\nUsage: 1 session.\n`;
      writeFileSync(plan, draft);
      const transcript = join(one.dir, "deploy.jsonl");
      writeFileSync(
        transcript,
        `${JSON.stringify({
          type: "assistant",
          timestamp: new Date().toISOString(),
          message: { usage: { input_tokens: 10, cache_read_input_tokens: 470_000 } },
        })}\n`,
      );
      writeFileSync(stateFile(id), JSON.stringify({ agent: "executor" }));
      const stop = () =>
        one.queue(["stop"], {
          session_id: id,
          agent_type: "executor",
          cwd: one.tree,
          transcript_path: transcript,
        });
      const rows = () => JSON.parse(readFileSync(one.rows, "utf8"));
      try {
        // 1. Pushed, the record a draft, the turn ended: kept, nobody started.
        expect(stop()).toBe("");
        expect(rows()).toHaveLength(1);
        expect(JSON.parse(readFileSync(stateFile(id), "utf8")).retired).not.toBe(true);
        // 2. No After the push line: not closed, nothing staged, b still waits.
        expect(add(one, one.tree, "plans/a.md")).toEqual({ said: notClosed.after("a"), status: 1 });
        expect(readFileSync(plan, "utf8")).toBe(draft);
        expect(g(one.tree, "diff", "--cached", "--name-only")).toBe("");
        const waiting = one.queue(["list"]);
        expect(waiting).toMatch(/\nBuilding\n {2}plans\/a\.md +Deploy Executor 1 \(lab\)/);
        expect(waiting).toMatch(
          /\n {2}plans\/b\.md +Plan only[^\n]*, waits on plans\/a\.md \(it rests on it\)/,
        );
        // 3. The line written: closed and staged; a built, b ready.
        writeFileSync(
          plan,
          draft.replace("\n\nUsage:", "\n\nAfter the push: nothing to check.\n\nUsage:"),
        );
        expect(add(one, one.tree, "plans/a.md")).toEqual({
          said: "Closed the record of plans/a.md. Staged from the checkout: plans/a.md; commit them.",
          status: 0,
        });
        const closed = readFileSync(plan, "utf8");
        expect(closed.split("\n")).toContain(`## Built, ${today()}`);
        expect(closed).not.toContain("Draft of");
        expect(closed).not.toContain("## Building,");
        const ready = one.queue(["list"]);
        expect(ready).not.toContain("waits on");
        expect(ready).not.toContain("\nBuilding\n");
        expect(ready).toMatch(/\nBuilt today\n {2}plans\/a\.md +[0-9a-f]{8}/);
        expect(ready).toMatch(/\nReady, oldest first\n {2}plans\/b\.md +Plan only, 15 December\n/);
        // 4. The turn ends with the record staged: refused, by these words,
        // also from inside the added plans/, by the executor's number (Codex C7).
        const inside = one.queue(
          ["stop"],
          {
            session_id: id,
            agent_type: "executor",
            cwd: join(one.dir, "plans"),
            transcript_path: transcript,
          },
          { WORKFLOW_EXECUTOR: "1" },
        );
        expect(JSON.parse(inside)).toEqual({
          decision: "block",
          reason:
            'The record of a built plan is staged in this worktree and not committed: plans/a.md. Commit it as "<topic>: Built" with the session\'s attribution and push it, as "After" in the plugin\'s docs/push.md says; then stop.',
        });
        // 5. Committed: retired, and an executor started on b.
        g(one.tree, "commit", "-q", "-m", "a: Built");
        const said = stop();
        expect(said).toContain("Retired: its context is 470k tokens");
        expect(said).toContain("was started on: plans/b.md");
        expect(JSON.parse(readFileSync(stateFile(id), "utf8")).retired).toBe(true);
      } finally {
        rmSync(stateFile(id), { force: true });
      }
    },
  );

  it(
    "a folder at the worktree's plans holding a file git did not write is refused",
    { timeout: 30_000 },
    () => {
      const one = keep(checkout("Own"));
      one.queue(["start"]);
      rmSync(join(one.tree, "plans"));
      mkdirSync(join(one.tree, "plans"));
      copyFileSync(join(one.dir, "plans", "x.md"), join(one.tree, "plans", "x.md"));
      writeFileSync(join(one.tree, "plans", "mine.md"), "# Mine\n");
      expect(again(one)).toContain(
        ".claude/worktrees/executor-1/plans is a folder of its own, not the link to the checkout's plans/: move what is in it to plans/ and remove it, then start again.",
      );
      expect(readFileSync(join(one.tree, "plans", "mine.md"), "utf8")).toBe("# Mine\n");
    },
  );

  it(
    "a start in a repository with a separate git folder moves the checkout, not the git folder",
    { timeout: 30_000 },
    () => {
      const one = checkout("Separate", "", true);
      const said = one.queue(["start"]);
      expect(said).toContain("The checkout is at test");
      expect(said).toContain("Separate Executor 1 (lab) was started on: plans/x.md");
      expect(realpathSync(checkoutOf(one.tree))).toBe(realpathSync(one.dir));
    },
  );

  it("refuses a start while .claude/settings.local.json is tracked, and makes nothing", () => {
    const one = checkout("Settings");
    writeFileSync(join(one.dir, ".claude", "settings.local.json"), "{}\n");
    g(one.dir, "add", "-f", ".claude/settings.local.json");
    g(one.dir, "commit", "-q", "-m", "settings");
    expect(one.queue(["start"])).toContain(
      ".claude/settings.local.json is tracked by git, and an executor's worktree writes its number there: take it out of git (git rm --cached .claude/settings.local.json) and ignore it, then start again.",
    );
    expect(existsSync(one.tree)).toBe(false);
    expect(readFileSync(one.rows, "utf8")).toBe("[]");
  });

  it(
    "an untracked project file is carried into the worktree, and a newer one again; a tracked one is the branch's",
    { timeout: 30_000 },
    () => {
      const one = checkout("Carried");
      g(one.dir, "rm", "-q", "--cached", ".claude/workflow.md");
      g(one.dir, "commit", "-q", "-m", "untracked");
      g(one.dir, "update-ref", "refs/remotes/origin/test", "HEAD");
      const file = join(one.dir, ".claude", "workflow.md");
      one.queue(["start"]);
      const carried = join(one.tree, ".claude", "workflow.md");
      expect(readFileSync(carried, "utf8")).toBe(readFileSync(file, "utf8"));
      expect(g(one.tree, "status", "--porcelain")).toBe("");
      writeFileSync(file, "---\nname: Carried\nbranch: test\nexecutors: 2\n---\n");
      // Older than the worktree's copy, as a restored file can be: carried all the same.
      const earlier = new Date(Date.now() - 3_600_000);
      utimesSync(file, earlier, earlier);
      writeFileSync(one.rows, "[]");
      // Its session gone past the start's span, the claim holds its number no
      // longer.
      const claimsFile = join(one.dir, ".claude", "executor.claims.json");
      const table = JSON.parse(readFileSync(claimsFile, "utf8"));
      for (const one of Object.values(table) as { started?: number }[])
        if (one.started) one.started = Date.now() - 3 * 60_000;
      writeFileSync(claimsFile, JSON.stringify(table));
      // The loop guard holds a second start within ten minutes: the owner's word lets it.
      one.queue(["start", "--owner-said", "start it again"]);
      expect(readFileSync(carried, "utf8")).toContain("executors: 2");

      const two = checkout("Kept");
      writeFileSync(
        join(two.dir, ".claude", "workflow.md"),
        "---\nname: Kept\nbranch: test\n# changed, not committed\n---\n",
      );
      two.queue(["start"]);
      expect(readFileSync(join(two.tree, ".claude", "workflow.md"), "utf8")).toBe(
        "---\nname: Kept\nbranch: test\n---\n",
      );
    },
  );

  it(
    "an executor edits only its worktree and plans/, a plan through the link being that plan",
    { timeout: 30_000 },
    () => {
      const one = checkout("Edits");
      one.queue(["start"]);
      const id = "e8100000-0000-0000-0000-000000000000";
      const hook = (mode: string, file: string, extra: object = {}) =>
        one.queue([mode], {
          session_id: id,
          agent_type: "workflow:executor",
          cwd: one.tree,
          tool_name: "Edit",
          tool_input: { file_path: file, old_string: "a", new_string: "b" },
          ...extra,
        });
      try {
        const outside = join(one.dir, "README.md");
        expect(JSON.parse(hook("tool", outside)).hookSpecificOutput.permissionDecisionReason).toBe(
          `An executor edits only its own worktree, .claude/worktrees/executor-1, and plans/: ${outside} is outside both.`,
        );
        expect(hook("tool", join(one.tree, "README.md"))).toBe("");
        const plan = join(one.tree, "plans", "x.md");
        expect(hook("tool", plan)).toBe("");
        writeFileSync(
          plan,
          `# X\n\n## Building, 24 November 2026, session ${id}\n\nPlan only, 24 November 2026, for Javi.\n`,
        );
        hook("wrote", plan);
        const state = JSON.parse(readFileSync(stateFile(id), "utf8"));
        expect(state.held).toEqual(["plans/x.md"]);
      } finally {
        rmSync(stateFile(id), { force: true });
      }
    },
  );

  it("blocks an executor's chat opened in the checkout", () => {
    const one = checkout("Here");
    const out = JSON.parse(
      one.queue(["prompt"], {
        session_id: "e8200000-0000-0000-0000-000000000000",
        agent_type: "executor",
        cwd: one.dir,
        prompt: "Build.",
      }),
    );
    expect(out).toEqual({
      decision: "block",
      reason:
        "Executors build in the worktrees the queue makes (.claude/worktrees/executor-<n>), and this chat is in the checkout: plans start starts one. Do not build here; say so, and stop.",
    });
  });

  it(
    "plans lists the executor in executor-1 on its branch, its context from the worktree's transcript",
    { timeout: 30_000 },
    () => {
      const one = checkout("Listed");
      one.queue(["start"]);
      g(one.tree, "switch", "-q", "-c", "topic");
      const [row] = JSON.parse(readFileSync(one.rows, "utf8"));
      const projects = temp("tree-projects-");
      const folder = join(projects, row.cwd.replace(/[^a-zA-Z0-9]/g, "-"));
      mkdirSync(folder);
      writeFileSync(
        join(folder, `${row.sessionId}.jsonl`),
        `${JSON.stringify({
          type: "assistant",
          timestamp: new Date().toISOString(),
          message: { usage: { input_tokens: 10, cache_read_input_tokens: 40_990 } },
        })}\n`,
      );
      const said = one.queue(["list"], {}, { WORKFLOW_PROJECTS: projects });
      expect(said).toMatch(/Listed Executor 1 \(lab\) \[tree-\d*\], [^\n]*41k context/);
      expect(said).toContain("in executor-1 on topic");
    },
  );
});
