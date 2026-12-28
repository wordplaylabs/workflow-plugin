import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { delimiter, join, sep } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  agentLine,
  appLine,
  canStart,
  checkDeny,
  dailyDue,
  data,
  decideStop,
  isSession,
  machine,
  owner,
  parseName,
  sessionName,
  pathsIn,
  sessionEnv,
} from "../plugins/workflow/scripts/plan-queue.mjs";
import { OFFER_BOX } from "../plugins/workflow/scripts/github-webhook.mjs";
import { keyPair } from "../plugins/workflow/scripts/messages.mjs";
import { FILES, missing, steps } from "../plugins/workflow/scripts/install-check.mjs";
import { install, onPath, source, WRAPPER } from "../plugins/workflow/scripts/plans-on-path.mjs";
import {
  dailyOf,
  defaultBranch,
  executorsCap,
  machineSlots,
  maxLoad,
  setOption,
  readFrontmatter,
  ignoreQueueFiles,
  init,
  kindOf,
  labelPromptsOf,
  projectsOf,
  reportsOf,
  REUSE_DEFAULT,
  sendersOf,
  peopleOf,
  matches,
  project,
  QUEUE_IGNORES,
  QUEUE_KINDS,
  sessionAgent,
  starter,
} from "../plugins/workflow/scripts/project.mjs";
import { agentsChoice, untiered } from "../plugins/workflow/scripts/catalogue.mjs";
import { endLeftovers } from "./global-setup";

// The end timer and the stops are recorded here, so no hook a test runs
// leaves a timer sleeping for an hour.
process.env.WORKFLOW_STOP_LOG = join(tmpdir(), `workflow-stops-plugin-${process.pid}.log`);

const scripts = new URL("../plugins/workflow/scripts/", import.meta.url).pathname;
const made: string[] = [];
const dir = (prefix: string) => {
  const path = mkdtempSync(join(tmpdir(), prefix));
  made.push(path);
  return path;
};
afterAll(() => {
  for (const path of made) rmSync(path, { recursive: true, force: true });
});

