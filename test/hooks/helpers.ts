// The helpers of the hooks' tests: the scripts run as real processes against a
// throwaway git repository, one for each test file.
// Vitest evaluates this file again for each test file that imports it (its
// `isolate`, on by default), so the hooks set here run once in each, and each
// has a `repo` of its own.
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll } from "vitest";
import { SETUP_VARIABLES } from "../setup-variables";

export const here = new URL("../../plugins/workflow/scripts/", import.meta.url).pathname;

// The plugin's `owner` option, as Claude Code exports it to a hook.
process.env.CLAUDE_PLUGIN_OPTION_OWNER = "Javi";
process.env.CLAUDE_PLUGIN_OPTION_MACHINE = "lab";
// The end timer and the stops are recorded here, so no hook a test runs
// leaves a timer sleeping for an hour.
process.env.WORKFLOW_STOP_LOG = join(tmpdir(), `workflow-stops-hooks-${process.pid}.log`);

export let repo: string;

/** The temporary folders and files the tests make, removed once they have all run. */
export const made: string[] = [];
afterAll(() => {
  for (const path of made) rmSync(path, { recursive: true, force: true });
});
/** A temporary folder, removed after the tests. */
export const temp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  made.push(dir);
  return dir;
};
/** git in `cwd`, as a user with a name, its output trimmed. */
export const g = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
/**
 * An environment for a script that is to have none of this process's own
 * variables but those SETUP_VARIABLES lists, which keep it off this machine's
 * real folders and settings and let the run's end find it, and `own`, which
 * win over them.
 */
export const bareEnv = (own: Record<string, string> = {}): Record<string, string> => ({
  ...Object.fromEntries(
    SETUP_VARIABLES.flatMap((name) => {
      const value = process.env[name];
      return value === undefined ? [] : [[name, value]];
    }),
  ),
  ...own,
});
/** A port the system says is free: listened on as port 0, read, closed. */
export const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
/** A session's queue state file. */
export const stateFile = (id: string) => join(tmpdir(), `workflow-queue-${id}.json`);
/** A plan's dated header line. */
export const headerLine = (day: string) => `Plan only, ${day}, for Javi; the executor builds it.`;
/** A plan's title and header paragraph. */
export const header = (day: string) => `# A plan\n\n${headerLine(day)}\n\n`;
/** A project of its own: a repository with a project file naming it, `body` under it, and `plans/`. */
export const fixture = (name: string, front = "", body = "") => {
  const dir = temp(`queue-${name.toLowerCase()}-`);
  g(dir, "init", "-q");
  mkdirSync(join(dir, ".claude"), { recursive: true });
  mkdirSync(join(dir, "plans"), { recursive: true });
  writeFileSync(
    join(dir, ".claude", "workflow.md"),
    `---\nname: ${name}\nbranch: test\n${front}---\n${body}`,
  );
  return dir;
};
/**
 * A `claude` in place of the real one, `<dir>/claude`: `agents --json` prints
 * the rows in `rows` (`STUB_ROWS` when set), a `--bg` start adds its session
 * there, `<prefix>-<time>` (`<prefix>-<n>-<time>` when `numbered`), with
 * `status` when given, and says so; with
 * `STUB=untrusted` it fails as an untrusted folder does, and with
 * `STUB=backgrounded` it prints `claude --bg`'s confirmation and adds no row,
 * as a session `claude agents` does not list yet, after `STUB_WARNING` when
 * set and under `STUB_BG_NAME` when set, its id the one `STUB_BG_IDS` (a
 * JSON map) gives the name of the folder it runs in, else 1234abcd. With
 * `STUB_ROW_AFTER=<ms>` a `--bg` start adds its row that many milliseconds
 * later, its id the one `STUB_BG_IDS` gives the folder when set, quietly
 * when the folder is gone by then. With `STUB_SILENT` set a `--bg` start
 * prints no `Started` line, its row added as before, at once or
 * `STUB_ROW_AFTER` later. With `STUB=backgrounded`, `STUB_OTHER=<id>` adds,
 * at once, a row of the start's name under that id, as another start's
 * session that took the name (busy, or with no process when
 * `STUB_OTHER_STOPPED` is set), and `STUB_BG_AFTER=<ms>` prints the line that
 * many milliseconds later, with `STUB_OTHER_CWD` the other row's folder in
 * place of the start's. With `STUB_LATER=<rows>` a `backgrounded` start marks
 * itself launched, and `agents` lists those rows too once it has and no
 * `.started` file is left beside the rows: after the start is confirmed.
 * `stop` exits 1 when `STUB_STOP_FAILS` is set,
 * else 0, printing nothing. `calls` logs each call, cut at 80 characters unless `whole`.
 */
