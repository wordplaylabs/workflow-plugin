import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  appJwt,
  appLacks,
  appStanding,
  repoOfRemote,
} from "../../plugins/workflow/scripts/github-app.mjs";
import { WEBHOOK_EVENTS } from "../../plugins/workflow/scripts/github-webhook.mjs";
import "./helpers";

// plans/plans-as-github-issues.md, part 1: the queue writes on GitHub as the project's own app.
describe("github-app", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

  it("signs a JWT with RS256, issued by the app's id, ending ten minutes out", () => {
    const now = Date.UTC(2026, 10, 3, 12);
    const jwt = appJwt("123", pem, now);
    const [head, body, signature] = jwt.split(".");
    expect(JSON.parse(Buffer.from(head, "base64url").toString())).toEqual({
      alg: "RS256",
      typ: "JWT",
    });
    const claims = JSON.parse(Buffer.from(body, "base64url").toString());
    expect(claims).toEqual({ iat: now / 1000 - 60, exp: now / 1000 + 600, iss: "123" });
    expect(
      createVerify("RSA-SHA256")
        .update(`${head}.${body}`)
        .verify(publicKey, signature, "base64url"),
    ).toBe(true);
    // A key whose line ends came as `\n` escapes signs the same.
    expect(appJwt("123", pem.replace(/\n/g, "\\n"), now)).toBe(jwt);
  });

  // plans/app-old-registration-said.md, part 1: what the app has, asked of GitHub.
  const answering =
    (answers: Record<string, [number, object]>, asked: string[] = []) =>
    async (url: string) => {
      const path = new URL(url).pathname;
      asked.push(path);
      const [status, body] = answers[path] || [404, { message: "Not Found" }];
      return new Response(JSON.stringify(body), { status });
    };

  it("appStanding reads the registration and the installation, and throws GitHub's message", async () => {
    const asked: string[] = [];
    const fetch = answering(
      {
        "/app": [200, { slug: "docs-claude", permissions: { actions: "write" }, events: ["push"] }],
        "/repos/o/r/installation": [
          200,
          {
            id: 7,
            permissions: { issues: "write" },
            events: ["issues"],
            html_url: "https://github.com/settings/installations/7",
          },
        ],
      },
      asked,
    );
    const standing = await appStanding({ owner: "o", repo: "r", id: "1", key: pem, fetch });
    expect(standing).toEqual({
      slug: "docs-claude",
      app: { permissions: { actions: "write" }, events: ["push"] },
      installation: {
        permissions: { issues: "write" },
        events: ["issues"],
        url: "https://github.com/settings/installations/7",
      },
    });
    expect(asked).toEqual(["/app", "/repos/o/r/installation"]);
    const missing = answering({ "/app": [200, { slug: "s" }] });
    await expect(
      appStanding({ owner: "o", repo: "r", id: "1", key: pem, fetch: missing }),
    ).rejects.toThrow("GET /repos/o/r/installation answered 404: Not Found");
  });

  it("appLacks says where a failed run cannot come from, and what is missing", () => {
    const none = { permissions: {}, events: [] };
    const both = { permissions: { actions: "read" }, events: ["workflow_run", "pull_request"] };
    const url = "https://github.com/settings/installations/7";
    const unsent = {
      what: ["Actions read and write", "the Workflow run event", "the Pull request event"],
      sends: ["failed run", "merge"],
    };
    expect(appLacks({ slug: "s", app: none, installation: { ...both, url } })).toEqual({
      where: "app",
      ...unsent,
      slug: "s",
    });
    expect(appLacks({ slug: "s", app: both, installation: { ...both, url } })).toBeNull();
    expect(appLacks({ slug: "s", app: both, installation: { ...none, url } })).toEqual({
      where: "installation",
      ...unsent,
      slug: "s",
      url,
    });
    const write = { permissions: { actions: "write" }, events: ["workflow_run", "pull_request"] };
    expect(appLacks({ slug: "s", app: write, installation: { ...write, url } })).toBeNull();
    expect(
      appLacks({
        slug: "s",
        app: { ...write, events: ["pull_request"] },
        installation: { ...write, url },
      }),
    ).toEqual({ where: "app", what: ["the Workflow run event"], sends: ["failed run"], slug: "s" });
  });

  // plans/issue-comments-reach-assistant.md, part 1.
  it("appLacks names each event of the webhook's list the app is not sent, with what goes unsent, and with issues off only the run's and the merge's", () => {
    const url = "https://github.com/settings/installations/7";
    const all = {
      permissions: { actions: "write", issues: "write" },
      events: WEBHOOK_EVENTS.map((e) => e.event),
    };
    // The app in the project that asked: pull requests and runs only.
    const runs = { permissions: { actions: "write" }, events: ["pull_request", "workflow_run"] };
    expect(appLacks({ slug: "s", app: runs, installation: { ...runs, url } })).toBeNull();
    expect(
      appLacks({ slug: "s", app: runs, installation: { ...runs, url } }, { issues: true }),
    ).toEqual({
      where: "app",
      what: [
        "the Issues event",
        "the Issue comment event",
        "the Pull request review event",
        "the Pull request review comment event",
      ],
      sends: ["issue", "comment", "review"],
      slug: "s",
    });
    expect(appLacks({ slug: "s", app: all, installation: { ...all, url } }, { issues: true })).toBe(
      null,
    );
    // One event short on the installation, the registration whole.
    const short = { ...all, events: all.events.filter((e) => e !== "issue_comment") };
    expect(
      appLacks({ slug: "s", app: all, installation: { ...short, url } }, { issues: true }),
    ).toEqual({
      where: "installation",
      what: ["the Issue comment event"],
      sends: ["comment"],
      slug: "s",
      url,
    });
    // Every word in the table's order, each once, and each event named as the webhook's list labels it.
    const none = { permissions: {}, events: [] };
    const lacks = appLacks(
      { slug: "s", app: none, installation: { ...all, url } },
      { issues: true },
    );
    expect(lacks?.what).toEqual([
      "Actions read and write",
      "the Workflow run event",
      "the Pull request event",
      "the Issues event",
      "the Issue comment event",
      "the Pull request review event",
      "the Pull request review comment event",
    ]);
    expect(lacks?.sends).toEqual(["failed run", "merge", "issue", "comment", "review"]);
    for (const { label } of WEBHOOK_EVENTS) expect(lacks?.what).toContain(`the ${label} event`);
    expect(appLacks({ slug: "s", app: none, installation: { ...all, url } })?.sends).toEqual([
      "failed run",
      "merge",
    ]);
  });

  it("reads the repository from a GitHub remote, https or ssh", () => {
    expect(repoOfRemote("https://github.com/o/r.git\n")).toBe("o/r");
    expect(repoOfRemote("git@github.com:o/r")).toBe("o/r");
    expect(repoOfRemote("https://example.org/o/r.git")).toBeNull();
  });
});
