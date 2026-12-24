import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { here, temp, g } from "./helpers";

// plans/daily-prompt-for-the-assistant.md: the queue gives the assistant chat the prompt the
// project file's daily key names, once a day, sent to the open chat or opening one.
// plans/fixes-side-by-side.md: each of the day's fixes is built on a branch of
// its own and lands on the day's branch by a fast-forward push; the day's
// description is written by one executor at a time, and only onto the body it read.
describe("the day's fixes land side by side", () => {
  const day = "fixes-2026-12-01";

  // When two executors push to the day's branch at once, then neither push is lost.
  it("the second push is refused, and lands once its commit is moved onto the first", () => {
    const origin = temp("fixes-origin-");
    g(origin, "init", "-q", "--bare", "-b", "test");
    const seed = temp("fixes-seed-");
    g(seed, "init", "-q", "-b", "test");
    writeFileSync(join(seed, "README"), "one\n");
    g(seed, "add", ".");
    g(seed, "commit", "-q", "-m", "one");
    g(seed, "push", "-q", origin, "test");
    // Two executors' clones, each building a fix on its own branch from the day's tip.
    const clone = (name: string) => {
      const dir = join(temp(`fixes-${name}-`), "tree");
      g(tmpdir(), "clone", "-q", origin, dir);
      g(dir, "fetch", "--prune", "origin");
      g(dir, "switch", "-q", "--no-track", "-C", `fixes-${name}`, "origin/test");
      const start = g(dir, "rev-parse", "HEAD");
      writeFileSync(join(dir, `${name}.txt`), `${name}\n`);
      g(dir, "add", `${name}.txt`);
      g(dir, "commit", "-q", "-m", `Fix ${name}`);
      return { dir, start };
    };
    const a = clone("a");
    const b = clone("b");
    const push = (dir: string) =>
      spawnSync("git", ["push", "origin", `HEAD:refs/heads/${day}`], {
        cwd: dir,
        encoding: "utf8",
      });
    expect(push(a.dir).status).toBe(0);
    const refused = push(b.dir);
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toMatch(/fetch first|non-fast-forward/);
    // The landing's steps 1 to 3: fetched, moved onto the day's tip, pushed again.
    g(b.dir, "fetch", "--prune", "origin");
    g(b.dir, "rebase", "-q", "--onto", `origin/${day}`, b.start);
    expect(push(b.dir).status).toBe(0);
    // Both commits on the day's branch, one after the other, and no merge commit.
    expect(g(origin, "log", "--format=%s", `test..${day}`).split("\n")).toEqual(["Fix b", "Fix a"]);
    expect(g(origin, "rev-list", "--merges", `test..${day}`)).toBe("");
    expect(g(origin, "rev-parse", "test")).toBe(a.start);
    // Step 4: the local day's branch kept at origin's, the fix's branch gone.
    g(b.dir, "branch", "-f", day, `origin/${day}`);
    g(b.dir, "checkout", "-q", "--detach", "origin/test");
    g(b.dir, "branch", "-D", "fixes-b");
    expect(g(b.dir, "rev-parse", day)).toBe(g(origin, "rev-parse", day));
  });

  // When two executors write the day's description at the same time, then it lists both fixes.
  it("a description written since it was read is not replaced", () => {
    const dir = temp("fixes-description-");
    mkdirSync(join(dir, ".claude"));
    writeFileSync(join(dir, ".claude", "workflow.md"), "---\nname: Fixes\nbranch: test\n---\n");
    const folder = join(dir, "plans", "x");
    mkdirSync(folder, { recursive: true });
    // A gh that prints the body for `pr view` and replaces it for `pr edit`.
    const bin = temp("fixes-gh-");
    const body = join(dir, "body.md");
    writeFileSync(
      join(bin, "gh"),
      `#!/bin/sh\ncase "$1 $2" in\n  "pr view") cat "${body}" ;;\n  "pr edit") cp "$5" "${body}" ;;\n  *) exit 1 ;;\nesac\n`,
      { mode: 0o755 },
    );
    // The part's four steps: the copy read, the description written, the two-line script, the hold.
    writeFileSync(body, "## Fixes\n\n- Fix a.\n");
    execFileSync("sh", ["-c", "gh pr view 7 --json body --jq .body > plans/x/pull-request.was"], {
      cwd: dir,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });
    writeFileSync(join(folder, "pull-request.md"), "## Fixes\n\n- Fix a.\n- Fix x.\n");
    writeFileSync(
      join(folder, "pull-request.sh"),
      "gh pr view 7 --json body --jq .body | cmp -s - plans/x/pull-request.was || exit 9\ngh pr edit 7 --body-file plans/x/pull-request.md\n",
    );
    const { WORKFLOW_LIVE: _, ...rest } = process.env;
    const hold = () =>
      spawnSync(
        "node",
        [
          join(here, "plan-queue.mjs"),
          "hold",
          "fixes-pull-request",
          "--wait",
          "10",
          "--",
          "sh",
          "plans/x/pull-request.sh",
        ],
        {
          cwd: dir,
          encoding: "utf8",
          env: {
            ...rest,
            CLAUDE_PROJECT_DIR: dir,
            WORKFLOW_ROOT: dir,
            PATH: `${bin}:${process.env.PATH}`,
          },
        },
      );
    // Another executor wrote it since the copy was read: exit 9, the body as it was.
    const theirs = "## Fixes\n\n- Fix a.\n- Fix y.\n";
    writeFileSync(body, theirs);
    expect(hold().status).toBe(9);
    expect(readFileSync(body, "utf8")).toBe(theirs);
    // As read: exit 0, the body replaced.
    writeFileSync(body, "## Fixes\n\n- Fix a.\n");
    expect(hold().status).toBe(0);
    expect(readFileSync(body, "utf8")).toBe("## Fixes\n\n- Fix a.\n- Fix x.\n");
  });
});
