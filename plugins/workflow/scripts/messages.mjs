// **A message between projects** (decisions.md#another-projects-chat): a
// project's assistant hands a message for another project's assistant to
// that project's queue (`plans send`). Over the network the message is
// signed with the sender's own Ed25519 key, and the receiver checks it
// under the public key its private file, `.claude/workflow.local.md`, lists
// under `senders` (decisions.md#sibling-projects), as SSH checks a key
// against `authorized_keys`. The signature covers the time and the body, and a time
// over five minutes off is refused, as Slack signs a request. A project on a
// machine another project approved signs with the machine's key in place of its
// own (decisions.md#machine-approved-once).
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
 * `v3:<timestamp>:<id>:<from>:<to>:<machine>:` and the body.
 */
function signed({ from, to, machine, id, timestamp, body }) {
  const names = [from, to].map((name) => encodeURIComponent(name ?? "")).join(":");
  const head =
    to === undefined
      ? `v1:${timestamp}:${id}:${from}:`
      : machine === undefined
        ? `v2:${timestamp}:${id}:${names}:`
        : `v3:${timestamp}:${id}:${names}:${machine}:`;
  return Buffer.concat([Buffer.from(head), Buffer.from(body)]);
}

/** The form a message is signed in, as its signature begins. */
const formOf = ({ to, machine }) => (to === undefined ? "v1" : machine === undefined ? "v2" : "v3");

/** The message's signature under `privateKey`, in base64url, for the project `to` and by the `machine` when given. */
export function signMessage({ privateKey, from, to, machine, id, timestamp, body }) {
  return sign(null, signed({ from, to, machine, id, timestamp, body }), privateKey).toString(
    "base64url",
  );
}

/**
 * Whether `signature` (with or without its form's `v1=`, `v2=` or `v3=`)
 * verifies under `key` (a word or a key) and `timestamp`, in seconds, is
 * within five minutes of `now`, in ms. A `machine` with no `to` is no form.
 */
export function verifyMessage({
  key,
  from,
  to,
  machine,
  id,
  timestamp,
  body,
  signature,
  now = Date.now(),
}) {
  if (machine !== undefined && to === undefined) return false;
  const publicKey = typeof key === "string" ? publicKeyOf(key) : key;
  if (!publicKey || !/^\d+$/.test(String(timestamp))) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > MESSAGE_WINDOW) return false;
  const word = String(signature || "").replace(new RegExp(`^${formOf({ to, machine })}=`), "");
  if (!/^[\w-]+$/.test(word)) return false;
  try {
    return verify(
      null,
      signed({ from, to, machine, id, timestamp, body }),
      publicKey,
      Buffer.from(word, "base64url"),
    );
  } catch {
    return false;
  }
}

/**
 * One signed POST of `body` to `address`, for the project `to`, by the
 * `machine` whose key `privateKey` then is, when given: `{ ok: true, kept, chat }` on a
 * 2xx whose JSON holds `kept`; else `{ ok: false, status, cause }`, `status`
 * 0 with no answer and `cause` the error's own code (its words when it has none), or `no answer in 20
 * seconds`. Both names cross encoded, so a header holds any name.
 */
export async function postMessage({
  address,
  from,
  to,
  machine,
  id,
  body,
  privateKey,
  fetch = globalThis.fetch,
  now = Date.now(),
}) {
  const timestamp = String(Math.floor(now / 1000));
  let response;
  try {
    response = await fetch(address, {
      method: "POST",
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "x-workflow-from": encodeURIComponent(from),
        ...(to === undefined ? {} : { "x-workflow-to": encodeURIComponent(to) }),
        ...(machine === undefined ? {} : { "x-workflow-machine": machine }),
        "x-workflow-id": id,
        "x-workflow-timestamp": timestamp,
        "x-workflow-signature": `${formOf({ to, machine })}=${signMessage({ privateKey, from, to, machine, id, timestamp, body })}`,
      },
      body,
      signal: AbortSignal.timeout(MESSAGE_TIMEOUT),
    });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return {
      ok: false,
      status: 0,
      cause: timedOut
        ? `no answer in ${MESSAGE_TIMEOUT / 1000} seconds`
        : codeOf(error) || error?.cause?.message || "no answer",
    };
  }
  let answer = null;
  try {
    answer = await response.json();
  } catch {
    // No JSON: not a queue that kept it.
  }
  if (response.ok && answer?.kept) return { ok: true, kept: answer.kept, chat: answer.chat || "" };
  return { ok: false, status: response.status, cause: "" };
}