describe("the project file", () => {
  it("reads a backslashed value back as written", () => {
    const root = dir("note-");
    mkdirSync(join(root, ".claude"));
    writeFileSync(
      join(root, ".claude", "workflow.md"),
      "---\nname: Paper\nnote: \\JaviAI   # the note command\nreply: \\javi\n---\n",
    );
    const text = readFileSync(join(root, ".claude", "workflow.md"), "utf8");
    expect(readFrontmatter(text).values).toMatchObject({ note: "\\JaviAI", reply: "\\javi" });
  });

  it("reads name, branch, run, ui and catalogue", () => {
    const root = dir("project-");
    mkdirSync(join(root, ".claude"));
    writeFileSync(
      join(root, ".claude", "workflow.md"),
      `---
name: Docs   # the name in session names
branch: test
run: image.yml
ui:
  - "apps/*/src/**"
  - 'packages/ui/**'
catalogue: docs/patterns
---

# Body
`,
    );
    expect(project(root)).toMatchObject({
      name: "Docs",
      branch: "test",
      run: "image.yml",
      ui: ["apps/*/src/**", "packages/ui/**"],
      catalogue: "docs/patterns",
      found: true,
    });
    expect(project(root).body).toContain("# Body");
  });

  it("reads the text under ## Pull requests as pullRequests, and none without the heading", () => {
    const root = dir("pulls-");
    mkdirSync(join(root, ".claude"));
    const file = join(root, ".claude", "workflow.md");
    writeFileSync(
      file,
      "---\nname: Pulls\nland: pull-request\n---\n\n## After the push\n\nThe run.\n\n## Pull requests\n\nRelated plans share one.\nA new one opens only when none fits.\n\n## Reading\n\nRead.\n",
    );
    expect(project(root).pullRequests).toBe(
      "Related plans share one.\nA new one opens only when none fits.",
    );
    writeFileSync(file, "---\nname: Pulls\n---\n\n## Pull requests\n\nA pull request per topic.\n");
    expect(project(root).pullRequests).toBe("A pull request per topic.");
    writeFileSync(file, "---\nname: Pulls\n---\n\n## Reading\n\nRead.\n");
    expect(project(root).pullRequests).toBe("");
  });

  it("reads the logins in backticks under ## People as people, and none without the heading", () => {
    const root = dir("people-");
    mkdirSync(join(root, ".claude"));
    const file = join(root, ".claude", "workflow.md");
    writeFileSync(
      file,
      "---\nname: People\n---\n\n## People\n\nHenry (`@Henry-B`) decides the copy; Anton (`anton_x`) the data, with `henry-b` again.\nMara has no login. `not a login` and `-dash` are none.\n\n## Reading\n\nRead `main`.\n",
    );
    expect(project(root).people).toEqual(["henry-b", "anton_x"]);
    expect(peopleOf("## People\n\n`henry`\n")).toEqual(["henry"]);
    writeFileSync(file, "---\nname: People\n---\n\n## Reading\n\nRead `henry`.\n");
    expect(project(root).people).toEqual([]);
  });

  it("defaults the name to the directory and the branch to the remote's default, else main", () => {
    const root = dir("defaults-");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
    git("init", "-q", "-b", "work");
    // At run time the branch checked out is a plan's: never the project's.
    expect(project(root)).toMatchObject({ branch: "main", run: "", ui: [], found: false });
    expect(project(root).name).toMatch(/^defaults-/);
    const origin = dir("origin-");
    execFileSync("git", ["init", "-q", "--bare", "-b", "trunk"], { cwd: origin, stdio: "ignore" });
    git("remote", "add", "origin", origin);
    git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk");
    expect(project(root).branch).toBe("trunk");
  });

  const gitIn =
    (root: string) =>
    (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();

  it("a project with no remote takes the branch it is on", () => {
    const root = dir("master-");
    const g = gitIn(root);
    g("init", "-q", "-b", "master");
    g("commit", "-q", "--allow-empty", "-m", "one");
    expect(defaultBranch(root, { checkedOut: true })).toBe("master");
    expect(defaultBranch(root)).toBe("main");
    init(root);
    expect(readFileSync(join(root, ".claude", "workflow.md"), "utf8")).toMatch(/^branch: master$/m);
  });

  it("a remote's default branch still wins", () => {
    const root = dir("work-");
    const g = gitIn(root);
    g("init", "-q", "-b", "work");
    g("commit", "-q", "--allow-empty", "-m", "one");
    g("update-ref", "refs/remotes/origin/main", "HEAD");
    g("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
    expect(defaultBranch(root, { checkedOut: true })).toBe("main");
  });

  it("a remote without origin/HEAD writes main, not the branch checked out", () => {
    const root = dir("pushed-");
    const g = gitIn(root);
    g("init", "-q", "-b", "feature");
    g("remote", "add", "origin", dir("bare-"));
    expect(defaultBranch(root, { checkedOut: true })).toBe("main");
  });

  it("a repository with no commit takes the branch git names, and a folder with no git main", () => {
    const root = dir("unborn-");
    gitIn(root)("init", "-q", "-b", "trunk");
    expect(defaultBranch(root, { checkedOut: true })).toBe("trunk");
    expect(defaultBranch(dir("nogit-"), { checkedOut: true })).toBe("main");
  });

  it("ignores every file the queue keeps in .claude/, one line per kind, and the worktrees' folder", () => {
    expect(QUEUE_IGNORES).toEqual([
      ...QUEUE_KINDS.map((kind) => `.claude/${kind}.*`),
      ".claude/assistant.*",
      ".claude/worktrees/",
      ".claude/app-token.*",
      ".claude/github-*",
      ".claude/webhook.*",
      ".claude/refreshes.*",
      ".claude/handover.*",
      ".claude/tokens.*",
      ".claude/builds.*",
      ".claude/follows.*",
      ".claude/prompts.*",
      ".claude/twins.*",
      ".claude/settings.local.json",
      ".claude/settings.executor.json",
      ".claude/settings.planner.json",
      ".claude/settings.assistant.json",
      ".claude/settings.maker.json",
      ".claude/workflow.local.md",
      ".claude/outbox/",
      ".claude/outbox-timer.json",
      ".claude/message-key.pem",
      ".claude/inbox-told.json",
      ".claude/message-routes.*",
      ".claude/message-fetch.*",
      "plans/inbox/",
    ]);
    // The names plan-queue.mjs writes there: its literal files and one per kind.
    const source = readFileSync(join(scripts, "plan-queue.mjs"), "utf8");
    const literal = [...source.matchAll(/join\(root, "\.claude", "([^"]+)"\)/g)].map((m) => m[1]);
    // A start's output is its own, `<kind>.<pid>.started`.
    const perKind = [
      ...source.matchAll(
        /join\(root, "\.claude", `\$\{kind\}((?:\.\$\{process\.pid\})?\.[a-z]+)`\)/g,
      ),
    ].map((m) => m[1]);
    expect(literal).toEqual(expect.arrayContaining(["executor.lock", "executor.pause"]));
    expect(perKind).toEqual(expect.arrayContaining([".deferred", ".${process.pid}.started"]));
    const names = [
      ...literal.map((name) =>
        name === "worktrees" ? "worktrees/x/f" : name === "outbox" ? "outbox/x.json" : name,
      ),
      ...QUEUE_KINDS.flatMap((kind) =>
        perKind.map((ext) => `${kind}${ext.replace("${process.pid}", "4242")}`),
      ),
      // An assistant chat's start.
      "assistant.4242.started",
      // The agent a plain chat opens as.
      "settings.local.json",
    ];
    const root = dir("ignores-");
    gitIn(root)("init", "-q");
    writeFileSync(join(root, ".gitignore"), `${QUEUE_IGNORES.join("\n")}\n`);
    const ignored = execFileSync(
      "git",
      ["check-ignore", "--no-index", ...names.map((name) => `.claude/${name}`)],
      { cwd: root, encoding: "utf8" },
    );
    expect(ignored.trim().split("\n").sort()).toEqual(
      names.map((name) => `.claude/${name}`).sort(),
    );
  });

  it("adds a missing queue line to .git/info/exclude once, even where the project's own rule overrides it", () => {
    const root = dir("exclude-");
    gitIn(root)("init", "-q");
    writeFileSync(join(root, ".gitignore"), ".claude/executor.*\n.claude/planner.*\n");
    expect(ignoreQueueFiles(root)).toBe(
      "Added .claude/asking.*, .claude/handed.*, .claude/assistant.*, .claude/worktrees/, .claude/app-token.*, .claude/github-*, .claude/webhook.*, .claude/refreshes.*, .claude/handover.*, .claude/tokens.*, .claude/builds.*, .claude/follows.*, .claude/prompts.*, .claude/twins.*, .claude/settings.local.json, .claude/settings.executor.json, .claude/settings.planner.json, .claude/settings.assistant.json, .claude/settings.maker.json, .claude/workflow.local.md, .claude/outbox/, .claude/outbox-timer.json, .claude/message-key.pem, .claude/inbox-told.json, .claude/message-routes.*, .claude/message-fetch.*, plans/inbox/ to .git/info/exclude.",
    );
    expect(ignoreQueueFiles(root)).toBe("");
    writeFileSync(join(root, ".gitignore"), "!.claude/**\n");
    expect(ignoreQueueFiles(root)).toBe(
      "Added .claude/executor.*, .claude/planner.* to .git/info/exclude.",
    );
    expect(ignoreQueueFiles(root)).toBe("");
    const exclude = readFileSync(join(root, ".git", "info", "exclude"), "utf8").split("\n");
    for (const line of QUEUE_IGNORES) expect(exclude.filter((one) => one === line)).toHaveLength(1);
    expect(ignoreQueueFiles(dir("nogit-"))).toBe("");
  });

  it("init writes no ignore line the project already has another way", () => {
    const root = dir("init-ignored-");
    gitIn(root)("init", "-q");
    writeFileSync(join(root, ".gitignore"), ".claude/worktrees\n");
    init(root);
    expect(readFileSync(join(root, ".gitignore"), "utf8")).toBe(
      ".claude/worktrees\n.claude/executor.*\n.claude/planner.*\n.claude/asking.*\n.claude/handed.*\n.claude/assistant.*\n.claude/app-token.*\n.claude/github-*\n.claude/webhook.*\n.claude/refreshes.*\n.claude/handover.*\n.claude/tokens.*\n.claude/builds.*\n.claude/follows.*\n.claude/prompts.*\n.claude/twins.*\n.claude/settings.local.json\n.claude/settings.executor.json\n.claude/settings.planner.json\n.claude/settings.assistant.json\n.claude/settings.maker.json\n.claude/workflow.local.md\n.claude/outbox/\n.claude/outbox-timer.json\n.claude/message-key.pem\n.claude/inbox-told.json\n.claude/message-routes.*\n.claude/message-fetch.*\nplans/inbox/\n",
    );
  });

  it("writes the starter once, and refuses a second time", () => {
    const root = dir("init-");
    expect(init(root)).toBe("Wrote .claude/workflow.md: fill in each heading for this project.");
    const text = readFileSync(join(root, ".claude", "workflow.md"), "utf8");
    for (const heading of [
      "Before a build",
      "While working",
      "Before the push",
      "After the push",
      "Pull requests",
      "Reading",
    ])
      expect(text).toContain(`## ${heading}`);
    expect(text).toContain(
      "## Pull requests\n\nHow plans group into pull requests, when `land: pull-request` is on:\nrelated plans share one, or a pull request per topic; omit the heading\nto let each plan's author decide.\n\n## Reading",
    );
    // The starter's comment is no rule: the heading reads as what it says.
    expect(project(root).pullRequests).toMatch(/^How plans group into pull requests/);
    expect(project(root).found).toBe(true);
    expect(init(root)).toBe(".claude/workflow.md exists already; edit it instead.");
    expect(readFileSync(join(root, ".gitignore"), "utf8")).toBe(
      ".claude/executor.*\n.claude/planner.*\n.claude/asking.*\n.claude/handed.*\n.claude/assistant.*\n.claude/worktrees/\n.claude/app-token.*\n.claude/github-*\n.claude/webhook.*\n.claude/refreshes.*\n.claude/handover.*\n.claude/tokens.*\n.claude/builds.*\n.claude/follows.*\n.claude/prompts.*\n.claude/twins.*\n.claude/settings.local.json\n.claude/settings.executor.json\n.claude/settings.planner.json\n.claude/settings.assistant.json\n.claude/settings.maker.json\n.claude/workflow.local.md\n.claude/outbox/\n.claude/outbox-timer.json\n.claude/message-key.pem\n.claude/inbox-told.json\n.claude/message-routes.*\n.claude/message-fetch.*\nplans/inbox/\n",
    );
    expect(text).toContain(
      "# deny:                  MCP tools an agent here may never call, by agent (regular expressions)",
    );
  });

  /** A project whose frontmatter is `front`, read back through `project()`. */
  const withFront = (front: string) => {
    const root = dir("deny-");
    mkdirSync(join(root, ".claude"));
    writeFileSync(join(root, ".claude", "workflow.md"), `---\n${front}---\n`);
    return project(root);
  };

  it("reads a map of lists: deny, by agent, each agent's patterns in order", () => {
    const front = `name: Lab
deny:                     # MCP tools an agent here may never call
  assistant:              # the owner's chat
    - "mcp__(claude_ai_)?lab-devops__.*"
    - mcp__lab__write_.*
  planner:
    - 'mcp__lab-personal__.*'
    - mcp__research__.*
branch: test
`;
    expect(readFrontmatter(`---\n${front}---\n`).values).toMatchObject({
      deny: {
        assistant: ["mcp__(claude_ai_)?lab-devops__.*", "mcp__lab__write_.*"],
        planner: ["mcp__lab-personal__.*", "mcp__research__.*"],
      },
      branch: "test",
    });
    const proj = withFront(front);
    expect(proj.deny).toEqual({
      assistant: ["mcp__(claude_ai_)?lab-devops__.*", "mcp__lab__write_.*"],
      planner: ["mcp__lab-personal__.*", "mcp__research__.*"],
    });
    expect(proj.branch).toBe("test");
  });

  it("reads a list whose items sit at the key's indent", () => {
    const { values, unread } = readFrontmatter(
      '---\nui:\n- "a/**"\n- b/**\nname: Lab\ndeny:\n  assistant:\n    - "mcp__a__.*"\n- "mcp__b__.*"\n---\n',
    );
    expect(values).toMatchObject({
      ui: ["a/**", "b/**"],
      name: "Lab",
      deny: { assistant: ["mcp__a__.*"] },
    });
    // Under a name of a map, an item at the key's indent is no list's.
    expect(unread).toEqual([{ line: 9, text: '- "mcp__b__.*"', under: "deny", item: true }]);
  });

  it("keeps a # inside quotes", () => {
    const front = `name: "Lab #1" # the first
branch: 'it''s #2'   # the second
ui:
  - "a #b" # a comment
  - 'c #d'
  - "say \\"e #f\\"" # another
  - g #h
  - "i" and "j" # as written
deny:
  assistant: "mcp__i #j" # and one
`;
    expect(readFrontmatter(`---\n${front}---\n`)).toMatchObject({
      values: {
        name: "Lab #1",
        branch: "it''s #2",
        ui: ["a #b", "c #d", 'say \\"e #f\\"', "g", 'i" and "j'],
        deny: { assistant: ["mcp__i #j"] },
      },
      unread: [],
    });
  });

  it("gives deny as {} when absent or a flat list, which names no agent", () => {
    expect(withFront("name: Lab\n").deny).toEqual({});
    expect(withFront('name: Lab\ndeny:\n  - "mcp__lab__.*"\n').deny).toEqual({});
    expect(withFront("name: Lab\ndeny: mcp__lab__.*\n").deny).toEqual({});
  });

  it("keeps a list's items when an indented name follows them, and reads no map as a list", () => {
    const kept = withFront('tools:\n  - "mcp__x__.*"\n  extra:\n  - "mcp__y__.*"\nbranch: test\n');
    expect(kept.tools).toEqual(["mcp__x__.*", "mcp__y__.*"]);
    expect(kept.branch).toBe("test");
    expect(withFront('tools:\n  extra:\n    - "mcp__x__.*"\n').tools).toEqual([]);
    // Patterns before the first agent's name keep the list flat, which names no agent.
    expect(withFront('deny:\n  - "mcp__lab__.*"\n  assistant:\n    - "mcp__x__.*"\n').deny).toEqual(
      {},
    );
  });
});

describe("the plugin's queue in any project", () => {
  it("names sessions by the project, and counts per name", () => {
    const log = [
      { at: 0, name: "Test Executor 1" },
      { at: 0, name: "Other Executor 9" },
    ];
    expect(canStart({ log, name: "Test" })).toMatchObject({ start: true, name: "Test Executor 2" });
    expect(canStart({ log, name: "Other" })).toMatchObject({ name: "Other Executor 10" });
    expect(canStart({ kind: "planner", log, name: "Test" })).toMatchObject({
      name: "Test Planner 1",
    });
  });

  it("reads the agent from a plugin's scoped name or a bare one", () => {
    expect(kindOf({ agent_type: "workflow:executor" })).toBe("executor");
    expect(kindOf({ agent_type: "executor" })).toBe("executor");
    expect(kindOf({ agent_type: "workflow:planner" })).toBe("planner");
    expect(kindOf({})).toBe("");
  });

  it("names the project's run in the Stop hook's refusal, and refuses on none without one", () => {
    const run = {
      id: 7,
      status: "in_progress",
      conclusion: null,
      onHead: true,
      workflow: "checks.yml",
    };
    expect(decideStop({ run })).toMatchObject({ refuse: true });
    expect((decideStop({ run }) as { reason: string }).reason).toContain(
      "The checks.yml run on your push (7)",
    );
    expect(decideStop({ run: null })).toBeNull();
  });

  it("reads the owner from the option, then the settings, then says the owner", () => {
    const settings = join(dir("settings-"), "settings.json");
    expect(owner({ CLAUDE_PLUGIN_OPTION_OWNER: "Ada" }, settings)).toBe("Ada");
    expect(owner({}, settings)).toBe("the owner");
    writeFileSync(
      settings,
      JSON.stringify({ pluginConfigs: { "workflow@workflow": { options: { owner: "Grace" } } } }),
    );
    expect(owner({}, settings)).toBe("Grace");
  });

  it("reads the machine's executors from the option, then the settings, else no cap", () => {
    // A data folder with nothing plans option set, not this machine's own.
    const none = { WORKFLOW_DATA: dir("options-") };
    const settings = join(dir("settings-"), "settings.json");
    expect(executorsCap({ ...none, CLAUDE_PLUGIN_OPTION_EXECUTORS: "1" }, settings)).toBe(1);
    expect(executorsCap(none, settings)).toBe(0);
    writeFileSync(
      settings,
      JSON.stringify({ pluginConfigs: { "workflow@workflow": { options: { executors: 3 } } } }),
    );
    expect(executorsCap(none, settings)).toBe(3);
    // A value that is no number of 1 or more is passed over for the next; a
    // fraction gives its whole part.
    expect(executorsCap({ ...none, CLAUDE_PLUGIN_OPTION_EXECUTORS: "two" }, settings)).toBe(3);
    expect(executorsCap({ ...none, CLAUDE_PLUGIN_OPTION_EXECUTORS: "0" }, settings)).toBe(3);
    expect(executorsCap({ ...none, CLAUDE_PLUGIN_OPTION_EXECUTORS: "0" }, `${settings}.none`)).toBe(
      0,
    );
    expect(executorsCap({ ...none, CLAUDE_PLUGIN_OPTION_EXECUTORS: "1.5" }, settings)).toBe(1);
  });

  it("reads a machine's number from plans option, then the environment, then the settings", () => {
    const settings = join(dir("settings-"), "settings.json");
    for (const [key, read] of [
      ["machine_slots", machineSlots],
      ["executors", executorsCap],
      ["max_load", maxLoad],
    ] as const) {
      const data = dir("options-");
      writeFileSync(
        settings,
        JSON.stringify({
          pluginConfigs: { "workflow@workflow": { options: { [key]: 4, machine: "lab" } } },
        }),
      );
      const env = { WORKFLOW_DATA: data, [`CLAUDE_PLUGIN_OPTION_${key.toUpperCase()}`]: "3" };
      // Another machine's, copied with the data folder.
      writeFileSync(join(data, "options.desk.json"), JSON.stringify({ [key]: 9 }));
      expect(read(env, settings)).toBe(3);
      setOption(key, 2, env, settings);
      expect(JSON.parse(readFileSync(join(data, "options.lab.json"), "utf8"))).toEqual({
        [key]: 2,
      });
      expect(read(env, settings)).toBe(2);
      setOption(key, 0, env, settings);
      expect(read(env, settings)).toBe(3);
      expect(read({ WORKFLOW_DATA: data }, settings)).toBe(4);
    }
    // None set: 0, and the machine's cores are the limit.
    expect(maxLoad({ WORKFLOW_DATA: dir("options-") }, `${settings}.none`)).toBe(0);
  });

  it("reads the machine's slots from the option, then the settings, else one", () => {
    const none = { WORKFLOW_DATA: dir("options-") };
    const settings = join(dir("settings-"), "settings.json");
    expect(machineSlots(none, settings)).toBe(1);
    writeFileSync(
      settings,
      JSON.stringify({ pluginConfigs: { "workflow@workflow": { options: { machine_slots: 2 } } } }),
    );
    expect(machineSlots({ ...none, CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS: "3" }, settings)).toBe(3);
    expect(machineSlots(none, settings)).toBe(2);
    // A value that is no number of 1 or more is passed over for the next; a
    // fraction gives its whole part.
    expect(machineSlots({ ...none, CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS: "two" }, settings)).toBe(2);
    expect(machineSlots({ ...none, CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS: "0" }, settings)).toBe(2);
    expect(
      machineSlots({ ...none, CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS: "0" }, `${settings}.none`),
    ).toBe(1);
    expect(
      machineSlots({ ...none, CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS: "2.5" }, `${settings}.none`),
    ).toBe(2);
  });

  it("the manifest asks for the owner, the machine, its three limits and its second machine", () => {
    const plugin = new URL("../plugins/workflow/", import.meta.url).pathname;
    const read = (path: string) => readFileSync(join(plugin, path), "utf8");
    const manifest = JSON.parse(read(".claude-plugin/plugin.json"));
    expect(Object.keys(manifest.userConfig)).toEqual([
      "owner",
      "machine",
      "executors",
      "machine_slots",
      "max_load",
      "second_machine",
    ]);
    expect(manifest.userConfig.second_machine.type).toBe("string");
    expect(manifest.userConfig.executors.type).toBe("number");
    expect(manifest.userConfig.machine_slots.type).toBe("number");
    expect(manifest.userConfig.machine_slots.min).toBe(1);
    expect(manifest.userConfig.max_load.type).toBe("number");
    expect(manifest.userConfig.max_load.min).toBe(1);
  });

  /** `plan-queue.mjs` run in a project of the front matter given, no option of this machine's read. */
  const acmeWith = (front: string) => {
    const root = dir("second-");
    mkdirSync(join(root, ".claude"));
    writeFileSync(join(root, ".claude", "workflow.md"), `---\nname: Acme\n${front}---\n`);
    execFileSync("git", ["init", "-q"], { cwd: root });
    const env = {
      ...process.env,
      CLAUDE_PROJECT_DIR: root,
      WORKFLOW_ROOT: root,
      WORKFLOW_DATA: dir("options-"),
      HOME: dir("home-"),
      CLAUDE_PLUGIN_OPTION_SECOND_MACHINE: "",
    };
    const run = (args: string[], extra: Record<string, string> = {}) =>
      spawnSync(
        "node",
        [new URL("../plugins/workflow/scripts/plan-queue.mjs", import.meta.url).pathname, ...args],
        { encoding: "utf8", cwd: root, env: { ...env, ...extra } },
      );
    return { root, run };
  };

  it("plans option names the second machine", () => {
    const { root, run } = acmeWith("");
    const ssh = join(root, "ssh");
    const answer = (line: string) => writeFileSync(ssh, `#!/bin/sh\n${line}\n`, { mode: 0o755 });
    const option = (args: string[], extra: Record<string, string> = {}) =>
      run(["option", ...args], { WORKFLOW_SSH: ssh, ...extra });
    const line = () => option([]).stdout.trim().split("\n")[3];
    expect(line()).toBe("second_machine: not set, so every heavy command runs here");
    expect(option(["second_machine"]).stdout).toBe("");
    answer(`echo "$@" > '${join(root, "args")}'`);
    const runs =
      "A heavy command (a test run, a build) that would wait here runs on lab when lab is free, in each project whose .claude/workflow.md has a second_machine key.";
    expect(option(["second_machine", "lab"]).stdout).toBe(`${runs} lab answers now.\n`);
    expect(readFileSync(join(root, "args"), "utf8")).toMatch(/ BatchMode=yes .* lab true\n$/);
    expect(line()).toBe("second_machine: lab, set by the plans option command");
    expect(option(["second_machine"]).stdout).toBe("lab\n");
    answer(
      "echo first >&2; echo 'ssh: connect to host lab port 22: Connection refused' >&2; exit 255",
    );
    expect(option(["second_machine", "lab"]).stdout).toBe(
      `${runs} lab does not answer now (ssh: connect to host lab port 22: Connection refused), so every command runs here until it does.\n`,
    );
    for (const args of [
      ["second_machine", "my lab"],
      ["second_machine", "-oProxyCommand=x"],
      ["second_machine", "lab:22"],
      ["second_machine", "lab", "desk"],
    ]) {
      const { status, stderr } = option(args);
      expect(status).toBe(2);
      expect(stderr).toContain(
        "plans option takes machine_slots, executors or max_load and a whole number of 1 or more, second_machine and one word (an ssh destination), or any of them and --unset; given nothing, it prints all four.\n",
      );
    }
    expect(option(["second_machine"]).stdout).toBe("lab\n");
    const desk = { CLAUDE_PLUGIN_OPTION_SECOND_MACHINE: "me@desk" };
    expect(option(["second_machine", "--unset"], desk).stdout).toBe(
      "second_machine is no longer set by the plans option command on this machine. It is now me@desk, from the environment variable CLAUDE_PLUGIN_OPTION_SECOND_MACHINE.\n",
    );
    expect(option(["second_machine", "--unset"]).stdout).toBe(
      "second_machine is no longer set on this machine: every heavy command runs here.\n",
    );
    // A value of the environment's that ssh would read as an option is none.
    expect(
      option(["second_machine"], { CLAUDE_PLUGIN_OPTION_SECOND_MACHINE: "-oProxyCommand=x" })
        .stdout,
    ).toBe("");
  });

  it("plans check says a second_machine key with no run, and a resource of the plugin's own name", () => {
    const noRun =
      "Under second_machine, add run: with a command that runs whatever heavy command follows it.";
    const taken = "second-machine is the plugin's own name: rename this resource.";
    const back = acmeWith('second_machine:\n  back:\n    - "out/"\n').run(["check"]);
    expect(back.stdout).toContain(noRun);
    expect(back.status).toBe(1);
    expect(acmeWith("second_machine:\n").run(["check"]).stdout).toContain(noRun);
    const named = acmeWith("resources:\n  second-machine: 2\n").run(["check"]);
    expect(named.stdout).toContain(taken);
    expect(named.status).toBe(1);
    const good = acmeWith("second_machine:\n  run: bash run.sh\n").run(["check"]);
    expect(good.stdout).not.toContain("second");
    expect(good.status).toBe(0);
    // The key is the project's: one person's file does not take it.
    const own = acmeWith("");
    writeFileSync(
      join(own.root, ".claude", "workflow.local.md"),
      "---\nsecond_machine:\n  run: bash run.sh\n---\n",
    );
    expect(own.run(["check"]).stdout).toContain('the key "second_machine" is not one');
  });

  it("reads the machine from the option, then the settings, then the hostname", () => {
    const settings = join(dir("settings-"), "settings.json");
    expect(machine({ CLAUDE_PLUGIN_OPTION_MACHINE: "lab" }, settings)).toEqual({
      name: "lab",
      set: true,
      rejected: "",
    });
    expect(machine({}, settings)).toEqual({ name: hostname(), set: false, rejected: "" });
    writeFileSync(
      settings,
      JSON.stringify({ pluginConfigs: { "workflow@workflow": { options: { machine: "lab" } } } }),
    );
    expect(machine({}, settings)).toEqual({ name: "lab", set: true, rejected: "" });
    // A label that is not one is passed over for the next, then the hostname.
    expect(machine({ CLAUDE_PLUGIN_OPTION_MACHINE: "my box" }, settings)).toEqual({
      name: "lab",
      set: true,
      rejected: "",
    });
    expect(machine({ CLAUDE_PLUGIN_OPTION_MACHINE: "my box" }, `${settings}.none`)).toEqual({
      name: hostname(),
      set: false,
      rejected: "my box",
    });
  });

  it("names a session by project, kind, number and machine, and reads the name back", () => {
    const names: [string, { project?: string; machine?: string }][] = [
      ["Workflow Executor 2 (lab)", { project: "Workflow", machine: "lab" }],
      ["Workflow Executor 2", { project: "Workflow" }],
      ["Executor 2", {}],
    ];
    for (const [name, options] of names) {
      expect(sessionName("executor", 2, options)).toBe(name);
      expect(parseName(name)).toEqual({
        project: options.project || "",
        kind: "executor",
        n: 2,
        machine: options.machine || "",
      });
    }
    for (const name of [
      "Assistant",
      "Assistant (Anton merge)",
      "Executor",
      "Docs Assistant 4 (lab)",
    ])
      expect(parseName(name)).toBeNull();
    // One assistant, with no number.
    expect(sessionName("assistant", 4, { project: "Docs", machine: "lab" })).toBe("Docs Assistant");
  });

  it("opens the one assistant chat only with none open, under the shared bounds", () => {
    const log = [
      { at: 0, name: "Docs Assistant" },
      { at: 0, name: "Docs Executor 9 (lab)" },
      { at: 0, name: "Other Assistant" },
    ];
    const base = { kind: "assistant", log, name: "Docs", machine: "lab", brief: "plans/a.md" };
    expect(canStart(base)).toMatchObject({ start: true, name: "Docs Assistant" });
    expect(canStart({ ...base, open: ["Docs Assistant [44444444]"] })).toEqual({
      refuse: true,
      why: "Docs Assistant [44444444] is open: send it the message. Built: plans/a.md.",
    });
    expect(canStart({ ...base, brief: "", open: ["Docs Assistant [44444444]"] })).toEqual({
      refuse: true,
      why: "Docs Assistant [44444444] is open: send it the message.",
    });
    expect(canStart({ ...base, paused: "today" })).toMatchObject({ refuse: true });
    const now = Date.UTC(2026, 9, 31, 12);
    const usage = {
      at: now / 1000,
      five_hour: { used_percentage: 90, resets_at: now / 1000 + 3600 },
    };
    expect(canStart({ ...base, usage, now })).toMatchObject({ defer: true });
    // A quick death with nothing written refuses; another project's start does not count.
    expect(
      canStart({ ...base, log: [{ at: now - 60_000, name: "Docs Assistant" }], now }),
    ).toMatchObject({
      refuse: true,
      why: expect.stringContaining("The last assistant (Docs Assistant) ended within ten minutes"),
    });
    expect(
      canStart({ ...base, log: [{ at: now - 60_000, name: "Other Assistant" }], now }),
    ).toMatchObject({ start: true });
    // A live executor of the project does not hold an assistant back.
    expect(
      canStart({
        ...base,
        sessions: [{ sessionId: "e", name: "Docs Executor 9 (lab)", status: "busy" }],
      }),
    ).toMatchObject({ start: true });
  });

  it("numbers a start per machine, from the log and the live list", () => {
    const log = [
      { at: 0, name: "Test Executor 1" },
      { at: 0, name: "Other Executor 9" },
    ];
    expect(canStart({ log, name: "Test", machine: "lab" })).toMatchObject({
      start: true,
      name: "Test Executor 2 (lab)",
    });
    expect(
      canStart({
        kind: "planner",
        log: [{ at: 0, name: "Workflow Planner 1 (lab)" }],
        taken: ["Workflow Planner 3 (lab)", "Workflow Executor 2 (lab)", "Assistant"],
        name: "Workflow",
        machine: "lab",
      }),
    ).toMatchObject({ start: true, name: "Workflow Planner 4 (lab)" });
  });

  it("tells the queue's sessions by name, with or without the machine", () => {
    expect(isSession("executor", { name: "Workflow Executor 2 (lab)" })).toBe(true);
    expect(isSession("executor", { name: "Workflow Executor 2" })).toBe(true);
    expect(isSession("planner", { name: "Workflow Planner 1 (lab)", kind: "background" })).toBe(
      true,
    );
    expect(isSession("executor", { name: "Assistant (Anton merge)" })).toBe(false);
  });

  it("says the machine in plans' first line, and how to name it while the hostname stands in", () => {
    const root = dir("machine-");
    mkdirSync(join(root, ".claude"));
    writeFileSync(join(root, ".claude", "workflow.md"), "---\nname: Lab\n---\n");
    const { CLAUDE_PLUGIN_OPTION_MACHINE: _, ...rest } = process.env;
    const plans = (env: Record<string, string>) =>
      execFileSync("node", [join(scripts, "plan-queue.mjs")], {
        encoding: "utf8",
        // A home of its own, so the user settings name no machine.
        env: { ...rest, HOME: root, CLAUDE_PROJECT_DIR: root, WORKFLOW_LIVE: "[]", ...env },
      });
    const named = plans({ CLAUDE_PLUGIN_OPTION_MACHINE: "lab" });
    expect(named).toMatch(/^Plans on lab, /);
    expect(named).not.toContain("named by its hostname");
    expect(plans({ CLAUDE_PLUGIN_OPTION_MACHINE: "my box" })).toContain(
      `The plugin's "machine" option, "my box", is no label (letters, digits, underscores, dots and hyphens), so this machine is named by its hostname;`,
    );
    const unset = plans({});
    expect(unset.startsWith(`Plans on ${hostname()}, `)).toBe(true);
    expect(unset.trimEnd().split("\n").at(-1)).toBe(
      `This machine is named by its hostname; the plugin's "machine" option names it: /plugin configure workflow in a chat, or echo '{"machine":"<label>"}' | claude plugin configure workflow@workflow --values-stdin.`,
    );
  });

  it("finds the data directory from WORKFLOW_DATA, the cache path, or the default, never CLAUDE_PLUGIN_DATA", () => {
    expect(data({ WORKFLOW_DATA: "/w", CLAUDE_PLUGIN_DATA: "/d" })).toBe("/w");
    // Another plugin's directory, as the Bash tool carried it: never taken.
    expect(
      data(
        { CLAUDE_PLUGIN_DATA: "/h/.claude/plugins/data/codex-openai-codex" },
        "/h/.claude/plugins/cache/workflow/workflow/abc123/scripts",
      ),
    ).toBe("/h/.claude/plugins/data/workflow-workflow");
    expect(data({}, "/h/.claude/plugins/cache/workflow/workflow/abc123/scripts")).toBe(
      "/h/.claude/plugins/data/workflow-workflow",
    );
    expect(data({}, "/h/.claude/plugins/cache/mkt/tool/1.0.0/scripts")).toBe(
      "/h/.claude/plugins/data/tool-mkt",
    );
    expect(data({}, "/somewhere/else/scripts")).toMatch(
      /\.claude\/plugins\/data\/workflow-workflow$/,
    );
  });

  /** Two throwaway repositories, each with a project file and one plan of its own. */
  const twoProjects = () =>
    ["a", "b"].map((name) => {
      const root = dir(`queue-${name}-`);
      execFileSync("git", ["init", "-q"], { cwd: root, stdio: "ignore" });
      mkdirSync(join(root, ".claude"));
      mkdirSync(join(root, "plans"));
      mkdirSync(join(root, "deep"));
      writeFileSync(join(root, ".claude", "workflow.md"), `---\nname: Q${name}\n---\n`);
      writeFileSync(
        join(root, "plans", `only-in-${name}.md`),
        `# Plan ${name}\n\nShort plan, 27 October 2026.\n`,
      );
      return root;
    });
  const queueIn = (command: string, cwd: string, env: Record<string, string>) => {
    const { WORKFLOW_ROOT: _, ...rest } = process.env;
    return execFileSync("node", [command], {
      cwd,
      env: { ...rest, WORKFLOW_DATA: dir("queue-data-"), WORKFLOW_LIVE: "[]", ...env },
      encoding: "utf8",
    });
  };
  const bin = new URL("../plugins/workflow/bin/plans", import.meta.url).pathname;

  it("plans reads the folder it runs in, not the chat's project", () => {
    const [a, b] = twoProjects();
    const out = queueIn(bin, join(a, "deep"), { CLAUDE_PROJECT_DIR: b });
    expect(out).toContain("plans/only-in-a.md");
    expect(out).not.toContain("plans/only-in-b.md");
  });

  it("plans in a linked worktree reads the checkout that holds plans/", () => {
    const [a, b] = twoProjects();
    const git = (...args: string[]) => execFileSync("git", args, { cwd: a, stdio: "ignore" });
    git("add", ".claude");
    git("-c", "user.name=T", "-c", "user.email=t@example.org", "commit", "-qm", "start");
    git("worktree", "add", "-q", join(".claude", "worktrees", "w"));
    const out = queueIn(bin, join(a, ".claude", "worktrees", "w"), { CLAUDE_PROJECT_DIR: b });
    expect(out).toContain("plans/only-in-a.md");
  });

  it("a hook, with no WORKFLOW_ROOT, still takes CLAUDE_PROJECT_DIR", () => {
    const [a, b] = twoProjects();
    const out = queueIn(join(scripts, "plan-queue.mjs"), a, { CLAUDE_PROJECT_DIR: b });
    expect(out).toContain("plans/only-in-b.md");
    expect(out).not.toContain("plans/only-in-a.md");
  });

  it("starts a chat without the command's root or another project's directory", () => {
    expect(
      sessionEnv({
        WORKFLOW_ROOT: "/a",
        CLAUDE_PROJECT_DIR: "/b",
        CLAUDE_SESSION_ID: "s",
        CLAUDE_PLUGIN_ROOT: "/r",
        CLAUDE_PLUGIN_DATA: "/d",
        PATH: "/bin",
        HOME: "/h",
      }),
    ).toEqual({ PATH: "/bin", HOME: "/h" });
  });

  it("starts a chat without the plugins' bin folders it inherited, so its plans is the installed one", () => {
    const old = "/home/u/.claude/plugins/cache/workflow/workflow/822635629e80/bin";
    const now = "/home/u/.claude/plugins/cache/workflow/workflow/73aa1d388dcc/bin";
    const path = (...dirs: string[]) => dirs.join(delimiter);
    expect(sessionEnv({ PATH: path(old, "/usr/bin", now, "/bin") }).PATH).toBe(
      path("/usr/bin", "/bin"),
    );
  });

  it("finds any path of two segments with an extension, and no address or plan", () => {
    expect(pathsIn("see src/a/b.ts and docs/x.md, not 192.0.2.1 or plans/p.md")).toEqual([
      "src/a/b.ts",
      "docs/x.md",
    ]);
    expect(pathsIn("https://example.org/a/b.md")).toEqual([]);
  });
});

describe("the status line's copy", () => {
  it("copies itself into the data directory once, and again when it changes", () => {
    const target = dir("data-");
    const run = () =>
      execFileSync("node", [join(scripts, "statusline.mjs"), "install"], {
        env: { ...process.env, WORKFLOW_DATA: target },
      });
    run();
    const copy = join(target, "statusline.mjs");
    expect(existsSync(copy)).toBe(true);
    expect(readFileSync(copy, "utf8")).toBe(readFileSync(join(scripts, "statusline.mjs"), "utf8"));
    writeFileSync(copy, "// old\n");
    run();
    expect(readFileSync(copy, "utf8")).not.toBe("// old\n");
    // The copy runs alone: it writes the usage beside itself.
    execFileSync("node", [copy], {
      input: JSON.stringify({
        rate_limits: { five_hour: { used_percentage: 3, resets_at: 1 } },
      }),
      env: { ...process.env, WORKFLOW_DATA: "", CLAUDE_PLUGIN_DATA: "" },
    });
    expect(JSON.parse(readFileSync(join(target, "usage.json"), "utf8")).five_hour).toMatchObject({
      used_percentage: 3,
    });
  });
});

// `plans` in the owner's own terminal.
describe("the terminal's plans", () => {
  const record = "/fake/installed_plugins.json";
  // The owner's chat unless `started` names the kind the queue marked it with.
  // The owner's chat unless `agent` names the agent the chat runs as.
  const hook = (target: string, PATH = process.env.PATH, agent?: string) =>
    execFileSync("node", [join(scripts, "plans-on-path.mjs")], {
      encoding: "utf8",
      input: JSON.stringify({ session_id: "s", ...(agent ? { agent_type: agent } : {}) }),
      env: { ...process.env, WORKFLOW_BIN: target, PATH },
    });
  const pathLine =
    '`plans` is a command at ~/.local/bin/plans, but ~/.local/bin is not on PATH in the terminal this chat was started from. To run it from a terminal, add `export PATH="$HOME/.local/bin:$PATH"` to your shell\'s startup file (~/.zshrc or ~/.bashrc), then open a new terminal.';
  const foreignLine =
    "~/.local/bin/plans exists and is not the workflow plugin's, so it was left as it is; the queue's command is still plans in a chat.";
  const agent = "Say this line to the owner in a sentence, then go on with the work.";

  it("fills the record and the key in from the cache path, else the user's default record", () => {
    expect(source("/h/.claude/plugins/cache/mk/wf/1.0/scripts")).toEqual({
      record: "/h/.claude/plugins/installed_plugins.json",
      key: "wf@mk",
    });
    expect(source("/src/plugins/workflow/scripts")).toEqual({
      record: "$HOME/.claude/plugins/installed_plugins.json",
      key: "workflow@workflow",
    });
    expect(WRAPPER(record, "wf@mk")).toContain(`record="${record}"\nkey="wf@mk"\n`);
  });

  it("writes the wrapper when it is missing, not again when it is there, and again when it changed", () => {
    const target = dir("bin-");
    const file = join(target, "plans");
    const text = WRAPPER(record, "workflow@workflow");
    expect(install(target, text)).toBe("written");
    expect(readFileSync(file, "utf8")).toBe(text);
    expect(statSync(file).mode & 0o777).toBe(0o755);
    const mtime = statSync(file).mtimeMs;
    expect(install(target, text)).toBe("same");
    expect(statSync(file).mtimeMs).toBe(mtime);
    // An older wrapper of the plugin's, or the hand-written stopgap: the record and bin/plans.
    writeFileSync(
      file,
      '#!/bin/sh\nr="$HOME/.claude/plugins/installed_plugins.json"\nexec "$dir/bin/plans" "$@"\n',
    );
    expect(install(target, text)).toBe("written");
    expect(readFileSync(file, "utf8")).toBe(text);
    // The hook itself, with its own text, writes once.
    const fresh = dir("bin-");
    const onIt = `${fresh}${delimiter}${process.env.PATH}`;
    hook(fresh, onIt);
    const first = statSync(join(fresh, "plans")).mtimeMs;
    expect(hook(fresh, onIt)).toBe("");
    expect(statSync(join(fresh, "plans")).mtimeMs).toBe(first);
  });

  it("runs the copy the record names, with its arguments and its exit code", () => {
    const bin = dir("bin-");
    const plugins = dir("plugins-");
    const copy = join(plugins, "cache", "workflow", "workflow", "9.9.9");
    mkdirSync(join(copy, "bin"), { recursive: true });
    writeFileSync(
      join(copy, "bin", "plans"),
      'process.stdout.write(process.argv.slice(2).join(" ")); process.exit(3);',
    );
    const recordFile = join(plugins, "installed_plugins.json");
    writeFileSync(
      recordFile,
      JSON.stringify({ version: 2, plugins: { "workflow@workflow": [{ installPath: copy }] } }),
    );
    install(bin, WRAPPER(recordFile, "workflow@workflow"));
    const run = spawnSync("sh", [join(bin, "plans"), "a", "b"], { encoding: "utf8" });
    expect(run.stdout).toBe("a b");
    expect(run.status).toBe(3);
  });

  it("says the plugin is not installed when the record names no key, or there is no record", () => {
    const plugins = dir("plugins-");
    const recordFile = join(plugins, "installed_plugins.json");
    writeFileSync(
      recordFile,
      JSON.stringify({ version: 2, plugins: { "other@other": [{ installPath: "/x" }] } }),
    );
    for (const path of [recordFile, join(plugins, "none.json")]) {
      const bin = dir("bin-");
      install(bin, WRAPPER(path, "workflow@workflow"));
      const run = spawnSync("sh", [join(bin, "plans")], { encoding: "utf8" });
      expect(run.stderr).toBe(
        `The workflow plugin is not installed on this machine: ${path} names no workflow@workflow. Install it with: claude plugin install workflow@workflow\n`,
      );
      expect(run.status).toBe(1);
    }
  });

  it("says a copy the record names that is gone in one line, with the update command", () => {
    const plugins = dir("plugins-");
    const never = join(plugins, "cache", "workflow", "workflow", "0.0.1");
    const empty = join(plugins, "cache", "workflow", "workflow", "0.0.2");
    mkdirSync(empty, { recursive: true });
    for (const copy of [never, empty]) {
      const recordFile = join(plugins, "installed_plugins.json");
      writeFileSync(
        recordFile,
        JSON.stringify({ version: 2, plugins: { "workflow@workflow": [{ installPath: copy }] } }),
      );
      const bin = dir("bin-");
      install(bin, WRAPPER(recordFile, "workflow@workflow"));
      const run = spawnSync("sh", [join(bin, "plans")], { encoding: "utf8" });
      expect(run.stderr).toBe(
        `The workflow plugin's installed copy is gone: ${recordFile} names ${copy}, which has no bin/plans. Install it again with: claude plugin update workflow@workflow\n`,
      );
      expect(run.status).toBe(1);
      const out = run.stdout + run.stderr;
      expect(out).not.toContain("Cannot find module");
      expect(out).not.toMatch(/^ {4}at /m);
    }
  });

  it("says the PATH line in the owner's chat at each start while PATH lacks the folder, else nothing", () => {
    const target = dir("bin-");
    for (let start = 0; start < 2; start++) {
      const said = JSON.parse(hook(target));
      expect(said.systemMessage).toBe(pathLine);
      expect(said.hookSpecificOutput).toEqual({
        hookEventName: "SessionStart",
        additionalContext: `${pathLine}\n\n${agent}`,
      });
    }
    // A worker's chat is read by nobody, the file written and nothing said; the
    // assistant's and the maker's are his.
    for (const kind of ["executor", "planner", "reviewer", "result-reviewer"]) {
      const worker = dir("bin-");
      expect(hook(worker, process.env.PATH, `workflow:${kind}`)).toBe("");
      expect(readFileSync(join(worker, "plans"), "utf8")).toContain("bin/plans");
    }
    for (const kind of ["assistant", "maker"])
      expect(
        JSON.parse(hook(dir("bin-"), process.env.PATH, `workflow:${kind}`)).systemMessage,
      ).toBe(pathLine);
    const onIt = dir("bin-");
    expect(hook(onIt, `${onIt}/${delimiter}${process.env.PATH}`)).toBe("");
    expect(hook(onIt, `${onIt}/${delimiter}${process.env.PATH}`, "workflow:executor")).toBe("");
    expect(onPath(onIt, `/usr/bin${delimiter}${onIt}/`)).toBe(true);
    expect(onPath("/home/me/.local/bin", "~/.local/bin")).toBe(false);
  });

  it("leaves another program's plans as it is, and says so", () => {
    const other = dir("bin-");
    writeFileSync(join(other, "plans"), 'exec /opt/other/bin/plans "$@"\n');
    expect(install(other, WRAPPER(record, "workflow@workflow"))).toBe("foreign");
    expect(readFileSync(join(other, "plans"), "utf8")).toBe('exec /opt/other/bin/plans "$@"\n');
    // A file the hook cannot read is not taken for missing, and no temp file stays.
    const locked = dir("bin-");
    writeFileSync(join(locked, "plans"), "secret\n", { mode: 0o300 });
    if (process.getuid?.() !== 0) {
      expect(() => install(locked, WRAPPER(record, "workflow@workflow"))).toThrow();
      expect(readdirSync(locked)).toEqual(["plans"]);
    }
    const target = dir("bin-");
    writeFileSync(join(target, "plans"), "#!/bin/sh\necho mine\n");
    const said = JSON.parse(hook(target, `${target}${delimiter}${process.env.PATH}`));
    expect(said.systemMessage).toBe(foreignLine);
    expect(said.hookSpecificOutput.additionalContext).toBe(`${foreignLine}\n\n${agent}`);
    expect(readFileSync(join(target, "plans"), "utf8")).toBe("#!/bin/sh\necho mine\n");
  });
});

describe("the two forms", () => {
  const compact = () => {
    const root = dir("compact-");
    execFileSync("git", ["init", "-q"], { cwd: root, stdio: "ignore" });
    mkdirSync(join(root, ".claude"));
    writeFileSync(join(root, ".claude", "workflow.md"), "---\nname: Slides\nform: compact\n---\n");
    return root;
  };
  const queue = (root: string, args: string[], input?: object) =>
    execFileSync("node", [join(scripts, "plan-queue.mjs"), ...args], {
      input: input ? JSON.stringify(input) : "",
      encoding: "utf8",
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, WORKFLOW_LIVE: "[]" },
    });
  const line =
    "This project is in the compact form (form: compact): one chat decides and builds, and there is no queue.";

  it("reads form: compact, and the full form when absent", () => {
    expect(project(compact()).form).toBe("compact");
    const full = dir("full-");
    expect(project(full).form).toBe("full");
    init(full);
    expect(readFileSync(join(full, ".claude", "workflow.md"), "utf8")).toContain(
      "# form: compact          one chat decides and builds; omit for the full queue",
    );
  });

  it("has no queue in the compact form: plans says so, a start refuses, a prompt hook is silent", () => {
    const root = compact();
    expect(queue(root, []).trim()).toBe(line);
    expect(queue(root, ["start", "--dry", "plans/x.md"]).trim()).toBe(line);
    expect(queue(root, ["prompt"], { session_id: "compact-1", agent_type: "executor" })).toBe("");
  });

  // Structure: the frontmatter Claude Code reads, and the skill it names.
  it("has a maker agent, and every agent names the design-research skill", () => {
    const agents = new URL("../plugins/workflow/agents/", import.meta.url).pathname;
    const maker = readFileSync(join(agents, "maker.md"), "utf8");
    for (const key of ["name: maker", "model: opus", "effort: high", "skills:"])
      expect(maker).toContain(key);
    for (const agent of ["maker", "planner", "executor", "assistant"]) {
      const front = /^---\n([\s\S]*?)\n---/.exec(
        readFileSync(join(agents, `${agent}.md`), "utf8"),
      )![1];
      expect(front, agent).toMatch(/skills:\n {2}- design-research/);
    }
    expect(
      existsSync(new URL("../plugins/workflow/skills/design-research/SKILL.md", import.meta.url)),
    ).toBe(true);
  });
});

describe("the handbook holds every rule the plugin cites", () => {
  const plugin = new URL("../plugins/workflow/", import.meta.url).pathname;
  const handbook = readFileSync(join(plugin, "docs", "workflow.md"), "utf8");
  // A rule's name is its bold statement, read outside the fenced examples, on one line.
  const prose = handbook.replace(/```[\s\S]*?```/g, "");
  const bold = [...prose.matchAll(/\*\*([^*]+?)\*\*/g)].map((m) =>
    m[1].replace(/\s+/g, " ").replace(/\.$/, ""),
  );
  // A cited section is a heading of the handbook or of the landing steps the executor reads.
  const landing = readFileSync(join(plugin, "docs", "landing.md"), "utf8");
  const headings = [...`${handbook}\n${landing}`.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  // The names the agent files, the scripts, the skills and the tests cite in
  // quotation marks, collected by hand on 2 November.
  const NAMES = [
    "A behavior is written as a scenario",
    "A brief or a plan is a prompt for the agent that reads it",
    "A change one person started is anyone's to go on with",
    "A change the plugin leaves for the project it came from goes back as a brief",
    "A decision has a name; a part has none",
    "A second model reviews a plan's diff",
    "A small build runs the plan review alone",
    "A string rests on what produced it",
    "A topic's pull request opens as a draft and stays one until its owner has reviewed it himself",
    "After the push",
    "An executor never waits on the owner",
    "Asked in plain words",
    "Asked once",
    "Before a build",
    "Before the push",
    "Briefs are queued like plans",
    "Handed to the assistant",
    "The catalogue is the record",
    "The checkout is for reading",
    "What an agent must hear about the catalogue is said at the edit",
    "What he writes in a worker's chat is passed on",
    "The group's message",
    "The plans account for the queue's commits",
    "The tier says who may change a rule",
    "Which session a topic goes to",
    "While working",
    "`land: pull-request` lands by pull request",
    "What an agent writes for another to read is read cold",
  ];
  const SECTIONS = [
    "The agents",
    "The project file",
    "Decisions",
    "The queue",
    "Changing the workflow",
    "Installing",
  ];

  it("holds each cited name as the opening of a bold statement", () => {
    for (const name of NAMES)
      expect(
        bold.some((b) => b.startsWith(name)),
        name,
      ).toBe(true);
  });

  it("ends every rule's paragraph with its entry in decisions.md, and cites every entry", () => {
    const decisions = readFileSync(join(plugin, "docs", "decisions.md"), "utf8");
    const ids = new Set([...decisions.matchAll(/^- `([\w.-]+)` \*\*/gm)].map((m) => m[1]));
    expect(ids.size).toBeGreaterThanOrEqual(60);
    const cited = new Set<string>();
    for (const para of prose.split(/\n\s*\n/)) {
      const text = para.trim();
      if (!/^(- )?\*\*/.test(text)) continue;
      const refs = [...text.matchAll(/decisions\.md#([\w.-]+)/g)].map((m) => m[1]);
      expect(refs.length, text.slice(0, 60)).toBeGreaterThan(0);
      for (const id of refs) {
        expect(ids.has(id), id).toBe(true);
        cited.add(id);
      }
    }
    // A paragraph with no bold lead-in may cite an entry too (the Installing line).
    for (const m of prose.matchAll(/decisions\.md#([\w.-]+)/g)) cited.add(m[1]);
    for (const id of ids) expect(cited.has(id), id).toBe(true);
  });

  it("holds each cited section as a heading", () => {
    for (const section of SECTIONS) expect(headings, section).toContain(section);
  });

  // An agent file cites a rule by its name, never by one gone.
  it("every rule an agent file cites is in the handbook", () => {
    const flatProse = prose.replace(/\s+/g, " ");
    let cited = 0;
    const leads = (text: string) => [
      ...[...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]),
      ...[
        ...text
          .replace(/```[\s\S]*?```/g, "")
          .replace(/\s+/g, " ")
          .matchAll(/\*\*([^*]+?)\*\*/g),
      ].map((m) => m[1]),
    ];
    const agentFile = (name: string) => readFileSync(join(plugin, "agents", name), "utf8");
    // A step file's names are checked too, its own headings and lead-ins and
    // those of the agent file that sends the agent to it counting as its own.
    const files = [
      ...readdirSync(join(plugin, "agents")).map((agent) => ({
        agent,
        text: agentFile(agent),
        own: leads(agentFile(agent)),
      })),
      ...[
        ["push.md", "executor.md"],
        ["group.md", "executor.md"],
        ["handing-on.md", "assistant.md"],
        ["linking.md", "assistant.md"],
        ["after-a-build.md", "assistant.md"],
      ].map(([step, agent]) => {
        const text = readFileSync(join(plugin, "docs", step), "utf8");
        return { agent: `docs/${step}`, text, own: [...leads(text), ...leads(agentFile(agent))] };
      }),
    ];
    for (const { agent, text, own } of files) {
      const flat = text.replace(/```[\s\S]*?```/g, "").replace(/\s+/g, " ");
      for (const [, name] of flat.matchAll(/(?:the docs' |the handbook's |\()"([A-Z`][^"]+?)"/g)) {
        cited++;
        expect(
          flatProse.includes(`**${name}`) ||
            headings.includes(name) ||
            own.some((lead) => lead.startsWith(name)),
          `${agent}: "${name}"`,
        ).toBe(true);
      }
    }
    expect(cited).toBeGreaterThan(20);
  });
});

/**
 * The lines one file writes and another acts on, each read in every file that holds it: a
 * change to one alone breaks what the other does with it.
 */
describe("a line two files hold alike", () => {
  const plugin = new URL("../plugins/workflow/", import.meta.url).pathname;
  /** A file on one line, the owner named one way: an agent file has the option, a doc a placeholder. */
  const flat = (path: string) =>
    readFileSync(join(plugin, path), "utf8")
      .replace(/\$\{user_config\.owner\}|<the owner>/g, "<owner>")
      .replace(/\s+/g, " ");
  const assistant = "agents/assistant.md";
  const planner = "agents/planner.md";
  const executor = "agents/executor.md";
  const [push, handing, after, landing, github, description] = [
    "push",
    "handing-on",
    "after-a-build",
    "landing",
    "github",
    "description",
  ].map((name) => `docs/${name}.md`);

  // A message's first line, in the files of the agents that send it and of those that read it.
  it.each([
    ["Question for <owner>: plans/<x>.md.", [planner, assistant]],
    ["Answered: plans/<x>.md.", [assistant, planner]],
    ["Planned: plans/<x>.md.", [planner, assistant, after]],
    ["Built: plans/<x>.md.", [executor, push, assistant]],
    ["From <owner>: said in <", [planner, executor, assistant]],
    ["Decision to check: plans/<x>.md.", [executor, planner, assistant, after]],
    ["Checked: plans/<x>.md.", [planner, after, executor]],
    ["Change from <owner>: plans/<x>.md.", [assistant]],
    ["Change from <name>: plans/<x>.md.", [planner]],
    ["Compare two", [handing, "agents/reviewer.md"]],
    // An ending the executor sorts the result review's findings by.
    ["Not as the plan says", ["agents/result-reviewer.md", push]],
    ["As the plan says", ["agents/result-reviewer.md", push]],
    ["The plan does not say", ["agents/result-reviewer.md", push]],
    ["Not shown:", ["agents/result-reviewer.md", push]],
    // The comment a retarget looks for and a landing writes.
    ["<!-- workflow: stacked on #<", [description, landing, github]],
    // The comment a plan is posted under, and the search that finds it again.
    ["<!-- workflow: plan -->", [github]],
  ])("%s", (line, files) => {
    for (const file of files) expect(flat(file), file).toContain(line);
  });

  // What a doc has an agent write and a script reads, or a script prints and a doc answers: the
  // doc's words, the docs, the script, and the script's own words for it.
  it.each([
    // A plan's header lines and headings, by the queue.
    ["Related: #31.", [planner, handing], "plan-queue.mjs", "|Related|"],
    ["Read with <", [planner, handing], "plan-queue.mjs", "|Read with\\b"],
    ["Result review: <why>.", [planner], "plan-queue.mjs", "|Result review)"],
    ["Follows: plans/<x>.md, <", [handing], "plan-queue.mjs", "Follows: ${path},"],
    ["Lands: fix.", [planner, handing, landing], "plan-queue.mjs", "^Lands:\\s+(?:fix("],
    ["Lands: fix, now.", [handing, landing], "plan-queue.mjs", "(,\\s+now)?"],
    ["Lands: refresh.", [handing, landing], "plan-queue.mjs", "|(refresh)|"],
    ["; lands in #<n>.", [handing, github], "plan-queue.mjs", "(lands\\s+in|stacked\\s+on)"],
    ["The words", [planner, handing], "reviews.mjs", "/^## The words"],
    ["## Dropped, <date>", [planner, handing], "plan-queue.mjs", "/^## Dropped"],
    ["Dropped on <owner>'s word:", [planner, handing], "plan-queue.mjs", "/^Dropped on [^:]*'s"],
    ['## Draft of "Built", <date>', [push], "plan-queue.mjs", '/^## Draft of "Built"/m'],
    ["## Ready, <date>", [executor], "plan-queue.mjs", "/^## Ready, /m"],
    ["## Handled, <date>", [assistant, github], "plan-queue.mjs", "/^## Handled\\b/"],
    // The record's lines, by the queue and by plans worth.
    ["After the push: ", [push], "plan-queue.mjs", "/^After the push: *\\S/m"],
    ["Not pushed: <cause>", [push, executor], "plan-queue.mjs", "|Not pushed: )"],
    ["No pull request: <", [landing], "plan-queue.mjs", "|No pull request: |"],
    ["Refreshed: nothing conflicted.", [landing], "plan-queue.mjs", "(?:Refreshed\\b|"],
    ["Codex review: ", [push], "worth.mjs", '"Codex review"'],
    ["Plan review: ", [push], "worth.mjs", '"Plan review"'],
    ["Code review: ", [push], "worth.mjs", '"Code review"'],
    ["Result review: ", [push], "worth.mjs", '"Result review"'],
    ["Run failed: ", [push], "worth.mjs", "Run failed:/m"],
    ["<n> rounds, <m> readers.", ["skills/cold-read/SKILL.md"], "worth.mjs", "(\\d+) rounds?, "],
    // What the queue sends or prints, and the doc that says what to do on it.
    ["GitHub: plans/github/<n>.md.", [assistant], "plan-queue.mjs", "/^GitHub: \\S+\\.$/"],
    ["Daily: <the file>.", [assistant, handing], "plan-queue.mjs", "/^Daily: \\S+\\.$/"],
    ["Report: <path>.", [assistant, handing], "plan-queue.mjs", "/^Report: \\S+\\.$/"],
    ["Tokens: plans tokens.", [assistant, handing], "plan-queue.mjs", '"Tokens: plans tokens."'],
    ["Queue check", [assistant], "plan-queue.mjs", '"Queue check, for the assistant:"'],
    ["still queued for topic <", [landing], "plan-queue.mjs", "still queued for topic ${topic}"],
    [
      "Nothing else is queued for topic <",
      [landing],
      "plan-queue.mjs",
      "Nothing else is queued for",
    ],
    ["Small fixes, <", [landing, description], "plan-queue.mjs", "`Small fixes, ${words}`"],
    ["fixes-<yyyy-mm-dd>", [landing, description], "plan-queue.mjs", "`fixes-${date}`"],
    [`- [ ] ${OFFER_BOX}`, [github], "github-webhook.mjs", OFFER_BOX],
    // The headings the queue's own lines name, the log of what was decided for the owner,
    // and the words the edit-time line shares with the maker.
    ["## What crosses chats", [assistant], "plan-queue.mjs", '"What crosses chats"'],
    [
      "## What reaches you from GitHub",
      [assistant, github],
      "plan-queue.mjs",
      '"What reaches you from GitHub"',
    ],
    [
      "## A message from another project",
      ["agents/maker.md"],
      "plan-queue.mjs",
      '"A message from another project"',
    ],
    [
      "plans/decisions-taken.md",
      [assistant, after],
      "plan-queue.mjs",
      '"plans/decisions-taken.md"',
    ],
    [
      "a new screen or flow is asked about",
      ["agents/maker.md"],
      "catalogue-context.mjs",
      "a new screen or flow is asked about",
    ],
    // The commands an agent runs by name, and the review's two arguments.
    ["plans add plans/<topic>.md", [push], "plan-queue.mjs", 'word: "add"'],
    ["plans change plans/<x>.md", [assistant, handing], "plan-queue.mjs", 'word: "change"'],
    ["plans first plans/<topic>.md", [handing], "plan-queue.mjs", 'word: "first"'],
    ["plans topic plans/<", [landing], "plan-queue.mjs", 'word: "topic"'],
    ["`plans fixes`", [landing, description], "plan-queue.mjs", 'word: "fixes"'],
    ["plans reviews <start> plans/<topic>.md", [push], "plan-queue.mjs", 'word: "reviews"'],
    ["`plans worth`", [handing], "plan-queue.mjs", 'word: "worth"'],
    ["`plans numbers`", [handing], "plan-queue.mjs", 'word: "numbers"'],
    ["plans hold ", [landing, github], "plan-queue.mjs", 'word: "hold"'],
    ["codex-review.sh <start> <file>", [push], "codex-review.sh", "<base-ref> <out-file>"],
    // The issue's labels, by the listener.
    ["status: planning", [github], "github-webhook.mjs", '"status: planning"'],
    ["status: ready", [github, executor], "github-webhook.mjs", '"status: ready"'],
    // What the setup writes: headings, keys and files the queue reads.
    ["## Pull requests", ["skills/setup/SKILL.md"], "project.mjs", "/^## Pull requests"],
    ["## Issues", ["skills/setup/SKILL.md"], "plan-queue.mjs", "/^## Issues"],
    ["`deny` key", ["skills/setup/SKILL.md"], "project.mjs", "front.deny"],
    ["deniedMcpServers", ["skills/setup/SKILL.md"], "plan-queue.mjs", "settings.deniedMcpServers"],
    [
      ".claude/settings.local.json",
      ["skills/setup/SKILL.md"],
      "plan-queue.mjs",
      '".claude/settings.local.json"',
    ],
    // The project file's keys, in the handbook's example of one.
    ["land: ", ["docs/workflow.md"], "project.mjs", "front.land"],
    ["timezone: ", ["docs/workflow.md"], "project.mjs", "timezoneOf("],
    ["reviews: ", ["docs/workflow.md"], "project.mjs", "front.reviews"],
    ["sensitive: ", ["docs/workflow.md"], "project.mjs", "front.sensitive"],
    ["daily: ", ["docs/workflow.md"], "project.mjs", "dailyOf("],
    ["reports: ", ["docs/workflow.md"], "project.mjs", "front.reports"],
  ])("%s, in the docs and in the script that knows it", (line, files, script, words) => {
    expect(readFileSync(join(scripts, script), "utf8"), script).toContain(words);
    for (const file of files) expect(flat(file), file).toContain(line);
  });
});

describe("a brief or a plan is a prompt", () => {
  const plugin = new URL("../plugins/workflow/", import.meta.url).pathname;
  const agent = (name: string) => readFileSync(join(plugin, "agents", `${name}.md`), "utf8");
  const PARTS = ["What was asked", "Decided", "Done when", "Where to look"];

  // Structure: the headings a brief is written and read by, and the example's length.
  it("the docs' example brief has the four parts in order as its headings", () => {
    const docs = readFileSync(join(plugin, "docs", "workflow.md"), "utf8");
    const example = [...docs.matchAll(/^```\n([\s\S]*?)\n```$/gm)]
      .map((m) => m[1])
      .find((block) => /^## What was asked/m.test(block))!;
    const headings = [...example.matchAll(/^## (.+)$/gm)].map((m) => m[1].replace(/,.*/, ""));
    // Decided is left out of a brief when nothing is settled; the rest are always there.
    expect(headings).toEqual(PARTS.filter((part) => headings.includes(part)));
    for (const part of ["What was asked", "Done when", "Where to look"])
      expect(headings).toContain(part);
    // No longer than the brief it rewrites (1,917 characters).
    expect(example.length).toBeLessThanOrEqual(1917);
  });

  // The section an executor checks a plan by, in the files that write one.
  it("the assistant's brief and short plan each hold Done when and the Follows line", () => {
    // Both templates are handing-on.md's.
    const text = readFileSync(join(plugin, "docs", "handing-on.md"), "utf8");
    const blocks = [...text.matchAll(/```\n(\s*# <Title[\s\S]*?)```/g)].map((m) => m[1]);
    const brief = blocks.find((b) => b.includes("Brief for the planner"))!;
    const short = blocks.find((b) => b.includes("Short plan, <date>"))!;
    for (const block of [brief, short]) {
      expect(block).toMatch(/^ *## Done when$/m);
      // The line `plans start` records, with the causes it takes.
      expect(block).toContain("Follows: plans/<x>.md, <review | run | later | owner>.");
    }
    const order = (block: string) =>
      PARTS.map((part) => block.search(new RegExp(`^ *## ${part}`, "m"))).filter((i) => i >= 0);
    expect(order(brief)).toHaveLength(4);
    expect(order(brief)).toEqual([...order(brief)].sort((a, b) => a - b));
  });

  // The same section, in the planner's file.
  it("the planner's shape names Done when", () => {
    const text = agent("planner");
    const shape = /^## The plan's shape\n[\s\S]*?(?=^## )/m.exec(text)![0];
    expect(shape).toMatch(/^\d+\. \*\*Done when\*\*/m);
  });
});

describe("the catalogue's tier check", () => {
  it("finds a rule without its tier and passes one with each of the three", () => {
    const text = `# Buttons

- **Icon buttons carry a tooltip.** (Javi, 3 September)
- **Load more sits under the feed.** (as GitHub does, 10 October) The reason.
- **Keys are drawn as a grid,
  four to a row.** (the agent's choice, 11 October)
- **A button with no tier.** It says why.
- ~~**A struck rule.**~~ (retired)
`;
    expect(untiered(text)).toEqual(["**A button with no tier.** It says why."]);
    // An entry at the retired tier has its tier and date: its fault is its own kind.
    expect(agentsChoice(text)).toEqual([
      "**Keys are drawn as a grid, four to a row.** (the agent's choice, 11 October)",
    ]);
    expect(
      untiered("- **A rule.** (Mary Jane, 27 October)\n- **Another.** (José, 2 May)\n"),
    ).toEqual([]);
  });
});

describe("the writing plugin", () => {
  const top = new URL("../", import.meta.url).pathname;
  const skills = join(top, "plugins", "writing", "skills");
  const SKILLS = ["review", "edit", "draft", "proof", "sources", "figures"];
  const front = (name: string) =>
    /^---\n([\s\S]*?)\n---/.exec(readFileSync(join(skills, name, "SKILL.md"), "utf8"))?.[1] ?? "";

  it("is the marketplace's second plugin", () => {
    const market = JSON.parse(
      readFileSync(join(top, ".claude-plugin", "marketplace.json"), "utf8"),
    );
    expect(market.plugins.map((p: { name: string }) => p.name)).toEqual(["workflow", "writing"]);
    const manifest = JSON.parse(
      readFileSync(join(top, "plugins", "writing", ".claude-plugin", "plugin.json"), "utf8"),
    );
    expect(manifest.name).toBe("writing");
  });

  it("has six skills, each with a name, a description and paths; review and proof fork", () => {
    for (const name of SKILLS) {
      const head = front(name);
      expect(head, name).toMatch(new RegExp(`^name: ${name}$`, "m"));
      expect(head, name).toMatch(/^description: \S/m);
      expect(head, name).toMatch(/^paths:/m);
      expect(/^context: fork$/m.test(head), name).toBe(name === "review" || name === "proof");
    }
  });

  it("has every reference file a skill names, and each skill under 500 lines", () => {
    for (const name of SKILLS) {
      const text = readFileSync(join(skills, name, "SKILL.md"), "utf8");
      expect(text.split("\n").length, name).toBeLessThan(500);
      for (const [, file] of text.matchAll(/\]\(([\w-]+\.md)\)/g))
        expect(existsSync(join(skills, name, file)), `${name}/${file}`).toBe(true);
    }
    const names = (name: string) =>
      [...readFileSync(join(skills, name, "SKILL.md"), "utf8").matchAll(/\]\(([\w-]+\.md)\)/g)].map(
        (m) => m[1],
      );
    expect(names("review")).toEqual(["semantic-review.md", "narrative-and-pedagogy.md"]);
    expect(names("edit")).toEqual(["copyedit-and-grammar.md", "latex-style.md"]);
    expect(names("draft")).toEqual(["prose-drafting.md"]);
  });

  it("names no person's note commands but in the one example sentence", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
      );
    for (const file of walk(join(top, "plugins", "writing"))) {
      const lines = readFileSync(file, "utf8")
        .split("\n")
        .filter((line) => /JaviAI|\\javi\b/.test(line));
      for (const line of lines) expect(line, file).toContain("note: \\JaviAI");
    }
  });
});

describe("the catalogue follow-up", () => {
  it("accepts ISO dates, per and observed-in tiers, and an id", () => {
    expect(
      untiered(`- \`a\` **One.** (Javi, 2026-10-21)
- **Two.** (per Wheeler, 3 October) [S1] why.
- \`c\` **Three.** (observed in Limits deck, 2026-10-21)
- \`d\` **No tier.**
`),
    ).toEqual(["`d` **No tier.**"]);
  });

  it("reads inherits, tools, mcp and a file catalogue", () => {
    const root = dir("keys-");
    mkdirSync(join(root, ".claude"));
    writeFileSync(
      join(root, ".claude", "workflow.md"),
      `---\nname: Talk\ncatalogue: _talk/decisions.md\ninherits:\n  - ../.claude/decisions\ntools:\n  - "mcp__p__ppt_set_.*"\nmcp:\n  - ../.ppt/mcp.json\n---\n`,
    );
    expect(project(root)).toMatchObject({
      catalogue: "_talk/decisions.md",
      inherits: ["../.claude/decisions"],
      tools: ["mcp__p__ppt_set_.*"],
      mcp: ["../.ppt/mcp.json"],
    });
  });

  /** A project with a catalogue of three files: one untiered entry, one duplicate id, one clean. */
  const linted = (clean = false) => {
    const root = dir("check-");
    mkdirSync(join(root, ".claude"));
    mkdirSync(join(root, "decisions"));
    writeFileSync(
      join(root, ".claude", "workflow.md"),
      "---\nname: Check\ncatalogue: decisions\n---\n",
    );
    writeFileSync(join(root, "decisions", "a.md"), "- `x` **One.** (Javi, 2026-10-21)\n");
    if (!clean) {
      writeFileSync(join(root, "decisions", "b.md"), "- `x` **Two.** (Javi, 2026-10-21)\n");
      writeFileSync(
        join(root, "decisions", "c.md"),
        "- **No tier.**\n- **Bare choice.** (the agent's choice, 2026-10-21)\n- **Reasoned choice.** (the agent's choice, 2026-10-21, Gmail differs)\n",
      );
    }
    return root;
  };
  const plansIn = (root: string, args: string[]) => {
    try {
      return {
        out: execFileSync("node", [join(scripts, "plan-queue.mjs"), ...args], {
          encoding: "utf8",
          env: { ...process.env, CLAUDE_PROJECT_DIR: root, WORKFLOW_LIVE: "[]" },
        }),
        code: 0,
      };
    } catch (error) {
      const e = error as { stdout: string; status: number };
      return { out: e.stdout, code: e.status };
    }
  };

  it("plans check prints each fault and exits 1, and reports none on a clean catalogue", () => {
    const bad = plansIn(linted(), ["check"]);
    expect(bad.code).toBe(1);
    expect(bad.out).toContain("decisions/c.md: no tier and date: **No tier.**");
    expect(bad.out).toContain("id x is used twice in decisions");
    expect(bad.out).toContain(
      "decisions/c.md: the agent's choice, retired: **Bare choice.** (the agent's choice, 2026-10-21)",
    );
    expect(bad.out).toContain(
      "decisions/c.md: the agent's choice, retired: **Reasoned choice.** (the agent's choice, 2026-10-21, Gmail differs)",
    );
    expect(bad.out).toContain("5 entries in 3 files, 4 faults.");
    const good = plansIn(linted(true), ["check"]);
    expect(good).toMatchObject({ code: 0 });
    expect(good.out).toContain("1 entries in 1 file, no faults.");
  });

  it("plans check reads a catalogue's README: an entry at the retired tier there is a fault", () => {
    const root = linted(true);
    writeFileSync(
      join(root, "decisions", "README.md"),
      "# Decisions\n\nThe rules for everywhere.\n\n- **Everywhere.** (the agent's choice, 2026-10-21)\n",
    );
    const bad = plansIn(root, ["check"]);
    expect(bad.code).toBe(1);
    expect(bad.out).toContain(
      "decisions/README.md: the agent's choice, retired: **Everywhere.** (the agent's choice, 2026-10-21)",
    );
    expect(bad.out).toContain("2 entries in 2 files, 1 fault.");
  });

  it("plans check lints deny: an agent the plugin has not, a pattern that is no regular expression or no MCP name", () => {
    const root = linted(true);
    const file = (deny: string) =>
      writeFileSync(
        join(root, ".claude", "workflow.md"),
        `---\nname: Check\ncatalogue: decisions\n${deny}---\n`,
      );
    file('deny:\n  gardener:\n    - "mcp__lab__.*"\n  assistant:\n    - "mcp__["\n    - Bash\n');
    const bad = plansIn(root, ["check"]);
    expect(bad.code).toBe(1);
    expect(bad.out.split("\n").slice(0, 3)).toEqual([
      "deny: gardener is no agent of the plugin (assistant, cold-reader, executor, maker, planner, result-reviewer, reviewer)",
      "deny: assistant: mcp__[ is not a regular expression",
      "deny: assistant: Bash names no MCP tool (mcp__<server>__<tool>); deny watches MCP calls only",
    ]);
    file('deny:\n  - "mcp__lab__.*"\n');
    const flat = plansIn(root, ["check"]);
    expect(flat.code).toBe(1);
    expect(flat.out).toContain(
      "deny: names no agent; each agent's name goes on a line of its own under deny, its patterns under it",
    );
    file('deny:\n  workflow:assistant:\n    - "mcp__lab__.*"\n');
    expect(plansIn(root, ["check"]).out).toContain(
      "deny: workflow:assistant is no agent of the plugin (assistant, cold-reader, executor, maker, planner, result-reviewer, reviewer)",
    );
    file('deny:\n  assistant:\n    - "mcp__server__write_.*"\n');
    const good = plansIn(root, ["check"]);
    expect(good).toMatchObject({ code: 0 });
    expect(good.out).toBe("1 entries in 1 file, no faults.\n");
  });

  /** The check's output on a project whose frontmatter adds `deny`. */
  const checkWith = (deny: string) => {
    const root = linted(true);
    writeFileSync(
      join(root, ".claude", "workflow.md"),
      `---\nname: Check\ncatalogue: decisions\n${deny}---\n`,
    );
    return plansIn(root, ["check"]);
  };
  /** The deny hook on a project whose frontmatter adds `deny`: its stdout. */
  const hookWith = (deny: string, mode: string, input: object) => {
    const root = dir("hook-");
    mkdirSync(join(root, ".claude"));
    writeFileSync(join(root, ".claude", "workflow.md"), `---\nname: Lab\n${deny}---\n`);
    return execFileSync("node", [join(scripts, "tool-denials.mjs"), mode], {
      input: JSON.stringify(input),
      encoding: "utf8",
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    });
  };

  it("an agent with its pattern on one line is read", () => {
    const root = dir("deny-");
    mkdirSync(join(root, ".claude"));
    writeFileSync(
      join(root, ".claude", "workflow.md"),
      '---\ndeny:\n  assistant: "mcp__lab__.*"   # the owner\'s chat\n  planner:\n    - mcp__x__.*\n---\n',
    );
    expect(project(root).deny).toEqual({ assistant: ["mcp__lab__.*"], planner: ["mcp__x__.*"] });
    const bad = checkWith('deny:\n  assistant "mcp__lab__.*"\n');
    expect(bad.code).toBe(1);
    expect(bad.out.split("\n")[0]).toBe(
      'deny: line 5 is not read: assistant "mcp__lab__.*" (an agent is "name:" with its patterns under it, or "name: pattern")',
    );
  });

  it("a mis-indented item is reported", () => {
    // At the agent's indent, an item is the agent's, as YAML reads it.
    const root = dir("deny-");
    mkdirSync(join(root, ".claude"));
    writeFileSync(
      join(root, ".claude", "workflow.md"),
      '---\ndeny:\n    assistant:\n    - "mcp__a__.*"\n  - "mcp__b__.*"\n---\n',
    );
    expect(project(root).deny).toEqual({ assistant: ["mcp__a__.*"] });
    const bad = checkWith(
      'deny:\n    assistant:\n    - "mcp__a__.*"\n  - "mcp__b__.*"\n- "mcp__c__.*"\n',
    );
    expect(bad.code).toBe(1);
    expect(bad.out.split("\n").slice(0, 2)).toEqual([
      'deny: line 7 is not read: - "mcp__b__.*" (an item goes under its agent\'s name, indented as deep or deeper)',
      'deny: line 8 is not read: - "mcp__c__.*" (an item goes under its agent\'s name, indented as deep or deeper)',
    ]);
  });

  it("a pattern cannot escape the anchors", () => {
    expect(matches(["mcp__a)|(.*"], "Bash")).toBe(false);
    expect(matches(["mcp__a)|(.*"], "mcp__a")).toBe(false);
    expect(matches(["mcp__a__(x|y)"], "mcp__a__y")).toBe(true);
    const bad = checkWith('deny:\n  assistant:\n    - "mcp__a)|(.*"\n');
    expect(bad.code).toBe(1);
    expect(bad.out.split("\n")[0]).toBe("deny: assistant: mcp__a)|(.* is not a regular expression");
  });

  it("a connector named alone denies its every tool", () => {
    const deny = 'deny:\n  assistant:\n    - "mcp__(claude_ai_)?lab"\n';
    for (const tool_name of ["mcp__claude_ai_lab__delete", "mcp__lab__delete"])
      expect(hookWith(deny, "tool", { agent_type: "workflow:assistant", tool_name })).toContain(
        '"permissionDecision":"deny"',
      );
    expect(
      hookWith(deny, "tool", { agent_type: "workflow:assistant", tool_name: "mcp__labs__x" }),
    ).toBe("");
    const bad = checkWith(deny);
    expect(bad.code).toBe(1);
    expect(bad.out.split("\n")[0]).toBe(
      "deny: assistant: mcp__(claude_ai_)?lab names a connector, not a tool: write `mcp__(claude_ai_)?lab__.*`",
    );
  });

  it("a connector named alone is read at its start only, between anchors, in an alternation", () => {
    const denied = (pattern: string, tool_name: string) =>
      hookWith(`deny:\n  assistant:\n    - "${pattern}"\n`, "tool", {
        agent_type: "workflow:assistant",
        tool_name,
      }).includes('"permissionDecision":"deny"');
    // An `mcp__` inside a server's name is no start: this names a tool.
    expect(denied("mcp__github_mcp__delete", "mcp__github_mcp__delete")).toBe(true);
    expect(denied("mcp__github_mcp__delete", "mcp__github_mcp__delete__x")).toBe(false);
    expect(denied("^mcp__lab$", "mcp__lab__x")).toBe(true);
    expect(denied("mcp__a|mcp__b__c", "mcp__a__x")).toBe(true);
    expect(denied("mcp__a|mcp__b__c", "mcp__b__c")).toBe(true);
    expect(denied("mcp__a|mcp__b__c", "mcp__b__d")).toBe(false);
    expect(checkWith('deny:\n  assistant:\n    - "mcp__github_mcp__delete"\n').code).toBe(0);
    expect(checkWith('deny:\n  assistant:\n    - "^mcp__lab$"\n').out.split("\n")[0]).toBe(
      "deny: assistant: ^mcp__lab$ names a connector, not a tool: write `^mcp__lab__.*$`",
    );
  });

  it("an agent named twice keeps both lists; a flow list or an empty agent is reported", () => {
    const root = dir("deny-");
    mkdirSync(join(root, ".claude"));
    writeFileSync(
      join(root, ".claude", "workflow.md"),
      "---\ndeny:\n  executor: mcp__a__x\n  executor: mcp__b__y\n---\n",
    );
    expect(project(root).deny).toEqual({ executor: ["mcp__a__x", "mcp__b__y"] });
    const flow = checkWith("deny:\n  executor: [mcp__a__x, mcp__b__y]\n");
    expect(flow.code).toBe(1);
    expect(flow.out.split("\n")[0]).toBe(
      'deny: line 5 is not read: executor: [mcp__a__x, mcp__b__y] (an agent is "name:" with its patterns under it, or "name: pattern")',
    );
    expect(checkWith("deny:\n  executor:\n").out.split("\n")[0]).toBe(
      "deny: executor: no pattern under it, so it denies nothing",
    );
  });

  it("an alternation passes the lint", () => {
    expect(checkWith('deny:\n  assistant:\n    - "(mcp__a|mcp__b)__.*"\n')).toMatchObject({
      code: 0,
    });
    expect(checkWith('deny:\n  assistant:\n    - "mcp__(a|b)__.*"\n')).toMatchObject({ code: 0 });
    const bad = checkWith('deny:\n  assistant:\n    - "(Bash|Read)"\n');
    expect(bad.out.split("\n")[0]).toBe(
      "deny: assistant: (Bash|Read) names no MCP tool (mcp__<server>__<tool>); deny watches MCP calls only",
    );
  });

  it("the deny key is parsed once", () => {
    // The lint reads the project it is handed, not the file under the root.
    const root = dir("deny-");
    mkdirSync(join(root, ".claude"));
    writeFileSync(join(root, ".claude", "workflow.md"), '---\ndeny:\n  - "mcp__lab__.*"\n---\n');
    expect(checkDeny(project(root), ["assistant"])).toEqual([
      "deny: names no agent; each agent's name goes on a line of its own under deny, its patterns under it",
    ]);
  });

  it("another plugin's agent of the same name is not held to these lists", () => {
    const deny = 'deny:\n  assistant:\n    - "mcp__lab__.*"\n';
    const call = (agent_type: string) =>
      hookWith(deny, "tool", { agent_type, tool_name: "mcp__lab__delete" });
    expect(call("other:assistant")).toBe("");
    expect(call("workflow:assistant")).toContain('"permissionDecision":"deny"');
    expect(call("assistant")).toContain('"permissionDecision":"deny"');
  });

  it("plans check reads an override ending a sentence, and faults a catalogue that is not there", () => {
    const root = dir("override-");
    mkdirSync(join(root, ".claude"));
    mkdirSync(join(root, "ws", "decisions"), { recursive: true });
    mkdirSync(join(root, "_talk"));
    writeFileSync(join(root, "ws", "decisions", "title.md"), "- `x` **One.** (Javi, 2026-10-21)\n");
    writeFileSync(
      join(root, "_talk", "decisions.md"),
      "- `x` **Mine.** (Javi, 2026-10-22) overrides title#x.\n",
    );
    const file = (extra: string) =>
      writeFileSync(
        join(root, ".claude", "workflow.md"),
        `---\nname: O\ncatalogue: _talk/decisions.md\ninherits:\n  - ws/decisions\n${extra}---\n`,
      );
    file("");
    expect(plansIn(root, ["check"])).toMatchObject({ code: 0 });
    file("  - gone/decisions\n");
    const missing = plansIn(root, ["check"]);
    expect(missing.code).toBe(1);
    expect(missing.out).toContain("gone/decisions: no such catalogue");
  });

  it("plans chat --dry prints the maker's command with the project's mcp and inherits", () => {
    const root = dir("chat-");
    mkdirSync(join(root, ".claude"));
    writeFileSync(
      join(root, ".claude", "workflow.md"),
      "---\nname: Talk\nform: compact\ninherits:\n  - ../ws/decisions\nmcp:\n  - .ppt/mcp.json\n---\n",
    );
    const { out } = plansIn(root, ["chat", "--dry", "Change slide 3"]);
    expect(out).toContain('"--agent" "workflow:maker" "--effort" "high" "Change slide 3"');
    expect(out).toContain(`"--mcp-config" "${join(root, ".ppt", "mcp.json")}"`);
    expect(out).not.toContain("--strict-mcp-config");
    expect(out).toContain(`"--add-dir" "${join(root, "..", "ws", "decisions")}"`);
    expect(out).toContain('"Change slide 3"');
    // The several-value flags come first, so the owner's words follow a flag of one value.
    expect(out.indexOf('"--agent"')).toBeGreaterThan(out.lastIndexOf('"--add-dir"'));
    expect(out.trim().endsWith('"Change slide 3"')).toBe(true);
  });
});

describe("the setup interview", () => {
  it("reads reviews, defaulting by form, and the starter names the key", () => {
    const at = (front: string) => {
      const root = dir("reviews-");
      mkdirSync(join(root, ".claude"));
      writeFileSync(join(root, ".claude", "workflow.md"), `---\nname: R\n${front}---\n`);
      return project(root).reviews;
    };
    expect(at("")).toEqual(["plan", "code-review", "codex", "result"]);
    expect(at("form: compact\n")).toEqual([]);
    expect(at("reviews:\n  - code-review\n")).toEqual(["code-review"]);
    const fresh = dir("reviews-init-");
    init(fresh);
    expect(readFileSync(join(fresh, ".claude", "workflow.md"), "utf8")).toContain(
      '# reviews:               the reviews before a push, any of plan, code-review, codex, result or a plugin skill. With no reviews key: plan, code-review, codex and result; the result review runs only where the plan asks for it by a line beginning "Result review:", and of the other three a small build runs the plan review alone',
    );
  });

  // Structure: the skill's frontmatter, and the table's columns.
  it("has the setup skill at fable, and the kinds table's five rows of eight columns", () => {
    const skill = new URL("../plugins/workflow/skills/setup/", import.meta.url).pathname;
    const text = readFileSync(join(skill, "SKILL.md"), "utf8");
    expect(text).toMatch(/^model: fable$/m);
    const rows = readFileSync(join(skill, "kinds.md"), "utf8")
      .split("\n")
      .filter((line) => line.startsWith("| ") && !/^\| (Kind|---)/.test(line));
    expect(rows.map((r) => r.split("|")[1].trim())).toEqual([
      "Web app or service",
      "Paper",
      "Talk",
      "Personal tool or script",
      "Something else",
    ]);
    for (const row of rows) expect(row.split("|").length - 2, row).toBe(8);
    // No kind is recommended a reading tool.
    for (const row of rows) expect(row.split("|")[7].trim(), row).toBe("none");
    // Every kind recommends its connectors: a "Connectors" column, filled in every row.
    const header = readFileSync(join(skill, "kinds.md"), "utf8")
      .split("\n")
      .find((line) => line.startsWith("| Kind |"));
    expect(header?.split("|")[8].trim()).toBe("Connectors");
    for (const row of rows) expect(row.split("|")[8].trim(), row).not.toBe("");
  });

  it("has the setup name no token and no connector of the owner's", () => {
    const skills = new URL("../plugins/workflow/skills/", import.meta.url).pathname;
    const text = readFileSync(join(skills, "setup", "SKILL.md"), "utf8");
    // No sentence: a secret or an owner's own connector may be in no tracked file.
    expect(text).not.toMatch(
      /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/,
    );
    // No connector of the owner's is named in a skill or an agent file (CLAUDE.md: nothing
    // from a project is in the plugin); the public check covers the rest.
    const agents = new URL("../plugins/workflow/agents/", import.meta.url).pathname;
    const named = [
      ...(readdirSync(skills, { recursive: true }) as string[]).map((path) => join(skills, path)),
      ...readdirSync(agents).map((path) => join(agents, path)),
    ]
      .filter((path) => path.endsWith(".md"))
      .filter((path) => /homelab/i.test(readFileSync(path, "utf8")));
    expect(named).toEqual([]);
  });

  it("passes the project's mcp to a started chat", () => {
    const root = dir("start-mcp-");
    execFileSync("git", ["init", "-q"], { cwd: root, stdio: "ignore" });
    mkdirSync(join(root, ".claude"));
    writeFileSync(
      join(root, ".claude", "workflow.md"),
      "---\nname: M\nbranch: test\nmcp:\n  - .mcp/server.json\n---\n",
    );
    const out = execFileSync(
      "node",
      [join(scripts, "plan-queue.mjs"), "start", "--dry", "plans/x.md"],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: root,
          WORKFLOW_LIVE: "[]",
          WORKFLOW_STARTS_LOG: join(root, ".claude", "starts.log"),
          WORKFLOW_USAGE_FILE: join(root, ".claude", "usage.json"),
        },
      },
    );
    expect(out).toContain(
      `Would run: claude "--mcp-config" "${join(root, ".mcp", "server.json")}" "--add-dir" "${join(root, "plans")}" "--settings" "${join(root, ".claude", "executor.1.settings.json")}" "--bg"`,
    );
  });
});

describe("a pull request stacked only on one it cannot be built without", () => {
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
  };
  // The repository the three tests below build on, its parent `p` (P1, P2 at
  // `head`) not yet landed on `b`, its topic `t` from P1.
  const repo = (cwd: string) => {
    const git = (...args: string[]) =>
      spawnSync("git", args, { cwd, env, encoding: "utf8", input: "" });
    const ok = (...args: string[]) => {
      const run = git(...args);
      expect(run.status, `git ${args.join(" ")}: ${run.stderr}`).toBe(0);
      return run.stdout.trim();
    };
    const edit = (from: string, to: string) => {
      const file = join(cwd, "f");
      const lines = readFileSync(file, "utf8").split("\n");
      lines[lines.indexOf(from)] = to;
      writeFileSync(file, lines.join("\n"));
    };
    const commit = (message: string) => {
      ok("add", "-A");
      ok("commit", "-q", "-m", message);
      return ok("rev-parse", "HEAD");
    };
    // The paragraph's two checks: the squash's tree is the parent merged into the branch
    // before it, and its change is the parent's whole change.
    const sameTree = (merge: string, head: string) =>
      ok("merge-tree", "--write-tree", `${merge}^`, head).split("\n")[0] ===
      ok("rev-parse", `${merge}^{tree}`);
    const patchId = (from: string, to: string, context: string) =>
      spawnSync("git", ["patch-id", "--stable"], {
        cwd,
        env,
        encoding: "utf8",
        input: ok("diff", context, from, to) + "\n",
      }).stdout.split(" ")[0];
    const squashAlone = (merge: string, head: string, context = "-U0") =>
      patchId(`${merge}^`, merge, context) ===
      patchId(ok("merge-base", `${merge}^`, head), head, context);
    ok("init", "-q", "-b", "b");
    writeFileSync(join(cwd, "f"), "1 2 3 4 5 6 7 8 9 10".split(" ").join("\n") + "\n");
    commit("B");
    ok("switch", "-q", "-c", "p");
    edit("3", "P3");
    writeFileSync(join(cwd, "g"), "g\n");
    commit("P1");
    ok("switch", "-q", "-c", "t");
    edit("P3", "P3 T");
    edit("8", "T8");
    commit("T1");
    ok("switch", "-q", "p");
    edit("5", "P5");
    const head = commit("P2");
    ok("switch", "-q", "b");
    // Codex C5: a line the branch changes within the parent's diff context.
    edit("1", "O1");
    edit("10", "O10");
    writeFileSync(join(cwd, "h"), "h\n");
    commit("O1");
    return { git, ok, edit, commit, sameTree, squashAlone, head };
  };

  // The four merges, run by git.
  it("a squash-merged parent's work comes in once", () => {
    const { git, ok, edit, commit, sameTree, squashAlone, head } = repo(dir("squash-"));
    ok("merge", "-q", "--squash", "p");
    const squash = commit("S");
    edit("O1", "O1x");
    commit("O2");
    // Merged plainly, the branch conflicts in f.
    ok("switch", "-q", "-c", "plain", "t");
    expect(git("merge", "--no-edit", "b").status).not.toBe(0);
    expect(ok("diff", "--name-only", "--diff-filter=U")).toBe("f");
    ok("merge", "--abort");
    // The three checks read as the paragraph says.
    ok("switch", "-q", "t");
    expect(git("merge-base", "--is-ancestor", squash, "b").status).toBe(0);
    expect(git("merge-base", "--is-ancestor", squash, "HEAD").status).not.toBe(0);
    expect(git("merge-base", "--is-ancestor", head, "b").status).not.toBe(0);
    expect(sameTree(squash, head)).toBe(true);
    expect(squashAlone(squash, head)).toBe(true);
    // With git's three lines of context, the branch's line 1 makes the two ids differ.
    expect(squashAlone(squash, head, "-U3")).toBe(false);
    // The four merges, in order, each exiting 0.
    ok("merge", "--no-edit", "-m", "Merge #1's head into t", head);
    ok("merge", "--no-edit", "-m", "Merge b before #1 into t", `${squash}^`);
    ok(
      "merge",
      "--no-edit",
      "-s",
      "ours",
      "-m",
      "Merge #1's squash into t, its work here already",
      squash,
    );
    ok("merge", "--no-edit", "-m", "Merge origin/b into t", "b");
    expect(ok("show", "t:f").split("\n").join(" ")).toBe("O1x 2 P3 T 4 P5 6 7 T8 9 O10");
    expect(ok("show", "t:g")).toBe("g");
    expect(ok("show", "t:h")).toBe("h");
    expect(ok("diff", "b", "t", "--stat")).toMatch(/^f \| \d+ [+-]+\n 1 file changed/);

    // The parent landed as two cherry-picked commits: the tree check still holds for the last
    // one, its first commit's change merging cleanly, and the patch-id check does not.
    const two = repo(dir("cherry-"));
    two.ok("cherry-pick", `${two.head}^`, two.head);
    const last = two.ok("rev-parse", "HEAD");
    expect(two.sameTree(last, two.head)).toBe(true);
    expect(two.squashAlone(last, two.head)).toBe(false);
  });

  // A parent that landed otherwise is merged with its head as the base, by
  // merge-tree, an `ours` merge, a restore and a commit.
  it("a rebase-merged parent's work comes in once", () => {
    const message = "Merge origin/b into t, with #1's head as base";
    const withBase = (at: ReturnType<typeof repo>) => {
      const run = at.git(
        "merge-tree",
        "--write-tree",
        "--name-only",
        `--merge-base=${at.head}`,
        "HEAD",
        "b",
      );
      at.ok("merge", "-s", "ours", "--no-commit", "-m", message, "-m", "Co-Authored-By: T", "b");
      at.ok(
        "restore",
        `--source=${run.stdout.split("\n")[0]}`,
        "--staged",
        "--worktree",
        "--",
        ":/",
      );
      return run;
    };
    const one = dir("rebase-");
    const first = repo(one);
    const { git, ok, edit, commit, squashAlone, head } = first;
    ok("switch", "-q", "t");
    ok("mv", "g", "g2");
    commit("T2");
    ok("switch", "-q", "b");
    ok("cherry-pick", `${head}^`, head);
    const last = ok("rev-parse", "HEAD");
    edit("O1", "O1x");
    commit("O2");
    expect(squashAlone(last, head)).toBe(false);
    // The fault: merged plainly, git's base has no g, so the branch's g comes back beside g2,
    // and the branch's side of f is not the parent's head.
    ok("switch", "-q", "-c", "plain", "t");
    ok("merge", "--no-edit", head);
    expect(git("merge", "--no-edit", "b").status).not.toBe(0);
    expect(ok("diff", "--name-only", "--diff-filter=U")).toBe("f");
    expect(ok("ls-files", "g", "g2")).toBe("g\ng2");
    expect(ok("show", "b:f")).not.toBe(ok("show", `${head}:f`));
    ok("merge", "--abort");
    // With the parent's head as base: the rename is a rename, and the topic is its own work.
    ok("switch", "-q", "t");
    ok("merge", "--no-edit", "-m", "Merge #1's head into t", head);
    expect(withBase(first).status).toBe(0);
    ok("add", "-u");
    expect(git("diff", "--cached", "--check").stdout).not.toContain("leftover conflict marker");
    ok("commit", "--no-edit");
    expect(readFileSync(join(one, "f"), "utf8").trim().split("\n").join(" ")).toBe(
      "O1x 2 P3 T 4 P5 6 7 T8 9 O10",
    );
    expect(ok("ls-tree", "-r", "--name-only", "t")).toBe("f\ng2\nh");
    expect(ok("diff", "--name-status", "-M", "b", "t")).toBe("M\tf\nR100\tg\tg2");
    expect(ok("log", "-1", "--format=%s")).toBe(message);
    expect(ok("log", "-1", "--format=%P").split(" ")[1]).toBe(ok("rev-parse", "b"));
    // The next merge of the branch is a plain one.
    ok("switch", "-q", "b");
    writeFileSync(join(one, "k"), "k\n");
    commit("O3");
    ok("switch", "-q", "t");
    ok("merge", "--no-edit", "b");

    // The branch and the topic changed line 8: the merge names f, leaves its markers to settle,
    // and is backed out whole when left unsettled.
    const other = dir("rebase-conflict-");
    const two = repo(other);
    two.ok("cherry-pick", `${two.head}^`, two.head);
    two.edit("8", "O8");
    two.commit("O2");
    two.ok("switch", "-q", "t");
    const before = two.ok("rev-parse", "HEAD");
    // /code-review: an untracked file of the worktree is neither removed nor committed.
    writeFileSync(join(other, "local.env"), "x\n");
    two.ok("merge", "--no-edit", "-m", "Merge #1's head into t", two.head);
    const mid = two.ok("rev-parse", "HEAD");
    const run = withBase(two);
    expect(run.status).toBe(1);
    expect(run.stdout.split("\n")[1]).toBe("f");
    expect(two.git("diff", "--cached", "--check").stdout).toContain("leftover conflict marker");
    writeFileSync(join(other, "f"), readFileSync(join(other, "f"), "utf8") + "more\n");
    expect(two.git("merge", "--abort").status).not.toBe(0);
    two.ok("add", "-u");
    two.ok("merge", "--abort");
    expect(two.ok("rev-parse", "HEAD")).toBe(mid);
    expect(two.ok("status", "--short")).toBe("?? local.env");
    two.ok("reset", "--keep", before);
    expect(two.ok("rev-parse", "HEAD")).toBe(before);
    // Done again and settled from the plans, the topic's T8 kept.
    two.ok("merge", "--no-edit", "-m", "Merge #1's head into t", two.head);
    withBase(two);
    writeFileSync(join(other, "f"), "O1 2 P3 T 4 P5 6 7 T8 9 O10".split(" ").join("\n") + "\n");
    two.ok("add", "-u");
    expect(two.git("diff", "--cached", "--check").stdout).not.toContain("conflict marker");
    two.ok("commit", "--no-edit");
    expect(two.ok("log", "-1", "--format=%P").split(" ")).toHaveLength(2);
    expect(two.ok("ls-tree", "-r", "--name-only", "HEAD")).toBe("f\ng\nh");
    expect(readFileSync(join(other, "local.env"), "utf8")).toBe("x\n");
  });

  // The recovery brings a squash-merged parent's work in by the four merges
  // before it compares the topic with the branch.
  it("a stacked topic left with no pull request is compared with its merged parent's work in", () => {
    const { git, ok, commit, sameTree, squashAlone, head } = repo(dir("recovery-"));
    ok("merge", "-q", "--squash", "p");
    const squash = commit("S");
    expect(sameTree(squash, head)).toBe(true);
    expect(squashAlone(squash, head)).toBe(true);
    const tree = ok("rev-parse", "b^{tree}");
    const compare = (topic: string) => git("merge-tree", "--write-tree", "b", topic);
    const fourMerges = (topic: string) => {
      ok("switch", "-q", topic);
      ok("merge", "--no-edit", "-m", `Merge #1's head into ${topic}`, head);
      ok("merge", "--no-edit", "-m", `Merge b before #1 into ${topic}`, `${squash}^`);
      ok("merge", "--no-edit", "-s", "ours", "-m", `Merge #1's squash into ${topic}`, squash);
      ok("merge", "--no-edit", "-m", `Merge origin/b into ${topic}`, "b");
    };
    // A topic that only deletes what the parent added reads as nothing as it stands.
    ok("switch", "-q", "-c", "d", head);
    ok("rm", "-q", "g");
    commit("D1");
    expect(compare("d").stdout.split("\n")[0]).toBe(tree);
    fourMerges("d");
    const deleted = compare("d");
    expect(deleted.status).toBe(0);
    expect(deleted.stdout.split("\n")[0]).not.toBe(tree);
    expect(ok("diff", "--name-status", "b", "d")).toBe("D\tg");
    // One that changed the parent's line 3 conflicts as it stands, and not once merged.
    expect(compare("t").status).toBe(1);
    fourMerges("t");
    const changed = compare("t");
    expect(changed.status).toBe(0);
    expect(changed.stdout.split("\n")[0]).not.toBe(tree);
    // One with nothing of its own still reads as nothing.
    ok("switch", "-q", "-c", "n", head);
    fourMerges("n");
    expect(compare("n").stdout.split("\n")[0]).toBe(tree);
  });
});

describe("the reuse ceiling and the reviewer", () => {
  it("reads land, push by default, and the starter names it", () => {
    const at = (front: string) => {
      const root = dir("land-");
      mkdirSync(join(root, ".claude"));
      writeFileSync(join(root, ".claude", "workflow.md"), `---\nname: R\n${front}---\n`);
      return project(root).land;
    };
    expect(at("")).toBe("push");
    expect(at("land: pull-request\n")).toBe("pull-request");
    expect(at("land: merge\n")).toBe("push");
    const fresh = dir("land-init-");
    init(fresh);
    expect(readFileSync(join(fresh, ".claude", "workflow.md"), "utf8")).toContain(
      "# land: pull-request    a pull request per topic, and one more for each day's small fixes (once that day's pull request is merged, the day's later small fixes get a new pull request); omit to push everything",
    );
    // The starter names the owner's time zone.
    expect(readFileSync(join(fresh, ".claude", "workflow.md"), "utf8")).toContain(
      "# timezone: Europe/Madrid   the project owner's time zone, by its name in the IANA time zone database: the day a small fix belongs to, and the date in the title of that day's pull request, are that zone's; omit to use the machine's clock",
    );
  });

  it("reads reuse per agent, the numbers used while a project has no history, 200k for an executor and 160k for a planner by default, and the starter names it", () => {
    const at = (front: string) => {
      const root = dir("reuse-");
      mkdirSync(join(root, ".claude"));
      writeFileSync(join(root, ".claude", "workflow.md"), `---\nname: R\n${front}---\n`);
      return project(root).reuse;
    };
    // The assistant's, where its chat is compacted; 180k until five compactions
    // are measured.
    const defaults = { executor: 200_000, planner: 160_000, assistant: 180_000 };
    expect(at("")).toEqual(defaults);
    expect(at("reuse: nothing\n")).toEqual(defaults);
    // A number holds both agents to it.
    expect(at("reuse: 120000\n")).toEqual({
      executor: 120_000,
      planner: 120_000,
      assistant: 180_000,
    });
    // The map sets each; a missing one is the default.
    expect(at("reuse:\n  executor: 150000\n  planner: 100000\n  assistant: 90000\n")).toEqual({
      assistant: 90_000,
      executor: 150_000,
      planner: 100_000,
    });
    expect(at("reuse:\n  executor: 150000\n")).toEqual({ ...defaults, executor: 150_000 });
    // The related keys are retired: read as nothing.
    expect(at("reuse:\n  planner-related: 100000\n  executor-related: 10\n")).toEqual(defaults);
    const fresh = dir("reuse-init-");
    init(fresh);
    const text = readFileSync(join(fresh, ".claude", "workflow.md"), "utf8");
    expect(text).toContain(
      "# reuse: 200000 # the context above which a finished session retires while this project has under five sessions of the agent: one number, or a map of executor and planner; with history the queue works the ceiling out from this project's transcripts; a map's assistant is the assistant chat's auto-compact window, 180000 when the map gives none, until five of its compactions are measured, then the queue works the window out from them",
    );
    expect(text).not.toContain("planner-related");
  });

  // Structure: the frontmatter Claude Code reads.
  it("has the reviewer agent, read-only", () => {
    const text = readFileSync(
      new URL("../plugins/workflow/agents/reviewer.md", import.meta.url),
      "utf8",
    );
    for (const line of [
      "name: reviewer",
      "model: opus",
      "effort: medium",
      "tools: Read, Grep, Glob, Bash",
    ])
      expect(text).toContain(line);
  });
});

/** The hooks manifest runs the plain-words check. */
describe("the hooks manifest", () => {
  const manifest = JSON.parse(
    readFileSync(new URL("../plugins/workflow/hooks/hooks.json", import.meta.url), "utf8"),
  );
  const commands = (event: string, matcher?: string) =>
    manifest.hooks[event]
      .filter((entry: { matcher?: string }) => entry.matcher === matcher)
      .flatMap((entry: { hooks: { command: string }[] }) => entry.hooks.map((h) => h.command));

  // The audit's three hooks are gone and none took their place.
  it("starts one process at a prompt, a stop and an MCP call, two at an edit and at a shell command", () => {
    type Entry = { matcher?: string; hooks: { command: string }[] };
    const started = (tool: string) =>
      [...manifest.hooks.PreToolUse, ...manifest.hooks.PostToolUse]
        .filter(({ matcher }: Entry) => new RegExp(`^(?:${matcher})$`).test(tool))
        .flatMap((entry: Entry) => entry.hooks).length;
    const tools = ["Edit", "Write", "MultiEdit", "Bash", "NotebookEdit", "mcp__x__y", "Read"];
    expect(Object.fromEntries(tools.map((tool) => [tool, started(tool)]))).toEqual({
      Edit: 2,
      Write: 2,
      MultiEdit: 2,
      Bash: 2,
      NotebookEdit: 1,
      mcp__x__y: 1,
      Read: 1,
    });
    expect(commands("UserPromptSubmit")).toHaveLength(1);
    expect(commands("Stop")).toEqual(['node "${CLAUDE_PLUGIN_ROOT}/scripts/plan-queue.mjs" stop']);
  });

  it("When a maker's turn changed several files, one of them a user sees, then no Stop hook says anything", () => {
    const root = dir("one-reply-");
    execFileSync("git", ["init", "-q"], { cwd: root });
    mkdirSync(join(root, ".claude"));
    mkdirSync(join(root, "docs"));
    mkdirSync(join(root, "src"));
    writeFileSync(
      join(root, ".claude", "workflow.md"),
      '---\nname: One\nform: compact\nui:\n  - "src/**"\ncatalogue: docs/decisions.md\n---\n',
    );
    writeFileSync(join(root, "docs", "decisions.md"), "- `a` **One.** (Javi, 24 December)\n");
    const env = {
      ...process.env,
      CLAUDE_PROJECT_DIR: root,
      CLAUDE_PLUGIN_ROOT: new URL("../plugins/workflow", import.meta.url).pathname,
      WORKFLOW_DATA: dir("one-reply-data-"),
      WORKFLOW_LIVE: "[]",
    };
    const input = {
      session_id: `one-reply-${process.pid}`,
      agent_type: "workflow:maker",
      cwd: root,
    };
    const hook = (command: string, more: object) =>
      execFileSync("sh", ["-c", command], {
        cwd: root,
        env,
        encoding: "utf8",
        input: JSON.stringify({ ...input, ...more }),
      });
    for (const command of commands("UserPromptSubmit"))
      hook(command, { hook_event_name: "UserPromptSubmit", prompt: "Rename the button" });
    const wrote = manifest.hooks.PostToolUse.filter(({ matcher }: { matcher: string }) =>
      new RegExp(`^(?:${matcher})$`).test("Write"),
    ).flatMap((entry: { hooks: { command: string }[] }) => entry.hooks.map((h) => h.command));
    for (const [file, content] of [
      ["src/Button.tsx", "export const Button = () => <b>Save</b>;\n"],
      ["notes.md", "Renamed.\n"],
    ]) {
      const file_path = join(root, file);
      writeFileSync(file_path, content);
      for (const command of wrote)
        hook(command, {
          hook_event_name: "PostToolUse",
          tool_name: "Write",
          tool_input: { file_path, content },
        });
    }
    const stops = commands("Stop");
    expect(stops.length).toBeGreaterThan(0);
    for (const command of stops)
      expect(
        hook(command, {
          hook_event_name: "Stop",
          stop_hook_active: false,
          last_assistant_message: "The button says Save.",
        }),
      ).toBe("");
  });

  it("checks every question to the owner, and resets the count at each prompt", () => {
    // What `hook.mjs` runs for each is test/hooks/entry.test.ts's.
    expect(commands("PreToolUse", "NotebookEdit|Bash|SendMessage|AskUserQuestion")).toEqual([
      'node "${CLAUDE_PLUGIN_ROOT}/scripts/hook.mjs" tool',
    ]);
    expect(commands("UserPromptSubmit")).toEqual([
      'node "${CLAUDE_PLUGIN_ROOT}/scripts/hook.mjs" prompt',
    ]);
  });

  // Room for the small model's one call.
  it("gives the catalogue hook thirty seconds, for its model call", () => {
    const entry = manifest.hooks.PreToolUse.find(
      (e: { matcher: string }) => e.matcher === "Edit|Write|MultiEdit|mcp__.*",
    );
    expect(entry.hooks.map((h: { timeout: number }) => h.timeout)).toEqual([30]);
  });

  // The planner's question is a message.
  it("runs the queue's tool hook on a message, for the window's time", () => {
    const tool = manifest.hooks.PreToolUse.find((entry: { matcher: string }) =>
      entry.matcher.split("|").includes("SendMessage"),
    );
    expect(tool.hooks.map((h: { command: string }) => h.command)).toEqual([
      'node "${CLAUDE_PLUGIN_ROOT}/scripts/hook.mjs" tool',
    ]);
  });

  // A Read is counted by a bare node start, not the queue.
  it("counts a Read with seen.mjs alone, and the other tools' calls in the queue's wrote mode", () => {
    expect(commands("PostToolUse", "Read")).toEqual([
      'node "${CLAUDE_PLUGIN_ROOT}/scripts/seen.mjs"',
    ]);
    expect(commands("PostToolUse", "Edit|Write|MultiEdit|Bash")).toEqual([
      'node "${CLAUDE_PLUGIN_ROOT}/scripts/plan-queue.mjs" wrote',
    ]);
  });

  it("tells a compaction what to keep, and the chat that it was compacted", () => {
    expect(commands("PreCompact")).toEqual([
      'node "${CLAUDE_PLUGIN_ROOT}/scripts/plan-queue.mjs" compact',
    ]);
    expect(commands("SessionStart", "compact")).toEqual([
      'node "${CLAUDE_PLUGIN_ROOT}/scripts/plan-queue.mjs" compacted',
    ]);
  });

  // Every session's start writes the terminal's plans.
  it("writes the terminal's plans at every session's start", () => {
    expect(
      commands("SessionStart", "startup|resume|clear").some((c: string) =>
        c.endsWith('scripts/plans-on-path.mjs"'),
      ),
    ).toBe(true);
  });
});

describe("installing by asking Claude", () => {
  const repo = new URL("../", import.meta.url).pathname;
  const read = (path: string) => readFileSync(join(repo, path), "utf8");
  const prompt =
    "Install the workflow plugin from https://github.com/wordplaylabs/workflow-plugin by following its INSTALL.md.";
  /** The first ```json block of a Markdown text. */
  const jsonBlock = (text: string) => /```json\r?\n([\s\S]*?)\r?\n```/.exec(text)?.[1] ?? "";
  /** The first plain ``` block of a Markdown text: the commands. */
  const commands = (text: string) => /```\r?\n([\s\S]*?)\r?\n```/.exec(text)?.[1] ?? "";
  const installing = () => {
    const docs = read("plugins/workflow/docs/workflow.md");
    return docs.slice(docs.indexOf("\n## Installing\n"));
  };

  it("holds the settings the docs' Installing section holds, so the two cannot drift", () => {
    const install = JSON.parse(jsonBlock(read("INSTALL.md")));
    // The docs show the keys as a fragment of the settings file, without its braces.
    const fromDocs = JSON.parse(`{${jsonBlock(installing())}}`);
    expect(Object.keys(fromDocs)).toEqual([
      "extraKnownMarketplaces",
      "enabledPlugins",
      "statusLine",
      "worktree",
      "env",
    ]);
    expect(install).toEqual(fromDocs);
  });

  it("runs the two commands the docs' Installing section names", () => {
    const fromDocs = commands(installing());
    expect(fromDocs).toContain("claude plugin marketplace add wordplaylabs/workflow-plugin#main");
    expect(fromDocs).toContain('claude plugin install workflow@workflow --config owner="<name>"');
    expect(commands(read("INSTALL.md"))).toBe(fromDocs);
  });

  it("opens the README with the line a person pastes", () => {
    const readme = read("README.md");
    const first = readme.split(/^## /m)[1];
    expect(first.startsWith("Install\n")).toBe(true);
    expect(first.split("\n").filter(Boolean)[1]).toBe(`> ${prompt}`);
  });
});

// An incomplete copy is said plainly. Its fix puts the files back and deletes
// nothing.
describe("the install check", () => {
  const repo = new URL("../", import.meta.url).pathname;
  const plugin = join(repo, "plugins", "workflow");
  /** A copy of `plugins/workflow` in a temp dir, outside any cache, with the paths given removed. */
  const copy = (...remove: string[]) => {
    const root = join(dir("workflow-copy-"), "workflow");
    cpSync(plugin, root, { recursive: true });
    for (const path of remove) rmSync(join(root, path), { recursive: true, force: true });
    return root;
  };
  const gitIn = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  /**
   * A plugins directory as Claude Code lays it out: the marketplace's clone,
   * `<tmp>/marketplaces/workflow`, one commit holding `plugins/workflow`, and
   * the copy at `<tmp>/cache/workflow/workflow/<version>`, the paths given removed.
   */
  const cache = (...remove: string[]) => {
    const tmp = dir("workflow-plugins-");
    const clone = join(tmp, "marketplaces", "workflow");
    mkdirSync(clone, { recursive: true });
    gitIn(clone, "init", "-q", "-b", "main");
    cpSync(plugin, join(clone, "plugins", "workflow"), { recursive: true });
    gitIn(clone, "add", "-A");
    gitIn(clone, "commit", "-q", "-m", "one");
    const version = gitIn(clone, "rev-parse", "--short=12", "HEAD");
    const root = join(tmp, "cache", "workflow", "workflow", version);
    cpSync(plugin, root, { recursive: true });
    for (const path of remove) rmSync(join(root, path), { recursive: true, force: true });
    writeFileSync(
      join(tmp, "installed_plugins.json"),
      JSON.stringify(
        {
          version: 2,
          plugins: { "workflow@workflow": [{ scope: "user", installPath: root, version }] },
        },
        null,
        2,
      ),
    );
    return { tmp, clone, root, version };
  };
  /** The record names another version directory: the copy is an older one. */
  const older = (tmp: string) =>
    writeFileSync(
      join(tmp, "installed_plugins.json"),
      JSON.stringify(
        {
          version: 2,
          plugins: {
            "workflow@workflow": [
              {
                scope: "user",
                installPath: join(tmp, "cache", "workflow", "workflow", "ffffffffffff"),
                version: "ffffffffffff",
              },
            ],
          },
        },
        null,
        2,
      ),
    );
  const OLDER = "This copy is an older version that new chats do not load: start a new chat.";
  const FOLDER =
    "This copy is loaded from a folder, not the plugins cache: put them back in that folder, " +
    "then start a new chat.";
  const broken = ["hooks/hooks.json", "scripts/project.mjs", "skills"];
  const brokenList =
    "hooks/hooks.json, scripts/project.mjs, skills/change/SKILL.md, skills/cold-read/SKILL.md, " +
    "skills/design-research/SKILL.md, skills/setup/SKILL.md, skills/setup/kinds.md";
  /** The manifest's SessionStart command, the one declared inline. */
  const manifestCommand = () => {
    const manifest = JSON.parse(
      readFileSync(join(plugin, ".claude-plugin", "plugin.json"), "utf8"),
    );
    const [entry] = manifest.hooks.SessionStart;
    expect(entry.matcher).toBe("startup|resume|clear");
    return entry.hooks[0].command as string;
  };
  /** The check run on a copy, its JSON's text, or "" when it printed nothing. */
  const check = (root: string) => {
    const run = spawnSync("node", [join(root, "scripts", "install-check.mjs")], {
      encoding: "utf8",
    });
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    if (!run.stdout) return "";
    const out = JSON.parse(run.stdout);
    // The owner sees the line; the agent gets the line and what to do with it.
    expect(out.hookSpecificOutput).toEqual({
      hookEventName: "SessionStart",
      additionalContext: `${out.systemMessage}\n\n${steps(root)}`,
    });
    return out.systemMessage as string;
  };
  /** `plans` in a throwaway git repository, on the copy's `bin/plans`. */
  const plans = (root: string) => {
    const cwd = dir("workflow-plans-");
    execFileSync("git", ["init", "-q"], { cwd });
    return spawnSync("node", [join(root, "bin", "plans")], { cwd, encoding: "utf8" });
  };
  /** The command after `The fix: `, up to `, then start a new chat.` */
  const fixIn = (text: string) => /The fix: (.*), then start a new chat\./.exec(text)?.[1];
  const head = (root: string, gone: string) =>
    `The workflow plugin's installed copy is incomplete: 7 of its ${FILES.length} files are missing ` +
    `from ${root}, and what is missing does not run in this chat. Missing: ${gone}. `;

  it("lists every tracked file of the plugin, so a new file without a line fails here", () => {
    const tracked = execFileSync("git", ["ls-files", "plugins/workflow"], {
      cwd: repo,
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean)
      .map((path) => path.slice("plugins/workflow/".length));
    expect(FILES, "FILES in scripts/install-check.mjs differs from git ls-files").toEqual(tracked);
  });

  it("When a complete copy starts a session, then the check prints nothing", () => {
    expect(check(copy())).toBe("");
  });

  it("When a cached copy lacks files and the clone is at its commit, then the fix is git archive", () => {
    const { clone, root, version } = cache(...broken);
    expect(check(root)).toBe(
      head(root, brokenList) +
        `The fix: git -C "${clone}" archive ${version}:plugins/workflow | tar -x -C "${root}", ` +
        "then start a new chat.",
    );
  });

  it("When that fix is run, then the copy is whole again, bin/plans executable", () => {
    const { root } = cache(...broken, "bin/plans");
    const command = fixIn(check(root));
    expect(command).toMatch(/ archive /);
    const run = spawnSync("sh", ["-c", command as string], { encoding: "utf8" });
    expect(run.status).toBe(0);
    expect(missing(root)).toEqual([]);
    expect(statSync(join(root, "bin", "plans")).mode & 0o111).not.toBe(0);
    expect(readFileSync(join(root, "scripts", "project.mjs"), "utf8")).toBe(
      readFileSync(join(plugin, "scripts", "project.mjs"), "utf8"),
    );
    expect(check(root)).toBe("");
  });

  it("When the clone has moved on from the copy's commit, then the fix is plugin update", () => {
    const { clone, root } = cache(...broken);
    writeFileSync(join(clone, "later.txt"), "later\n");
    gitIn(clone, "add", "-A");
    gitIn(clone, "commit", "-q", "-m", "two");
    expect(check(root)).toBe(
      head(root, brokenList) +
        "The fix: claude plugin update workflow@workflow, then start a new chat.",
    );
  });

  it("When the clone is absent, then the fix is plugin update", () => {
    const { clone, root } = cache(...broken);
    rmSync(clone, { recursive: true, force: true });
    expect(check(root)).toBe(
      head(root, brokenList) +
        "The fix: claude plugin update workflow@workflow, then start a new chat.",
    );
  });

  it("When the copy is not in a plugins cache, then the line names no command", () => {
    const root = copy(...broken);
    expect(check(root)).toBe(
      head(root, brokenList) +
        "This copy is loaded from a folder, not the plugins cache: put them back in that folder, " +
        "then start a new chat.",
    );
  });

  it("When plans runs on an incomplete copy, then it says the same line and exits 1", () => {
    const root = copy(...broken);
    const text = check(root);
    expect(text).toContain("This copy is loaded from a folder");
    const run = plans(root);
    expect(run.status).toBe(1);
    expect(run.stdout).toBe("");
    expect(run.stderr).toBe(`${text}\n`);
  });

  it("When the copy is an older version than the installed one, then the line names no command", () => {
    const { tmp, root } = cache(...broken);
    older(tmp);
    const text = check(root);
    expect(text).toBe(head(root, brokenList) + OLDER);
    const run = plans(root);
    expect(run.status).toBe(1);
    expect(run.stdout).toBe("");
    expect(run.stderr).toBe(`${text}\n`);
  });

  it("When a folder above the cache is a symlink, then the installed copy is still the installed one", () => {
    const { tmp, clone, root, version } = cache(...broken);
    const link = `${tmp}-link`;
    symlinkSync(tmp, link);
    made.push(link);
    const linked = join(link, "cache", "workflow", "workflow", version);
    writeFileSync(
      join(tmp, "installed_plugins.json"),
      JSON.stringify(
        {
          version: 2,
          plugins: { "workflow@workflow": [{ scope: "user", installPath: linked, version }] },
        },
        null,
        2,
      ),
    );
    // Node resolves the script's path, so the check reads the real root.
    const run = spawnSync("node", [join(linked, "scripts", "install-check.mjs")], {
      encoding: "utf8",
    });
    expect(JSON.parse(run.stdout).systemMessage).toBe(
      head(root, brokenList) +
        `The fix: git -C "${clone}" archive ${version}:plugins/workflow | tar -x -C "${root}", ` +
        "then start a new chat.",
    );
    const one = cache("scripts/install-check.mjs", "skills");
    const oneLink = `${one.tmp}-link`;
    symlinkSync(one.tmp, oneLink);
    made.push(oneLink);
    const oneLinked = join(oneLink, "cache", "workflow", "workflow", one.version);
    writeFileSync(
      join(one.tmp, "installed_plugins.json"),
      JSON.stringify({ plugins: { "workflow@workflow": [{ installPath: oneLinked }] } }, null, 2),
    );
    const cwd = dir("workflow-plans-");
    execFileSync("git", ["init", "-q"], { cwd });
    const plansRun = spawnSync("node", [join(oneLinked, "bin", "plans")], {
      cwd,
      encoding: "utf8",
    });
    expect(plansRun.stderr).toContain("The fix: git -C");
  });

  it("When one file is missing, then the line says it is", () => {
    const root = copy("docs/landing.md");
    expect(check(root)).toContain(`1 of its ${FILES.length} files is missing from ${root}`);
  });

  it("When a copy lacks the check itself, then the manifest and plans decide as the check does", () => {
    const first =
      "The workflow plugin's installed copy is incomplete: scripts/install-check.mjs is missing, " +
      "and maybe more. ";
    const atCommit = cache("scripts/install-check.mjs");
    const movedOn = cache("scripts/install-check.mjs");
    writeFileSync(join(movedOn.clone, "later.txt"), "later\n");
    gitIn(movedOn.clone, "add", "-A");
    gitIn(movedOn.clone, "commit", "-q", "-m", "two");
    const old = cache("scripts/install-check.mjs");
    older(old.tmp);
    const folder = copy("scripts/install-check.mjs");
    // The manifest's line carries the agent's steps; plans prints the line alone.
    const ask =
      ' Say this line to the owner, then ask once with the question tool, headed "Install", ' +
      "whether to run the fix; on yes run it, then say to start a new chat; on no, say nothing " +
      "is changed. Then stop.";
    const say = " Say this line to the owner, then stop.";
    const layouts: [string, string, string][] = [
      [
        atCommit.root,
        `The fix: git -C "${atCommit.clone}" archive ${atCommit.version}:plugins/workflow | ` +
          `tar -x -C "${atCommit.root}", then start a new chat.`,
        ask,
      ],
      [
        movedOn.root,
        "The fix: claude plugin update workflow@workflow, then start a new chat.",
        ask,
      ],
      [old.root, OLDER, say],
      [folder, FOLDER, say],
    ];
    for (const [root, last, steps] of layouts) {
      const fallback = `${first}${last}\n`;
      const env = { ...process.env, HOME: dir("workflow-home-"), CLAUDE_PLUGIN_ROOT: root };
      const hook = spawnSync("sh", ["-c", manifestCommand()], { encoding: "utf8", env });
      expect(hook.status, root).toBe(0);
      expect(hook.stdout, root).toBe(`${first}${last}${steps}\n`);
      const cwd = dir("workflow-plans-");
      execFileSync("git", ["init", "-q"], { cwd });
      const run = spawnSync("node", [join(root, "bin", "plans")], { cwd, encoding: "utf8", env });
      expect(run.status, root).toBe(1);
      expect(run.stdout, root).toBe("");
      expect(run.stderr, root).toBe(fallback);
    }
  });

  // The line's first words, as scripts/install-check.mjs and bin/plans print them.
  it("the four agents a chat opens as name the line by the words it begins with", () => {
    for (const agent of ["assistant", "planner", "executor", "maker"])
      expect(readFileSync(join(plugin, "agents", `${agent}.md`), "utf8"), agent).toContain(
        "`The workflow plugin's installed copy is incomplete`",
      );
  });
});

describe("a plan put first", () => {
  const plugin = new URL("../plugins/workflow/", import.meta.url).pathname;
  it("the Plan first message is one sentence in three files", () => {
    const message =
      "`Plan first: plans/<topic>.md. Build it next, once the plan in hand is built; nothing to answer.`";
    // The assistant's is handing-on.md's.
    const file = (agent: string) =>
      agent === "assistant"
        ? join(plugin, "docs", "handing-on.md")
        : join(plugin, "agents", `${agent}.md`);
    for (const agent of ["executor", "assistant", "planner"]) {
      const text = readFileSync(file(agent), "utf8");
      expect(text.replace(/\n[ \t]*/g, " "), agent).toContain(message);
    }
  });
});

describe("the scripts' type declarations", () => {
  const scripts = new URL("../plugins/workflow/scripts/", import.meta.url);
  const files = readdirSync(scripts).filter((file) => file.endsWith(".d.mts"));
  it("finds the declarations files", () => expect(files.length).toBeGreaterThan(0));
  for (const file of files) {
    const script = file.replace(/\.d\.mts$/, ".mjs");
    it(`every function ${file} declares is exported by ${script}`, async () => {
      const declarations = readFileSync(new URL(file, scripts), "utf8");
      const declared = [
        ...declarations.matchAll(
          /^export (?:declare )?(?:async )?(?:function|const|let|var|class) (\w+)/gm,
        ),
      ].map((match) => match[1]);
      expect(declared.length).toBeGreaterThan(0);
      const exported = Object.keys(await import(new URL(script, scripts).href));
      expect(declared.filter((name) => !exported.includes(name))).toEqual([]);
    });
  }
});

describe("an executor never waits on the owner", () => {
  const plugin = new URL("../plugins/workflow/", import.meta.url).pathname;
  const read = (path: string) => readFileSync(join(plugin, path), "utf8");
  const flat = (text: string) => text.replace(/\s+/g, " ");

  // The owner talks to one chat. Structure: the frontmatter Claude Code reads.
  it("the planner and the executor have no tool that asks or tells the owner", () => {
    const front = (agent: string) => /^---\n([\s\S]*?)\n---/.exec(read(`agents/${agent}.md`))![1];
    const disallowed = (agent: string) =>
      /^disallowedTools: (.*)$/m.exec(front(agent))![1].split(/,\s*/);
    for (const agent of ["planner", "executor"]) {
      expect(disallowed(agent), agent).toEqual(
        expect.arrayContaining([
          "AskUserQuestion",
          "PushNotification",
          "SendUserFile",
          "TaskCreate",
        ]),
      );
    }
  });

  // Nothing in an executor's worktree is the owner's, so its clean start
  // stashes it whole.
  it("when an executor's worktree holds a change and an untracked file, the stash takes both and the switch follows, the ignored .env staying", () => {
    const clean = /4\. Start clean:.*? 5\. /.exec(flat(read("agents/executor.md")))![0];
    // The command as the file gives it, run.
    const stash = /`(git stash push --include-untracked -m [^`]*)`/.exec(clean)![1];
    const root = dir("stash-");
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
      LC_ALL: "C",
    };
    const run = (cmd: string) => spawnSync("sh", ["-c", cmd], { cwd: root, env, encoding: "utf8" });
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: root, env, encoding: "utf8" }).trim();
    git("init", "-q", "-b", "test");
    writeFileSync(join(root, ".gitignore"), ".env\n");
    writeFileSync(join(root, "app.txt"), "one\n");
    git("add", ".gitignore", "app.txt");
    git("commit", "-q", "-m", "one");
    // origin/test gains notes.md, which the worktree has untracked.
    writeFileSync(join(root, "notes.md"), "the branch's\n");
    git("add", "notes.md");
    git("commit", "-q", "-m", "two");
    git("update-ref", "refs/remotes/origin/test", "HEAD");
    git("checkout", "-q", "--detach", "HEAD~1");
    writeFileSync(join(root, "app.txt"), "edited\n");
    writeFileSync(join(root, "notes.md"), "a gone executor's\n");
    writeFileSync(join(root, ".env"), "SECRET=1\n");
    const named = stash.replace("<this session's name>", "Executor 1").replace("<topic>", "x");
    expect(run(named).status).toBe(0);
    expect(git("status", "--porcelain")).toBe("");
    expect(run("git switch -c x origin/test").status).toBe(0);
    expect(readFileSync(join(root, "notes.md"), "utf8")).toBe("the branch's\n");
    expect(readFileSync(join(root, ".env"), "utf8")).toBe("SECRET=1\n");
    expect(git("stash", "list")).toContain("Executor 1, before plans/x.md");
    expect(git("show", "stash@{0}:app.txt")).toBe("edited");
    expect(git("show", "stash@{0}^3:notes.md")).toBe("a gone executor's");
  });
});

// The plugin sets no agent; a project's own local settings do.
describe("the agent a project's chats open as", () => {
  const local = (root: string) => join(root, ".claude", "settings.local.json");
  const readLocal = (root: string) => readFileSync(local(root), "utf8");
  const project = (form = "") => {
    const root = dir("agent-");
    execFileSync("git", ["init", "-q"], { cwd: root });
    mkdirSync(join(root, ".claude"));
    writeFileSync(
      join(root, ".claude", "workflow.md"),
      `---\nname: A\nbranch: main\n${form ? `form: ${form}\n` : ""}---\n`,
    );
    return root;
  };
  const user = (settings?: object) => {
    const file = join(dir("agent-user-"), "settings.json");
    if (settings) writeFileSync(file, JSON.stringify(settings));
    return file;
  };
  const hookIn = (root: string, input: object, env: Record<string, string> = {}) => {
    const { WORKFLOW_ROOT: _r, CLAUDE_PROJECT_DIR: _p, ...rest } = process.env;
    const home = dir("agent-home-");
    return execFileSync("node", [join(scripts, "plan-queue.mjs"), "session"], {
      cwd: root,
      env: { ...rest, HOME: home, WORKFLOW_DATA: dir("agent-data-"), WORKFLOW_LIVE: "[]", ...env },
      input: JSON.stringify(input),
      encoding: "utf8",
    });
  };

  it("writes the assistant where no settings file names an agent", () => {
    const root = project();
    expect(sessionAgent(root, { userSettings: user() })).toEqual({
      agent: "workflow:assistant",
      did: "set",
    });
    expect(readLocal(root)).toBe('{\n  "agent": "workflow:assistant"\n}\n');
    expect(
      execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], {
        cwd: root,
        encoding: "utf8",
      }),
    ).toBe("?? .claude/workflow.md\n");
    expect(sessionAgent(root, { userSettings: user() }).did).toBe("");
  });

  it("writes the maker in a compact project", () => {
    const root = project("compact");
    expect(sessionAgent(root, { form: "compact", userSettings: user() })).toEqual({
      agent: "workflow:maker",
      did: "set",
    });
    expect(JSON.parse(readLocal(root)).agent).toBe("workflow:maker");
  });

  it("keeps the local file's other keys", () => {
    const root = project();
    writeFileSync(
      local(root),
      JSON.stringify({ permissions: { deny: ["mcp__x__.*"] }, env: { A: "1" } }),
    );
    expect(sessionAgent(root, { userSettings: user() }).did).toBe("set");
    const kept = JSON.parse(readLocal(root));
    expect(Object.keys(kept)).toEqual(["permissions", "env", "agent"]);
    expect(kept).toEqual({
      permissions: { deny: ["mcp__x__.*"] },
      env: { A: "1" },
      agent: "workflow:assistant",
    });
  });

  it("writes over a key with no name in it", () => {
    for (const empty of ['""', "null"]) {
      const root = project();
      writeFileSync(local(root), `{ "env": {}, "agent": ${empty} }\n`);
      expect(sessionAgent(root, { userSettings: user() }).did).toBe("set");
      expect(Object.entries(JSON.parse(readLocal(root)))).toEqual([
        ["env", {}],
        ["agent", "workflow:assistant"],
      ]);
    }
  });

  it("moves the key when the form changed", () => {
    const root = project();
    writeFileSync(local(root), JSON.stringify({ agent: "workflow:maker", env: { A: "1" } }));
    expect(sessionAgent(root, { userSettings: user() }).did).toBe("moved");
    expect(Object.entries(JSON.parse(readLocal(root)))).toEqual([
      ["agent", "workflow:assistant"],
      ["env", { A: "1" }],
    ]);
    expect(sessionAgent(root, { form: "compact", userSettings: user() }).did).toBe("moved");
    expect(JSON.parse(readLocal(root)).agent).toBe("workflow:maker");
  });

  it("leaves an agent somebody else named", () => {
    const other = project();
    writeFileSync(local(other), JSON.stringify({ agent: "mine:helper" }));
    expect(sessionAgent(other, { userSettings: user() }).did).toBe("");
    expect(JSON.parse(readLocal(other)).agent).toBe("mine:helper");
    const shared = project();
    writeFileSync(
      join(shared, ".claude", "settings.json"),
      JSON.stringify({ agent: "mine:helper" }),
    );
    expect(sessionAgent(shared, { userSettings: user() }).did).toBe("");
    expect(existsSync(local(shared))).toBe(false);
    const personal = project();
    writeFileSync(local(personal), JSON.stringify({ env: { A: "1" } }));
    expect(sessionAgent(personal, { userSettings: user({ agent: "mine:helper" }) }).did).toBe("");
    expect(JSON.parse(readLocal(personal))).toEqual({ env: { A: "1" } });
  });

  it("writes the maker over the plugin's assistant named in the shared file or the user settings", () => {
    const personal = project("compact");
    const settings = user({ agent: "workflow:assistant" });
    expect(sessionAgent(personal, { form: "compact", userSettings: settings }).did).toBe("set");
    expect(JSON.parse(readLocal(personal)).agent).toBe("workflow:maker");
    const shared = project("compact");
    writeFileSync(
      join(shared, ".claude", "settings.json"),
      JSON.stringify({ agent: "workflow:assistant" }),
    );
    expect(sessionAgent(shared, { form: "compact", userSettings: user() }).did).toBe("set");
    expect(JSON.parse(readLocal(shared)).agent).toBe("workflow:maker");
    const full = project();
    expect(sessionAgent(full, { userSettings: settings }).did).toBe("");
    expect(existsSync(local(full))).toBe(false);
    const outranked = project("compact");
    writeFileSync(
      join(outranked, ".claude", "settings.json"),
      JSON.stringify({ agent: "mine:helper" }),
    );
    expect(sessionAgent(outranked, { form: "compact", userSettings: settings }).did).toBe("");
    expect(existsSync(local(outranked))).toBe(false);
  });

  it("leaves a local file it cannot read as JSON, and one git tracks", () => {
    const broken = project();
    writeFileSync(local(broken), "{ not json");
    expect(sessionAgent(broken, { userSettings: user() }).did).toBe("");
    expect(readLocal(broken)).toBe("{ not json");
    const list = project();
    writeFileSync(local(list), "[]\n");
    expect(sessionAgent(list, { userSettings: user() }).did).toBe("");
    expect(readLocal(list)).toBe("[]\n");
    const tracked = project();
    writeFileSync(local(tracked), '{ "env": {} }\n');
    execFileSync("git", ["add", "-f", ".claude/settings.local.json"], { cwd: tracked });
    expect(sessionAgent(tracked, { userSettings: user() }).did).toBe("");
    expect(readLocal(tracked)).toBe('{ "env": {} }\n');
  });

  it("writes nothing where the project's own rule keeps git from ignoring the file", () => {
    const root = project();
    writeFileSync(join(root, ".gitignore"), "!.claude/**\n");
    expect(sessionAgent(root, { userSettings: user() }).did).toBe("");
    expect(existsSync(local(root))).toBe(false);
  });

  it("says the line in the owner's chat alone", () => {
    const line = agentLine("assistant");
    expect(line).toBe(
      "Chats in this project now open as the workflow's assistant, set in .claude/settings.local.json. This one opened before that: start a new chat.",
    );
    const owners = project();
    const said = JSON.parse(hookIn(owners, { session_id: "s1" }));
    expect(said.systemMessage).toBe(line);
    expect(said.hookSpecificOutput).toEqual({
      hookEventName: "SessionStart",
      additionalContext: `${line}\n\nSay this line to the owner in its own words, then go on with what was asked.`,
    });
    expect(JSON.parse(readLocal(owners)).agent).toBe("workflow:assistant");
    expect(hookIn(owners, { session_id: "s2" })).toBe("");
    const opened = project();
    expect(hookIn(opened, { session_id: "s4", agent_type: "workflow:assistant" })).toBe("");
    const planner = project();
    expect(hookIn(planner, { session_id: "s7", agent_type: "workflow:planner" })).toBe("");
    expect(JSON.parse(readLocal(planner)).agent).toBe("workflow:assistant");
    expect(JSON.parse(readLocal(opened)).agent).toBe("workflow:assistant");
    const compact = project("compact");
    expect(JSON.parse(hookIn(compact, { session_id: "s5" })).systemMessage).toBe(
      agentLine("maker"),
    );
    expect(JSON.parse(readLocal(compact)).agent).toBe("workflow:maker");
  });

  // An app that sends no failed run is said once.
  it("says once in the owner's chat that the app sends no failed run, again when that changes", () => {
    const root = project();
    writeFileSync(
      join(root, ".claude", "workflow.md"),
      "---\nname: A\nbranch: main\nland: pull-request\n---\n",
    );
    // The agent already set, so the agent's line is not what this start says.
    writeFileSync(local(root), JSON.stringify({ agent: "workflow:assistant" }));
    const both = ["Actions read and write", "the Workflow run event"];
    const app = { where: "app", what: both, slug: "docs-claude", repo: "o/r" };
    const accept = {
      where: "installation",
      what: both,
      slug: "docs-claude",
      url: "https://github.com/settings/installations/7",
      repo: "o/r",
    };
    // A listener's record, its pid this test's, alive.
    const record = (lacks?: object) =>
      writeFileSync(
        join(root, ".claude", "webhook.json"),
        JSON.stringify({ pid: process.pid, port: 1, at: Date.now(), lastAt: 0, lacks }),
      );
    const start = (id: string, agent = "") =>
      // No secret, from the environment or a secrets file, so no listener is armed here.
      hookIn(
        root,
        { session_id: id, ...(agent ? { agent_type: agent } : {}) },
        { WORKFLOW_WEBHOOK_SECRET: "", WORKFLOW_SECRETS_FILE: "" },
      );
    record(app);
    const said = JSON.parse(start("a1"));
    expect(said.systemMessage).toBe(appLine(app));
    expect(said.hookSpecificOutput).toEqual({
      hookEventName: "SessionStart",
      additionalContext: `${appLine(app)}\n\nSay this line to the owner in its own words, then go on with what was asked.`,
    });
    expect(start("a2")).toBe("");
    record(accept);
    // A worker's chat is read by nobody; the assistant's is his.
    expect(start("a3", "workflow:planner")).toBe("");
    expect(start("a3b", "workflow:executor")).toBe("");
    expect(JSON.parse(start("a4", "workflow:assistant")).systemMessage).toBe(appLine(accept));
    expect(start("a5")).toBe("");
    record();
    expect(start("a6")).toBe("");
  });

  it("does nothing in a folder with no project file", () => {
    const root = dir("agent-none-");
    execFileSync("git", ["init", "-q"], { cwd: root });
    expect(hookIn(root, { session_id: "s6" })).toBe("");
    expect(existsSync(local(root))).toBe(false);
  });

  it("sets no agent itself", () => {
    expect(existsSync(new URL("../plugins/workflow/settings.json", import.meta.url))).toBe(false);
  });
});

// A step file is read whole, so it is held to a plan's length.
describe("a file an agent reads whole at a step is thirty thousand characters at most", () => {
  const plugin = new URL("../plugins/workflow/", import.meta.url).pathname;
  const read = (path: string) => readFileSync(join(plugin, path), "utf8");

  it("holds landing.md, description.md, github.md, github-writing.md, group.md, handing-on.md, linking.md, after-a-build.md, push.md and the skills' files to thirty thousand characters", () => {
    // A skill's files are read whole when it runs.
    const skills = readdirSync(join(plugin, "skills"), { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".md"))
      .map((name) => `skills/${name}`);
    expect(skills).toContain("skills/setup/SKILL.md");
    // The writing plugin's skills are read whole too, named by their path from
    // the repository's root.
    const repo = new URL("../", import.meta.url).pathname;
    const writing = readdirSync(join(repo, "plugins/writing/skills"), {
      recursive: true,
      encoding: "utf8",
    })
      .filter((name) => name.endsWith(".md"))
      .map((name) => `plugins/writing/skills/${name}`);
    expect(writing).toContain("plugins/writing/skills/draft/SKILL.md");
    for (const [path, text] of [
      ...[
        ...[
          "landing.md",
          "description.md",
          "github.md",
          "github-writing.md",
          "group.md",
          "handing-on.md",
          "linking.md",
          "after-a-build.md",
          "push.md",
        ].map((name) => `docs/${name}`),
        ...skills,
      ].map((path) => [path, read(path)]),
      ...writing.map((path) => [path, readFileSync(join(repo, path), "utf8")]),
    ]) {
      // Counted as `wc -m` counts, by character and not by UTF-16 unit.
      const length = [...text].length;
      expect(
        length,
        `${path} is ${length} characters, over the 30,000 of decisions.md#step-file-length: split it by the step each part is read at, or trim it; a bigger cap is the owner's call`,
      ).toBeLessThanOrEqual(30000);
    }
  });

  it("every file in docs/ is the handbook, the catalogue or a step file", () => {
    expect(readdirSync(join(plugin, "docs")).sort()).toEqual([
      "after-a-build.md",
      "decisions.md",
      "description.md",
      "github-writing.md",
      "github.md",
      "group.md",
      "handing-on.md",
      "landing.md",
      "linking.md",
      "push.md",
      "workflow.md",
    ]);
  });
});

// An agent file is in the context at every turn, so it gets half a step file's
// cap, and its push and handing-on steps are files read at their step.
describe("an agent file is fifteen thousand characters at most", () => {
  const plugin = new URL("../plugins/workflow/", import.meta.url).pathname;
  const read = (path: string) => readFileSync(join(plugin, path), "utf8");

  it("holds every agent file to fifteen thousand characters", () => {
    const names = readdirSync(join(plugin, "agents")).filter((name) => name.endsWith(".md"));
    expect(names.length).toBeGreaterThanOrEqual(5);
    for (const name of names) {
      // Counted as `wc -m` counts, by character and not by UTF-16 unit.
      const length = [...read(`agents/${name}`)].length;
      expect(
        length,
        `agents/${name} is ${length} characters, over the 15,000 of decisions.md#agent-file-length: move a procedure to the step file read at that step, or cut a repeat; a bigger cap is the owner's call`,
      ).toBeLessThanOrEqual(15000);
    }
  });

  it("an agent file names its step files by their paths, and every file it names is there", () => {
    const named = (agent: string) =>
      [...read(`agents/${agent}`).matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]*\w)/g)].map(
        (m) => m[1],
      );
    for (const agent of readdirSync(join(plugin, "agents")))
      for (const path of named(agent)) expect(existsSync(join(plugin, path)), path).toBe(true);
    expect(named("executor.md")).toEqual(
      expect.arrayContaining([
        "docs/push.md",
        "docs/group.md",
        "docs/landing.md",
        "docs/description.md",
      ]),
    );
    expect(named("assistant.md")).toEqual(
      expect.arrayContaining(["docs/handing-on.md", "docs/after-a-build.md", "docs/github.md"]),
    );
  });

  // A heading a hook's line names; and Claude Code fills in ${…} in an agent file, never in a doc.
  it("a heading a hook names is still in the agent file", () => {
    const executor = read("agents/executor.md");
    for (const heading of ["\n## Before the push\n", "\n## After\n", "the final message"])
      expect(executor, heading).toContain(heading);
    const assistant = read("agents/assistant.md");
    for (const heading of ["\n## Where each topic ends\n", "\n## Decisions taken\n"])
      expect(assistant, heading).toContain(heading);
    for (const step of [
      "docs/push.md",
      "docs/group.md",
      "docs/handing-on.md",
      "docs/after-a-build.md",
    ])
      expect(read(step), step).not.toContain("${");
  });
});

