// **A message between projects** (decisions.md#another-projects-chat): a
// project's assistant hands a message for another project's assistant to
// that project's queue (`plans send`). Over the network the message is
// signed with the sender's own Ed25519 key, and the receiver checks it
// under the public key its private file, `.claude/workflow.local.md`, lists
// under `senders` (decisions.md#sibling-projects), as SSH checks a key
// against `authorized_keys`. The signature covers the time and the body, and a time
// over five minutes off is refused, as Slack signs a request. A project on a
// machine another project approved signs with the machine's key in place of its
// own (decisions.md#machine-approved-once). Its files travel beside its text in
// the same signed request (decisions.md#files-beside-a-message). A project with
// no address asks, by a signed request of its own, for the messages waiting for
// it (decisions.md#messages-fetched), signed with the machine's key where the
// other project approved the machine (decisions.md#machine-fetches).
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * A failed request's own code (`ECONNREFUSED`), looked for in its cause and
 * in each error of an aggregate one, never fetch's bare "fetch failed".
 */
function codeOf(error, depth = 0) {
  if (!error || depth > 3) return "";
  if (typeof error.code === "string" && error.code) return error.code;
  for (const inner of [error.cause, ...(Array.isArray(error.errors) ? error.errors : [])]) {
    const code = codeOf(inner, depth + 1);
    if (code) return code;
  }
  return "";
}

/** The most bytes a message may hold. */
export const MESSAGE_LIMIT = 200_000;
/** How far, in seconds, a message's time may be from the receiver's clock. */
export const MESSAGE_WINDOW = 300;
/** How long, in ms, a sender waits for the other queue's answer. */
export const MESSAGE_TIMEOUT = 20_000;
/** How long, in ms, a request to fetch waits for its whole answer: under the 30 seconds a proxy may give a request. */
export const FETCH_TIMEOUT = 25_000;
/** The most bytes a message's files may hold together. */
export const FILES_LIMIT = 25_000_000;
/** The most files a message may carry. */
export const FILES_MOST = 10;
/** The most bytes read of a fetched message, as many as a listener takes of a posted one. */
const ANSWER_LIMIT = 26_000_000;
/** The bytes of a body that a sender waits one second more for. */
const BYTES_A_SECOND = 250_000;
/** The most bytes a pack's first line may hold. */
const HEAD_LIMIT = 100_000;

/**
 * The name a message's file is kept under: the last segment of `path` alone,
 * as a recipient does with a download's, in plain characters, with no dot
 * first, so it never leaves the message's folder or hides in it.
 */
export function fileName(path) {
  return (
    String(path)
      .split(/[/\\]/)
      .at(-1)
      .replace(/[^A-Za-z0-9._-]/gu, "_")
      .slice(-100)
      .replace(/^\.+/, "") || "file"
  );
}

/**
 * **The pack** (decisions.md#files-beside-a-message), a message with files as
 * one body: a line of JSON, `{"text":<bytes>,"files":[{"name","bytes"}]}`,
 * the text's bytes, then each file's in the list's order. `files` is
 * `[{ name, bytes }]`, `bytes` a Buffer.
 */
export function packMessage({ text, files }) {
  const body = Buffer.from(text);
  const head = {
    text: body.length,
    files: files.map(({ name, bytes }) => ({ name, bytes: bytes.length })),
  };
  return Buffer.concat([
    Buffer.from(`${JSON.stringify(head)}\n`),
    body,
    ...files.map(({ bytes }) => bytes),
  ]);
}

/** A pack's `{ text, files }`, or null when it is none, its files are over a limit or its lengths do not add up to its bytes. */
export function unpackMessage(raw) {
  const end = raw.subarray(0, HEAD_LIMIT).indexOf("\n");
  if (end < 0) return null;
  let head;
  try {
    head = JSON.parse(raw.toString("utf8", 0, end));
  } catch {
    return null;
  }
  const list = head?.files;
  if (!Array.isArray(list) || !list.length || list.length > FILES_MOST) return null;
  if (list.some((one) => typeof one?.name !== "string")) return null;
  const lengths = [head.text, ...list.map((one) => one.bytes)];
  if (!lengths.every((length) => Number.isSafeInteger(length) && length >= 0)) return null;
  if (lengths.slice(1).reduce((sum, length) => sum + length, 0) > FILES_LIMIT) return null;
  let at = end + 1;
  if (lengths.reduce((sum, length) => sum + length, at) !== raw.length) return null;
  const [text, ...files] = lengths.map((length) => raw.subarray(at, (at += length)));
  return {
    text: text.toString("utf8"),
    files: files.map((bytes, index) => ({ name: list[index].name, bytes })),
  };
}

/** A public key as `plans send --key` prints it, loaded; null for anything else. */
export function publicKeyOf(word) {
  if (typeof word !== "string" || !/^[\w-]+$/.test(word)) return null;
  try {
    const key = createPublicKey({
      key: Buffer.from(word, "base64url"),
      format: "der",
      type: "spki",
    });
    return key.asymmetricKeyType === "ed25519" ? key : null;
  } catch {
    return null;
  }
}

