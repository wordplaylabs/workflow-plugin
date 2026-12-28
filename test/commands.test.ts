// The commands of `plans` and their options, through the command itself in a
// project of its own.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { fixture } from "./hooks/helpers";

const bin = new URL("../plugins/workflow/bin/plans", import.meta.url).pathname;
let dir: string;
const plans = (...args: string[]) => {
  const { stdout, stderr, status } = spawnSync("node", [bin, ...args], {
    cwd: dir,
    input: "",
    encoding: "utf8",
    env: { ...process.env, WORKFLOW_LIVE: "[]" },
  });
  return { stdout, first: stderr.split("\n")[0], stderr, status };
};

beforeAll(() => {
  dir = fixture("Commands");
  writeFileSync(
    join(dir, "plans", "a.md"),
    "# A brief\n\nBrief for the planner, 24 December 2026, by the assistant with Javi.\n",
  );
});

describe("the commands of plans", () => {
  it("When a person types an option a command does not take, then plans names it as typed", () => {
    for (const [args, word] of [
      [["start", "--drx"], "--drx"],
      [["start", "-x"], "-x"],
      [["start", "--dry=yes"], "--dry=yes"],
      [["start", "--", "plans/a.md"], "--"],
      [["times", "--sinse", "2026-12-01"], "--sinse"],
      [["daily", "--x"], "--x"],
      [["worth", "--x"], "--x"],
      [["fixes", "--x"], "--x"],
      // `pause` after `resume`, which would lift a pause it had made.
      [["resume", "--x"], "--x"],
      [["pause", "--help"], "--help"],
      [["sync", "--x"], "--x"],
      [["init", "--x"], "--x"],
      [["check", "--x"], "--x"],
      [["list", "--x"], "--x"],
      [["github", "--dyr"], "--dyr"],
      [["webhook", "--x"], "--x"],
      [["--all", "--x"], "--x"],
    ] as const) {
      const { stdout, first, stderr, status } = plans(...args);
      expect({ stdout, first, status }).toEqual({
        stdout: "",
        first: `plans: unknown option "${word}"`,
        status: 2,
      });
      expect(stderr).toContain("\nplans --all ");
    }
    const listed = plans();
    expect(listed.status).toBe(0);
    expect(listed.stdout).toContain("plans/a.md");
    expect(listed.stdout).not.toContain("The queue is paused");
    // An option that takes a value and got none is read as an empty one.
    expect(plans("start", "--agent").first).toBe('plans: unknown agent ""');
    expect(plans("times", "--since").first).toBe(
      "plans: plans times --since takes a day as yyyy-mm-dd.",
    );
  });

  it("When a person types a command that does not exist, then plans names it", () => {
    for (const args of [["full", "12"], ["fulll"], ["message"]])
      expect(plans(...args)).toMatchObject({
        stdout: "",
        first: `plans: unknown command "${args[0]}"`,
        status: 2,
      });
  });

  it("`plans help` prints a line for every command a person types and none for the scripts' own", () => {
    const { stdout, status } = plans("help");
    expect(status).toBe(0);
    const words = stdout
      .split("\n")
      .map((line) => /^plans (\w+)/.exec(line)?.[1])
      .filter(Boolean);
    expect([...new Set(words)]).toEqual([
      ...["start", "first", "topic", "fixes", "pause", "end", "change", "sync", "add", "init"],
      ...[
        "check",
        "prompts",
        "hold",
        "option",
        "cost",
        "times",
        "reviews",
        "tokens",
        "worth",
        "numbers",
        "chat",
        "gh",
      ],
      ...["send", "fetch", "machine", "webhook", "github", "daily", "reports"],
    ]);
    expect(stdout).toMatch(/^plans {2,}the queue/);
    expect(stdout).toContain("\nplans pause | resume ");
    expect(plans("--help").stdout).toBe(stdout);
    expect(plans("-h").stdout).toBe(stdout);
  });

  it("`plans start --agent=planner` reads as `--agent planner`", () => {
    const { stdout, status } = plans("start", "--dry", "--agent=planner", "plans/a.md");
    expect(status).toBe(0);
    expect(stdout).toMatch(/planner/i);
    expect(stdout).toBe(plans("start", "--dry", "--agent", "planner", "plans/a.md").stdout);
  });
});