export const fakeClaude = (
  dir: string,
  {
    prefix = "stub",
    numbered = false,
    status = "",
    calls = "",
    whole = false,
    rows = join(dir, "rows.json"),
  } = {},
) => {
  writeFileSync(rows, "[]");
  const script = join(dir, "claude");
  writeFileSync(
    script,
    `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const rows = process.env.STUB_ROWS || ${JSON.stringify(rows)};
${calls ? `fs.appendFileSync(${JSON.stringify(calls)}, args.join(" ")${whole ? "" : ".slice(0, 80)"} + "\\n");` : ""}
if (args[0] === "--version") {
  if (process.env.STUB_VERSION) console.log(process.env.STUB_VERSION + " (Claude Code)");
  process.exit(0);
}
if (args[0] === "stop") process.exit(process.env.STUB_STOP_FAILS ? 1 : 0);
else if (args[0] === "agents") {
  const dir = require("node:path").dirname(rows);
  const later =
    process.env.STUB_LATER &&
    fs.existsSync(rows + ".launched") &&
    !fs.readdirSync(dir).some((file) => file.endsWith(".started"));
  const listed = fs.readFileSync(rows, "utf8");
  process.stdout.write(later ? JSON.stringify([...JSON.parse(listed), ...JSON.parse(process.env.STUB_LATER)]) : listed);
}
else if (process.env.STUB === "untrusted") {
  console.error("Workspace not trusted. Run claude in " + process.cwd() + " once and accept the trust prompt, then retry.");
  process.exit(1);
} else if (process.env.STUB === "backgrounded") {
  if (process.env.STUB_WARNING) console.error(process.env.STUB_WARNING);
  const name = process.env.STUB_BG_NAME || args[args.indexOf("--name") + 1];
  const id = JSON.parse(process.env.STUB_BG_IDS || "{}")[require("node:path").basename(process.cwd())];
  if (process.env.STUB_OTHER) {
    const all = JSON.parse(fs.readFileSync(rows, "utf8"));
    all.push({ sessionId: process.env.STUB_OTHER, name, kind: "background", ...(process.env.STUB_OTHER_STOPPED ? {} : { status: "busy" }), cwd: process.env.STUB_OTHER_CWD || process.cwd() });
    fs.writeFileSync(rows, JSON.stringify(all));
  }
  if (process.env.STUB_LATER) fs.writeFileSync(rows + ".launched", "");
  const say = () => console.log("backgrounded · " + (id || "1234abcd") + " · " + name);
  const after = Number(process.env.STUB_BG_AFTER || 0);
  if (after) setTimeout(say, after);
  else say();
} else if (args.includes("--bg")) {
  const name = args[args.indexOf("--name") + 1];
  const cwd = process.cwd();
  const add = () => {
    const all = JSON.parse(fs.readFileSync(rows, "utf8"));
    const id = JSON.parse(process.env.STUB_BG_IDS || "{}")[require("node:path").basename(cwd)];
    all.push({ sessionId: id || "${prefix}-" + ${numbered ? `all.length + "-" + ` : ""}Date.now(), name, kind: "background", ${status ? `status: "${status}", ` : ""}cwd });
    fs.writeFileSync(rows, JSON.stringify(all));
  };
  const after = Number(process.env.STUB_ROW_AFTER || 0);
  if (after)
    setTimeout(() => {
      try {
        add();
      } catch {
        // The test's folder is gone: nothing to list.
      }
    }, after);
  else add();
  if (!process.env.STUB_SILENT) console.log("Started " + name);
}
`,
  );
  chmodSync(script, 0o755);
  return script;
};

/**
 * Gives a test repository the `origin/<branch>` an executor's worktree is
 * made from: an empty commit, under the remote's name, once.
 */
export function withOrigin(dir: string, branch = "test") {
  try {
    g(dir, "rev-parse", "-q", "--verify", `refs/remotes/origin/${branch}`);
    return;
  } catch {
    // Not there yet.
  }
  g(dir, "commit", "-q", "--allow-empty", "-m", "start");
  g(dir, "update-ref", `refs/remotes/origin/${branch}`, "HEAD");
}