/**
 * A project's key pair, or a machine's: the private key at `file`, or a new Ed25519 pair
 * whose private key is written there as PEM, mode 0600, when there is none.
 * `{ privateKey, publicKey }`, the public key as one word: its SPKI DER in
 * base64url. A file that is there and does not load throws: a key is never
 * replaced unseen.
 */
export function keyPair(file) {
  if (!existsSync(file)) {
    const { privateKey } = generateKeyPairSync("ed25519");
    mkdirSync(dirname(file), { recursive: true });
    try {
      // `wx`: two first sends at one moment keep one key.
      writeFileSync(file, privateKey.export({ type: "pkcs8", format: "pem" }), {
        mode: 0o600,
        flag: "wx",
      });
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
    }
  }
  const privateKey = createPrivateKey(readFileSync(file, "utf8"));
  const publicKey = createPublicKey(privateKey)
    .export({ type: "spki", format: "der" })
    .toString("base64url");
  return { privateKey, publicKey };
}

/**
 * The bytes a signature covers. **A message names the project it is for**
 * (decisions.md#one-listener-a-machine): with a `to`,
 * `v2:<timestamp>:<id>:<from>:<to>:` and the body, both names encoded as the
 * headers carry them, so no name holds the colon between them. With none, as
 * an older sender signs, `v1:<timestamp>:<id>:<from>:` and the body. **One
 * signed by a machine** (decisions.md#machine-approved-once) names the
 * machine's public key, `machine`, after the project it is for:
 * `v3:<timestamp>:<id>:<from>:<to>:<machine>:` and the body. **One with
 * files** (decisions.md#files-beside-a-message), `packed`, its body the pack,
 * is `v4:<timestamp>:<id>:<from>:<to>:<machine>:`, the machine empty when none
 * signs, which a copy of the plugin from before files refuses. **A request to
 * fetch** (decisions.md#messages-fetched), `asks`, is
 * `v5:<timestamp>:<id>:<from>:<to>::`, never a pack, so no message is taken
 * for one and no older copy answers it. **One a machine signs**
 * (decisions.md#machine-fetches) is `v6:<timestamp>:<id>:<from>:<to>:<machine>:`.
 */
function signed({ from, to, machine, packed, asks, id, timestamp, body }) {
  const names = [from, to].map((name) => encodeURIComponent(name ?? "")).join(":");
  const head = asks
    ? machine === undefined
      ? `v5:${timestamp}:${id}:${names}::`
      : `v6:${timestamp}:${id}:${names}:${machine}:`
    : packed
      ? `v4:${timestamp}:${id}:${names}:${machine ?? ""}:`
      : to === undefined
        ? `v1:${timestamp}:${id}:${from}:`
        : machine === undefined
          ? `v2:${timestamp}:${id}:${names}:`
          : `v3:${timestamp}:${id}:${names}:${machine}:`;
  return Buffer.concat([Buffer.from(head), Buffer.from(body)]);
}

/** The form a message is signed in, as its signature begins. */
const formOf = ({ to, machine, packed, asks }) =>
  asks
    ? machine === undefined
      ? "v5"
      : "v6"
    : packed
      ? "v4"
      : to === undefined
        ? "v1"
        : machine === undefined
          ? "v2"
          : "v3";

/** The message's signature under `privateKey`, in base64url, for the project `to` and by the `machine` when given, the body a pack with `packed`, a request to fetch with `asks`. */
export function signMessage({ privateKey, from, to, machine, packed, asks, id, timestamp, body }) {
  const covered = signed({ from, to, machine, packed, asks, id, timestamp, body });
  return sign(null, covered, privateKey).toString("base64url");
}

/** The headers a message, or with `asks` a request to fetch, is posted with, signed at `now`, in ms; both names cross encoded, so a header holds any name. */
export function messageHeaders({
  from,
  to,
  machine,
  id,
  body,
  privateKey,
  packed = false,
  asks = false,
  now = Date.now(),
}) {
  const timestamp = String(Math.floor(now / 1000));
  const covered = { from, to, machine, packed, asks, id, timestamp, body };
  const signature = signMessage({ privateKey, ...covered });
  return {
    "content-type": packed ? "application/octet-stream" : "text/plain; charset=utf-8",
    "x-workflow-from": encodeURIComponent(from),
    ...(to === undefined ? {} : { "x-workflow-to": encodeURIComponent(to) }),
    ...(machine === undefined ? {} : { "x-workflow-machine": machine }),
    "x-workflow-id": id,
    "x-workflow-timestamp": timestamp,
    "x-workflow-signature": `${formOf({ to, machine, packed, asks })}=${signature}`,
  };
}

/**
 * Whether `signature` (with or without its form's `v1=` to `v6=`)
 * verifies under `key` (a word or a key) and `timestamp`, in seconds, is
 * within five minutes of `now`, in ms. A `machine`, `packed` or `asks` with no
 * `to` is no form, nor is `asks` with `packed`.
 */