describe("the daily prompt's key and time", () => {
  const withFront = (front: string) => {
    const root = dir("daily-");
    execFileSync("git", ["init", "-q"], { cwd: root, stdio: "ignore" });
    mkdirSync(join(root, ".claude"));
    writeFileSync(
      join(root, ".claude", "workflow.md"),
      `---\nname: Runs\nbranch: test\n${front}---\n`,
    );
    return root;
  };
  const check = (root: string) =>
    spawnSync("node", [join(scripts, "plan-queue.mjs"), "check"], {
      encoding: "utf8",
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, WORKFLOW_ROOT: root, WORKFLOW_LIVE: "[]" },
    });

  it("reads daily, a prompt or a map of prompt and at, 07:00 by default, and the starter names it", () => {
    expect(project(withFront("")).daily).toBeNull();
    expect(project(withFront("daily:\n")).daily).toBeNull();
    expect(dailyOf(undefined)).toBeNull();
    expect(dailyOf("")).toBeNull();
    const plain = withFront("daily: /file-reports\n");
    expect(project(plain).daily).toEqual({ prompt: "/file-reports", at: "07:00", minutes: 420 });
    expect(check(plain).stdout).not.toContain("daily:");
    expect(project(withFront('daily:\n  prompt: /file-reports\n  at: "06:30"\n')).daily).toEqual({
      prompt: "/file-reports",
      at: "06:30",
      minutes: 390,
    });
    expect(project(withFront("daily:\n  prompt: /file-reports\n  at: 6:30\n")).daily?.at).toBe(
      "06:30",
    );
    for (const at of ["7am", "24:00"]) {
      const root = withFront(`daily:\n  prompt: /file-reports\n  at: ${at}\n`);
      expect(project(root).daily, at).toEqual({
        prompt: "/file-reports",
        at: "07:00",
        minutes: 420,
      });
      const said = check(root);
      expect(said.stdout, at).toContain(
        `daily: at: ${at} is no time of day (hh:mm, 00:00 to 23:59); 07:00 is used.`,
      );
      expect(said.status, at).toBe(1);
    }
    const none = withFront('daily:\n  at: "06:30"\n');
    expect(project(none).daily).toBeNull();
    const said = check(none);
    expect(said.stdout).toContain("daily: names no prompt.");
    expect(said.status).toBe(1);
    expect(starter(dir("daily-starter-"))).toContain(
      "# daily: /file-reports   a prompt the assistant chat is given once a day, at 07:00 by the machine's clock; or a map of prompt and at (hh:mm)",
    );
  });

  // The labels key, a map of a label to its prompt.
  it("reads the labels key as labels and prompts, in the file's order", () => {
    const root = withFront(
      "labels:\n  suites: /plan-failures\n  Nightly-Red:   /triage   now \n  empty:\n  listed:\n    - /plan\n    - failures\n",
    );
    expect(project(root).labels).toEqual([
      { label: "suites", prompt: "/plan-failures" },
      { label: "nightly-red", prompt: "/triage   now" },
      { label: "listed", prompt: "/plan failures" },
    ]);
    expect(project(withFront("")).labels).toEqual([]);
    expect(labelPromptsOf(undefined)).toEqual([]);
    expect(labelPromptsOf("/plan-failures")).toEqual([]);
    expect(labelPromptsOf(["/plan-failures"])).toEqual([]);
    expect(project(root).written.labels).toMatchObject({ suites: ["/plan-failures"], empty: [] });
    expect(starter(dir("labels-starter-"))).toContain(
      '# labels:                for each label named under it, a prompt the assistant chat is given when one of the repository\'s own GitHub Actions workflows (github-actions[bot]) opens an issue with that label already on it, or comments on an open issue that has it; needs land: pull-request and a "## Issues" heading in this file\n#   tests-failed: /plan-failures\n',
    );
  });

  // The reports key, a prompt and its paths.
  it("reads the reports key as a prompt and its paths", () => {
    const root = withFront(
      'reports:\n  prompt: /read-report   now \n  paths:\n    - "runs/**/report.md"\n    - " runs/{a,b}/causes.md "\n    - ""\n    - /etc/report.md\n    - runs/../secret.md\n',
    );
    expect(project(root).reports).toEqual({
      prompt: "/read-report   now",
      paths: ["runs/**/report.md", "runs/{a,b}/causes.md"],
    });
    expect(project(root).written.reports).toMatchObject({ prompt: ["/read-report   now"] });
    // One path on the line of paths is one path.
    expect(
      project(withFront("reports:\n  prompt: /read-report\n  paths: runs/*/report.md\n")).reports,
    ).toEqual({ prompt: "/read-report", paths: ["runs/*/report.md"] });
    expect(project(withFront("")).reports).toBeNull();
    expect(reportsOf(undefined)).toBeNull();
    expect(reportsOf("/read-report")).toBeNull();
    expect(reportsOf(["/read-report"])).toBeNull();
    expect(project(withFront("reports:\n  paths:\n    - runs/report.md\n")).reports).toBeNull();
    expect(project(withFront("reports:\n  prompt: /read-report\n")).reports).toBeNull();
    expect(
      project(withFront("reports:\n  prompt: /read-report\n  paths:\n    - /runs/report.md\n"))
        .reports,
    ).toBeNull();
    expect(starter(dir("reports-starter-"))).toContain(
      '# reports:                  # when a file that one of the paths matches is written or rewritten, such as the report of a job that runs for hours, the assistant chat is told and does what the prompt line below says; the queue looks every five minutes\n#   prompt: /read-report\n#   paths:\n#     - "runs/**/report.md"\n',
    );
  });

  it("a daily prompt is due once its time has passed with nothing given since", () => {
    const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m).getTime();
    const due = (now: number, given = 0) => dailyDue({ now, given, minutes: 420 });
    // Never given: due at once, before the day's time and after it.
    expect(due(at(29, 6)).due).toBe(true);
    expect(due(at(29, 9)).due).toBe(true);
    expect(due(at(29, 9)).next).toBe(at(29, 9));
    // Given yesterday at 07:00: not due at 06:59, next today 07:00; due at 07:00.
    expect(due(at(29, 6, 59), at(28, 7))).toMatchObject({ due: false, next: at(29, 7) });
    expect(due(at(29, 7), at(28, 7)).due).toBe(true);
    // Given today at 07:02: not due at 23:00, next tomorrow 07:00.
    expect(due(at(29, 23), at(29, 7, 2))).toMatchObject({ due: false, next: at(30, 7) });
    // Given five days ago: due at 06:00; once given at 06:00, not due at 06:30, due at 07:00.
    expect(due(at(29, 6), at(24, 7)).due).toBe(true);
    expect(due(at(29, 6, 30), at(29, 6)).due).toBe(false);
    expect(due(at(29, 7), at(29, 6)).due).toBe(true);
  });
});