export function run(
  script: string,
  args: string[],
  input: object,
  env: Record<string, string> = {},
) {
  return execFileSync("node", [script, ...args], {
    input: JSON.stringify(input),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: repo, ...env },
  });
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "workflow-hooks-"));
  execFileSync("git", ["init", "-q"], { cwd: repo });
  mkdirSync(join(repo, ".claude"), { recursive: true });
  writeFileSync(
    join(repo, ".claude", "workflow.md"),
    `---
name: Test
branch: test
run: image.yml
ui:
  - "apps/*/src/{components,app}/**"
  - "packages/{ui,editor,player}/src/**"
catalogue: docs/patterns
---

# Test
`,
  );
  mkdirSync(join(repo, "docs", "patterns"), { recursive: true });
  mkdirSync(join(repo, "packages", "player", "src", "components"), { recursive: true });
  mkdirSync(join(repo, "apps", "forum", "src", "components"), { recursive: true });
  writeFileSync(
    join(repo, "docs", "patterns", "chat.md"),
    `---
paths:
  - "packages/player/src/components/{ChatBox,Keypad}.tsx"
---

# The chat box and the calculator

- **The calculator opens in the field's place.** (Javi, 11 October) One place to work.
- **Keys are drawn as a grid.** (the agent's choice, 17 September)
- **The chat has a Stop button.** (as ChatGPT does, 1 October)
`,
  );
  writeFileSync(
    join(repo, "docs", "patterns", "buttons.md"),
    `# Buttons

- **Icon buttons carry a tooltip.** (Javi, 3 September)
`,
  );
  writeFileSync(
    join(repo, "docs", "patterns", "destructive.md"),
    `---
signals:
  - "\\bdelete\\b"
  - "<ConfirmButton\\b"
---

# Destructive actions

- **Deleting asks to confirm with the consequence named, through ConfirmButton.** (Javi, 3 September)
- **Undo where it is cheap.** (as Gmail does, 5 September)
`,
  );
});

afterAll(() => rmSync(repo, { recursive: true, force: true }));

/** `list()` in a child process, with `live` as the sessions. */
export function listIn(dir: string, live: object[]): string {
  return execFileSync(
    "node",
    [
      "--input-type=module",
      "-e",
      `import { list } from ${JSON.stringify(join(here, "plan-queue.mjs"))};
       console.log(list({ live: JSON.parse(process.env.LIVE) }));`,
    ],
    {
      encoding: "utf8",
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, LIVE: JSON.stringify(live) },
    },
  );
}

export function listWith(live: object[]): string {
  return listIn(repo, live);
}

/**
 * The queue run against a stub of `claude`, for the daily prompt and the reports
 * look: `agents` lists the rows of `rows.json`, `-p` records a send and answers
 * sent or refused, `--bg` adds a row; a project of one open assistant chat;
 * the queue at a clock of its own; a cold chat's project.
 */
