import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { appLine, webhookLine, unreadLines } from "../../plugins/workflow/scripts/plan-queue.mjs";
import { WEBHOOK_EVENTS } from "../../plugins/workflow/scripts/github-webhook.mjs";
import { freePort, fakeClaude } from "./helpers";

// plans/app-old-registration-said.md: an app that cannot send a failed run is said once, and its
// listener reads them itself until it can; plans/issue-comments-reach-assistant.md: any event
// the queue reads.
describe("an app that sends no failed run", () => {
  const both = ["Actions read and write", "the Workflow run event"];
  const url = "https://github.com/settings/installations/7";
  const sends = ["failed run"];
  const app = { where: "app" as const, what: both, sends, slug: "docs-claude", repo: "o/r" };
  const installation = {
    where: "installation" as const,
    what: both,
    sends,
    slug: "docs-claude",
    url,
    repo: "o/r",
  };

  it("webhookLine says it while it holds, and is unchanged without", () => {
    const record = { pid: 1, port: 8789, at: Date.now(), lastAt: 0 };
    expect(webhookLine(record)).toMatch(/^The webhook: listening on 8789 since \d\d:\d\d\.$/);
    expect(webhookLine({ ...record, lacks: app })).toMatch(
      /^The webhook: listening on 8789 since \d\d:\d\d; the project's GitHub App is sent no failed run \(the app lacks Actions read and write and the Workflow run event\), so the project's Claude looks for them itself every five minutes\.$/,
    );
    expect(webhookLine({ ...record, lastAt: Date.now(), lacks: installation })).toMatch(
      /, last delivery \d\d:\d\d; the project's GitHub App is sent no failed run \(the app's new permissions are not accepted\), so the project's Claude looks for them itself every five minutes\.$/,
    );
  });

  // plans/issue-comments-reach-assistant.md, part 1.
  it("appLine and webhookLine say what the app is not sent", () => {
    const comments = {
      ...app,
      what: ["the Issues event", "the Issue comment event", "the Pull request review event"],
      sends: ["issue", "comment", "review"],
    };
    expect(appLine(comments)).toBe(
      "The project's Claude is sent no issue, comment or review by GitHub when one is written, and looks for them itself, every five minutes. The project's GitHub App docs-claude lacks the Issues event, the Issue comment event and the Pull request review event: add them in the app's settings on GitHub (Settings, Developer settings, GitHub Apps, docs-claude, Permissions & events), and accept the app's new permissions if GitHub then asks.",
    );
    expect(appLine({ ...installation, sends: ["merge", "comment"] })).toBe(
      "The project's Claude is sent no merge or comment by GitHub when one is written, and looks for them itself, every five minutes. The project's GitHub App docs-claude has new permissions that are not accepted on the repository o/r yet: accept them at https://github.com/settings/installations/7.",
    );
    const record = { pid: 1, port: 8789, at: Date.now(), lastAt: 0 };
    expect(webhookLine({ ...record, lacks: comments })).toMatch(
      /^The webhook: listening on 8789 since \d\d:\d\d; the project's GitHub App is sent no issue, comment or review \(the app lacks the Issues event, the Issue comment event and the Pull request review event\), so the project's Claude looks for them itself every five minutes\.$/,
    );
    // A record an older listener wrote has no sends: it lacked what a failed run needs.
    const { sends: _, ...old } = app;
    expect(appLine(old)).toMatch(/^The project's Claude is sent no failed run by GitHub when/);
    expect(webhookLine({ ...record, lacks: old })).toContain(
      "; the project's GitHub App is sent no failed run (the app lacks",
    );
  });

  // plans/checks-read-with-the-app.md, parts 1 and 2.
  it("unreadLines says a list or the checks GitHub would not give, and nothing without", () => {
    expect(unreadLines({})).toEqual([]);
    expect(unreadLines({ readAt: "2026-11-15T09:00:00.000Z", runs: [] })).toEqual([]);
    const at = "2026-11-15T09:12:00.000Z";
    const [read] = unreadLines({
      unread: {
        at,
        said: [
          "the open pull requests (GraphQL: Resource not accessible by personal access token)",
          "the runs of #132 and #118 (out of time)",
        ],
      },
    });
    expect(read).toMatch(
      /^GitHub: the read at \d\d:\d\d could not read the open pull requests \(GraphQL: Resource not accessible by personal access token\); the runs of #132 and #118 \(out of time\); plans github reads again\.$/,
    );
    const lines = unreadLines({
      checksUnread: {
        at: Date.parse(at),
        why: "GraphQL: Resource not accessible by personal access token",
      },
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(
      /^GitHub: the pull requests' checks could not be read at \d\d:\d\d \(GraphQL: Resource not accessible by personal access token\), so the Stop hook names no failed check; GH_TOKEN needs Checks and Commit statuses read\.$/,
    );
  });

  it("appLine says what to add and where, it for one and them for two, or where to accept", () => {
    expect(appLine(app)).toBe(
      "The project's Claude is sent no failed run by GitHub when one is written, and looks for them itself, every five minutes. The project's GitHub App docs-claude lacks Actions read and write and the Workflow run event: add them in the app's settings on GitHub (Settings, Developer settings, GitHub Apps, docs-claude, Permissions & events), and accept the app's new permissions if GitHub then asks.",
    );
    expect(appLine({ ...app, what: ["the Workflow run event"] })).toBe(
      "The project's Claude is sent no failed run by GitHub when one is written, and looks for them itself, every five minutes. The project's GitHub App docs-claude lacks the Workflow run event: add it in the app's settings on GitHub (Settings, Developer settings, GitHub Apps, docs-claude, Permissions & events), and accept the app's new permissions if GitHub then asks.",
    );
    expect(appLine(installation)).toBe(
      "The project's Claude is sent no failed run by GitHub when one is written, and looks for them itself, every five minutes. The project's GitHub App docs-claude has new permissions that are not accepted on the repository o/r yet: accept them at https://github.com/settings/installations/7.",
    );
  });

  describe("plans webhook --serve, in process", () => {
    const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
    const until = async (ok: () => boolean, ms = 20_000) => {
      const end = Date.now() + ms;
      while (!ok()) {
        if (Date.now() > end) throw new Error("timed out");
        await pause(50);
      }
    };
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const sha = "4f1c2b9a7e3d5c8b";
    let dir: string;
    let stub: string;
    // The queue's module with its root at `dir`: the root is read once, at import.
    const queueAt = async (root: string) => {
      const saved = process.env.WORKFLOW_ROOT;
      process.env.WORKFLOW_ROOT = root;
      vi.resetModules();
      try {
        return await import("../../plugins/workflow/scripts/plan-queue.mjs");
      } finally {
        if (saved === undefined) delete process.env.WORKFLOW_ROOT;
        else process.env.WORKFLOW_ROOT = saved;
      }
    };
    const env = (port: number, extra: Record<string, string> = {}) => ({
      PATH: process.env.PATH || "",
      WORKFLOW_NUMBERS: process.env.WORKFLOW_NUMBERS as string,
      WORKFLOW_ROOT: dir,
      CLAUDE_PROJECT_DIR: dir,
      WORKFLOW_WEBHOOK_SECRET: "s3cret",
      WORKFLOW_WEBHOOK_PORT: String(port),
      WORKFLOW_GH: join(stub, "gh"),
      WORKFLOW_CLAUDE: join(stub, "claude"),
      STUB_ROWS: join(stub, "rows.json"),
      WORKFLOW_STARTS_LOG: join(stub, "starts.log"),
      WORKFLOW_USAGE_FILE: join(stub, "usage.json"),
      CLAUDE_PLUGIN_OPTION_OWNER: "Javi",
      CLAUDE_PLUGIN_OPTION_MACHINE: "lab",
      WORKFLOW_APP_ID: "1",
      WORKFLOW_APP_KEY: pem,
      ...extra,
    });
    // The block's folders, made anew for a retry.
    const setUp = () => {
      stub = mkdtempSync(join(tmpdir(), "app-lacks-stub-"));
      fakeClaude(stub);
      writeFileSync(
        join(stub, "gh"),
        `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.STUB_ROWS.replace("rows.json", "asked.log"), args.join(" ") + "\\n");
const say = (value) => process.stdout.write(JSON.stringify(value));
if (args[0] === "pr" && args.includes("open"))
  say([{ number: 40, title: "Series keep their order", url: "https://github.com/o/r/pull/40",
    headRefName: "series-order", headRefOid: "${sha}", comments: [], reviews: [] }]);
else if (args[0] === "run" && args[1] === "list")
  say([{ databaseId: 5, attempt: 1, status: "completed", conclusion: "failure", headSha: "${sha}",
    workflowName: "Checks", updatedAt: "2026-11-14T21:04:00Z", url: "https://github.com/o/r/actions/runs/5" }]);
else if (args[0] === "api" && /collaborators/.test(args[1])) process.stdout.write("write");
else say([]);
`,
      );
      chmodSync(join(stub, "claude"), 0o755);
      chmodSync(join(stub, "gh"), 0o755);
      dir = mkdtempSync(join(tmpdir(), "app-lacks-"));
      execFileSync("git", ["init", "-q"], { cwd: dir });
      execFileSync("git", ["remote", "add", "origin", "https://github.com/o/r.git"], { cwd: dir });
      mkdirSync(join(dir, ".claude"));
      mkdirSync(join(dir, "plans"));
      writeFileSync(
        join(dir, ".claude", "workflow.md"),
        "---\nname: Runs\nbranch: test\nland: pull-request\n---\n\n# Runs\n",
      );
      writeFileSync(
        join(dir, "plans", "series-order.md"),
        "# Series\n\nPlan only, 14 November 2026, for Javi.\n\n## Built, 14 November 2026\n\nPull request #40 (https://github.com/o/r/pull/40) to test from branch series-order, commit 4f1c2b9a; draft.\n",
      );
    };
    const tearDown = () => {
      rmSync(dir, { recursive: true, force: true });
      rmSync(stub, { recursive: true, force: true });
    };
    beforeAll(setUp);
    afterAll(tearDown);

    // Timed: tried up to three times, since a load spike rarely lasts three tries.
    let tries = 0;
    it(
      "reads failed runs every period while the installation lacks them, and stops once it has them",
      { timeout: 60_000, retry: 2 },
      async () => {
        // A retry starts in folders of its own: nothing the try before it
        // wrote, or a child of it still running writes, is counted.
        if (tries++) {
          tearDown();
          setUp();
        }
        let has = false;
        const asked: string[] = [];
        const fetch = async (address: string) => {
          const path = new URL(address).pathname;
          asked.push(path);
          const granted = {
            permissions: { actions: "write" },
            events: ["workflow_run", "pull_request"],
          };
          const body =
            path === "/app"
              ? { slug: "docs-claude", ...granted }
              : has
                ? { id: 7, html_url: url, ...granted }
                : {
                    id: 7,
                    html_url: url,
                    permissions: { issues: "write" },
                    events: ["issues", "pull_request"],
                  };
          return new Response(JSON.stringify(body), { status: 200 });
        };
        const port = await freePort();
        const queue = await queueAt(dir);
        const { server } = await queue.webhookCommand(["--serve"], env(port), { fetch, every: 50 });
        const record = () => JSON.parse(readFileSync(join(dir, ".claude", "webhook.json"), "utf8"));
        const told = join(dir, ".claude", "webhook.told.json");
        const log = join(stub, "asked.log");
        const runLists = () =>
          (existsSync(log) ? readFileSync(log, "utf8") : "")
            .split("\n")
            .filter((line) => line.startsWith("run list")).length;
        try {
          await until(() => existsSync(join(dir, ".claude", "webhook.json")) && record().lacks);
          expect(record().lacks).toEqual({ ...installation, repo: "o/r" });
          expect(queue.webhookLine(record())).toContain(
            "; the project's GitHub App is sent no failed run (the app's new permissions are not accepted), so the project's Claude looks for them itself every five minutes.",
          );
          // The read at the start, then the timer's: run list asked again.
          await until(() => runLists() >= 2);
          await until(() => existsSync(join(dir, "plans", "github", "40.md")));
          expect(readFileSync(join(dir, "plans", "github", "40.md"), "utf8")).toContain(
            "Checks run 5 on 4f1c2b9a: https://github.com/o/r/actions/runs/5",
          );
          await until(() => JSON.parse(readFileSync(join(stub, "rows.json"), "utf8")).length > 0);
          expect(JSON.parse(readFileSync(join(stub, "rows.json"), "utf8"))[0].name).toBe(
            "Runs Assistant",
          );
          // The app gains them: lacks and the told file go, and nothing more is asked or read.
          writeFileSync(told, JSON.stringify({ told: "installation: x", at: 1 }));
          has = true;
          await until(() => !record().lacks);
          expect(existsSync(told)).toBe(false);
          await pause(2000);
          const [calls, reads] = [asked.length, runLists()];
          await pause(600);
          expect([asked.length, runLists()]).toEqual([calls, reads]);
        } finally {
          await new Promise((done) => server!.close(done));
        }
      },
    );

    // plans/issue-comments-reach-assistant.md, part 1: the app in the project that asked.
    let commentTries = 0;
    it(
      "a listener whose app lacks the Issue comment event reads every interval, and stops once the app has it",
      { timeout: 60_000, retry: 2 },
      async () => {
        if (commentTries++) {
          tearDown();
          setUp();
        }
        const file = join(dir, ".claude", "workflow.md");
        const kept = readFileSync(file, "utf8");
        writeFileSync(file, `${kept}\n## Issues\n\nOn.\n`);
        rmSync(join(dir, ".claude", "webhook.json"), { force: true });
        let has = false;
        const asked: string[] = [];
        const fetch = async (address: string) => {
          const path = new URL(address).pathname;
          asked.push(path);
          const events = WEBHOOK_EVENTS.map((e) => e.event).filter(
            (e) => has || e !== "issue_comment",
          );
          const granted = { permissions: { actions: "write", issues: "write" }, events };
          const body =
            path === "/app"
              ? { slug: "docs-claude", ...granted }
              : { id: 7, html_url: url, ...granted };
          return new Response(JSON.stringify(body), { status: 200 });
        };
        const port = await freePort();
        const queue = await queueAt(dir);
        const { server } = await queue.webhookCommand(["--serve"], env(port), { fetch, every: 50 });
        const record = () => JSON.parse(readFileSync(join(dir, ".claude", "webhook.json"), "utf8"));
        const log = join(stub, "asked.log");
        rmSync(log, { force: true });
        const reads = () =>
          (existsSync(log) ? readFileSync(log, "utf8") : "")
            .split("\n")
            .filter((line) => line.startsWith("run list")).length;
        try {
          await until(() => existsSync(join(dir, ".claude", "webhook.json")) && record().lacks);
          expect(record().lacks).toEqual({
            where: "app",
            what: ["the Issue comment event"],
            sends: ["comment"],
            slug: "docs-claude",
            repo: "o/r",
          });
          expect(queue.webhookLine(record())).toContain(
            "; the project's GitHub App is sent no comment (the app lacks the Issue comment event), so the project's Claude looks for them itself every five minutes.",
          );
          // The read at the start, then the timer's, every interval.
          await until(() => reads() >= 3);
          has = true;
          await until(() => !record().lacks);
          await pause(2000);
          const [calls, read] = [asked.length, reads()];
          await pause(600);
          expect([asked.length, reads()]).toEqual([calls, read]);
        } finally {
          writeFileSync(file, kept);
          await new Promise((done) => server!.close(done));
        }
      },
    );

    // plans/issue-comments-reach-assistant.md, Codex C5 and /code-review: issues turned on or off
    // while the listener runs.
    it(
      "a listener asks its app again when issues are turned on, reads while it lacks their events, and stops when they are off",
      { timeout: 60_000, retry: 2 },
      async () => {
        const file = join(dir, ".claude", "workflow.md");
        const kept = readFileSync(file, "utf8");
        rmSync(join(dir, ".claude", "webhook.json"), { force: true });
        // Subscribed to runs and pull requests only, as the app in the project that asked.
        const fetch = async (address: string) => {
          const granted = {
            permissions: { actions: "write", issues: "write" },
            events: ["workflow_run", "pull_request"],
          };
          const path = new URL(address).pathname;
          const body =
            path === "/app"
              ? { slug: "docs-claude", ...granted }
              : { id: 7, html_url: url, ...granted };
          return new Response(JSON.stringify(body), { status: 200 });
        };
        const port = await freePort();
        const queue = await queueAt(dir);
        const { server } = await queue.webhookCommand(["--serve"], env(port), {
          fetch,
          every: 50,
          tell: 50,
        });
        const record = () => JSON.parse(readFileSync(join(dir, ".claude", "webhook.json"), "utf8"));
        const log = join(stub, "asked.log");
        const reads = () =>
          (existsSync(log) ? readFileSync(log, "utf8") : "")
            .split("\n")
            .filter((line) => line.startsWith("run list")).length;
        try {
          await until(() => existsSync(join(dir, ".claude", "webhook.json")));
          await pause(500);
          expect(record().lacks).toBe(undefined);
          writeFileSync(file, `${kept}\n## Issues\n\nOn.\n`);
          await until(() => record().lacks);
          expect(record().lacks.sends).toEqual(["issue", "comment", "review"]);
          const before = reads();
          await until(() => reads() >= before + 2);
          writeFileSync(file, kept);
          await until(() => !record().lacks);
        } finally {
          writeFileSync(file, kept);
          await new Promise((done) => server!.close(done));
        }
      },
    );

    // Codex: what the app has unknown is read for anyway; pull requests off end the reads.
    it(
      "reads while GitHub's answer fails, and stops once pull requests are off",
      { timeout: 60_000, retry: 2 },
      async () => {
        let calls = 0;
        const fetch = async () => {
          calls += 1;
          return new Response(JSON.stringify({ message: "Server Error" }), { status: 500 });
        };
        const port = await freePort();
        const file = join(dir, ".claude", "workflow.md");
        const kept = readFileSync(file, "utf8");
        const log = join(stub, "asked.log");
        rmSync(log, { force: true });
        rmSync(join(dir, ".claude", "webhook.json"), { force: true });
        const runLists = () =>
          (existsSync(log) ? readFileSync(log, "utf8") : "")
            .split("\n")
            .filter((line) => line.startsWith("run list")).length;
        const queue = await queueAt(dir);
        const { server } = await queue.webhookCommand(["--serve"], env(port), { fetch, every: 50 });
        try {
          await until(() => runLists() >= 2);
          expect(JSON.parse(readFileSync(join(dir, ".claude", "webhook.json"), "utf8")).lacks).toBe(
            undefined,
          );
          writeFileSync(file, kept.replace("land: pull-request\n", ""));
          await pause(2000);
          const [asked, reads] = [calls, runLists()];
          await pause(600);
          expect([calls, runLists()]).toEqual([asked, reads]);
        } finally {
          writeFileSync(file, kept);
          await new Promise((done) => server!.close(done));
        }
      },
    );

    it("with no app id asks GitHub nothing and runs no timer", { timeout: 20_000 }, async () => {
      let calls = 0;
      const fetch = async () => {
        calls += 1;
        return new Response("{}", { status: 200 });
      };
      const port = await freePort();
      rmSync(join(dir, ".claude", "webhook.json"), { force: true });
      const queue = await queueAt(dir);
      const { server } = await queue.webhookCommand(
        ["--serve"],
        env(port, { WORKFLOW_APP_ID: "" }),
        { fetch, every: 50 },
      );
      try {
        await until(() => existsSync(join(dir, ".claude", "webhook.json")));
        await pause(500);
        expect(calls).toBe(0);
        expect(JSON.parse(readFileSync(join(dir, ".claude", "webhook.json"), "utf8")).lacks).toBe(
          undefined,
        );
      } finally {
        await new Promise((done) => server!.close(done));
      }
    });
  });
});