// One person's setup, in a file git ignores.
describe("the private file", () => {
  const LOCAL = ".claude/workflow.local.md";
  const gitIn =
    (root: string) =>
    (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
  const write = (root: string, path: string, front: string) =>
    writeFileSync(join(root, path), `---\n${front}---\n`);
  /** A repository whose project file holds `front` and, when given, whose private file holds `mine`. */
  const pairOf = (front: string, mine?: string) => {
    const root = dir("private-");
    gitIn(root)("init", "-q", "-b", "test");
    mkdirSync(join(root, ".claude"));
    write(root, ".claude/workflow.md", `name: Runs\nbranch: test\n${front}`);
    if (mine !== undefined) write(root, LOCAL, mine);
    return root;
  };
  const check = (root: string) =>
    spawnSync("node", [join(scripts, "plan-queue.mjs"), "check"], {
      encoding: "utf8",
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, WORKFLOW_ROOT: root, WORKFLOW_LIVE: "[]" },
    });
  const key = keyPair(join(dir("private-key-"), "message-key.pem")).publicKey;

  it("projects and senders are read from it alone, an address with a port among them", () => {
    const root = pairOf(
      `projects:\n  Tracked: /home/me/tracked\nsenders:\n  Tracked: ${key}\n`,
      `projects:\n  Other: /home/me/other\n  Third: http://127.0.0.1:8789/hook\n  Fourth: https://hooks.example/q\n  Wrong: hooks.example/q\nsenders:\n  Other: ${key}\n  Bad: not-a-key\n`,
    );
    expect(project(root).projects).toEqual([
      { name: "Other", at: "/home/me/other", kind: "path" },
      { name: "Third", at: "http://127.0.0.1:8789/hook", kind: "address" },
      { name: "Fourth", at: "https://hooks.example/q", kind: "address" },
    ]);
    expect({ ...project(root).senders }).toEqual({ Other: key });
    expect(project(root).local).toMatchObject({
      found: true,
      uses: [],
      unknown: [],
      left: ["projects", "senders"],
    });
    expect(projectsOf(undefined)).toEqual([]);
    expect({ ...sendersOf(undefined) }).toEqual({});
  });

  it("a linked worktree reads the main checkout's", () => {
    const root = pairOf("", "projects:\n  Other: /home/me/other\nexecutors: 3\n");
    const g = gitIn(root);
    g("add", ".claude/workflow.md");
    g("commit", "-q", "-m", "one");
    const tree = join(root, ".claude", "worktrees", "executor-1");
    g("worktree", "add", "-q", "--detach", tree);
    expect(existsSync(join(tree, LOCAL))).toBe(false);
    expect(project(tree).projects).toEqual([{ name: "Other", at: "/home/me/other", kind: "path" }]);
    expect(project(tree).executors).toBe(3);
  });

  it("each of the five keys there replaces the project file's value whole", () => {
    const front =
      "timezone: Europe/Madrid\nexecutors: 2\nreuse:\n  executor: 150000\n  planner: 120000\n  assistant: 90000\ndaily:\n  prompt: /file-reports\n  at: 06:30\nmcp:\n  - .mcp/a.json\n";
    const of = (mine?: string) => {
      const { timezone, executors, reuse, daily, mcp, local } = project(pairOf(front, mine));
      return { timezone, executors, reuse, daily, mcp, uses: local.uses };
    };
    const tracked = {
      timezone: "Europe/Madrid",
      executors: 2,
      reuse: { executor: 150_000, planner: 120_000, assistant: 90_000 },
      daily: { prompt: "/file-reports", at: "06:30", minutes: 390 },
      mcp: [".mcp/a.json"],
      uses: [],
    };
    expect(of()).toEqual(tracked);
    expect(of("timezone: Asia/Tokyo\n")).toEqual({
      ...tracked,
      timezone: "Asia/Tokyo",
      uses: ["timezone"],
    });
    expect(of("executors: 3\n")).toEqual({ ...tracked, executors: 3, uses: ["executors"] });
    expect(of("reuse:\n  assistant: 100000\n")).toEqual({
      ...tracked,
      reuse: { ...REUSE_DEFAULT, assistant: 100_000 },
      uses: ["reuse"],
    });
    expect(of("daily: /mine\n")).toEqual({
      ...tracked,
      daily: { prompt: "/mine", at: "07:00", minutes: 420 },
      uses: ["daily"],
    });
    expect(of("mcp:\n  - .mcp/b.json\n")).toEqual({
      ...tracked,
      mcp: [".mcp/b.json"],
      uses: ["mcp"],
    });
    // Written with nothing under it, a key is still the private file's.
    expect(of("mcp:\ntimezone:\n")).toEqual({
      ...tracked,
      timezone: "",
      mcp: [],
      uses: ["timezone", "mcp"],
    });
  });

  it("the machine's option still caps the private file's executors", () => {
    const before = process.env.CLAUDE_PLUGIN_OPTION_EXECUTORS;
    process.env.CLAUDE_PLUGIN_OPTION_EXECUTORS = "2";
    try {
      expect(project(pairOf("", "executors: 4\n"))).toMatchObject({ executors: 2, capped: 4 });
    } finally {
      if (before === undefined) delete process.env.CLAUDE_PLUGIN_OPTION_EXECUTORS;
      else process.env.CLAUDE_PLUGIN_OPTION_EXECUTORS = before;
    }
  });

  it("with none, a project reads as before, with no project to send to and no sender", () => {
    const root = pairOf("mcp:\n  - .mcp/a.json\n");
    const read = project(root);
    expect(read.projects).toEqual([]);
    expect({ ...read.senders }).toEqual({});
    expect(read.local).toMatchObject({ found: false, uses: [], unknown: [], left: [] });
    expect(read).toMatchObject({
      name: "Runs",
      branch: "test",
      timezone: "",
      executors: 1,
      capped: 0,
      reuse: { ...REUSE_DEFAULT },
      daily: null,
      mcp: [".mcp/a.json"],
      found: true,
    });
  });

  it("plans check names a key in the wrong file", () => {
    const left = check(pairOf(`projects:\n  Other: /home/me/other\nsenders:\n  Other: ${key}\n`));
    for (const one of ["projects", "senders"])
      expect(left.stdout).toContain(
        `.claude/workflow.md still has a ${one}: line, which is no longer read: move it and the lines under it to .claude/workflow.local.md, a file of this checkout that git ignores.\n`,
      );
    expect(left.status).toBe(1);
    expect(check(pairOf(`machines:\n  Other: ${key} http://127.0.0.1:1/\n`)).stdout).toContain(
      ".claude/workflow.md has a machines: line, which is not read there: move it and the lines under it to .claude/workflow.local.md, a file of this checkout that git ignores.\n",
    );
    const unknown = check(pairOf("", "branch: main\n"));
    expect(unknown.stdout).toContain(
      '.claude/workflow.local.md: the key "branch" is not one this file takes. It takes projects, senders, machines, assistant, timezone, executors, reuse, daily and mcp; every other key goes in .claude/workflow.md.\n',
    );
    expect(unknown.status).toBe(1);
  });

  it("the setup file's assistant key takes one value", () => {
    const other = check(pairOf("", "assistant: other\n"));
    expect(other.stdout).toContain(
      'assistant in .claude/workflow.local.md is "other": the only value is paseo.\n',
    );
    expect(other.status).toBe(1);
    expect(project(pairOf("", "assistant: other\n")).assistant).toBe("");
    expect(check(pairOf("", "assistant:\n  - paseo\n")).stdout).toContain(
      'assistant in .claude/workflow.local.md is "- paseo": the only value is paseo.\n',
    );
    const paseo = pairOf("", "assistant: paseo\n");
    expect(check(paseo).status).toBe(0);
    expect(project(paseo).assistant).toBe("paseo");
    expect(project(pairOf("assistant: paseo\n")).assistant).toBe("");
  });

  it("plans check names what of it is not read, and a map where one value goes breaks nothing", () => {
    const faults = (mine: string) => {
      const root = pairOf("executors: 4\ntimezone: Europe/Madrid\n");
      writeFileSync(join(root, LOCAL), mine);
      const { stdout, status } = check(root);
      return { stdout, status, read: project(root) };
    };
    const spaced = faults(`---\nsenders:\n  Home Lab: ${key}\n---\n`);
    expect(spaced.stdout).toContain(
      `.claude/workflow.local.md: line 3 is not read ("Home Lab: ${key}"): under a key, write "<name>: <value>" on one line; a name with a space in it cannot be read.\n`,
    );
    expect(spaced.status).toBe(1);
    const bare = faults("executors: 3\n");
    expect(bare.stdout).toContain(
      ".claude/workflow.local.md is not read: its keys go between two lines that hold --- alone, the first of them the file's first line.\n",
    );
    expect(bare.status).toBe(1);
    expect(bare.read.executors).toBe(4);
    // Lines ended as Windows ends them are read; a blank file, and a key with nothing under it, are no fault.
    expect(faults("---\r\nexecutors: 3\r\n---\r\n")).toMatchObject({
      status: 0,
      read: { executors: 3 },
    });
    expect(faults("\n").status).toBe(0);
    expect(faults("---\n---\n").status).toBe(0);
    expect(faults("---\nexecutors:\ntimezone:\n---\n")).toMatchObject({
      status: 0,
      read: { executors: 1, timezone: "" },
    });
    const maps = faults("---\nexecutors:\n  count: 2\ntimezone:\n  name: UTC\n---\n");
    expect(maps.read).toMatchObject({ executors: 1, timezone: "" });
    expect(maps.stdout).toContain(
      ".claude/workflow.local.md: executors: a map is no whole number of 1 or more.\n",
    );
    expect(maps.stdout).toContain(
      ".claude/workflow.local.md: timezone: a map is no time zone this machine knows;",
    );
    expect(maps.status).toBe(1);
  });

  it("plans check names a private file git tracks or does not ignore", () => {
    const root = pairOf("", "executors: 2\n");
    const g = gitIn(root);
    const clean = check(root);
    expect(clean.stdout).not.toContain("workflow.local.md");
    expect(clean.status).toBe(0);
    expect(g("status", "--porcelain")).not.toContain("workflow.local.md");
    writeFileSync(join(root, ".gitignore"), "!.claude/**\n");
    const open = check(root);
    expect(open.stdout).toContain(
      ".claude/workflow.local.md is not ignored by git. The plugin's line for it in .git/info/exclude is overruled by a line of the project's .gitignore that begins with !. Add the line .claude/workflow.local.md at the end of .gitignore.\n",
    );
    expect(open.status).toBe(1);
    // What the line says to do clears it.
    writeFileSync(join(root, ".gitignore"), "!.claude/**\n.claude/workflow.local.md\n");
    expect(check(root).status).toBe(0);
    g("add", "-f", LOCAL);
    const held = check(root);
    expect(held.stdout).toContain(
      ".claude/workflow.local.md is tracked by git, and it holds one person's setup: take it out of git (git rm --cached .claude/workflow.local.md).\n",
    );
    expect(held.status).toBe(1);
  });

  it("plans check leads a fault by the private file's path when the key is its", () => {
    const faults = (front: string, mine?: string) => {
      const { stdout, status } = check(pairOf(front, mine));
      expect(status).toBe(1);
      return stdout;
    };
    const siblings = faults(
      "",
      "projects:\n  Wrong: hooks.example/q\nsenders:\n  Bad: not-a-key\n",
    );
    expect(siblings).toContain(
      ".claude/workflow.local.md: projects: Wrong's value is none of a path that begins with /, an address that begins with http:// or https://, such an address followed by the word fetch, and the word fetches.\n",
    );
    expect(siblings).toContain(
      ".claude/workflow.local.md: senders: Bad's value is not a public key in the form plans send --key prints.\n",
    );
    const keys: [string, RegExp][] = [
      ["executors: none\n", /executors: none is no whole number of 1 or more\.\n/],
      ["daily:\n  at: 06:30\n", /daily: names no prompt\.\n/],
      ["timezone: Nowhere/Here\n", /timezone: Nowhere\/Here is no time zone this machine knows;/],
    ];
    for (const [front, words] of keys) {
      expect(faults("", front)).toMatch(
        new RegExp(`^\\.claude/workflow\\.local\\.md: ${words.source}`, "m"),
      );
      expect(faults(front)).toMatch(new RegExp(`^${words.source}`, "m"));
    }
    const clean = check(
      pairOf("", `projects:\n  Other: /home/me/other\nsenders:\n  Other: ${key}\n`),
    );
    expect(clean.stdout).not.toMatch(/projects|senders/);
    expect(clean.status).toBe(0);
  });

  it("git ignores it, and the starter file says which keys go there", () => {
    expect(QUEUE_IGNORES).toContain(LOCAL);
    const text = starter(dir("private-starter-"));
    expect(text).toContain(
      "# projects, senders and machines (plans send, plans machine) are one person's setup: they go in .claude/workflow.local.md, which git ignores, and timezone, executors, reuse, daily and mcp may go there too\n",
    );
    expect(text).not.toMatch(/^# (projects|senders):/m);
  });

  // The project file's keys, which scripts/project.mjs reads.
  it("the docs say which file takes which key", () => {
    const docs = (path: string) =>
      readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\s+/g, " ");
    const handbook = docs("plugins/workflow/docs/workflow.md");
    const [, tracked, mine] =
      /## The project file .*?```(.*?)```.*?```(.*?)```/.exec(handbook) ?? [];
    expect(tracked).not.toMatch(/projects:|senders:/);
    for (const one of ["projects", "senders", "timezone", "executors", "reuse", "daily", "mcp"]) {
      expect(mine).toContain(` ${one}:`);
      expect(docs("INSTALL.md")).toContain(`\`${one}\``);
      expect(docs("plugins/workflow/skills/setup/SKILL.md")).toContain(`\`${one}\``);
    }
  });
});

