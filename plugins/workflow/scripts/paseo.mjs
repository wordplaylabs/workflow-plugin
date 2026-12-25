// **What the queue asks of Paseo** (decisions.md#assistant-in-paseo): the app
// that runs the assistant chat in a checkout whose
// `.claude/workflow.local.md` says `assistant: paseo`. Its command starts and
// archives a chat; its record of each chat, `<home>/agents/<folder>/<agent
// id>.json`, says which Claude Code session the chat is. Read in Paseo's code
// at v0.22.4: the record in `packages/server/src/server/agent/agent-storage.ts`,
// what `run` prints in `packages/cli/src/commands/agent/run.ts`.
//
// `node:` modules and `store.mjs` only.
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { readJson } from "./store.mjs";

/** Paseo's command: `WORKFLOW_PASEO`, for the tests, else `paseo`. */
export const paseoBin = () => process.env.WORKFLOW_PASEO || "paseo";

/** Paseo's own folder: `PASEO_HOME`, else `~/.paseo`. */
export const paseoHome = () => process.env.PASEO_HOME || join(homedir(), ".paseo");

/**
 * An environment without the variables that say which Paseo chat it is in:
 * with them Paseo makes a chat started from it that chat's child, which
 * alerts no phone, and a chat the queue starts would be taken for it.
 */
export function outsidePaseo(env = process.env) {
  const {
    PASEO_AGENT_ID: _agent,
    PASEO_WORKSPACE_ID: _workspace,
    PASEO_AGENT_CWD: _cwd,
    ...rest
  } = env;
  return rest;
}

/** What `paseo <args>` prints; null when it cannot run, exits other than 0 or takes over `timeout`. */
function paseo(args, timeout) {
  try {
    return execFileSync(paseoBin(), args, {
      encoding: "utf8",
      timeout,
      stdio: ["ignore", "pipe", "ignore"],
      env: outsidePaseo(),
    });
  } catch {
    return null;
  }
}

/** The files of a folder, by name; [] when there is none. */
function filesIn(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/** Paseo's records in the files `named` takes, each read as it is reached. */
function* records(named) {
  const agents = join(paseoHome(), "agents");
  for (const folder of filesIn(agents))
    for (const file of filesIn(join(agents, folder)).filter(named)) {
      const record = readJson(join(agents, folder, file));
      if (record?.id) yield record;
    }
}

/** The id Paseo gives the chat of a Claude Code session, else "". */
export function agentOf(sessionId) {
  for (const record of records((file) => file.endsWith(".json")))
    if ([record.persistence?.sessionId, record.runtimeInfo?.sessionId].includes(sessionId))
      return record.id;
  return "";
}

/** The Claude Code session of a Paseo chat, once Paseo has recorded it, else "". */
export function sessionOf(agentId) {
  for (const record of records((file) => file === `${agentId}.json`))
    return record.persistence?.sessionId || "";
  return "";
}

/** The label the queue gives each chat it opens, which Paseo keeps in the chat's record. */
const LABEL = { workflow: "assistant" };
const labelled = (record) =>
  Object.entries(LABEL).every(([key, value]) => record.labels?.[key] === value);

/** Whether the queue opened a Paseo chat, by its label. */
export function openedByQueue(agentId) {
  for (const record of records((file) => file === `${agentId}.json`)) return labelled(record);
  return false;
}

/**
 * The chat the queue opened in `cwd` at `since` or later, by Paseo's records,
 * else "": one whose id `run` never got, its command cut off at its time.
 */
export function openedSince(cwd, since) {
  for (const record of records((file) => file.endsWith(".json")))
    if (labelled(record) && record.cwd === cwd && Date.parse(record.createdAt) >= since)
      return record.id;
  return "";
}

/** Whether Paseo's daemon answers its command within five seconds. */
export const answers = () => paseo(["ls", "--json"], 5_000) !== null;

/** The command that opens the assistant chat in `cwd`, without `paseo` itself. */
export const runArgs = ({ cwd, title, prompt, mode }) => [
  ...["run", "--provider", "claude", "--cwd", cwd, "--title", title],
  ...Object.entries(LABEL).flatMap(([key, value]) => ["--label", `${key}=${value}`]),
  ...["--mode", mode, "--no-wait", "--json", prompt],
];

/** Opens the assistant chat: the id Paseo gives it, or "" when it printed none. */
export function run(chat, timeout = 10_000) {
  try {
    return JSON.parse(paseo(runArgs(chat), timeout) || "null")?.agentId || "";
  } catch {
    return "";
  }
}

/**
 * Archives a chat, at work or not, which ends its process. True when Paseo
 * did, or when its list does not hold the chat: no record, or one archived
 * already, which its command refuses to archive again.
 */
export function archive(agentId, timeout = 10_000) {
  if (paseo(["archive", "--force", agentId], timeout) !== null) return true;
  for (const record of records((file) => file === `${agentId}.json`))
    return Boolean(record.archivedAt);
  return true;
}