export function queueStub(prefix: string) {
  const stub = temp(prefix);
  const socks = join(stub, "socks");
  beforeAll(() => {
    mkdirSync(socks);
    writeFileSync(join(socks, "111.sock"), "");
    // agents lists the rows; -p records the send and answers sent or refused; --bg adds a row.
    writeFileSync(
      join(stub, "claude"),
      `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "--version" || args[0] === "stop") process.exit(0);
if (args[0] === "agents") process.stdout.write(fs.readFileSync(process.env.STUB_ROWS, "utf8"));
else if (args[0] === "-p") {
  fs.appendFileSync(process.env.STUB_SENT, JSON.stringify({ args }) + "\\n");
  const content = process.env.STUB_FAIL
    ? "No agent named 'Runs' is reachable"
    : [{ type: "text", text: '{"success":true,"message":"Message sent"}' }];
  console.log(JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content }] } }));
} else if (args.includes("--bg")) {
  fs.appendFileSync(process.env.STUB_LAUNCHES, JSON.stringify(args) + "\\n");
  if (process.env.STUB_BG_FAIL) {
    console.error("Workspace not trusted.");
    process.exit(1);
  }
  const name = args[args.indexOf("--name") + 1];
  const all = JSON.parse(fs.readFileSync(process.env.STUB_ROWS, "utf8"));
  all.push({ sessionId: "daily-opened-" + Date.now(), name, kind: "background", status: "idle", pid: 333, cwd: process.cwd() });
  fs.writeFileSync(process.env.STUB_ROWS, JSON.stringify(all));
  console.log("Started " + name);
}
`,
    );
    chmodSync(join(stub, "claude"), 0o755);
  });
  const chat = (dir: string) => ({
    sessionId: `daily-${process.pid}-111`,
    name: "Runs Assistant",
    kind: "background",
    status: "idle",
    pid: 111,
    startedAt: 111,
    cwd: dir,
  });
  const project = (front = "daily: /file-reports\n", rows: object[] | null = null) => {
    const dir = fixture("Runs", front);
    withOrigin(dir);
    writeFileSync(join(dir, "rows.json"), JSON.stringify(rows ?? [chat(dir)]));
    return dir;
  };
  const queue = (dir: string, args: string[], now: number, extra: Record<string, string> = {}) => {
    const { WORKFLOW_LIVE: _, ...rest } = process.env;
    return spawnSync("node", [join(here, "plan-queue.mjs"), ...args], {
      encoding: "utf8",
      input: extra.INPUT ?? "",
      env: {
        ...rest,
        WORKFLOW_ROOT: dir,
        CLAUDE_PROJECT_DIR: dir,
        CLAUDE_CODE_SESSION_ID: "",
        WORKFLOW_GH: "/bin/false",
        WORKFLOW_CLAUDE: join(stub, "claude"),
        WORKFLOW_SOCKS: socks,
        WORKFLOW_NOW: String(now),
        WORKFLOW_STOP_LOG: join(dir, "stops.log"),
        WORKFLOW_STARTS_LOG: join(dir, "starts.log"),
        WORKFLOW_USAGE_FILE: join(dir, "usage.json"),
        WORKFLOW_WEBHOOK_SECRET: "",
        WORKFLOW_SECRETS_FILE: "",
        WORKFLOW_APP_ID: "",
        WORKFLOW_APP_KEY: "",
        CLAUDE_PLUGIN_OPTION_OWNER: "Javi",
        CLAUDE_PLUGIN_OPTION_MACHINE: "lab",
        STUB_ROWS: join(dir, "rows.json"),
        STUB_SENT: join(dir, "sent.log"),
        STUB_LAUNCHES: join(dir, "launches.log"),
        ...extra,
      },
    }).stdout;
  };
  const linesOf = (file: string) =>
    existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean) : [];
  const sent = (dir: string): string[] =>
    linesOf(join(dir, "sent.log")).map((line) => JSON.parse(line).args.at(-1));
  /** A chat of its own id, so no other case's state file is its. */
  const coldChat = (dir: string, more: object = {}) => ({
    ...chat(dir),
    sessionId: `c0bea7ab-${basename(dir)}`,
    ...more,
  });
  /** A project whose one chat is `row`, its last turn `minutes` ago, its transcript said. */
  const quietProject = (front: string, minutes: number, more: object = {}) => {
    const dir = project(front, []);
    const row = coldChat(dir, more);
    writeFileSync(join(dir, "rows.json"), JSON.stringify([row]));
    const folder = join(process.env.WORKFLOW_PROJECTS as string, dir.replace(/[^a-zA-Z0-9]/g, "-"));
    mkdirSync(folder, { recursive: true });
    const then = Date.now() - minutes * 60_000;
    writeFileSync(
      join(folder, `${row.sessionId}.jsonl`),
      [
        { type: "user", message: { role: "user", content: "Write the brief on the daily cost." } },
        {
          type: "assistant",
          timestamp: new Date(then).toISOString(),
          message: {
            id: "m1",
            model: "claude-opus-5-5",
            content: [{ type: "text", text: "I will write it once the run is in." }],
            usage: { cache_read_input_tokens: 100_000, output_tokens: 10 },
          },
        },
      ]
        .map((one) => JSON.stringify(one))
        .join("\n"),
    );
    return { dir, id: row.sessionId };
  };
  const launchesOf = (dir: string): string[][] =>
    linesOf(join(dir, "launches.log")).map((line) => JSON.parse(line));
  const freshOf = (dir: string) =>
    JSON.parse(readFileSync(join(dir, "rows.json"), "utf8")).find((row: { sessionId: string }) =>
      row.sessionId.startsWith("daily-opened-"),
    )?.sessionId as string;
  const stopsOf = (dir: string) => linesOf(join(dir, "stops.log"));
  return {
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
  };
}
