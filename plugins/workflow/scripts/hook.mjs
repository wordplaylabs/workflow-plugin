#!/usr/bin/env node
// **One process answers each hook event** (decisions.md#one-process-an-event):
// the entry of the plugin's hooks at a prompt and before a tool call
// (`hooks/hooks.json`), whose checks are in the scripts beside this one.
//
//   hook.mjs prompt   on UserPromptSubmit: the tool denials' record of the
//                     chat's agent, the plain-words count set back, then the
//                     queue's prompt
//   hook.mjs tool     on PreToolUse, by the tool: the queue's check, the tool
//                     denials' or the plain-words check; then the edit-time
//                     hook, which may wait for a model, only for a call that
//                     was not refused
//
// Each script is loaded only for the calls that need it: the queue script
// takes longer to load than the others together. A check that throws is named
// on stderr, and the next one runs.
import { readFileSync } from "node:fs";
import { basename } from "node:path";

/** What `run` writes to standard output, kept from it: for a script that prints from many places, and at once. */
function captured(run) {
  const { write } = process.stdout;
  let text = "";
  process.stdout.write = (chunk) => {
    text += chunk;
    return true;
  };
  try {
    run();
  } finally {
    process.stdout.write = write;
  }
  return text;
}

/** A check's answer, as an object; null for a text that is no JSON. */
function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Whether an answer refuses the call or the prompt. */
function refuses(text) {
  const answer = parsed(text);
  return answer?.hookSpecificOutput?.permissionDecision === "deny" || answer?.decision === "block";
}

/** One text of several: a single one as it is, the advice of more in one object, an empty line between. */
function joined(texts) {
  if (texts.length < 2) return texts[0] || "";
  const outputs = texts.map((text) => parsed(text)?.hookSpecificOutput).filter(Boolean);
  const additionalContext = outputs
    .map((output) => output.additionalContext)
    .filter(Boolean)
    .join("\n\n");
  return JSON.stringify({ hookSpecificOutput: { ...outputs[0], additionalContext } });
}

/**
 * The text the checks print for `input`, each run in turn: `{ name, run }`,
 * `run` giving its text or nothing. A refusal is the answer alone and ends the
 * run, so no slow check delays it; a check that throws is named on stderr, and
 * the next one runs.
 */
export async function runAll(checks, input, mode = process.argv[2]) {
  const texts = [];
  for (const { name, run } of checks) {
    let text = "";
    try {
      text = (await run(input)) || "";
    } catch (error) {
      process.stderr.write(`hook ${mode}, ${name}: ${error.message}\n`);
    }
    if (refuses(text)) return text;
    if (text) texts.push(text);
  }
  return joined(texts);
}

/** A check of a script that exports `check(mode, input)`, which returns the object to print. */
const checked = (name, load, mode) => ({
  name,
  run: async (input) => {
    const said = (await load()).check(mode, input);
    return said ? JSON.stringify(said) : "";
  },
});

const denials = (mode) => checked("tool-denials", () => import("./tool-denials.mjs"), mode);
const plainWords = (mode) => checked("plain-words", () => import("./plain-words.mjs"), mode);

const queue = (mode) => ({
  name: "plan-queue",
  run: async (input) => {
    const { main } = await import("./plan-queue.mjs");
    return captured(() => main([mode], input));
  },
});

const editTime = {
  name: "catalogue-context",
  run: async (input) => {
    const { main } = await import("./catalogue-context.mjs");
    return captured(() => main(input));
  },
};

/** The checks of a call to `tool`, the edit-time hook last. */
function toolChecks(tool) {
  if (tool === "AskUserQuestion") return [plainWords("question")];
  if (tool.startsWith("mcp__")) return [denials("tool"), editTime];
  if (["Edit", "Write", "MultiEdit"].includes(tool)) return [queue("tool"), editTime];
  return [queue("tool")];
}

/** The checks of an event, by the mode `hooks.json` gives. */
function checksOf(mode, input) {
  if (mode === "prompt") return [denials(mode), plainWords(mode), queue(mode)];
  if (mode === "tool") return toolChecks(String(input?.tool_name || ""));
  return [];
}

async function main(mode) {
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return;
  }
  const text = await runAll(checksOf(mode, input), input, mode);
  if (text) process.stdout.write(text);
}

if (process.argv[1] && import.meta.url.endsWith(`/${basename(process.argv[1])}`))
  await main(process.argv[2]);
