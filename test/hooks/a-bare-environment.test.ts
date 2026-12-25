import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { sep } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { SETUP_VARIABLES } from "../setup-variables";
import { bareEnv } from "./helpers";

describe("a bare environment", () => {
  it("carries every variable test/setup.ts sets and the run's folder, and no other", async () => {
    const real = process.env;
    const run = real.WORKFLOW_TESTS_TMPDIR as string;
    // The setup run again on an environment with only the run's folder in it,
    // which test/global-setup.ts gives, so whatever else is there after it is
    // what it set.
    process.env = { WORKFLOW_TESTS_TMPDIR: run };
    try {
      vi.resetModules();
      await import("../setup");
      const set = { ...process.env };
      expect(set.TMPDIR?.startsWith(run + sep)).toBe(true);
      // By name: one the setup does not set, such as GH_TOKEN, is absent here
      // and would show in no value.
      expect([...SETUP_VARIABLES].sort()).toEqual(Object.keys(set).sort());
      process.env.HOME = "/home/someone";
      expect(bareEnv()).toEqual(set);
    } finally {
      process.env = real;
    }
  });

  it("a script started with it holds the run's folder, by which the run's end finds it", () => {
    const run = process.env.WORKFLOW_TESTS_TMPDIR;
    expect(run).toBeTruthy();
    const print = "process.stdout.write(String(process.env.WORKFLOW_TESTS_TMPDIR))";
    expect(
      execFileSync(process.execPath, ["-e", print], { env: bareEnv(), encoding: "utf8" }),
    ).toBe(run);
  });

  it("the caller's own variables win", () => {
    const env = bareEnv({ WORKFLOW_SOCKS: "/mine", STUB_ROWS: "rows" });
    expect([env.WORKFLOW_SOCKS, env.STUB_ROWS, env.TMPDIR]).toEqual(["/mine", "rows", tmpdir()]);
  });
});