// A plan that asks for it has its result judged last, without the diff.
describe("the result review", () => {
  const plugin = new URL("../plugins/workflow/", import.meta.url).pathname;
  const read = (path: string) => readFileSync(join(plugin, path), "utf8");

  // Structure: the frontmatter Claude Code reads.
  it("has the result reviewer agent, without the diff", () => {
    const text = read("agents/result-reviewer.md");
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text)![1];
    expect(front).toContain("name: result-reviewer");
    expect(front).toMatch(/^model: opus$/m);
    expect(front).toMatch(/^tools: Read, Glob, Bash$/m);
  });
});

// Plans, briefs and the plugin's docs are read by cold readers in rounds.
describe("what an agent writes for another to read is read cold", () => {
  const plugin = new URL("../plugins/workflow/", import.meta.url).pathname;
  const read = (path: string) => readFileSync(join(plugin, path), "utf8");

  // Structure: the frontmatter Claude Code reads, and the answer's lines the cold-read skill sorts.
  it("the reader has one tool, no CLAUDE.md, a turn limit and answers in five lines", () => {
    const reader = read("agents/cold-reader.md");
    const front = /^---\n([\s\S]*?)\n---\n/.exec(reader)![1];
    expect(front).toContain("name: cold-reader");
    expect(front).toMatch(/^tools: Read$/m);
    expect(front).toMatch(/^omitClaudeMd: true$/m);
    expect(front).toMatch(/^maxTurns: 8$/m);
    for (const line of [
      "Words:",
      '- "<the word as written>", <the heading it is under>: <your best guess, or "no guess">',
      "Sentences:",
      '- "<its first eight words>", <the heading>: <one reading> | <the other>',
      "In my words: <the sentences>",
    ])
      expect(reader.split("\n"), line).toContain(line);
    expect(reader).toContain("`Words: none.`, `Sentences: none.` or `Rules: none.`");
  });
});