export function verifyMessage({
  key,
  from,
  to,
  machine,
  packed,
  asks,
  id,
  timestamp,
  body,
  signature,
  now = Date.now(),
}) {
  if ((machine !== undefined || packed || asks) && to === undefined) return false;
  if (asks && packed) return false;
  const publicKey = typeof key === "string" ? publicKeyOf(key) : key;
  if (!publicKey || !/^\d+$/.test(String(timestamp))) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > MESSAGE_WINDOW) return false;
  const word = String(signature || "").replace(
    new RegExp(`^${formOf({ to, machine, packed, asks })}=`),
    "",
  );
  if (!/^[\w-]+$/.test(word)) return false;
  try {
    return verify(
      null,
      signed({ from, to, machine, packed, asks, id, timestamp, body }),
      publicKey,
      Buffer.from(word, "base64url"),
    );
  } catch {
    return false;
  }
}

/** Why a request got no answer: the error's own code, its words when it has none, or that `wait` ms passed. */
function noAnswerWhy(error, wait) {
  const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
  return timedOut
    ? `no answer in ${wait / 1000} seconds`
    : codeOf(error) || error?.cause?.message || "no answer";
}

/**
 * One signed POST of `body` to `address`, for the project `to`, by the
 * `machine` whose key `privateKey` then is, when given: `{ ok: true, kept, chat }` on a
 * 2xx whose JSON holds `kept`, with `compact: true` when it says the project is in
 * the compact form (decisions.md#compact-takes-messages); else `{ ok: false, status, takes, cause }`, `status`
 * 0 with no answer and `cause` `noAnswerWhy`'s.
 *
 * With `packed` the body is a pack, and the wait grows with it, a line slower
 * than 250,000 bytes a second given up. `takes`, on a result that is not `ok`,
 * is whether the answer says that its listener takes files: one from before
 * files answers 401 and does not.
 */
export async function postMessage({
  address,
  from,
  to,
  machine,
  packed = false,
  id,
  body,
  privateKey,
  fetch = globalThis.fetch,
  now = Date.now(),
}) {
  const wait = MESSAGE_TIMEOUT + (packed ? Math.floor(body.length / BYTES_A_SECOND) * 1000 : 0);
  let response;
  try {
    response = await fetch(address, {
      method: "POST",
      headers: messageHeaders({ from, to, machine, id, body, privateKey, packed, now }),
      body,
      signal: AbortSignal.timeout(wait),
    });
  } catch (error) {
    return { ok: false, status: 0, takes: false, cause: noAnswerWhy(error, wait) };
  }
  let answer = null;
  try {
    answer = await response.json();
  } catch {
    // No JSON: not a queue that kept it.
  }
  if (response.ok && answer?.kept)
    return {
      ...{ ok: true, kept: answer.kept, chat: answer.chat || "" },
      ...(answer.compact ? { compact: true } : {}),
    };
  const takes = response.headers?.get("x-workflow-takes") === "files";
  return { ok: false, status: response.status, takes, cause: "" };
}

/** An answer's body, read whole; one over the limit throws. */
async function bodyOf(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > ANSWER_LIMIT)
      throw new Error("too large", {
        cause: new Error(`over ${ANSWER_LIMIT.toLocaleString("en-US")} bytes`),
      });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * **One request for the messages waiting** (decisions.md#messages-fetched), a
 * signed POST to `address` for the project `to`, by the `machine` whose key
 * `privateKey` then is, when given, `id` its own: `taken`, the
 * ids kept so far, and `after`, the id the next message comes after, "" for
 * the oldest; `compact`, that the project asking is in the compact form
 * (decisions.md#compact-takes-messages). `{ status, headers, body }`, the headers by their lower-case
 * names and `body` a Buffer read whole, of a 200 alone; `{ status: 0, cause }`
 * with no answer; and with `id` too, the message's, when its headers came and its body
 * was cut.
 */
export async function fetchWaiting({
  address,
  from,
  to,
  machine,
  id,
  taken = [],
  after = "",
  compact = false,
  privateKey,
  fetch = globalThis.fetch,
  now = Date.now(),
}) {
  const body = JSON.stringify({ taken, after, ...(compact ? { compact } : {}) });
  let given = "";
  try {
    const response = await fetch(address, {
      method: "POST",
      headers: messageHeaders({ from, to, machine, id, body, privateKey, asks: true, now }),
      body,
      signal: AbortSignal.timeout(FETCH_TIMEOUT),
    });
    const headers = Object.fromEntries(response.headers);
    if (response.status !== 200) {
      await response.body?.cancel();
      return { status: response.status, headers, body: Buffer.alloc(0) };
    }
    given = headers["x-workflow-id"] || "";
    return { status: 200, headers, body: await bodyOf(response) };
  } catch (error) {
    const cause = noAnswerWhy(error, FETCH_TIMEOUT);
    return { status: 0, cause, ...(given ? { id: given } : {}) };
  }
}
