import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ghCommand,
  marksReady,
  noAppWords,
  noSecretWords,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import { withAddresses } from "../../plugins/workflow/scripts/github-attach.mjs";
import { here, repo } from "./helpers";

describe("plans gh", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const env = {
    PATH: process.env.PATH || "",
    WORKFLOW_NUMBERS: process.env.WORKFLOW_NUMBERS as string,
    WORKFLOW_APP_ID: "123",
    WORKFLOW_APP_KEY: pem,
  };
  const now = Date.UTC(2026, 10, 3, 12);
  /** GitHub, as far as the token goes: the calls counted, each token an hour long from `now`. */
  const github = () => {
    const calls: string[] = [];
    const fetch = async (url: string, init: { method: string }) => {
      calls.push(`${init.method} ${new URL(url).pathname}`);
      const body = url.endsWith("/installation")
        ? { id: 77 }
        : { token: `t${calls.length}`, expires_at: new Date(now + 3600_000).toISOString() };
      return { ok: true, status: 200, json: async () => body };
    };
    return { calls, fetch };
  };
  /** `gh`, as far as its calls go: their words and the token each was given. */
  const gh = () => {
    const runs: { args: string[]; token?: string }[] = [];
    const run = (_bin: string, args: string[], options: { env?: Record<string, string> }) => {
      runs.push({ args, token: options.env?.GH_TOKEN });
      return { status: 0, stdout: "", stderr: "" };
    };
    return { runs, run };
  };
  const cache = () => join(mkdtempSync(join(tmpdir(), "app-token-")), "app-token.json");

  it("with no app here, says what to register and runs nothing", async () => {
    const { runs, run } = gh();
    const { calls, fetch } = github();
    const done = await ghCommand(["issue", "list"], {
      env: { PATH: env.PATH },
      run,
      fetch,
      repo: "o/r",
      cacheFile: cache(),
    });
    expect(done).toEqual({
      said: "The project's Claude has no GitHub App here: register one on GitHub (Settings, Developer settings, GitHub Apps; Issues, Pull requests and Actions read and write; the events Issues, Issue comment, Pull request, Pull request review, Pull request review comment and Workflow run), install it on o/r, and set WORKFLOW_APP_ID and WORKFLOW_APP_KEY where GH_TOKEN is set, or in the file WORKFLOW_SECRETS_FILE names.",
      status: 1,
    });
    expect(runs).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("in a container setup made, names the host's file and the rebuild", () => {
    const mounted = { WORKFLOW_SECRETS_FILE: "/run/secrets/workflow.env" };
    expect(noAppWords("o/r", mounted, "Docs")).toBe(
      "The project's Claude has no GitHub App here: register one on GitHub (Settings, Developer settings, GitHub Apps; Issues, Pull requests and Actions read and write; the events Issues, Issue comment, Pull request, Pull request review, Pull request review comment and Workflow run), install it on o/r, and set WORKFLOW_APP_ID and WORKFLOW_APP_KEY in ~/.config/workflow/docs.env on the host, then rebuild the container.",
    );
    expect(noSecretWords(mounted, "Docs")).toBe(
      "The project's Claude has no webhook secret here: turn the webhook on in the app's settings on GitHub, subscribed to the events Issues, Issue comment, Pull request, Pull request review, Pull request review comment and Workflow run, with the address routed to this container and a secret, and set WORKFLOW_WEBHOOK_SECRET and WORKFLOW_WEBHOOK_PORT in ~/.config/workflow/docs.env on the host, then rebuild the container.",
    );
    expect(noAppWords("o/r", mounted, "My Docs")).toContain("~/.config/workflow/my-docs.env");
  });

  it("with any other secrets file, says where GH_TOKEN is set as before", () => {
    const other = { WORKFLOW_SECRETS_FILE: ".secrets/workflow.env" };
    expect(noAppWords("o/r", other, "Docs")).toBe(
      "The project's Claude has no GitHub App here: register one on GitHub (Settings, Developer settings, GitHub Apps; Issues, Pull requests and Actions read and write; the events Issues, Issue comment, Pull request, Pull request review, Pull request review comment and Workflow run), install it on o/r, and set WORKFLOW_APP_ID and WORKFLOW_APP_KEY where GH_TOKEN is set, or in the file WORKFLOW_SECRETS_FILE names.",
    );
    expect(noSecretWords(other, "Docs")).toBe(
      "The project's Claude has no webhook secret here: turn the webhook on in the app's settings on GitHub, subscribed to the events Issues, Issue comment, Pull request, Pull request review, Pull request review comment and Workflow run, with the address routed to this container and a secret, and set WORKFLOW_WEBHOOK_SECRET and WORKFLOW_WEBHOOK_PORT where GH_TOKEN is set, or in the file WORKFLOW_SECRETS_FILE names.",
    );
  });

  it("refuses gh pr ready as the hook does, and allows --undo", async () => {
    const { runs, run } = gh();
    const { fetch } = github();
    const options = { env, run, fetch, repo: "o/r", now, cacheFile: cache() };
    const refused = await ghCommand(["pr", "ready", "12"], options);
    expect(refused.status).toBe(1);
    expect(refused.said).toContain("never an agent's");
    expect(runs).toEqual([]);
    expect(await ghCommand(["pr", "ready", "--undo", "12"], options)).toEqual({
      said: "",
      status: 0,
    });
    expect(runs).toEqual([{ args: ["pr", "ready", "--undo", "12"], token: "t2" }]);
    // The tool hook reads `plans gh` as `gh`.
    expect(marksReady("plans gh pr ready 12")).toBe(true);
    expect(marksReady("plans gh pr ready --undo 12")).toBe(false);
  });

  // The pictures go up with the owner's login, the text is posted as the app.
  describe("with --attach", () => {
    const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
    const address = (n: number) => `https://github.com/user-attachments/assets/u${n}`;
    /** A folder with the pictures and a body file in it, the working directory of the call. */
    const folder = () => {
      const dir = mkdtempSync(join(tmpdir(), "attach-"));
      writeFileSync(join(dir, "a.png"), PNG);
      writeFileSync(join(dir, "b.png"), PNG);
      writeFileSync(join(dir, "e.png"), "");
      writeFileSync(join(dir, "a.txt"), "words");
      writeFileSync(join(dir, "body.md"), "Look:\n\n![The bar](./a.png)\n");
      return dir;
    };
    type Call = { url: string; method: string; headers: Record<string, string>; body?: unknown };
    /** GitHub: the app's token, the repositories' ids, and the uploads as `upload` answers them. */
    const github = (upload: (n: number) => Response | Promise<Response> = () => null as never) => {
      const calls: Call[] = [];
      let uploads = 0;
      const fetch = async (url: string, init: Omit<Call, "url">) => {
        calls.push({ url, ...init });
        const { host, pathname } = new URL(url);
        if (host === "uploads.github.com") {
          uploads += 1;
          return (
            (await upload(uploads)) ||
            new Response(JSON.stringify({ url: address(uploads) }), { status: 201 })
          );
        }
        const body = pathname.endsWith("/installation")
          ? { id: 77 }
          : pathname === "/repos/o/r"
            ? { id: 42 }
            : pathname === "/repos/o2/r2"
              ? { id: 43 }
              : { token: "app-token", expires_at: new Date(now + 3600_000).toISOString() };
        return new Response(JSON.stringify(body), { status: 200 });
      };
      const sent = () => calls.filter((call) => call.url.startsWith("https://uploads.github.com/"));
      return { calls, fetch, sent };
    };
    /** gh: `auth token` answered as given, every other call ending with `status`. */
    const gh = (
      login: { status: number; stdout: string } = { status: 0, stdout: "owner-token\n" },
      status = 0,
    ) => {
      const runs: { args: string[]; token?: string; cwd?: string; env?: Record<string, string> }[] =
        [];
      const run = (
        _bin: string,
        args: string[],
        options: { env?: Record<string, string>; cwd?: string },
      ) => {
        runs.push({ args, token: options.env?.GH_TOKEN, cwd: options.cwd, env: options.env });
        return args[0] === "auth" ? { ...login, stderr: "" } : { status, stdout: "", stderr: "" };
      };
      return { runs, run };
    };
    const options = (cwd: string, run: unknown, fetch: unknown) => ({
      env,
      run,
      fetch,
      repo: "o/r",
      now,
      cacheFile: cache(),
      cwd,
    });
    const words = (cause: string) =>
      `Screenshots not uploaded, so nothing was posted: ${cause}. Post it once more without --attach; the pictures stay where they are.`;

    it("plans gh uploads a picture with the owner's login and posts as the app", async () => {
      const dir = folder();
      const { calls, fetch, sent } = github();
      const { runs, run } = gh();
      const done = await ghCommand(
        ["pr", "create", "--title", "T", "--body-file", "body.md", "--attach", "a.png"],
        options(dir, run, fetch),
      );
      expect(done).toEqual({ said: "", status: 0 });
      expect(sent()).toHaveLength(1);
      const [upload] = sent();
      expect(upload.url).toBe(
        "https://uploads.github.com/user-attachments/assets?name=a.png&content_type=image%2Fpng&repository_id=42",
      );
      expect(upload.method).toBe("POST");
      expect(upload.headers.Authorization).toBe("token owner-token");
      expect(upload.headers["Content-Type"]).toBe("application/octet-stream");
      expect(Buffer.from(upload.body as Buffer).equals(PNG)).toBe(true);
      for (const call of calls.filter((call) => call !== upload))
        expect(call.headers.Authorization).toMatch(/^Bearer /);
      expect(calls.map((call) => `${call.method} ${new URL(call.url).pathname}`)).toContain(
        "GET /repos/o/r",
      );
      // The owner's login asked of gh with the environment as it is.
      expect(runs[0].args).toEqual(["auth", "token", "--hostname", "github.com"]);
      expect(runs[0].token).toBeUndefined();
      expect(runs).toHaveLength(2);
      expect(runs[1]).toMatchObject({
        args: ["pr", "create", "--title", "T", "--body", `Look:\n\n![The bar](${address(1)})\n`],
        token: "app-token",
        cwd: dir,
      });
    });

    it("a picture no reference names is appended with its alt text", async () => {
      const dir = folder();
      writeFileSync(join(dir, "my.shot.png"), PNG);
      const { fetch, sent } = github();
      const { runs, run } = gh();
      await ghCommand(
        ["issue", "comment", "3", "--body", "Text", "--attach", "b.png#Menu open"],
        options(dir, run, fetch),
      );
      expect(runs[1].args).toEqual([
        "issue",
        "comment",
        "3",
        "--body",
        `Text\n\n![Menu open](${address(1)})`,
      ]);
      // Without #, the alt is the base name, its dots spaces; a file named twice is sent once.
      const again = github();
      const second = gh();
      await ghCommand(
        [
          "pr",
          "comment",
          "3",
          "-b",
          "Text",
          "--attach",
          "b.png",
          "--attach=my.shot.png",
          "--attach",
          join(dir, "b.png"),
        ],
        options(dir, second.run, again.fetch),
      );
      expect(again.sent()).toHaveLength(2);
      expect(sent()).toHaveLength(1);
      expect(second.runs[1].args).toEqual([
        "pr",
        "comment",
        "3",
        "--body",
        `Text\n\n![b](${address(1)})\n\n![my shot](${address(2)})`,
      ]);
    });

    it("plans gh posts nothing when a picture does not go up", async () => {
      const refused = words(
        "GitHub refused a.png with the login gh has here (404: that login cannot push to o/r, or the upload does not take its token)",
      );
      const cases: (() => Response | Promise<Response>)[] = [
        () => new Response(JSON.stringify({ message: "Not Found" }), { status: 404 }),
        () => new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 }),
        () => new Response(JSON.stringify({ message: "Bad size" }), { status: 422 }),
        () => new Response("", { status: 500 }),
        () => Promise.reject(new Error("socket hang up")),
      ];
      const said = [
        refused,
        words("GitHub refused a.png with the login gh has here (401: that login has ended)"),
        words("GitHub refused a.png with the login gh has here (422: Bad size)"),
        words("GitHub refused a.png with the login gh has here (500: no reason given)"),
        words("a.png could not be sent (socket hang up)"),
      ];
      for (const [i, answer] of cases.entries()) {
        const dir = folder();
        const { fetch, sent } = github((n) => (n === 1 ? answer() : (null as never)));
        const { runs, run } = gh();
        const done = await ghCommand(
          ["pr", "create", "--body-file", "body.md", "--attach", "a.png", "--attach", "b.png"],
          options(dir, run, fetch),
        );
        expect(done).toEqual({ said: said[i], status: 1 });
        expect(runs.map((r) => r.args[0])).toEqual(["auth"]);
        // The second file is never sent.
        expect(sent()).toHaveLength(1);
      }
    });

    it("plans gh posts nothing with no login to upload with", async () => {
      for (const login of [
        { status: 1, stdout: "" },
        { status: 0, stdout: "\n" },
      ]) {
        const dir = folder();
        const { calls, fetch } = github();
        const { runs, run } = gh(login);
        expect(
          await ghCommand(
            ["pr", "create", "--body", "x", "--attach", "a.png"],
            options(dir, run, fetch),
          ),
        ).toEqual({ said: words("gh has no login here to upload them with"), status: 1 });
        expect(calls.filter((call) => call.url.includes("uploads.github.com"))).toEqual([]);
        expect(runs.map((r) => r.args[0])).toEqual(["auth"]);
      }
    });

    it("plans gh checks the files and the body before any upload", async () => {
      const cases: [string[], string][] = [
        [["--body", "x", "--attach", "c.png"], "c.png is not there"],
        [["--body", "x", "--attach", "e.png"], "e.png is empty"],
        [
          ["--body", "x", "--attach", "a.txt"],
          "a.txt is not an image GitHub takes (png, jpg, jpeg, gif, webp or svg)",
        ],
        [["--attach", "a.png"], "the command has no --body-file or --body for them to go in"],
        [
          ["--body-file", "-", "--attach", "a.png"],
          "the text is read from stdin (--body-file -), which plans gh does not read: give it as a file",
        ],
        [["--body-file", "gone.md", "--attach", "a.png"], "gone.md is not there"],
      ];
      for (const [tail, cause] of cases) {
        const dir = folder();
        const { calls, fetch } = github();
        const { runs, run } = gh();
        expect(await ghCommand(["pr", "create", ...tail], options(dir, run, fetch))).toEqual({
          said: words(cause),
          status: 1,
        });
        expect(calls).toEqual([]);
        expect(runs).toEqual([]);
      }
    });

    it("a gh that fails after the upload says nothing more", async () => {
      const dir = folder();
      const { calls, fetch } = github();
      const { run } = gh(undefined, 4);
      expect(
        await ghCommand(
          ["issue", "create", "--body-file", "body.md", "--attach=a.png"],
          options(dir, run, fetch),
        ),
      ).toEqual({ said: "", status: 4 });
      expect(calls.map((call) => new URL(call.url).pathname)).not.toContain("/app");
    });

    it("plans gh without --attach asks for no login", async () => {
      const dir = folder();
      const { calls, fetch } = github();
      const { runs, run } = gh();
      await ghCommand(["pr", "create", "--body", "x"], options(dir, run, fetch));
      // `plans gh api` is untouched, --attach or not.
      await ghCommand(["api", "repos/o/r", "--attach", "a.png"], options(dir, run, fetch));
      expect(runs.map((r) => r.args[0])).toEqual(["pr", "api"]);
      expect(runs[1].args).toEqual(["api", "repos/o/r", "--attach", "a.png"]);
      expect(calls.filter((call) => call.url.includes("uploads.github.com"))).toEqual([]);
    });

    it("withAddresses", async () => {
      const cwd = mkdtempSync(join(tmpdir(), "attach-cwd-"));
      const dir = mkdtempSync(join(tmpdir(), "attach-dir-"));
      const files = [
        { path: join(dir, "a.png"), alt: "a", url: "u-dir" },
        { path: join(cwd, "a.png"), alt: "a", url: "u-cwd" },
        { path: join(cwd, "my shot.png"), alt: "my shot", url: "u-shot" },
      ];
      // The body file's folder wins over the working directory's.
      expect(withAddresses("![x](./a.png)", files.slice(0, 2), dir, cwd)).toBe(
        "![x](u-dir)\n\n![a](u-cwd)",
      );
      // Angle brackets off and percent signs decoded; a title kept.
      expect(
        withAddresses('![y](<./my shot.png>) ![z](my%20shot.png "t")', files.slice(2), dir, cwd),
      ).toBe('![y](u-shot) ![z](u-shot "t")');
      // One inside a fenced block stays; the file is appended, its alt escaped.
      const fenced = "```md\n![x](./a.png)\n```\n";
      expect(withAddresses(fenced, [{ ...files[0], alt: "a [b]\nc" }], dir, cwd)).toBe(
        `${fenced.trimEnd()}\n\n![a \\[b\\] c](u-dir)`,
      );
      expect(
        withAddresses("~~~\n![x](./a.png)\n~~~\n![x](./a.png)", files.slice(0, 1), dir, cwd),
      ).toBe("~~~\n![x](./a.png)\n~~~\n![x](u-dir)");
      // Codex C3: parentheses in a destination; a code span stays as written (code-review).
      const paren = [{ path: join(dir, "chart(1).png"), alt: "chart(1)", url: "u-paren" }];
      expect(withAddresses("![Chart](./chart(1).png)", paren, dir, cwd)).toBe("![Chart](u-paren)");
      expect(withAddresses("![Chart](./chart\\(1\\).png)", paren, dir, cwd)).toBe(
        "![Chart](u-paren)",
      );
      expect(withAddresses("`![x](./a.png)` and ![x](./a.png)", files.slice(0, 1), dir, cwd)).toBe(
        "`![x](./a.png)` and ![x](u-dir)",
      );
      // -R o2/r2 sends o2/r2's id.
      const folderOf = folder();
      const { fetch, sent } = github();
      const { runs, run } = gh();
      await ghCommand(
        ["pr", "comment", "3", "-R", "o2/r2", "--body", "x", "--attach", "a.png"],
        options(folderOf, run, fetch),
      );
      expect(sent()[0].url).toContain("&repository_id=43");
      expect(runs[1].args).toEqual([
        "pr",
        "comment",
        "3",
        "-R",
        "o2/r2",
        "--body",
        `x\n\n![a](${address(1)})`,
      ]);
      // Codex C1: -R HOST/OWNER/REPO, an issue's address, or GH_REPO names the repository.
      const targets: [string[], Record<string, string>, number][] = [
        [["-R", "github.com/o2/r2"], {}, 43],
        [["https://github.com/o2/r2/issues/3"], {}, 43],
        [[], { GH_REPO: "o2/r2" }, 43],
        [[], {}, 42],
      ];
      for (const [extra, more, id] of targets) {
        const other = github();
        const second = gh();
        await ghCommand(["issue", "comment", ...extra, "--body", "x", "--attach", "a.png"], {
          ...options(folderOf, second.run, other.fetch),
          env: { ...env, ...more },
        });
        expect(other.sent()[0].url).toContain(`&repository_id=${id}`);
      }
    });

    // Codex C5 and C6.
    it("plans gh reads --attach only as the flag, and says a body file it cannot read", async () => {
      const dir = folder();
      const { calls, fetch } = github();
      const { runs, run } = gh();
      expect(
        await ghCommand(["issue", "comment", "12", "--body", "--attach"], options(dir, run, fetch)),
      ).toEqual({ said: "", status: 0 });
      expect(runs.map((r) => r.args[0])).toEqual(["issue"]);
      expect(calls.filter((call) => call.url.includes("uploads.github.com"))).toEqual([]);
      if (process.getuid?.() === 0) return;
      chmodSync(join(dir, "body.md"), 0o000);
      const done = await ghCommand(
        ["pr", "create", "--body-file", "body.md", "--attach", "a.png"],
        options(dir, run, fetch),
      );
      expect(done.status).toBe(1);
      expect(done.said).toMatch(
        /^Screenshots not uploaded, so nothing was posted: body\.md could not be read \(EACCES: .*\)\. Post it once more without --attach; the pictures stay where they are\.$/,
      );
    });
  });

  it("mints the token once and reuses it until five minutes before it ends", async () => {
    const { runs, run } = gh();
    const { calls, fetch } = github();
    const cacheFile = cache();
    const at = (minutes: number) => ({
      env,
      run,
      fetch,
      repo: "o/r",
      cacheFile,
      now: now + minutes * 60_000,
    });
    await ghCommand(["issue", "list"], at(0));
    await ghCommand(["issue", "list"], at(30));
    await ghCommand(["issue", "list"], at(54));
    expect(calls).toEqual([
      "GET /repos/o/r/installation",
      "POST /app/installations/77/access_tokens",
    ]);
    await ghCommand(["issue", "list"], at(56));
    expect(calls).toHaveLength(4);
    expect(runs.map((one) => one.token)).toEqual(["t2", "t2", "t2", "t4"]);
    // Another repository's token is never reused.
    await ghCommand(["issue", "list"], { ...at(57), repo: "o/other" });
    expect(calls).toHaveLength(6);
  });

  it("says GitHub's answer when no token can be minted", async () => {
    const { runs, run } = gh();
    const fetch = async () => ({
      ok: false,
      status: 404,
      json: async () => ({ message: "Not Found" }),
    });
    const done = await ghCommand(["issue", "list"], {
      env,
      run,
      fetch,
      repo: "o/r",
      now,
      cacheFile: cache(),
    });
    expect(done).toEqual({
      said: "The project's Claude could not get a token from GitHub: GET /repos/o/r/installation answered 404: Not Found.",
      status: 1,
    });
    expect(runs).toEqual([]);
  });

  it("says so when gh cannot be run", async () => {
    const { fetch } = github();
    const run = () => ({ status: null, error: new Error("spawnSync gh ENOENT") });
    expect(
      await ghCommand(["issue", "list"], { env, run, fetch, repo: "o/r", now, cacheFile: cache() }),
    ).toEqual({ said: "The project's Claude could not run gh: spawnSync gh ENOENT.", status: 1 });
  });

  it("as a command, prints the refusal and starts no gh", () => {
    const marker = join(mkdtempSync(join(tmpdir(), "gh-ran-")), "ran");
    const fake = join(mkdtempSync(join(tmpdir(), "fake-gh-")), "gh");
    writeFileSync(fake, `#!/bin/sh\ntouch ${marker}\n`);
    chmodSync(fake, 0o755);
    const done = spawnSync("node", [join(here, "plan-queue.mjs"), "gh", "issue", "list"], {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH || "",
        WORKFLOW_NUMBERS: process.env.WORKFLOW_NUMBERS as string,
        WORKFLOW_DATA: process.env.WORKFLOW_DATA as string,
        WORKFLOW_LIVE_KEEP: process.env.WORKFLOW_LIVE_KEEP as string,
        WORKFLOW_ROOT: repo,
        WORKFLOW_GH: fake,
      },
    });
    expect(done.status).toBe(1);
    expect(done.stderr).toMatch(/^The project's Claude has no GitHub App here: /);
    expect(existsSync(marker)).toBe(false);
  });
});
