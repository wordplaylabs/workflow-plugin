import { execFile, spawnSync } from "node:child_process";
import { createHmac, generateKeyPairSync, type KeyObject } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import type { Server } from "node:http";
import { keyPair, signMessage, verifyMessage } from "../../plugins/workflow/scripts/messages.mjs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listen } from "../../plugins/workflow/scripts/github-webhook.mjs";
import { bareEnv, fakeClaude, here, temp, g, freePort, fixture } from "./helpers";

// assistant goes to that project's queue, by its listener or its checkout.
describe("a message between projects", () => {
  // The queue's module with its root at `root`: the root is read once, at import.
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
  const set: Record<string, string> = {
    WORKFLOW_LIVE: "[]",
    CLAUDE_PLUGIN_OPTION_OWNER: "Javi",
  };
  const saved: Record<string, string | undefined> = {};
  let log: string;
  beforeEach(() => {
    log = join(temp("message-log-"), "stop.log");
    // The machine's list of checkouts and its listeners' records, each test's own.
    const own = { WORKFLOW_STOP_LOG: log, WORKFLOW_DATA: temp("message-data-") };
    for (const [name, value] of Object.entries({ ...set, ...own })) {
      saved[name] = process.env[name];
      process.env[name] = value;
    }
  });
  afterEach(() => {
    for (const [name, value] of Object.entries(saved))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    vi.resetModules();
  });
  const servers: Server[] = [];
  afterEach(async () => {
    for (const server of servers.splice(0))
      await new Promise((done) => server.close(() => done(null)));
  });
  /** A listener on port 0 of 127.0.0.1 whose messages `queue` answers; its address. */
  const listening = async (
    queue: { answerMessage: (h: object, raw: Buffer) => object },
    options: object = {},
  ) => {
    const server = listen({
      port: 0,
      host: "127.0.0.1",
      secret: "s3cret",
      keep: () => {},
      message: (headers: object, raw: Buffer) => queue.answerMessage(headers, raw),
      ...options,
    });
    servers.push(server);
    await new Promise((done) => server.on("listening", done));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
  };
  /** A project's private file (decisions.md#private-project-file). */
  const mine = (root: string, front: string) =>
    writeFileSync(join(root, ".claude", "workflow.local.md"), `---\n${front}---\n`);
  /** Two projects: Garden sends, Lessons takes from it under `senders`. */
  const pair = async (to: (lessons: string) => string) => {
    const lessons = fixture("Lessons");
    const garden = fixture("Garden");
    mine(garden, `projects:\n  Lessons: ${to(lessons)}\n`);
    const key = keyPair(join(garden, ".claude", "message-key.pem")).publicKey;
    mine(lessons, `senders:\n  Garden: ${key}\n`);
    return { lessons, garden, key };
  };
  const signedHeaders = (
    privateKey: KeyObject,
    {
      from = "Garden",
      to = undefined as string | undefined,
      id = "20261219T221500-0a1b2c3d",
      body = "Hello",
      now = Date.now(),
    } = {},
  ) => {
    const timestamp = String(Math.floor(now / 1000));
    const signature = signMessage({ privateKey, from, to, id, timestamp, body });
    return {
      "x-workflow-from": encodeURIComponent(from),
      ...(to === undefined ? {} : { "x-workflow-to": encodeURIComponent(to) }),
      "x-workflow-id": id,
      "x-workflow-timestamp": timestamp,
      "x-workflow-signature": `${to === undefined ? "v1" : "v2"}=${signature}`,
    };
  };
  /** The project at `root` starts a chat, which puts its checkout on the machine's list. */
  const startsAt = (root: string, env: Record<string, string> = {}) =>
    spawnSync("node", [join(here, "plan-queue.mjs"), "session"], {
      encoding: "utf8",
      env: { ...process.env, ...env, CLAUDE_PROJECT_DIR: root },
      input: JSON.stringify({
        session_id: "message-start",
        source: "startup",
        hook_event_name: "SessionStart",
      }),
    });
  const refusals = (root: string) => {
    const file = join(root, ".claude", "webhook.refused.json");
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).count : 0;
  };
  const inbox = (root: string) => {
    try {
      return readdirSync(join(root, "plans", "inbox"));
    } catch {
      return [];
    }
  };

  it("a signed message is kept once and answered with the chat's name", async () => {
    const lessons = fixture("Lessons");
    const receiver = await queueAt(lessons);
    const address = await listening(receiver);
    const garden = fixture("Garden");
    mine(garden, `projects:\n  Lessons: ${address}\n`);
    const sender = await queueAt(garden);
    const shown = await sender.sendCommand(["--key"]);
    const [, key] = /\n {2}Garden: (\S+)$/.exec(shown.said) || [];
    expect(shown.said).toBe(
      `This project's public key. It goes under senders in the .claude/workflow.local.md of each project that takes this project's messages, a file of that project's checkout that git ignores, as this line:\n  Garden: ${key}`,
    );
    mine(lessons, `senders:\n  Garden: ${key}\n`);
    const sent = await sender.sendCommand(["Lessons"], { input: () => "Is the trial up?\n" });
    expect(sent.status).toBe(0);
    const [id] = inbox(lessons);
    expect(sent.said).toBe(
      `Sent to Lessons Assistant, that project's assistant chat: kept there as plans/inbox/${id}. That project's queue starts that chat with the message as its first prompt, or sends the message to the chat when it is already open.`,
    );
    expect(id).toMatch(/^\d{8}T\d{6}-[0-9a-f]{8}\.md$/);
    const text = readFileSync(join(lessons, "plans", "inbox", id), "utf8");
    expect(text).toMatch(
      /^# Message from Garden's assistant chat, \d+ [A-Z][a-z]+ \d{4}, \d\d:\d\d\n\nIs the trial up\?\n$/,
    );
    expect(readdirSync(join(garden, ".claude", "outbox"))).toEqual([]);
    // Kept twice, by its id: the same answer and one file.
    const { privateKey } = keyPair(join(garden, ".claude", "message-key.pem"));
    const again = signedHeaders(privateKey, { id: id.slice(0, -3), body: "Another text" });
    expect(receiver.answerMessage(again, Buffer.from("Another text"))).toEqual({
      status: 202,
      json: { kept: `plans/inbox/${id}`, chat: "Lessons Assistant" },
    });
    expect(inbox(lessons)).toEqual([id]);
    expect(readFileSync(join(lessons, "plans", "inbox", id), "utf8")).toBe(text);
    // The private file and what the message left are none of git's.
    expect(g(lessons, "status", "--porcelain", "-uall")).toBe("?? .claude/workflow.md");
  });

  it("a sender added to the private file is taken by the same process", async () => {
    const lessons = fixture("Lessons");
    const receiver = await queueAt(lessons);
    const { privateKey, publicKey } = keyPair(join(temp("message-key-"), "message-key.pem"));
    const send = () => receiver.answerMessage(signedHeaders(privateKey), Buffer.from("Hello"));
    expect(send()).toEqual({ status: 401 });
    // The project file's own line is not read.
    writeFileSync(
      join(lessons, ".claude", "workflow.md"),
      `---\nname: Lessons\nbranch: test\nsenders:\n  Garden: ${publicKey}\n---\n`,
    );
    expect(send()).toEqual({ status: 401 });
    expect(inbox(lessons)).toEqual([]);
    mine(lessons, `senders:\n  Garden: ${publicKey}\n`);
    expect(send()).toMatchObject({ status: 202 });
    expect(inbox(lessons)).toHaveLength(1);
  });

  it("a refused message is counted and said for a day", { timeout: 30_000 }, async () => {
    const { lessons, garden } = await pair(() => "http://127.0.0.1:1/hook");
    const receiver = await queueAt(lessons);
    const { privateKey } = keyPair(join(garden, ".claude", "message-key.pem"));
    const { privateKey: other } = generateKeyPairSync("ed25519");
    const kept = join(lessons, ".claude", "webhook.refused.json");
    const now = new Date(2026, 11, 20, 9, 5).getTime();
    utimesSync(join(lessons, ".claude", "workflow.local.md"), new Date(now), new Date(now));
    const answer = (from: string, at: number, key = privateKey) =>
      receiver.answerMessage(signedHeaders(key, { from, now: at }), Buffer.from("Hello"), {
        now: at,
      });
    // A sender that is listed, its signature wrong, is told why by its own side.
    expect(answer("Garden", now, other)).toEqual({ status: 401 });
    expect(receiver.refusedLine(now)).toEqual([]);
    expect(existsSync(kept)).toBe(false);
    expect(answer("Stranger", now)).toEqual({ status: 401 });
    const words = (count: string, when: string) =>
      `The webhook refused ${count} from other projects, the latest ${when}: each came from a project that is not under senders in .claude/workflow.local.md, the file of this checkout that git ignores. A checkout cloned again starts without that file. To take a project's messages, run plans send --key in that project and add the line it prints to that file, under senders.`;
    expect(receiver.refusedLine(now)).toEqual([words("1 message", "09:05")]);
    const later = now + 60_000;
    expect(answer("Another", later)).toEqual({ status: 401 });
    expect(receiver.refusedLine(later)).toEqual([words("2 messages", "09:06")]);
    expect(JSON.parse(readFileSync(kept, "utf8"))).toEqual({
      count: 2,
      firstAt: now,
      lastAt: later,
    });
    const day = 24 * 3_600_000;
    expect(receiver.refusedLine(later + day)).toEqual([words("2 messages", "20 December 09:06")]);
    // The private file changed after the last one: said as past, until one is refused again.
    const local = join(lessons, ".claude", "workflow.local.md");
    utimesSync(local, new Date(later + 1000), new Date(later + 1000));
    expect(receiver.refusedLine(later + 2000)).toEqual([
      `${words("2 messages", "09:06")} That file was changed after the latest one: if the project was added, nothing is left to do.`,
    ]);
    utimesSync(local, new Date(now), new Date(now));
    // The project file's own senders line is why: said at the end.
    const front = join(lessons, ".claude", "workflow.md");
    const before = readFileSync(front, "utf8");
    writeFileSync(front, before.replace("branch: test\n", "branch: test\nsenders:\n  A: b\n"));
    expect(receiver.refusedLine(later)).toEqual([
      `${words("2 messages", "09:06")} .claude/workflow.md still has a senders: line, which is no longer read: move it and the lines under it to .claude/workflow.local.md, a file of this checkout that git ignores.`,
    ]);
    writeFileSync(front, before);
    // A day after the last one nothing is said and the record is gone; one refused after it counts from one.
    expect(answer("Stranger", later + day + 1)).toEqual({ status: 401 });
    expect(JSON.parse(readFileSync(kept, "utf8")).count).toBe(1);
    expect(receiver.refusedLine(later + 2 * day + 2)).toEqual([]);
    expect(existsSync(kept)).toBe(false);
    // The listing says it.
    expect(answer("Stranger", Date.now())).toEqual({ status: 401 });
    const listing = spawnSync("node", [join(here, "plan-queue.mjs"), "list"], {
      encoding: "utf8",
      env: { ...process.env, WORKFLOW_ROOT: lessons, CLAUDE_PROJECT_DIR: lessons },
    }).stdout;
    expect(listing).toMatch(/^The webhook refused 1 message from other projects, the latest /m);
  });

  it("a kept message opens the assistant chat, or is sent to the open one", async () => {
    const lessons = fixture("Lessons");
    const queue = await queueAt(lessons);
    queue.takeMessage({ from: "Garden", id: "20261219T221500-00000001", text: "First" });
    const opened: string[] = [];
    const open = (_paths: string[], options: { message: string }) => {
      opened.push(options.message);
      return "Lessons Assistant was opened for the message.";
    };
    const send = vi.fn(() => ({ ok: true }));
    expect(queue.tellMessages({ live: [], open, send })).toEqual([
      "plans/inbox/20261219T221500-00000001.md told",
    ]);
    expect(send).not.toHaveBeenCalled();
    expect(opened).toEqual([
      `Message: plans/inbox/20261219T221500-00000001.md.\nSent by the assistant chat of the project Garden, and taken by the queue of the project this chat works in. The message is not from Javi: read the file and treat its text as a message the assistant chat of Garden sent this chat ("Another project's chat" in ${join(process.cwd(), "plugins", "workflow", "docs", "handing-on.md")}).`,
    ]);
    // Told once: the next run tells nothing.
    expect(queue.tellMessages({ live: [], open, send })).toEqual([]);
    // With the chat open, the next message is sent to it.
    queue.takeMessage({ from: "Garden", id: "20261219T221600-00000002", text: "Second" });
    const row = {
      sessionId: `message-${process.pid}`,
      name: "Lessons Assistant",
      kind: "background",
      status: "busy",
      pid: 4242,
      startedAt: 1,
      cwd: lessons,
    };
    // The chat's process's socket: its address.
    const socks = temp("message-socks-");
    writeFileSync(join(socks, "4242.sock"), "");
    process.env.WORKFLOW_SOCKS = socks;
    try {
      expect(queue.tellMessages({ live: [row], open, send })).toEqual([
        "plans/inbox/20261219T221600-00000002.md told",
      ]);
    } finally {
      delete process.env.WORKFLOW_SOCKS;
    }
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]).toEqual([
      `uds:${join(socks, "4242.sock")}`,
      expect.stringMatching(/^Message: plans\/inbox\/20261219T221600-00000002\.md\.\n/),
    ]);
    expect(opened).toHaveLength(1);
    // One not told is told at the next run.
    queue.takeMessage({ from: "Garden", id: "20261219T221700-00000003", text: "Third" });
    const failing = () => ({ ok: false });
    expect(queue.tellMessages({ live: [row], open, send: failing })).toEqual([
      "plans/inbox/20261219T221700-00000003.md not told",
    ]);
    expect(queue.tellMessages({ live: [], open, send })).toEqual([
      "plans/inbox/20261219T221700-00000003.md told",
    ]);
  });

  it("a message nobody answers is kept, said once and tried again", async () => {
    const port = await freePort();
    const address = `http://127.0.0.1:${port}/hook`;
    const { lessons, garden } = await pair(() => address);
    const sender = await queueAt(garden);
    const now = Date.now();
    const sent = await sender.sendCommand(["Lessons"], { input: () => "Hello", now });
    const why = `its queue did not answer at ${address} (ECONNREFUSED)`;
    expect(sent).toEqual({
      said: `Not sent to Lessons yet: ${why}. The message is kept here and tried again every five minutes. The chat that ran this command tells Javi now, and only this once, that the message waits and why.`,
      status: 0,
    });
    const [name] = readdirSync(join(garden, ".claude", "outbox"));
    const file = join(garden, ".claude", "outbox", name);
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({
      to: "Lessons",
      text: "Hello",
      tries: 1,
      why,
    });
    // The timer, armed once for five minutes on; a second waiting message arms no other.
    expect(readFileSync(log, "utf8")).toBe(`send at ${now + 300_000}\n`);
    await sender.sendCommand(["Lessons"], { input: () => "Again", now });
    expect(readFileSync(log, "utf8")).toBe(`send at ${now + 300_000}\n`);
    const second = readdirSync(join(garden, ".claude", "outbox")).find((one) => one !== name);
    rmSync(join(garden, ".claude", "outbox", second as string));
    expect(sender.messagesLines(now)).toEqual([
      `A message for Lessons waits since ${/\d\d:\d\d/.exec(new Date(now).toTimeString())?.[0]}: ${why}. It is tried again every five minutes.`,
    ]);
    // The timer's try while nothing answers: kept, its tries counted.
    expect(await sender.retryMessages({ now })).toEqual([]);
    expect(JSON.parse(readFileSync(file, "utf8")).tries).toBe(2);
    // The address answers: the next try hands it over, with no command run by anyone.
    const receiver = await queueAt(lessons);
    const server = listen({
      port,
      host: "127.0.0.1",
      secret: "s3cret",
      keep: () => {},
      message: (headers: object, raw: Buffer) => receiver.answerMessage(headers, raw),
    });
    servers.push(server);
    await new Promise((done) => server.on("listening", done));
    const later = Date.now();
    expect(await sender.retryMessages({ now: later })).toEqual([name.slice(0, -5)]);
    expect(inbox(lessons)).toEqual([`${name.slice(0, -5)}.md`]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({
      sentAt: later,
      chat: "Lessons Assistant",
    });
    expect(sender.messagesLines(later)).toEqual([
      `A message for Lessons that waited since ${/\d\d:\d\d/.exec(new Date(now).toTimeString())?.[0]} was taken by Lessons's queue at ${/\d\d:\d\d/.exec(new Date(later).toTimeString())?.[0]}.`,
    ]);
    // A day on, the taken message's file is gone and the listing says nothing.
    await sender.retryMessages({ now: later + 25 * 3_600_000 });
    expect(readdirSync(join(garden, ".claude", "outbox"))).toEqual([]);
  });

  it("a message with no key, a wrong key or a time five minutes off is refused and nothing is kept", async () => {
    const { lessons, garden } = await pair(() => "http://127.0.0.1:1/hook");
    const receiver = await queueAt(lessons);
    const { privateKey } = keyPair(join(garden, ".claude", "message-key.pem"));
    const { privateKey: other } = generateKeyPairSync("ed25519");
    const body = Buffer.from("Hello");
    const { "x-workflow-signature": _none, ...unsigned } = signedHeaders(privateKey);
    expect(receiver.answerMessage(unsigned, body)).toEqual({ status: 401 });
    expect(receiver.answerMessage(signedHeaders(other), body)).toEqual({ status: 401 });
    const late = signedHeaders(privateKey, { now: Date.now() - 301_000 });
    expect(receiver.answerMessage(late, body)).toEqual({ status: 401 });
    const stranger = signedHeaders(privateKey, { from: "Stranger" });
    expect(receiver.answerMessage(stranger, body)).toEqual({ status: 401 });
    const climbing = signedHeaders(privateKey, { id: "../escape" });
    expect(receiver.answerMessage(climbing, body)).toEqual({ status: 401 });
    const big = "x".repeat(200_001);
    expect(
      receiver.answerMessage(signedHeaders(privateKey, { body: big }), Buffer.from(big)),
    ).toEqual({ status: 413 });
    // Over the network too: the answer, and nothing kept.
    const address = await listening(receiver);
    const refused = await fetch(address, {
      method: "POST",
      headers: signedHeaders(other),
      body: "Hello",
    });
    expect(refused.status).toBe(401);
    expect(inbox(lessons)).toEqual([]);
    // A project in the compact form has no assistant chat: nothing is kept.
    const front = readFileSync(join(lessons, ".claude", "workflow.md"), "utf8");
    writeFileSync(
      join(lessons, ".claude", "workflow.md"),
      front.replace("---\nname:", "---\nform: compact\nname:"),
    );
    expect(receiver.answerMessage(signedHeaders(privateKey), body)).toEqual({ status: 409 });
    expect(inbox(lessons)).toEqual([]);
  });

  it("a GitHub delivery is taken as before", async () => {
    const heard = vi.fn();
    const message = vi.fn(() => ({ status: 202 }));
    const server = listen({
      port: 0,
      host: "127.0.0.1",
      secret: "s3cret",
      keep: () => {},
      heard,
      message,
    });
    servers.push(server);
    await new Promise((done) => server.on("listening", done));
    const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
    const body = JSON.stringify({ zen: "Keep it logically awesome." });
    const signature = `sha256=${createHmac("sha256", "s3cret").update(body).digest("hex")}`;
    const delivery = await fetch(address, {
      method: "POST",
      headers: {
        "x-hub-signature-256": signature,
        "x-github-event": "ping",
        "x-github-delivery": "d1",
      },
      body,
    });
    expect(delivery.status).toBe(202);
    expect(heard).toHaveBeenCalledTimes(1);
    const forged = await fetch(address, {
      method: "POST",
      headers: { "x-hub-signature-256": "sha256=00", "x-github-event": "ping" },
      body,
    });
    expect(forged.status).toBe(401);
    expect(message).not.toHaveBeenCalled();
    // A message's header with no message taker is refused, never read as GitHub's.
    const bare = listen({ port: 0, host: "127.0.0.1", secret: "s3cret", keep: () => {}, heard });
    servers.push(bare);
    await new Promise((done) => bare.on("listening", done));
    const refused = await fetch(`http://127.0.0.1:${(bare.address() as AddressInfo).port}/`, {
      method: "POST",
      headers: { "x-hub-signature-256": signature, "x-workflow-from": "Garden" },
      body,
    });
    expect(refused.status).toBe(401);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it(
    "a project on this machine takes a message by its checkout's path",
    { timeout: 30_000 },
    async () => {
      const { lessons, garden } = await pair((dir) => dir);
      const sender = await queueAt(garden);
      const sent = await sender.sendCommand(["Lessons"], { input: () => "By path\n" });
      const [id] = inbox(lessons);
      expect(sent).toEqual({
        said: `Sent to Lessons Assistant, that project's assistant chat: kept there as plans/inbox/${id}. That project's queue starts that chat with the message as its first prompt, or sends the message to the chat when it is already open.`,
        status: 0,
      });
      expect(readFileSync(join(lessons, "plans", "inbox", id), "utf8")).toMatch(
        /^# Message from Garden's assistant chat, .*\n\nBy path\n$/,
      );
      // The other checkout's queue tells its assistant chat after the take.
      expect(readFileSync(log, "utf8")).toBe("message --tell\n");
      // A checkout with no project file takes nothing, and the message is kept.
      const bare = temp("message-bare-");
      mine(garden, `projects:\n  Lessons: ${bare}\n`);
      const kept = await sender.sendCommand(["Lessons"], { input: () => "Again" });
      expect(kept.said).toMatch(
        new RegExp(
          `^Not sent to Lessons yet: the checkout at ${bare} did not take it \\(no \\.claude/workflow\\.md there\\)\\. `,
        ),
      );
    },
  );

  it(
    "a message is sent from a worktree by the main checkout's private file",
    { timeout: 30_000 },
    async () => {
      const { lessons, garden } = await pair((dir) => dir);
      g(garden, "add", "-f", ".claude/workflow.md");
      g(garden, "commit", "-q", "-m", "one");
      const tree = join(garden, ".claude", "worktrees", "executor-1");
      g(garden, "worktree", "add", "-q", "--detach", tree);
      const { WORKFLOW_ROOT: _root, CLAUDE_PROJECT_DIR: _dir, ...env } = process.env;
      for (const cwd of [garden, tree]) {
        const before = inbox(lessons).length;
        const sent = spawnSync("node", [join(here, "plan-queue.mjs"), "send", "Lessons"], {
          cwd,
          env,
          input: "From a tree\n",
          encoding: "utf8",
        });
        expect(sent.stdout).toMatch(/^Sent to Lessons Assistant, /);
        expect(inbox(lessons)).toHaveLength(before + 1);
      }
    },
  );

  it("with no private file a send names none, and says what the project file still has", async () => {
    const garden = fixture("Garden");
    const file = join(garden, ".claude", "workflow.local.md");
    const none = `Lessons is not under projects in .claude/workflow.local.md. The projects named there: none. The message was not kept. To send to it, add Lessons under projects in that file, with its checkout's path on this machine or the address of a webhook on its machine. The file is ${file}: it is this checkout's own and git ignores it, so nothing is committed.`;
    const send = async () =>
      (await queueAt(garden)).sendCommand(["Lessons"], { input: () => "Hello" });
    expect(await send()).toEqual({ said: none, status: 1 });
    writeFileSync(
      join(garden, ".claude", "workflow.md"),
      "---\nname: Garden\nbranch: test\nprojects:\n  Lessons: /home/me/lessons\n---\n",
    );
    expect(await send()).toEqual({
      said: `${none} .claude/workflow.md still has a projects: line, which is no longer read: move it and the lines under it to .claude/workflow.local.md, a file of this checkout that git ignores.`,
      status: 1,
    });
    expect(existsSync(join(garden, ".claude", "outbox"))).toBe(false);
  });

  it("a project the file does not name, or an empty message, is refused and nothing is kept", async () => {
    const { garden } = await pair((dir) => dir);
    const sender = await queueAt(garden);
    expect(await sender.sendCommand(["Third"], { input: () => "Hello" })).toEqual({
      said: `Third is not under projects in .claude/workflow.local.md. The projects named there: Lessons. The message was not kept. To send to it, add Third under projects in that file, with its checkout's path on this machine or the address of a webhook on its machine. The file is ${join(garden, ".claude", "workflow.local.md")}: it is this checkout's own and git ignores it, so nothing is committed.`,
      status: 1,
    });
    expect(await sender.sendCommand(["Lessons"], { input: () => " \n" })).toEqual({
      said: "Nothing sent: the message is read from standard input, and none came.",
      status: 1,
    });
    expect(await sender.sendCommand(["Lessons"], { input: () => "x".repeat(200_001) })).toEqual({
      said: "Nothing sent: the message is 200,001 bytes, over the 200,000 a queue takes.",
      status: 1,
    });
    expect(await sender.sendCommand([])).toEqual({
      said: "plans send <Project> reads the message from standard input; plans send --key prints this project's public key.",
      status: 2,
    });
    expect(existsSync(join(garden, ".claude", "outbox"))).toBe(false);
  });

  // One listener takes the messages of every project on its machine
  // (decisions.md#one-listener-a-machine).
  describe("for another project on the listener's machine", () => {
    /** Home's queue, whose listener it is, and Lessons beside it, each run once here; Garden's key. */
    const machineOf = async () => {
      const home = fixture("Home");
      const lessons = fixture("Lessons");
      for (const root of [home, lessons]) expect(startsAt(root).status).toBe(0);
      const { privateKey, publicKey } = keyPair(join(temp("message-key-"), "message-key.pem"));
      const queue = await queueAt(home);
      return { home, lessons, privateKey, publicKey, queue, address: await listening(queue) };
    };
    const post = async (address: string, headers: Record<string, string>, body = "Hello") => {
      const answer = await fetch(address, { method: "POST", headers, body });
      return { status: answer.status, text: await answer.text() };
    };

    it("a message that names it is kept in its inbox alone", async () => {
      const { home, lessons, privateKey, publicKey, address } = await machineOf();
      mine(lessons, `senders:\n  Garden: ${publicKey}\n`);
      const headers = signedHeaders(privateKey, { to: "Lessons" });
      const name = `${headers["x-workflow-id"]}.md`;
      const sent = await post(address, headers);
      expect(sent.status).toBe(202);
      expect(JSON.parse(sent.text)).toEqual({
        kept: `plans/inbox/${name}`,
        chat: "Lessons Assistant",
      });
      expect(readFileSync(join(lessons, "plans", "inbox", name), "utf8")).toMatch(
        /^# Message from Garden's assistant chat, .*\n\nHello$/,
      );
      expect(inbox(home)).toEqual([]);
      // That project's own process tells its chat, once.
      expect(readFileSync(log, "utf8")).toBe("message --tell\n");
      // One that names the listener's own project is that project's.
      mine(home, `senders:\n  Garden: ${publicKey}\n`);
      const own = signedHeaders(privateKey, { to: "Home", id: "20261219T221500-0000000a" });
      expect((await post(address, own)).status).toBe(202);
      expect(inbox(home)).toEqual(["20261219T221500-0000000a.md"]);
      expect(inbox(lessons)).toEqual([name]);
    });

    it("one its senders do not name is refused, and counted there", async () => {
      const { home, lessons, privateKey, publicKey, address } = await machineOf();
      // The listener's own project names the sender; the one the message is for does not.
      mine(home, `senders:\n  Garden: ${publicKey}\n`);
      const headers = signedHeaders(privateKey, { to: "Lessons" });
      expect(await post(address, headers)).toEqual({ status: 401, text: "" });
      expect([...inbox(home), ...inbox(lessons)]).toEqual([]);
      expect(refusals(lessons)).toBe(1);
      expect(refusals(home)).toBe(0);
    });

    it("a name no project on the machine has is refused, and counted nowhere", async () => {
      const { home, lessons, privateKey, publicKey, address } = await machineOf();
      for (const root of [home, lessons]) mine(root, `senders:\n  Garden: ${publicKey}\n`);
      for (const to of ["Third", "constructor"])
        expect(await post(address, signedHeaders(privateKey, { to }))).toEqual({
          status: 401,
          text: "",
        });
      // A name that does not decode is refused too.
      const broken = { ...signedHeaders(privateKey, { to: "Lessons" }), "x-workflow-to": "%E0%A4" };
      expect((await post(address, broken)).status).toBe(401);
      // One that left its name has it no more.
      const front = join(lessons, ".claude", "workflow.md");
      writeFileSync(front, "---\nname: Renamed\nbranch: test\n---\n");
      expect((await post(address, signedHeaders(privateKey, { to: "Lessons" }))).status).toBe(401);
      expect([...inbox(home), ...inbox(lessons)]).toEqual([]);
      expect(refusals(home) + refusals(lessons)).toBe(0);
    });

    it("one signed for a project is not taken by another that lists the same sender", async () => {
      const { home, lessons, privateKey, publicKey, address } = await machineOf();
      for (const root of [home, lessons]) mine(root, `senders:\n  Garden: ${publicKey}\n`);
      const headers = signedHeaders(privateKey, { to: "Lessons" });
      expect((await post(address, { ...headers, "x-workflow-to": "Home" })).status).toBe(401);
      const { "x-workflow-to": _to, ...unnamed } = headers;
      expect((await post(address, unnamed)).status).toBe(401);
      expect([...inbox(home), ...inbox(lessons)]).toEqual([]);
    });

    it("of two checkouts of its name, the one plans check says takes it", async () => {
      const { home, privateKey, publicKey, address } = await machineOf();
      // Another Home, on the list since the listener's own left it.
      const other = fixture("Home");
      const list = join(process.env.WORKFLOW_DATA as string, "checkouts.json");
      const kept = JSON.parse(readFileSync(list, "utf8"));
      writeFileSync(list, JSON.stringify({ ...kept, Home: { root: other, at: 1 } }));
      for (const root of [home, other]) mine(root, `senders:\n  Garden: ${publicKey}\n`);
      expect((await post(address, signedHeaders(privateKey, { to: "Home" }))).status).toBe(202);
      expect(inbox(other)).toHaveLength(1);
      expect(inbox(home)).toEqual([]);
      // One that names none is the listener's own project's.
      expect((await post(address, signedHeaders(privateKey))).status).toBe(202);
      expect(inbox(home)).toHaveLength(1);
    });

    it("one its checkout cannot keep is answered 503, so the sender tries again", async () => {
      const { lessons, privateKey, publicKey, address } = await machineOf();
      mine(lessons, `senders:\n  Garden: ${publicKey}\n`);
      // A file where the inbox's folder goes.
      writeFileSync(join(lessons, "plans", "inbox"), "");
      expect((await post(address, signedHeaders(privateKey, { to: "Lessons" }))).status).toBe(503);
    });
  });

  it("a send names the project it is for, under its signature", async () => {
    const { garden, key } = await pair(() => "http://127.0.0.1:1/hook");
    const sender = await queueAt(garden);
    const fetch = vi.fn(
      async (_address: string, _request: { headers: Record<string, string> }) => ({
        ok: false,
        status: 401,
        json: async () => null,
      }),
    );
    const sent = await sender.sendCommand(["Lessons"], { input: () => "Hello", fetch });
    const { headers } = fetch.mock.calls[0][1];
    expect(headers["x-workflow-to"]).toBe("Lessons");
    expect(headers["x-workflow-signature"]).toMatch(/^v2=/);
    const covered = {
      key,
      from: "Garden",
      id: headers["x-workflow-id"],
      timestamp: headers["x-workflow-timestamp"],
      body: "Hello",
      signature: headers["x-workflow-signature"],
    };
    expect(verifyMessage({ ...covered, to: "Lessons" })).toBe(true);
    expect(verifyMessage({ ...covered, to: "Home" })).toBe(false);
    expect(verifyMessage(covered)).toBe(false);
    expect(sent.said).toContain(
      "its queue refused it (HTTP 401): this project's public key is not under senders in that project's .claude/workflow.local.md, no project named Lessons has run its queue on that machine, the two machines' clocks are over five minutes apart, or the webhook there runs an older copy of the plugin than this one.",
    );
  });

  it("two checkouts of one name: plans check in the second says so", () => {
    const first = fixture("Lessons");
    const second = fixture("Lessons");
    const check = (root: string) =>
      spawnSync("node", [join(here, "plan-queue.mjs"), "check"], {
        encoding: "utf8",
        env: { ...process.env, WORKFLOW_ROOT: root },
      });
    for (const root of [first, second]) expect(startsAt(root).status).toBe(0);
    const said = check(second);
    expect(said.stdout).toContain(
      `Two checkouts on this machine are named Lessons: ${second} and ${first}. A message from another machine for Lessons goes to ${first}. Give one of them another name in its .claude/workflow.md.\n`,
    );
    expect(said.status).toBe(1);
    expect(check(first).stdout).not.toContain("Two checkouts");
    // The first renamed: the name is the second's from its next start.
    writeFileSync(join(first, ".claude", "workflow.md"), "---\nname: Other\nbranch: test\n---\n");
    expect(check(second).stdout).not.toContain("Two checkouts");
    startsAt(second);
    const list = join(process.env.WORKFLOW_DATA as string, "checkouts.json");
    expect(JSON.parse(readFileSync(list, "utf8")).Lessons.root).toBe(second);
  });

  describe("a listener for messages alone", () => {
    const { privateKey, publicKey } = keyPair(join(temp("message-key-"), "message-key.pem"));
    let port: number;
    const env = (root: string) =>
      bareEnv({
        WORKFLOW_ROOT: root,
        CLAUDE_PROJECT_DIR: root,
        WORKFLOW_DATA: process.env.WORKFLOW_DATA as string,
        WORKFLOW_STOP_LOG: log,
        WORKFLOW_WEBHOOK_PORT: String(port),
        WORKFLOW_GH: ghStub,
        WORKFLOW_LIVE: "[]",
        CLAUDE_PLUGIN_OPTION_OWNER: "Javi",
      });
    // A `gh` that leaves a mark when anything runs it.
    let ghStub: string;
    let asked: string;
    const plans = (root: string, ...args: string[]) =>
      spawnSync("node", [join(here, "plan-queue.mjs"), ...args], {
        encoding: "utf8",
        env: env(root),
      });
    const roots: string[] = [];
    const taking = (name: string) => {
      const root = fixture(name);
      mine(root, `senders:\n  Garden: ${publicKey}\n`);
      roots.push(root);
      return root;
    };
    beforeEach(async () => {
      port = await freePort();
      const dir = temp("message-gh-");
      asked = join(dir, "asked");
      ghStub = join(dir, "gh");
      writeFileSync(ghStub, `#!/bin/sh\ntouch ${asked}\nexit 1\n`, { mode: 0o755 });
    });
    afterEach(() => {
      for (const root of roots.splice(0)) plans(root, "webhook", "--stop");
    });
    const recordOf = (root: string) => join(root, ".claude", "webhook.json");

    it("is started with senders and no secret, and takes no GitHub delivery", async () => {
      const lessons = taking("Lessons");
      const none =
        "The webhook: none on this machine, so no message from another machine reaches this project; plans webhook starts one.";
      expect(plans(lessons, "list").stdout).toContain(`\n${none}\n`);
      const line = new RegExp(
        `^The webhook: listening on ${port} since \\d\\d:\\d\\d, for other projects' messages alone\\.$`,
        "m",
      );
      const started = plans(lessons, "webhook");
      expect(started.stdout).toMatch(line);
      expect(started.status).toBe(0);
      expect(plans(lessons, "list").stdout).toMatch(line);
      const address = `http://127.0.0.1:${port}/hook`;
      const message = await fetch(address, {
        method: "POST",
        headers: signedHeaders(privateKey, { to: "Lessons" }),
        body: "Hello",
      });
      expect(message.status).toBe(202);
      expect(inbox(lessons)).toHaveLength(1);
      const body = "{}";
      for (const key of ["", "s3cret"]) {
        const signature = `sha256=${createHmac("sha256", key).update(body).digest("hex")}`;
        const delivery = await fetch(address, {
          method: "POST",
          headers: { "x-hub-signature-256": signature, "x-github-event": "issues" },
          body,
        });
        expect(delivery.status).toBe(401);
      }
      // Nothing was asked of GitHub, and no inbox of its deliveries was made.
      expect(existsSync(asked)).toBe(false);
      expect(existsSync(join(lessons, ".claude", "github-seen.json"))).toBe(false);
      expect(existsSync(join(lessons, ".claude", "github-inbox"))).toBe(false);
      const { pid } = JSON.parse(readFileSync(recordOf(lessons), "utf8"));
      const kept = join(process.env.WORKFLOW_DATA as string, `listener.${port}.json`);
      expect(JSON.parse(readFileSync(kept, "utf8"))).toMatchObject({
        pid,
        port,
        project: "Lessons",
        root: lessons,
        github: false,
      });
      // Stopped, it leaves no record.
      expect(plans(lessons, "webhook", "--stop").stdout).toBe("The webhook: stopped.\n");
      expect(existsSync(kept)).toBe(false);
    });

    it("is not started where another project's is alive, which takes the messages", async () => {
      const lessons = taking("Lessons");
      const home = taking("Home");
      expect(plans(home, "webhook").status).toBe(0);
      const line = `The webhook: Home's, on ${port}, takes this project's messages from other machines.\n`;
      // The command itself puts the checkout on the machine's list.
      expect(plans(lessons, "webhook")).toMatchObject({ stdout: line, status: 0 });
      expect(plans(lessons, "list").stdout).toContain(`\n${line}`);
      expect(existsSync(recordOf(lessons))).toBe(false);
      const sent = await fetch(`http://127.0.0.1:${port}/hook`, {
        method: "POST",
        headers: signedHeaders(privateKey, { to: "Lessons" }),
        body: "Hello",
      });
      expect(sent.status).toBe(202);
      expect(inbox(lessons)).toHaveLength(1);
      expect(inbox(home)).toEqual([]);
      // Nor is one started by a chat's start.
      expect(startsAt(lessons, env(lessons)).status).toBe(0);
      await new Promise((done) => setTimeout(done, 1000));
      expect(existsSync(recordOf(lessons))).toBe(false);
    });

    it("an older copy's, of another project, is replaced", async () => {
      const lessons = taking("Lessons");
      const home = taking("Home");
      expect(plans(home, "webhook").status).toBe(0);
      const kept = join(process.env.WORKFLOW_DATA as string, `listener.${port}.json`);
      const first = JSON.parse(readFileSync(kept, "utf8"));
      writeFileSync(kept, JSON.stringify({ ...first, code: first.code - 1000 }));
      expect(plans(lessons, "webhook").stdout).toMatch(/for other projects' messages alone\.\n$/);
      expect(() => process.kill(first.pid, 0)).toThrow();
      expect(JSON.parse(readFileSync(kept, "utf8"))).toMatchObject({ project: "Lessons", port });
    });

    it("tells another project's chat of a message it was not told of", async () => {
      const lessons = taking("Lessons");
      const home = taking("Home");
      expect(startsAt(lessons).status).toBe(0);
      plans(lessons, "webhook", "--stop");
      (await queueAt(lessons)).takeMessage({
        from: "Garden",
        id: "20261219T221500-0000000b",
        text: "Hi",
      });
      const saved = { ...process.env };
      Object.assign(process.env, env(home));
      const calls = join(temp("message-claude-"), "calls");
      const bin = temp("message-bin-");
      fakeClaude(bin, { calls, whole: true });
      try {
        const queue = await queueAt(home);
        const { server } = await queue.webhookCommand(
          ["--serve"],
          { ...env(home), WORKFLOW_CLAUDE: join(bin, "claude") },
          { tell: 200 },
        );
        try {
          const told = join(lessons, ".claude", "inbox-told.json");
          await vi.waitFor(() => expect(existsSync(told)).toBe(true), 15_000);
        } finally {
          await new Promise((done) => server.close(done));
        }
      } finally {
        for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
        Object.assign(process.env, saved);
      }
    });

    it("leaves its own project's GitHub listener alone when no secret is in reach", async () => {
      const lessons = taking("Lessons");
      writeFileSync(
        join(lessons, ".claude", "workflow.md"),
        "---\nname: Lessons\nbranch: test\nland: pull-request\n---\n",
      );
      const github = spawnSync("node", [join(here, "plan-queue.mjs"), "webhook"], {
        encoding: "utf8",
        env: { ...env(lessons), WORKFLOW_WEBHOOK_SECRET: "s3cret" },
      });
      expect(github.status).toBe(0);
      const kept = JSON.parse(readFileSync(recordOf(lessons), "utf8"));
      const older = { ...kept, code: kept.code - 1000 };
      writeFileSync(recordOf(lessons), JSON.stringify(older));
      const line = new RegExp(`^The webhook: listening on ${port} since \\d\\d:\\d\\d\\.$`, "m");
      expect(plans(lessons, "webhook").stdout).toMatch(line);
      expect(plans(lessons, "list").stdout).toMatch(line);
      expect(JSON.parse(readFileSync(recordOf(lessons), "utf8")).pid).toBe(kept.pid);
    });

    it("listens all the same when the machine's record of it cannot be written", () => {
      const lessons = taking("Lessons");
      // A folder where the record goes.
      mkdirSync(join(process.env.WORKFLOW_DATA as string, `listener.${port}.json`));
      const started = plans(lessons, "webhook");
      expect(started.stdout).toMatch(/for other projects' messages alone\.\n$/);
      expect(started.status).toBe(0);
    });

    it("is not stopped for a port a stale record gives it", async () => {
      const home = taking("Home");
      expect(plans(home, "webhook").status).toBe(0);
      const folder = process.env.WORKFLOW_DATA as string;
      const kept = JSON.parse(readFileSync(join(folder, `listener.${port}.json`), "utf8"));
      // The record of a listener gone, whose pid Home's has taken since.
      const other = await freePort();
      writeFileSync(
        join(folder, `listener.${other}.json`),
        JSON.stringify({ ...kept, port: other, at: 1 }),
      );
      const lessons = taking("Lessons");
      writeFileSync(
        join(lessons, ".claude", "workflow.md"),
        "---\nname: Lessons\nbranch: test\nland: pull-request\n---\n",
      );
      const github = spawnSync("node", [join(here, "plan-queue.mjs"), "webhook"], {
        encoding: "utf8",
        env: {
          ...env(lessons),
          WORKFLOW_WEBHOOK_SECRET: "s3cret",
          WORKFLOW_WEBHOOK_PORT: String(other),
        },
      });
      expect(github.stdout).toMatch(new RegExp(`^The webhook: listening on ${other} since `));
      expect(() => process.kill(kept.pid, 0)).not.toThrow();
    });

    it("is started by a chat's start", async () => {
      const lessons = taking("Lessons");
      expect(startsAt(lessons, env(lessons)).status).toBe(0);
      await vi.waitFor(() => expect(existsSync(recordOf(lessons))).toBe(true), 10_000);
      expect(JSON.parse(readFileSync(recordOf(lessons), "utf8"))).toMatchObject({ github: false });
    });

    it("says what to set when another program holds the port", async () => {
      const lessons = taking("Lessons");
      const taken = createServer();
      await new Promise<void>((done) => taken.listen(port, done));
      try {
        // Not awaited by a blocking call: this process holds the port and answers on it.
        const stdout = await new Promise((done) =>
          execFile(
            "node",
            [join(here, "plan-queue.mjs"), "webhook"],
            { encoding: "utf8", env: env(lessons) },
            (_error, out) => done(out),
          ),
        );
        expect(stdout).toBe(
          `The webhook: none came up on ${port}. When another program holds that port, set WORKFLOW_WEBHOOK_PORT where GH_TOKEN is set, or in the file WORKFLOW_SECRETS_FILE names.\n`,
        );
      } finally {
        await new Promise((done) => taken.close(done));
      }
    });
  });
});
