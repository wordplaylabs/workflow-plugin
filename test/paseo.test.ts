import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  agentOf,
  answers,
  archive,
  installed,
  openedBy,
  openedSince,
  run,
  runArgs,
  sessionOf,
} from "../plugins/workflow/scripts/paseo.mjs";
import { paseoStart } from "../plugins/workflow/scripts/project.mjs";

afterEach(() => vi.unstubAllEnvs());

/** A home of Paseo's with these records, and a `paseo` that runs `body` with its arguments. */
const paseoAt = (records: Record<string, object>, body = "") => {
  const dir = mkdtempSync(join(tmpdir(), "paseo-"));
  const folder = join(dir, "agents", "home-me-runs");
  mkdirSync(folder, { recursive: true });
  for (const [id, record] of Object.entries(records))
    writeFileSync(join(folder, `${id}.json`), JSON.stringify({ id, ...record }));
  writeFileSync(join(folder, "half.json"), "{");
  const bin = join(dir, "paseo");
  writeFileSync(bin, `#!/bin/sh\n${body}\n`);
  chmodSync(bin, 0o755);
  vi.stubEnv("PASEO_HOME", dir);
  vi.stubEnv("WORKFLOW_PASEO", bin);
  return dir;
};

describe("what the queue asks of Paseo", () => {
  it("a chat's record is found by its session, and its session by its id", () => {
    paseoAt({
      a1: { persistence: { sessionId: "s1" } },
      a2: { persistence: null, runtimeInfo: { sessionId: "s2" } },
    });
    expect([agentOf("s1"), agentOf("s2"), agentOf("s3")]).toEqual(["a1", "a2", ""]);
    expect([sessionOf("a1"), sessionOf("a2"), sessionOf("a3")]).toEqual(["s1", "", ""]);
    vi.stubEnv("PASEO_HOME", "/nowhere");
    expect(agentOf("s1")).toBe("");
  });

  it("a chat the queue opened, or plans chat --paseo, is told by its label", () => {
    const labels = { workflow: "assistant" };
    const his = { workflow: "chat" };
    const at = (n: number) => new Date(1000 * n).toISOString();
    paseoAt({
      a1: { labels, cwd: "/w", createdAt: at(1) },
      a2: { labels, cwd: "/w", createdAt: at(3) },
      a3: { labels: {}, cwd: "/w", createdAt: at(4) },
      a4: { labels, cwd: "/other", createdAt: at(4) },
      a5: { labels: his, cwd: "/w", createdAt: at(5) },
    });
    expect(["a1", "a3", "a5", "a9"].map((id) => openedBy(id))).toEqual(["queue", "", "chat", ""]);
    expect([openedSince("/w", 2000), openedSince("/w", 3500)]).toEqual(["a2", ""]);
    expect([openedSince("/w", 2000, "chat"), openedSince("/w", 6000, "chat")]).toEqual(["a5", ""]);
  });

  it("a chat's label says who opened it, and its effort is given when it has one", () => {
    const chat = { cwd: "/w", title: "T", prompt: "p", mode: "default" };
    const head = ["run", "--provider", "claude", "--cwd", "/w", "--title", "T", "--label"];
    const tail = ["--mode", "default", "--no-wait", "--json", "p"];
    expect(runArgs(chat)).toEqual([...head, "workflow=assistant", ...tail]);
    expect(runArgs({ ...chat, by: "chat", thinking: "high" })).toEqual([
      ...[...head, "workflow=chat", "--thinking", "high"],
      ...tail,
    ]);
  });

  it("a command that fails, or is not there, is no answer", () => {
    paseoAt({ a1: {}, a2: { archivedAt: "2026-12-25T19:00:00.000Z" } }, "exit 1");
    expect(answers()).toBe(false);
    expect(installed()).toBe(true);
    expect(archive("a1")).toBe(false);
    // One he archived himself, or removed, is out of his list already.
    expect([archive("a2"), archive("a3")]).toEqual([true, true]);
    const chat = { cwd: "/", title: "T", prompt: "p", mode: "default" };
    expect(run(chat)).toEqual({ agentId: "", error: "" });
    vi.stubEnv("WORKFLOW_PASEO", "/nowhere/paseo");
    expect([answers(), installed()]).toEqual([false, false]);
    expect(run(chat)).toEqual({ agentId: "", error: "" });
  });

  it("a chat Paseo refuses comes back with Paseo's own words", () => {
    const chat = { cwd: "/", title: "T", prompt: "p", mode: "default" };
    paseoAt({}, `echo '{ "error": { "code": "X", "message": "No such mode." } }' >&2; exit 1`);
    expect(run(chat)).toEqual({ agentId: "", error: "No such mode" });
    paseoAt({}, `echo '{ "agentId": "a1" }'; echo warned >&2`);
    expect(run(chat)).toEqual({ agentId: "a1", error: "" });
  });

  it("a command runs outside the chat it is called from", () => {
    const dir = paseoAt(
      {},
      'echo "$PASEO_AGENT_ID|$PASEO_WORKSPACE_ID|$PASEO_AGENT_CWD|$*" >> "$PASEO_HOME/calls"',
    );
    for (const name of ["PASEO_AGENT_ID", "PASEO_WORKSPACE_ID", "PASEO_AGENT_CWD"])
      vi.stubEnv(name, "x");
    expect(answers()).toBe(true);
    expect(archive("a1")).toBe(true);
    expect(readFileSync(join(dir, "calls"), "utf8")).toBe("|||ls --json\n|||archive --force a1\n");
  });

  it("a chat starts in the mode the last settings file gives", () => {
    const root = mkdtempSync(join(tmpdir(), "mode-"));
    mkdirSync(join(root, ".claude"));
    const write = (name: string, defaultMode?: string, agent?: string) =>
      writeFileSync(
        join(root, ".claude", name),
        JSON.stringify({ agent, permissions: { defaultMode } }),
      );
    const userSettings = join(root, ".claude", "user.json");
    expect(paseoStart(root, { userSettings })).toEqual({ agent: "", mode: "default" });
    write("user.json", "acceptEdits");
    expect(paseoStart(root, { userSettings }).mode).toBe("acceptEdits");
    write("settings.json", "plan");
    write("settings.local.json", undefined, "workflow:assistant");
    expect(paseoStart(root, { userSettings })).toEqual({
      agent: "workflow:assistant",
      mode: "plan",
    });
    // A project's own files give neither mode in Claude Code, so not here.
    for (const mode of ["auto", "bypassPermissions"]) {
      write("settings.json", mode);
      write("settings.local.json", mode);
      expect(paseoStart(root, { userSettings }).mode).toBe("acceptEdits");
      write("user.json", mode);
      expect(paseoStart(root, { userSettings }).mode).toBe(mode);
      write("user.json", "acceptEdits");
    }
    write("settings.local.json", "dontAsk");
    expect(paseoStart(root, { userSettings }).mode).toBe("default");
  });

  it("the agent is read from all three settings files", () => {
    const root = mkdtempSync(join(tmpdir(), "agent-"));
    mkdirSync(join(root, ".claude"));
    const userSettings = join(root, ".claude", "user.json");
    const names = (name: string, agent?: unknown) =>
      writeFileSync(join(root, ".claude", name), JSON.stringify({ agent }));
    const agent = () => paseoStart(root, { userSettings }).agent;
    names("user.json", "workflow:assistant");
    expect(agent()).toBe("workflow:assistant");
    names("user.json");
    names("settings.json", "workflow:assistant");
    names("settings.local.json");
    expect(agent()).toBe("workflow:assistant");
    // The shared file outranks the person's own, and the local one both.
    names("user.json", "theirs");
    expect(agent()).toBe("workflow:assistant");
    names("settings.local.json", "another");
    expect(agent()).toBe("another");
    // An empty name, or no string, names none.
    for (const none of ["", 3]) {
      names("settings.local.json", none);
      expect(agent()).toBe("workflow:assistant");
    }
  });
});