// What the queue writes on GitHub has rules, a shape for each kind
// and readers that report a broken one.
describe("what the queue writes on GitHub", () => {
  const plugin = new URL("../plugins/workflow/", import.meta.url).pathname;
  const read = (path: string) => readFileSync(join(plugin, path), "utf8");

  // Structure: the limits, and a link to the file from each file that posts.
  it("the examples of github-writing.md keep its limits, and each file whose agent posts names it", () => {
    // Codex C5: the examples keep the limits they teach.
    const raw = read("docs/github-writing.md");
    const commit = /### A commit message\n[\s\S]*?\n\n {4}(.+)\n/.exec(raw)![1];
    expect([...commit].length, commit).toBeLessThanOrEqual(70);
    const review = /### A review\n[\s\S]*?\n\n((?:>.*\n)+)/.exec(raw)![1].replace(/^> ?/gm, "");
    expect([...review].length).toBeLessThanOrEqual(800);
    for (const path of [
      "docs/github.md",
      "docs/description.md",
      "docs/push.md",
      "agents/maker.md",
      "skills/cold-read/SKILL.md",
    ])
      expect(read(path), path).toContain("github-writing.md");
  });
});

describe("the tests' git", () => {
  it("a repository a test makes has the person's fsmonitor setting turned off", () => {
    const dir = mkdtempSync(join(tmpdir(), "fsmonitor-"));
    try {
      execFileSync("git", ["init", "-q", dir]);
      const value = spawnSync("git", ["config", "--get", "core.fsmonitor"], {
        cwd: dir,
        encoding: "utf8",
      });
      expect(value.stdout.trim()).toBe("false");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the tests' own project, chats and claude", () => {
  const run = process.env.WORKFLOW_TESTS_TMPDIR || "";

  it("gives each test file a temporary folder of its own", async () => {
    const own = tmpdir();
    expect(own.startsWith(run + sep)).toBe(true);
    expect(process.env.WORKFLOW_DATA?.startsWith(own + sep)).toBe(true);
    // The stand-in is the run's, shared by every file.
    const standIn = (process.env.PATH || "").split(delimiter)[0];
    expect(standIn.startsWith(run + sep)).toBe(true);
    expect(standIn.startsWith(own + sep)).toBe(false);
    // Run again, as before the next file of a reused worker, the setup gives another folder.
    const env = { ...process.env };
    try {
      vi.resetModules();
      await import("./setup");
      expect(tmpdir().startsWith(run + sep)).toBe(true);
      expect(tmpdir()).not.toBe(own);
    } finally {
      Object.assign(process.env, env);
    }
  });

  it("a script started with a test's own environment acts on its file's folder", async () => {
    const found = spawnSync("sh", ["-c", "command -v claude"], { encoding: "utf8" }).stdout.trim();
    expect(found).toBe(join(run, "stand-in", "claude"));
    const said = spawnSync("claude", ["--version"], { encoding: "utf8" });
    expect([said.status, said.stdout, said.stderr]).toEqual([1, "", ""]);
    expect(process.env.WORKFLOW_SOCKS?.startsWith(tmpdir() + sep)).toBe(true);
    const summary = join(tmpdir(), "project", ".claude", "tokens.json");
    // Removed first, so the one found is this script's. The background summary
    // of an earlier case may hold the guard, and then this one writes nothing: it is run again.
    rmSync(summary, { force: true });
    const written = () => {
      const { status, stderr } = spawnSync(
        "node",
        [join(scripts, "plan-queue.mjs"), "cost", "--summary"],
        { encoding: "utf8" },
      );
      expect([status, stderr]).toEqual([0, ""]);
      return existsSync(summary);
    };
    await expect.poll(written, { timeout: 20_000 }).toBe(true);
  });

  it.skipIf(!existsSync("/proc"))("the end of a run ends the scripts it left", async () => {
    const folder = join(dir("leftover-"), "plugins", "workflow", "scripts");
    mkdirSync(folder, { recursive: true });
    const script = join(folder, "sleeper.mjs");
    writeFileSync(script, 'console.log("up");\nsetTimeout(() => {}, 600_000);\n');
    const value = join(folder, "run");
    const sleepers = [value, `${value}-other`].map((WORKFLOW_TESTS_TMPDIR) =>
      spawn("node", [script], {
        env: { ...process.env, WORKFLOW_TESTS_TMPDIR },
        stdio: ["ignore", "pipe", "ignore"],
      }),
    );
    try {
      await Promise.all(sleepers.map((one) => new Promise((up) => one.stdout.once("data", up))));
      const [left, other] = sleepers;
      const ended = new Promise((end) => left.once("exit", (_code, signal) => end(signal)));
      expect(endLeftovers(value)).toBe(1);
      expect(await ended).toBe("SIGTERM");
      expect([other.exitCode, other.signalCode]).toEqual([null, null]);
      expect(() => process.kill(other.pid as number, 0)).not.toThrow();
    } finally {
      for (const one of sleepers) one.kill("SIGKILL");
    }
  });
});

describe("the tools an agent file disallows", () => {
  // Structure: the frontmatter Claude Code reads.
  it("no agent of the queue has Workflow, and the executor no ScheduleWakeup", () => {
    const raw = (agent: string) =>
      readFileSync(new URL(`../plugins/workflow/agents/${agent}.md`, import.meta.url), "utf8");
    const disallowed = (agent: string) =>
      /^disallowedTools: (.*)$/m.exec(raw(agent))?.[1].split(", ") || [];
    for (const agent of ["executor", "planner", "assistant"])
      expect(disallowed(agent)).toContain("Workflow");
    expect(disallowed("executor")).toContain("ScheduleWakeup");
    for (const agent of ["planner", "assistant"])
      expect(disallowed(agent)).not.toContain("ScheduleWakeup");
  });
});
