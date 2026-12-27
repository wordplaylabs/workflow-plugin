// `plans tokens` measures where a week of the queue's tokens went
// (decisions.md#token-review): every transcript of this checkout and its
// executors' worktrees, subagents' included, priced by kind of token and by
// agent, and eleven signals against their limits. The weekly review runs the same
// in the background with no model call. Read-only.

import {
  FEW_BUILDS,
  contextOf,
  dayOf,
  dayStart,
  daysBefore,
  dayWords,
  dayYear,
  dollars,
  groupTold,
  logEntries,
  logsIn,
  median,
  planLines,
  stretchesOf,
  subagentsOf,
  thousands,
  toldText,
  turnPrice,
  written,
} from "./chat-logs.mjs";
import { PRICES, isKeepWarm, priceOf } from "./cost.mjs";
import { REFUSAL } from "./plain-words.mjs";
import { PUSH, REFUSED } from "./times.mjs";
import { SMALL, TRIAL_MOST, partName } from "./reviews.mjs";

const HOUR = 3_600_000;
/**
 * A tool result over this many characters is a long one, counted when it is
 * one file read or one command's output: not a plan's reading, a doc of an
 * installed plugin's, or a shell call's that runs several commands, nor the
 * reading of an output Claude Code saved to a file when the call that was
 * saved read a plan or a plugin's doc.
 */
const LONG = 20_000;
/**
 * A plan's path, and the path of a doc of an installed plugin (in the plugin
 * cache, or written with the variable that names its folder): what an
 * executor's rules have it read whole, at any length.
 */
const PLAN_PATH = /plans\/([a-z0-9-]+\.md)/;
const PLUGIN_DOC =
  /(?:plugins\/cache\/|CLAUDE_PLUGIN_ROOT\b)[^\s;&|]*\/docs\/[\w.-]+\.md(?![\w./-])/;
/** A picture in a tool result, counted as characters: about 1,500 tokens. */
const PICTURE = 6000;
/** A session of this many turns or fewer that wrote no Building line built nothing. */
const SHORT = 15;

/** What moves the first turn and what a chat loads at its start: the same parts of a setup. */
const LOADED_AT_START =
  "the connectors (outside services its chats can call) and the plugins it keeps on, both of which the command /workflow:setup lists, and the length of its CLAUDE.md (the instructions every chat reads at its start) and of the list of notes its agents keep from one chat to the next";

/**
 * The eleven signals, in the report's order, each with its limit, set from the
 * week of 26 November to 2 December 2026 (the number beside each is that
 * week's in the first project, then this plugin's): `atLeast` a floor, any
 * other a ceiling; `about` when the number is counted from characters;
 * `where` the fix's place, `plugin` or `setup`; `tested` null until a trial's
 * result settles the limit, then `{ by: "<part>", day, said }`, set by the plan
 * that reads it (decisions.md#worth-by-trial); `setup`, what in a project's
 * setup moves the number, which `plans numbers` names when the number is past
 * its limit in some projects only (decisions.md#numbers-compared).
 *
 * `start`, what a chat loads at its start: the list of tool names Claude Code
 * gives a chat, and the text its connectors add, count once in each stretch
 * between two compactions, so again after each, at the length of their text as
 * the model reads it, not of the transcript's JSON. `firstTurn`: the median first
 * turn of the week's new executor chats, and of its new planner chats, each
 * against 40,000 tokens; that turn holds the full definitions of the tools given
 * whole too.
 */
export const SIGNALS = [
  // 15.9%, 13.2%.
  {
    key: "reviews",
    name: "a build's two reviews, the code review (/code-review) and the check of the build against its plan",
    unit: "share",
    limit: 12,
    where: "plugin",
    tested: null,
    setup:
      'which reviews its builds get (a review is a check of a build by another agent; the lines "reviews" and "sensitive" of .claude/workflow.md choose the reviews), and how many lines of code one plan changes',
  },
  // About 9.8%, 9.7%, the tool names counted as JSON at every announcement;
  // this plugin's week measured again on 3 December, the names and the
  // connectors' instructions counted once a stretch as read: 9.8% before, 8.4%
  // after.
  {
    key: "start",
    name: "what a chat loads at its start and reads again at every turn (the list of skills, tool names, instructions, the index of the notes agents keep between chats)",
    unit: "share",
    limit: 5,
    where: "setup",
    tested: null,
    setup: LOADED_AT_START,
    about: true,
  },
  // 8.0%, 8.4%.
  {
    key: "afterPush",
    name: "an executor's turns after its build's first push",
    unit: "share",
    limit: 6,
    where: "plugin",
    tested: null,
    setup: 'what its .claude/workflow.md, under "After the push", asks an executor to do',
  },
  // 1.06, 1.06, as tool calls. Counted as commands since 4 December: 2.40
  // for a second project's week of 27 November, 1.08 as calls there; the
  // limit asks a tenth fewer turns for the same commands, as 1.2 did for calls.
  // This plugin's week of 3 December: 2.36 in the 14 chats before the rule and
  // 2.59 in the 9 after, counted before a `$(` closed at its own parenthesis
  // and a looked-up value counted (2.44 for the week then, 2.53 since). The
  // second project's week recounted after aa2150e, with both: 2.56, so the
  // limit is 2.56 / 0.9, 2.8.
  {
    key: "commands",
    name: "commands and other tool calls per turn by executors, a shell call that runs three commands counting as three (fewer, fuller turns cost less)",
    unit: "ratio",
    limit: 2.8,
    atLeast: true,
    where: "plugin",
    tested: null,
    setup:
      'the places where its .claude/workflow.md, under "While working", asks for a command to be run alone and not joined with other commands on one line',
  },
  // 0.22 in this plugin's builds of 26 November to 17 December (20 in 89)
  // and 0.46 in a second project's (227 in 492), recounted on 18 December.
  // The limit is the old count's, 1, less the plan's own reading, 0.51 a
  // built plan here.
  {
    key: "longAlone",
    name: "how many results of over 20,000 characters an executor got from reading one file or running one command, on average for each built plan (not counted: a plan it read, a doc of an installed plugin it read, or the result of a shell call that runs several commands)",
    unit: "ratio",
    limit: 0.5,
    where: "setup",
    tested: null,
    setup:
      'the files that the "Reading" section of its .claude/workflow.md asks to have read whole; how long .claude/workflow.md itself is, since an executor reads all of it each time it starts on a plan; and any test or other command of the project whose output is long (a command can be made to print its failures only)',
  },
  // About 2.9%, 1.2%.
  {
    key: "listing",
    name: "the list of plans the queue puts into a chat at each prompt",
    unit: "share",
    limit: 1,
    where: "plugin",
    tested: null,
    setup: "how many plans wait to be built there at one time",
    about: true,
  },
  // 3.5%, 8.4% (three models a text until 1 December).
  {
    key: "coldReaders",
    name: "cold readers, the agents that read a plan or a doc knowing nothing else",
    unit: "share",
    limit: 5,
    where: "plugin",
    tested: null,
    setup: "which docs its .claude/workflow.md asks to have read by agents that know nothing else",
  },
  // 0.5%, 0.0%, recounted on 18 December for the week of 26 November as this
  // count; 0.4% in the first project's week of 11 December, one build stopped
  // for a change. The limit is twice the higher.
  {
    key: "unbuilt",
    name: "what executors spent with no build to show for it: chats that built nothing, the turns a chat needed to pick up a build another chat left unfinished, and the whole cost of builds stopped for a change to their plan",
    unit: "share",
    limit: 1,
    where: "plugin",
    tested: null,
    setup:
      'the line "executors" of its .claude/workflow.md or .claude/workflow.local.md, which sets the most executors it runs at once: more of them than there are plans waiting leaves executors with nothing to build',
  },
  // 3.8%, 1.0%.
  {
    key: "rewrites",
    name: "context paid for again after a chat paused over an hour, and compactions",
    unit: "share",
    limit: 3,
    where: "plugin",
    tested: null,
    setup:
      "tests or waits that leave a chat with nothing to do for over an hour: once the hour has passed, everything the chat has read so far is paid for again",
  },
  // None yet.
  {
    key: "buildChange",
    name: "the cost to build a plan against the review before",
    unit: "change",
    limit: 15,
    where: "plugin",
    tested: null,
  },
  // Set on 3 December from a fresh executor's start here, 41,000 tokens
  // (33,000 without `Workflow`), a planner's, 37,000, and the first project's
  // median, 44,008.
  {
    key: "firstTurn",
    name: "the first turn of a new chat, which holds everything a chat is given at its start, with the full descriptions of its tools",
    unit: "tokens",
    limit: 40_000,
    where: "setup",
    tested: null,
    setup: LOADED_AT_START,
  },
];

const WHERE = {
  plugin: "The fix would be in the workflow plugin.",
  setup: "The fix would be in this project's setup.",
};

const size = (value) =>
  typeof value === "string" ? value.length : JSON.stringify(value ?? "").length;

/** A tool result's characters, a picture counted as `PICTURE`. */
function resultSize(content) {
  if (!Array.isArray(content)) return size(content);
  return content.reduce(
    (sum, part) => sum + (part?.type === "image" ? PICTURE : size(part?.text ?? part)),
    0,
  );
}

/** The words that begin a part of a shell call that runs nothing of its own. */
const NO_COMMAND =
  /^(?:(?:cd|echo|printf|export|set|true|sleep|for|while|until|if|elif|case|esac|fi|done|test|:)(?=\s|$)|[[})])/;

/**
 * Whether one stage of a pipeline runs a command: not empty, an assignment
 * alone or `cd` and the like, though an assignment alone that holds `$()`,
 * the mark of a command's output, runs that command.
 */
function runs(stage) {
  let text = stage;
  for (let rest = ""; rest !== text;) {
    rest = text;
    text = text.trim().replace(/^(?:[({!]|(?:do|then|else)(?=\s|$))/, "");
  }
  text = text.trim();
  if (NO_COMMAND.test(text)) return false;
  if (/^(?:[A-Za-z_]\w*=\S*\s*)+$/.test(text)) return text.includes("$()");
  return !!text;
}

/** The index of the character that closes what opens at `i` (a quote, a backtick or `$(`), else the end. */
function closing(s, i) {
  const open = s[i];
  if (open === "'") {
    const j = s.indexOf("'", i + 1);
    return j < 0 ? s.length : j;
  }
  if (open === '"' || open === "`") {
    for (let j = i + 1; j < s.length; j++) {
      if (s[j] === "\\") j++;
      else if (s[j] === open) return j;
      // In double quotes a substitution's own quotes are its own.
      else if (open === '"' && s[j] === "`") j = closing(s, j);
      else if (open === '"' && s[j] === "$" && s[j + 1] === "(") j = closing(s, j + 1);
    }
    return s.length;
  }
  // `$(`, nested parentheses and quotes inside it skipped; the depth counts
  // the `(` at `i`, so a lone `$(cmd)` closes at its own `)` (until 10
  // December it ran to the call's end and hid what came after).
  let depth = 1;
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === "\\") j++;
    else if (s[j] === "'" || s[j] === '"' || s[j] === "`") j = closing(s, j);
    else if (s[j] === "(") depth++;
    else if (s[j] === ")" && --depth === 0) return j;
  }
  return s.length;
}

/**
 * The commands a shell call runs one after another, 1 at least, read left to
 * right as the shell would: heredoc bodies, quoted text, substitutions and
 * comments taken out, a backslash before a line break joining the lines,
 * a command's output in a backtick, a `$(` or a double-quoted text holding
 * either marked `$()` so that an assignment of it counts that command
 * (`n=$(grep -n x a)` runs grep), single quotes and `$((…))` marked `''`,
 * what is left split on `;`, `&&`, `||` and line breaks (a pipe, and a line
 * break after one, joins its stages into one command; a lone `&` splits
 * nothing), and a part counted none when none of its stages runs a command.
 */
export function commandsIn(command) {
  const s = String(command);
  const parts = [];
  let stages = [];
  let stage = "";
  let heredocs = [];
  const end = () => {
    parts.push([...stages, stage]);
    stages = [];
    stage = "";
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") {
      i++;
      stage += s[i] === "\n" ? " " : "_";
    } else if (c === "'" || c === '"' || c === "`" || (c === "$" && s[i + 1] === "(")) {
      const j = closing(s, c === "$" ? i + 1 : i);
      const output =
        c === "`" ||
        ((c === '"' || (c === "$" && s[i + 2] === "(")) &&
          /`|\$\((?!\()/.test(s.slice(i + 1, j).replace(/\\./g, ""))) ||
        (c === "$" && s[i + 2] !== "(");
      stage += output ? "$()" : "''";
      i = j;
    } else if (c === "#" && (!stage || /[\s;&|(]$/.test(stage))) {
      const j = s.indexOf("\n", i);
      i = (j < 0 ? s.length : j) - 1;
    } else if (c === "<" && s[i + 1] === "<" && s[i + 2] !== "<" && s[i - 1] !== "<") {
      const word = /^<<(-?)[\t ]*(?:\\?([^\s'"`;&|<>()]+)|'([^']+)'|"([^"]+)")/.exec(s.slice(i));
      if (!word) {
        stage += "<<";
        i++;
        continue;
      }
      heredocs.push({ word: word[2] || word[3] || word[4], tabs: word[1] === "-" });
      i += word[0].length - 1;
      stage += " ";
    } else if (c === "\n") {
      // A line break after a pipe goes on with the pipeline.
      if (!(stages.length && !stage.trim())) end();
      // The heredocs opened on this line: their bodies, in order, to each closing word.
      let at = i + 1;
      for (const { word, tabs } of heredocs) {
        while (at < s.length) {
          const j = s.indexOf("\n", at);
          const line = s.slice(at, j < 0 ? s.length : j);
          at = j < 0 ? s.length : j + 1;
          if ((tabs ? line.replace(/^\t+/, "") : line) === word) break;
        }
      }
      if (heredocs.length) i = at - 1;
      heredocs = [];
    } else if (c === ";" || (c === "&" && s[i + 1] === "&") || (c === "|" && s[i + 1] === "|")) {
      if (c !== ";" || s[i + 1] === ";") i++;
      end();
    } else if (c === "|") {
      if (s[i + 1] === "&") i++;
      stages.push(stage);
      stage = "";
    } else stage += c;
  }
  end();
  return Math.max(1, parts.filter((part) => part.some(runs)).length);
}

/**
 * One transcript, a session's main thread or a subagent's file (`meta`, its
 * `.meta.json`): its turns, one per assistant message id with its last
 * entry's usage (`<synthetic>` passed over), the start parts and the queue's
 * listing it was given, its tool results, each `{ at, chars, counted }`
 * (`counted` false for what `LONG` leaves out, the reading of a saved output
 * whose call read a plan or a plugin's doc among them), and its builds (`segments`): a
 * plan from the call that wrote its Building, Planning or Resumed line (a
 * Resumed line's with `resumed`), or, with none, from the plan its first
 * prompt names (`Build plans/<x>.md.`, `Resume plans/<x>.md`), each with the
 * turn of its first push that went through, and a group's with `plans`, those
 * still in it at that push, and `out`, those taken out (`stretchesOf`); and the builds it stopped for a
 * change with `plans change` (`stopped`, each `{ plan, at }`); and the calls
 * that put questions to the owner (`questions`, each `{ id, at, asked, answered,
 * recommended }`, the last three counts of its questions).
 */
export function readTranscript(path, meta = null) {
  const entries = logEntries(path);
  if (!entries) return null;
  const one = {
    role: "",
    meta,
    turns: [],
    attach: {},
    results: [],
    segments: [],
    stopped: [],
    firstPrompt: "",
    held: [],
    questions: [],
  };
  const asks = new Map();
  const turnOf = new Map();
  const calls = new Map();
  // The files Claude Code saved a long output to, for a call that read a
  // plan or a plugin's doc: reading one is told as that call was.
  const saved = [];
  // What `stretchesOf` reads the builds from, a turn's place its `at`.
  const events = [];
  const told = [];
  let compacted = false;
  // The compactions so far: the stretch a turn or an announcement is in.
  let stretch = 0;
  // The next turn is one a keep-warm message started.
  let warm = false;
  for (const entry of entries) {
    if (!meta && entry.isSidechain) continue;
    const group = groupTold(toldText(entry));
    if (group.length) {
      told.push(group);
      events.push({ told: group });
    }
    if (entry.type === "agent-setting" && !meta)
      one.role = (entry.agentSetting || "").split(":").at(-1);
    else if (entry.type === "system" && entry.subtype === "compact_boundary") {
      compacted = true;
      stretch++;
    } else if (entry.type === "attachment") {
      const a = entry.attachment || {};
      // The tool names and the connectors' instructions, at their length as
      // read: the lines or blocks joined, not the entry's JSON.
      const asRead =
        a.type === "deferred_tools_delta"
          ? (a.addedLines || a.addedNames || []).join("\n")
          : a.type === "mcp_instructions_delta"
            ? (a.addedBlocks || []).join("\n\n")
            : null;
      if (asRead !== null) one.held.push({ chars: asRead.length, stretch, turn: one.turns.length });
      // The prompt hook's context counts as the queue's listing only where it holds it.
      const listing = /Plans in the queue \(plans\):|Changed in the queue/;
      const key =
        a.type === "hook_additional_context" && a.hookEvent === "UserPromptSubmit"
          ? listing.test(JSON.stringify(a))
            ? "listing"
            : "promptContext"
          : a.type;
      const sum = (one.attach[key] ||= { n: 0, chars: 0 });
      sum.n++;
      sum.chars += size(a);
    } else if (entry.type === "assistant" && entry.message?.usage) {
      const message = entry.message;
      if (message.model === "<synthetic>") continue;
      let turn = turnOf.get(message.id);
      if (!turn) {
        turn = {
          at: Date.parse(entry.timestamp) || 0,
          compacted,
          warm,
          commands: 0,
          stretch,
        };
        compacted = false;
        warm = false;
        if (message.id) turnOf.set(message.id, turn);
        one.turns.push(turn);
      }
      turn.usage = message.usage;
      turn.model = message.model;
      for (const part of message.content || []) {
        if (part.type !== "tool_use") continue;
        const input = part.input || {};
        const text = written(part.name, input);
        const command = part.name === "Bash" ? text : "";
        const names = `${input.file_path || ""} ${command}`;
        const plan = PLAN_PATH.exec(names)?.[1];
        const marks = planLines(part.name, input, told);
        const commands = part.name === "Bash" ? commandsIn(command) : 1;
        calls.set(part.id, {
          name: part.name,
          command,
          marks,
          turn: one.turns.length - 1,
          alone: part.name === "Read" || (part.name === "Bash" && commands === 1),
          told: !!plan || PLUGIN_DOC.test(names) || saved.some((file) => names.includes(file)),
        });
        turn.commands += commands;
        // Subagents ask nothing: only a chat's own log is read for questions.
        if (part.name === "AskUserQuestion" && !meta && !asks.has(part.id))
          asks.set(part.id, {
            at: turn.at,
            questions: Array.isArray(input.questions) ? input.questions : [],
            answers: new Map(),
            refused: false,
          });
      }
    } else if (entry.type === "user") {
      const content = entry.message?.content;
      // A caveat or a command's wrapper is no prompt.
      const prompt = (text) =>
        !entry.isMeta && !String(text).trimStart().startsWith("<") ? String(text) : "";
      if (typeof content === "string") {
        one.firstPrompt ||= prompt(content).slice(0, 200);
        // A caveat or a reminder between the prompt and its turn changes nothing (/code-review).
        if (!entry.isMeta) warm = isKeepWarm(content);
        continue;
      }
      if (!Array.isArray(content)) continue;
      for (const part of content) {
        if (part.type === "text") {
          one.firstPrompt ||= prompt(part.text || "").slice(0, 200);
          if (!entry.isMeta) warm = isKeepWarm(part.text);
        }
        if (part.type !== "tool_result") continue;
        // Before `calls`, which keeps a call's first result alone: the answers
        // may be in the second.
        const ask = asks.get(part.tool_use_id);
        if (ask) readAnswers(ask, part, entry.toolUseResult);
        const call = calls.get(part.tool_use_id);
        if (!call) continue;
        calls.delete(part.tool_use_id);
        one.results.push({
          at: Date.parse(entry.timestamp) || 0,
          chars: resultSize(part.content),
          counted: call.alone && !call.told,
        });
        const persisted = entry.toolUseResult?.persistedOutputPath;
        if (call.told && typeof persisted === "string" && persisted) saved.push(persisted);
        if (!part.is_error) {
          for (const plan of call.marks.plans)
            events.push({ plan, at: one.turns.length, line: call.marks.line });
          for (const plan of call.marks.out) events.push({ out: plan });
        }
        const out =
          typeof part.content === "string" ? part.content : JSON.stringify(part.content || "");
        if (PUSH.test(call.command) && !part.is_error && !REFUSED.test(out))
          events.push({ push: call.turn });
        // The path as the command prints it, however it was given.
        const changed =
          /\bplans["']? change\b/.test(call.command) &&
          /\bStopped (plans\/[a-z0-9-]+\.md)/.exec(out)?.[1];
        if (changed && !part.is_error)
          one.stopped.push({ plan: changed, at: Date.parse(entry.timestamp) || 0 });
      }
    }
  }
  // A question refused was never seen, so its call is left out.
  one.questions = [...asks]
    .filter(([, ask]) => !ask.refused)
    .map(([id, { at, questions, answers }]) => ({
      id,
      at,
      asked: questions.length,
      answered: answers.size,
      recommended: [...answers.values()].filter(Boolean).length,
    }));
  // A session that wrote no line its plan's: the plan its start prompt names.
  const named = /^\s*(?:Build|Resume) (plans\/[a-z0-9-]+\.md)/.exec(one.firstPrompt)?.[1];
  const lines = events.some((event) => event.plan);
  if (!lines && named && !meta) {
    const together = told.find((plans) => plans.some((plan) => `plans/${plan}` === named));
    const plans = together || [named.slice("plans/".length)];
    events.push(...plans.map((plan) => ({ plan, at: 0, fromPrompt: true })));
    // The lines come first: the prompt's plans are taken from the chat's start.
    events.sort((a, b) => (b.told || b.fromPrompt ? 1 : 0) - (a.told || a.fromPrompt ? 1 : 0));
  }
  one.segments = stretchesOf(events).map(({ plans, start, push, opened, group, out }) => ({
    plan: `plans/${opened.plan}`,
    start,
    ...(opened.line === "Resumed" ? { resumed: true } : {}),
    ...(opened.fromPrompt ? { fromPrompt: true } : {}),
    ...(group
      ? { plans: plans.map((plan) => `plans/${plan}`), out: out.map((plan) => `plans/${plan}`) }
      : {}),
    pushTurn: push ?? -1,
  }));
  return one;
}

/** The plans of a segment (`readTranscript`'s): a group's, or its one. */
export const plansOf = (segment) => segment.plans ?? [segment.plan];

/**
 * One result of a question call read into `ask`: each answer it holds, by the
 * question's text, with whether it is the option marked as recommended (every
 * one picked, for several), one already read kept; and whether the call was
 * refused before he saw it, by the plain-words check or by Claude Code, which
 * marks a call it cannot run so.
 */
function readAnswers(ask, part, result) {
  const out = typeof part.content === "string" ? part.content : resultText(part.content);
  if (part.is_error && (out.includes(REFUSAL) || out.includes("<tool_use_error>")))
    ask.refused = true;
  const answers = result?.answers;
  if (!answers || typeof answers !== "object") return;
  for (const one of ask.questions) {
    const picked = [answers[one?.question]].flat().filter(Boolean);
    if (!picked.length || ask.answers.has(one.question)) continue;
    const labels = (Array.isArray(one.options) ? one.options : [])
      .map((option) => String(option?.label ?? ""))
      .filter((label) => label.endsWith("(Recommended)"));
    ask.answers.set(
      one.question,
      picked.every((label) => labels.includes(label)),
    );
  }
}

/** A result's text parts joined. */
const resultText = (content) =>
  (Array.isArray(content) ? content : []).map((part) => part?.text || "").join("\n");

/**
 * A transcript's turns in `[from, end)` priced, each at its own model's
 * prices, its cache writes split by what each was: the start (a session's
 * first turn), a rewrite (a turn that reads under half the context the turn
 * before held and comes over an hour after it: the part written again), a
 * compaction (the first turn after one) or new context (the rest, with the
 * uncached input); `pauses`, `compactions` and `warm` count the rewrites, the
 * compactions and the turns a keep-warm message started, each `{ n, cost }`.
 */
export function priced(one, from, end) {
  const kinds = { read: 0, new: 0, output: 0, start: 0, rewrite: 0, compaction: 0 };
  const row = { kinds, cost: 0, turns: 0, commands: 0, withCalls: 0, turnCost: [] };
  const tally = () => ({ n: 0, cost: 0 });
  Object.assign(row, { pauses: tally(), compactions: tally(), warm: tally() });
  let before = null;
  one.turns.forEach((turn, i) => {
    const u = turn.usage || {};
    const write = u.cache_creation_input_tokens || 0;
    const read = u.cache_read_input_tokens || 0;
    turn.context = contextOf(u);
    row.turnCost[i] = 0;
    if (turn.at >= from && turn.at < end) {
      const { price } = priceOf(turn.model);
      const paid = turnPrice(u, price);
      let rewritten = 0;
      if (i === 0) kinds.start += paid.write;
      else if (turn.compacted) {
        kinds.compaction += paid.write;
        row.compactions.n++;
        row.compactions.cost += paid.write;
      } else {
        if (
          before &&
          before.context > 10_000 &&
          read < 0.5 * before.context &&
          turn.at - before.at > HOUR
        )
          rewritten = Math.min(write, before.context - read);
        kinds.rewrite += (rewritten * price.write) / 1e6;
        if (rewritten > 0) {
          row.pauses.n++;
          row.pauses.cost += (rewritten * price.write) / 1e6;
        }
        kinds.new += ((write - rewritten) * price.write) / 1e6;
      }
      kinds.new += paid.input;
      kinds.read += paid.read;
      kinds.output += paid.output;
      row.turnCost[i] = paid.all;
      if (turn.warm) {
        row.warm.n++;
        row.warm.cost += row.turnCost[i];
      }
      row.turns++;
      if (turn.commands) {
        row.withCalls++;
        row.commands += turn.commands;
      }
    }
    before = turn;
  });
  row.cost = row.turnCost.reduce((a, b) => a + b, 0);
  // What a part given in the context costs: written once, read at the turns after.
  const { price } = priceOf(one.turns.at(-1)?.model);
  const held = (tokens, turns) => (tokens * (price.write + turns * price.read)) / 1e6;
  const per = (key) => {
    const a = one.attach[key];
    return a ? a.chars / a.n / 4 : 0;
  };
  // The tool names and the connectors' instructions are one copy held: the
  // announcements between two compactions added together, each read at its
  // stretch's turns from the one it arrived before (Codex C7), written once in
  // the first stretch; a compaction's write is its own.
  let names = 0;
  for (const h of one.held) {
    const tokens = h.chars / 4;
    const turns = one.turns.filter(
      (t, i) => i >= h.turn && t.stretch === h.stretch && t.at >= from && t.at < end,
    ).length;
    if (turns) names += (tokens * ((h.stretch === 0 ? price.write : 0) + turns * price.read)) / 1e6;
  }
  // A start part counts once a session, not again after a compaction.
  row.startParts = row.turns
    ? held(per("skill_listing") + per("instructions"), row.turns) + names
    : 0;
  // A fresh chat's first turn, everything it was given, the tools whose
  // definitions are given whole included.
  const first = one.turns[0];
  row.firstTurn = first && first.at >= from && first.at < end ? contextOf(first.usage) : null;
  const listing = one.attach.listing;
  row.listing =
    row.turns && listing ? listing.n * held(listing.chars / listing.n / 4, row.turns / 2) : 0;
  row.long = one.results.filter(
    (r) => r.at >= from && r.at < end && r.chars > LONG && r.counted,
  ).length;
  // An executor's turns after its build's first push, to its next build.
  row.afterPush = 0;
  one.segments.forEach((segment, i) => {
    if (segment.pushTurn < 0) return;
    const last = one.segments[i + 1]?.start ?? one.turns.length;
    for (let k = segment.pushTurn + 1; k < last; k++) row.afterPush += row.turnCost[k] || 0;
  });
  return row;
}

/**
 * What an executor's chat spent with no build to show for it, `row` its
 * `priced` row with `one` its transcript, each turn counted once: every turn
 * of a chat of `SHORT` turns or fewer that took no plan; the turns a chat
 * started to resume a plan needed to pick it up, to the one that wrote its
 * line; and the builds `stops` (the week's `stopped` entries) ended for a
 * change before a push, with the turns before a chat's first one, a group's by
 * the share of its plans stopped, and whole when every one was taken out
 * (decisions.md#token-review).
 *
 * Known limits: a reused session's pick-up is not counted, since its prompt is
 * not the chat's first; and a chat `plans end --now` ended counts by its
 * successor's pick-up alone, since its commits are kept.
 */
export function unbuiltOf(row, stops = []) {
  const { turns, segments, firstPrompt } = row.one;
  // Each turn spent, with the share of it that built nothing.
  const spent = new Map();
  const add = (from, to, share = 1) => {
    for (let i = from; i < to; i++) spent.set(i, Math.max(share, spent.get(i) || 0));
  };
  if (!segments.length && row.turns <= SHORT) add(0, turns.length);
  const resumed = /^\s*Resume (plans\/[a-z0-9-]+\.md)/.exec(firstPrompt)?.[1];
  if (resumed) {
    const taken = segments.find((s) => !s.fromPrompt && [s.plan, ...plansOf(s)].includes(resumed));
    // A chat whose line was not read but that pushed, or went on to another
    // plan, picked the build up at a turn not known: none is counted.
    if (taken) add(0, taken.start);
    else if (segments.every((s) => s.fromPrompt && s.pushTurn < 0)) add(0, turns.length);
  }
  segments.forEach((segment, i) => {
    // A line written in a chat's last turn starts a segment with no turn yet.
    const at = (turns[segment.start] || turns.at(-1))?.at;
    const plans = plansOf(segment);
    const stopped = plans.filter((plan) => stops.some((s) => s.plan === plan && at < s.at));
    if (segment.pushTurn >= 0 || (plans.length && !stopped.length)) return;
    const to = segments[i + 1]?.start ?? turns.length;
    add(i ? segment.start : 0, to, plans.length ? stopped.length / plans.length : 1);
  });
  return [...spent].reduce((sum, [i, share]) => sum + share * (row.turnCost[i] || 0), 0);
}

/**
 * Each build an executor's chat (`main`) pushed, `[{ plan, at, cost, grouped }]`: `at`
 * the time of its first push's turn; `cost` every turn of the chat from the
 * build's start (the chat's first turn, for its first build) to the next
 * build's start or the chat's end, whatever day it ran, and the whole cost of
 * each of the chat's subagents (`subs`, their transcripts) whose first turn
 * falls in that span of time (decisions.md#token-review); of a group's, a like
 * share to each of its plans, `grouped` though one alone be left of it
 * (decisions.md#group-shared-equally).
 *
 * Known limits: a build with no push (stopped for a change, or left for
 * another chat) is in no plan's cost, and the `unbuilt` signal counts it; a
 * chat last written before the week is not read, as for every number.
 */
export function buildsOf(main, subs = []) {
  const { turns, segments } = main;
  const { turnCost } = priced(main, 0, Infinity);
  const helpers = subs
    .filter((sub) => sub.turns.length)
    .map((sub) => ({ at: sub.turns[0].at, cost: priced(sub, 0, Infinity).cost }));
  return segments.flatMap((segment, i) => {
    if (segment.pushTurn < 0) return [];
    const from = i ? segment.start : 0;
    const to = segments[i + 1]?.start ?? turns.length;
    const startAt = i ? (turns[from]?.at ?? Infinity) : -Infinity;
    const endAt = turns[to]?.at ?? Infinity;
    let cost = 0;
    for (let k = from; k < to; k++) cost += turnCost[k] || 0;
    for (const sub of helpers) if (sub.at >= startAt && sub.at < endAt) cost += sub.cost;
    const plans = plansOf(segment);
    const at = turns[segment.pushTurn].at;
    const grouped = Boolean(segment.plans);
    return plans.map((plan) => ({ plan, at, cost: cost / plans.length, grouped }));
  });
}

/** Which of the queue's own subagents a subagent's file is, by its meta. */
export function subKind(meta) {
  const what = `${meta?.description || ""} ${meta?.name || ""}`;
  if (meta?.agentType === "workflow:result-reviewer") return "resultReview";
  if (/code-review/i.test(what)) return "codeReview";
  if (meta?.agentType === "workflow:reviewer") return "planReview";
  if (meta?.agentType === "workflow:cold-reader" || /\bcold\b/i.test(what)) return "coldReader";
  return "";
}

/**
 * The numbers of the days from `since` to `until`, both `yyyy-mm-dd` and both
 * included, in the transcripts of `dirs` (`*.jsonl`, and each session's
 * `<id>/subagents/agent-*.jsonl`, a subagent counted with the agent that
 * started it): `{ since, until, transcripts, total, kinds, agents, pushed,
 * pushes, planned, build, buildSpread, grouped, aloneSmall, plan, signals, counts,
 * pauses, compactions, warm }`, `pushed` the plans first pushed in the week and
 * `pushes` their builds, a group's one, `build` the average of the plans' whole
 * builds (`buildsOf`) and `buildSpread` the builds' sample standard deviation,
 * `grouped` and `aloneSmall` the builds of a group's plans and those of the
 * small plans built alone, by what `small` says of a plan's path (true, false,
 * or null for a size not known; decisions.md#grouped-beside-small-alone), each
 * `{ plans, dollars }`, a plan's average, null with no plan, `signals` each
 * signal's number but the last, which needs the review before (`signalsOf`);
 * the last three by agent, each `{ n, cost }` (`priced`'s). `since` is seven days
 * before `now`'s day by default, `until` the day before it.
 */
export function tokensOf(
  dirs,
  { since = "", until = "", now = Date.now(), small = () => null } = {},
) {
  since ||= daysBefore(now, 7);
  until ||= since > daysBefore(now, 1) ? since : daysBefore(now, 1);
  const from = dayStart(since);
  const end = dayStart(daysBefore(dayStart(until), -1));
  const rows = [];
  for (const path of dirs.flatMap((dir) => logsIn(dir, from))) {
    const main = readTranscript(path);
    if (!main?.turns.length) continue;
    const row = { ...priced(main, from, end), role: main.role, one: main, subs: [] };
    if (row.turns) rows.push(row);
    for (const { path: subPath, meta } of subagentsOf(path)) {
      const sub = readTranscript(subPath, meta);
      if (!sub?.turns.length) continue;
      row.subs.push(sub);
      const subRow = priced(sub, from, end);
      if (subRow.turns) rows.push({ ...subRow, role: main.role, sub: subKind(meta), one: sub });
    }
  }
  const sum = (list, f) => list.reduce((a, r) => a + f(r), 0);
  const total = sum(rows, (r) => r.cost);
  const kinds = { read: 0, new: 0, output: 0, start: 0, rewrite: 0, compaction: 0 };
  for (const row of rows) for (const key of Object.keys(kinds)) kinds[key] += row.kinds[key];
  const side = (role) =>
    sum(
      rows.filter((r) => r.role === role),
      (r) => r.cost,
    );
  const agents = {
    executor: side("executor"),
    planner: side("planner"),
    assistant: side("assistant"),
  };
  const byAgent = (key) =>
    Object.fromEntries(
      Object.keys(agents).map((role) => {
        const own = rows.filter((r) => r.role === role);
        return [role, { n: sum(own, (r) => r[key].n), cost: sum(own, (r) => r[key].cost) }];
      }),
    );
  const mains = (role) => rows.filter((r) => r.role === role && r.sub === undefined);
  const inWeek = (at) => at >= from && at < end;
  // Each plan first pushed in the week, its whole build: every chat's build of
  // it added together, a push a copied chat holds again counted once, and a
  // plan first pushed before the week, in a chat read, left out.
  const byPush = new Map();
  for (const r of mains("executor"))
    for (const one of buildsOf(r.one, r.subs)) {
      const key = `${one.plan} ${one.at}`;
      if (!(byPush.get(key)?.cost >= one.cost)) byPush.set(key, one);
    }
  const byPlan = new Map();
  for (const { plan, at, cost, grouped } of byPush.values()) {
    const one = byPlan.get(plan) || { at, cost: 0, grouped };
    // Grouped or alone as its first push was.
    const first = at < one.at ? { at, grouped } : one;
    byPlan.set(plan, { at: first.at, grouped: first.grouped, cost: one.cost + cost });
  }
  const builds = [...byPlan]
    .filter(([, one]) => inWeek(one.at))
    .map(([plan, one]) => [plan, { ...one, small: small(plan) }]);
  const pushed = new Set(builds.map(([plan]) => plan));
  const costs = builds.map(([, one]) => one.cost);
  const build = costs.length ? sum(costs, (c) => c) / costs.length : 0;
  // The shares of one group are alike and measured once, so its plans are one
  // build here: how far it lies from the average is the sum of theirs, and the
  // spread the ratio estimator's, the plain one when every plan is alone.
  const apart = new Map();
  for (const [plan, one] of builds) {
    const key = one.grouped ? one.at : plan;
    apart.set(key, (apart.get(key) || 0) + one.cost - build);
  }
  const pushes = apart.size;
  const squares = sum([...apart.values()], (c) => c ** 2);
  const buildSpread = pushes > 1 ? (pushes / costs.length) * Math.sqrt(squares / (pushes - 1)) : 0;
  const sideOf = (list) => ({
    plans: list.length,
    dollars: list.length ? sum(list, ([, one]) => one.cost) / list.length : null,
  });
  const planned = new Set(
    mains("planner").flatMap((r) => r.one.segments.filter((s) => !s.fromPrompt).map((s) => s.plan)),
  );
  const share = (n) => (total ? (100 * n) / total : 0);
  const executors = mains("executor");
  const withCalls = sum(executors, (r) => r.withCalls);
  // A chat opened as a copy of another holds its calls too: each counted once,
  // from the log with the most answers.
  const questions = new Map();
  for (const ask of rows.filter((r) => r.sub === undefined).flatMap((r) => r.one.questions))
    if (inWeek(ask.at) && !(questions.get(ask.id)?.answered >= ask.answered))
      questions.set(ask.id, ask);
  const put = (key) => sum([...questions.values()], (ask) => ask[key]);
  const stops = rows.flatMap((r) => r.one.stopped).filter((s) => inWeek(s.at));
  const signals = {
    reviews: share(
      sum(
        rows.filter((r) => r.sub === "codeReview" || r.sub === "planReview"),
        (r) => r.cost,
      ),
    ),
    start: share(sum(rows, (r) => r.startParts)),
    afterPush: share(sum(executors, (r) => r.afterPush)),
    commands: withCalls ? sum(executors, (r) => r.commands) / withCalls : null,
    longAlone: pushed.size >= FEW_BUILDS ? sum(executors, (r) => r.long) / pushed.size : null,
    listing: share(
      sum(
        rows.filter((r) => r.sub === undefined),
        (r) => r.listing,
      ),
    ),
    coldReaders: share(
      sum(
        rows.filter((r) => r.sub === "coldReader"),
        (r) => r.cost,
      ),
    ),
    unbuilt: share(sum(executors, (r) => unbuiltOf(r, stops))),
    rewrites: share(kinds.rewrite + kinds.compaction),
    firstTurn: {
      executor: median(mains("executor").map((r) => r.firstTurn)),
      planner: median(mains("planner").map((r) => r.firstTurn)),
    },
  };
  return {
    since,
    until,
    transcripts: rows.length,
    total,
    kinds,
    agents,
    pushed: pushed.size,
    pushes,
    planned: planned.size,
    build,
    buildSpread,
    grouped: sideOf(builds.filter(([, one]) => one.grouped)),
    aloneSmall: sideOf(builds.filter(([, one]) => !one.grouped && one.small)),
    plan: planned.size ? agents.planner / planned.size : 0,
    signals,
    // The two sums the `commands` signal is divided from, and the questions put
    // to the owner (decisions.md#asked-only-when-costly), so weeks and projects
    // can be added (decisions.md#numbers-compared).
    counts: {
      commands: sum(executors, (r) => r.commands),
      withCalls,
      questions: {
        asked: put("asked"),
        answered: put("answered"),
        recommended: put("recommended"),
      },
    },
    pauses: byAgent("pauses"),
    compactions: byAgent("compactions"),
    warm: byAgent("warm"),
  };
}

/** The numbers a signal measures, each agent's of `firstTurn`, else its one. */
const measured = (value) =>
  (value && typeof value === "object" ? Object.values(value) : [value]).filter(
    (n) => n !== null && n !== undefined,
  );

/**
 * Whether a signal's number is past its limit: below it for a floor
 * (`atLeast`), above it for any other; for `firstTurn`, either agent's. A
 * number not measured is not past it.
 */
export function pastLimit(signal, value) {
  return measured(value).some((n) => (signal.atLeast ? n < signal.limit : n > signal.limit));
}

/**
 * Each signal's number and whether it is flagged: `[{ key, value, flagged }]`
 * in `SIGNALS`' order, `buildChange` against `before`'s cost to build a plan (a
 * review's numbers, or none) by `buildChangeOf`. A number not measured is not
 * flagged.
 */
export function signalsOf(numbers, before = null) {
  return SIGNALS.map((signal) => {
    if (signal.key === "buildChange")
      return { key: signal.key, ...buildChangeOf(signal, numbers, before) };
    const value = numbers.signals[signal.key];
    return { key: signal.key, value, flagged: pastLimit(signal, value) };
  });
}

/**
 * The cost to build a plan against the review before's, `{ value, flagged,
 * chance }`: the change in percent, not measured with no review before or with
 * fewer than `FEW_BUILDS` builds pushed in either week, a group's plans one
 * build; flagged when past the limit and the rise in dollars is over twice its
 * standard error, from both weeks' `pushes` (`pushed` in a review that kept
 * none) and `buildSpread`, the review before's spread taken as this
 * week's when it kept none (decisions.md#token-review). `chance`, the two
 * weeks' plans, marks a change past the limit that is not flagged, and
 * `together` a week with plans enough and builds too few.
 */
function buildChangeOf(signal, numbers, before) {
  const [p1, p0] = [numbers.pushed || 0, before?.pushed || 0];
  const [n1, n0] = [numbers.pushes ?? p1, before?.pushes ?? p0];
  if (!before?.build || !numbers.build || n1 < FEW_BUILDS || n0 < FEW_BUILDS) {
    const together = Math.min(p1, p0) >= FEW_BUILDS;
    return { value: null, flagged: false, ...(together ? { together } : {}) };
  }
  const rise = numbers.build - before.build;
  // To the ninth place, so a rise of 15 percent is not past 15 by a rounding.
  const value = Number(((100 * rise) / before.build).toFixed(9));
  if (!pastLimit(signal, value)) return { value, flagged: false };
  const s1 = numbers.buildSpread || 0;
  const s0 = before.buildSpread ?? s1;
  if (rise > 2 * Math.sqrt((s1 * s1) / n1 + (s0 * s0) / n0)) return { value, flagged: true };
  return { value, flagged: false, chance: { now: p1, before: p0 } };
}

const percent = (n) => `${Math.round(n)}%`;
const plans = (n) => `${n} plan${n === 1 ? "" : "s"}`;

/** One signal's line. */
function signalLine(signal, { value, flagged, chance, together }, before) {
  const head = `${flagged ? "flagged" : "within its limit"}  ${signal.name}`;
  if (signal.unit === "change") {
    const of = before ? `, of ${dayWords(before.at)}` : "";
    if (value === null)
      return before
        ? `${head}${of}: not compared: one of the two weeks had under ${FEW_BUILDS} ${together ? "builds, plans built together counting as one" : "plans"} (limit: up ${signal.limit}%).`
        : `${head}: no review before this one yet (limit: up ${signal.limit}%).`;
    const said =
      Math.round(value) === 0
        ? "the same"
        : `${value > 0 ? "up" : "down"} ${Math.abs(Math.round(value))}%`;
    if (chance)
      return `${head}${of}: ${said}, no more than chance gives with ${chance.now} plans now and ${chance.before} before, so not flagged (limit: up ${signal.limit}%).`;
    return `${head}${of}: ${said} (limit: up ${signal.limit}%).${flagged ? ` ${WHERE[signal.where]}` : ""}`;
  }
  if (signal.unit === "tokens") {
    const limit = `limit ${thousands(signal.limit)} for each, flagged when either is over`;
    if (!measured(value).length) return `${head}: nothing to measure this week (${limit}).`;
    const tokens = (n) => thousands(Math.round(n / 100) * 100);
    const who = ["executor", "planner"];
    const known = who.filter((agent) => measured(value[agent]).length);
    const none = who.filter((agent) => !known.includes(agent));
    const medians = known
      .map((agent, i) => `${tokens(value[agent])}${i ? "" : " tokens"} for ${agent}s`)
      .join(" and ");
    const missing = none.length ? `, and no new ${none[0]} chat this week` : "";
    return `${head}: a median of ${medians}${missing} (${limit}).${flagged ? ` ${WHERE[signal.where]}` : ""}`;
  }
  const limit =
    signal.unit === "share"
      ? `limit ${signal.limit}%`
      : signal.atLeast
        ? `limit: at least ${signal.limit}`
        : `limit ${signal.limit}`;
  if (value === null || value === undefined)
    return `${head}: nothing to measure this week (${limit}).`;
  const number =
    signal.unit === "share"
      ? `${signal.about ? "about " : ""}${value.toFixed(1)}% of the week's dollars`
      : value.toFixed(2);
  return `${head}: ${number} (${limit}).${flagged ? ` ${WHERE[signal.where]}` : ""}`;
}

/**
 * The review before a week: the newest of `reviews` (the weekly review's
 * kept numbers, `{ at, since, until, numbers, flags }`) that ended before it began.
 */
export function reviewBefore(reviews = [], since = "") {
  return (
    [...reviews]
      .filter((one) => one?.until && one.until < since && one.numbers)
      .sort((a, b) => (a.until < b.until ? 1 : -1))[0] || null
  );
}

/**
 * `plans tokens`' lines for what `tokensOf` gave; `review`, the weekly
 * review's file (`.claude/tokens.json`), for the review before and the last line;
 * `kept`, that the days are the last review's and not the command's, for a first
 * line when a newer full week exists; `owner`, the name the questions' line gives.
 *
 * The lines price the week the last review measured, or else the seven full
 * days before today: by kind of token (context read again from the cache, new
 * context written to it, output, first turns, context paid for again after a
 * pause, compactions) and by agent, a subagent's cost added to the chat that
 * started it; then what a plan cost to build and to plan, who paid for the
 * pauses and the compactions, what keeping chats warm cost, and the eleven
 * signals.
 */
export function tokensWords(
  numbers,
  {
    review = null,
    prices = PRICES,
    trial = null,
    now = Date.now(),
    kept = false,
    owner = "the owner",
  } = {},
) {
  const before = reviewBefore(review?.reviews, numbers.since);
  const share = (n) => (numbers.total ? percent((100 * n) / numbers.total) : "0%");
  const k = numbers.kinds;
  const a = numbers.agents;
  const lines = [
    `Where this queue's tokens went from ${dayWords(numbers.since)} to ${dayWords(numbers.until)}, both days included (${thousands(numbers.transcripts)} chat logs, counting those of the agents another agent started): ${dollars(numbers.total)}, at the prices read on ${dayWords(prices.read)} ${prices.read.slice(0, 4)} from ${prices.page}.`,
    `By kind: context read again from the cache ${share(k.read)}, new context written to the cache ${share(k.new)}, what the agents wrote ${share(k.output)}, the first turn of each chat, which loads its instructions, ${share(k.start)}, context paid for again after a pause of over an hour ${share(k.rewrite)}, compactions (a long chat summarized to shorten it) ${share(k.compaction)}.`,
    `By agent, each one's figure counting the agents it started: executors ${dollars(a.executor)} (${share(a.executor)}), planners ${dollars(a.planner)} (${share(a.planner)}), the assistant ${dollars(a.assistant)} (${share(a.assistant)}).`,
    pausesLine(numbers),
    `Per plan: $${numbers.build.toFixed(2)} to build (the average of ${plans(numbers.pushed)} pushed), $${numbers.plan.toFixed(2)} to plan (the average of ${plans(numbers.planned)} written)${before ? `; the review of ${dayWords(before.at)} gave $${before.numbers.build.toFixed(2)} and $${before.numbers.plan.toFixed(2)}` : ""}.`,
    ...togetherLine(numbers),
    ...questionsLine(numbers, before, owner),
    "What the review watches; a line is flagged when its number is on the wrong side of its limit:",
  ];
  const [since, until] = [daysBefore(now, 7), daysBefore(now, 1)];
  if (kept && numbers.until < until)
    lines.unshift(
      `The numbers below are for ${dayWords(numbers.since)} to ${dayWords(numbers.until)}, the days the last weekly review of token costs measured. For the last seven full days, ${dayWords(since)} to ${dayWords(until)}, run: plans tokens --since ${since} --until ${until}`,
    );
  const values = signalsOf(numbers, before?.numbers);
  SIGNALS.forEach((signal, i) => lines.push(signalLine(signal, values[i], before)));
  // Which limits a trial settled (decisions.md#worth-by-trial), and a trial ended.
  const settled = SIGNALS.filter((signal) => signal.tested).map((signal) => signal.name);
  lines.push(
    `Limits set from a finished trial's result (a trial leaves one review out of some builds at random, to see how many more need fixing afterwards; the command "plans worth" gives each result): ${settled.length ? settled.join("; ") : "none yet"}. Every other limit was set from one week's spend alone.`,
  );
  if (trial && trial.until < dayOf(now))
    lines.push(
      `The trial of ${partName(trial.part, { lower: true })}, left out at random of half of the builds of ${SMALL + 1} to ${TRIAL_MOST} changed lines that touch no sensitive path, ended on ${dayYear(trial.until)}: the command "plans worth" has its result.`,
    );
  lines.push(lastRunLine(review));
  return lines;
}

/**
 * What a plan built in a group cost beside a small one built alone
 * (decisions.md#group-shared-equally, decisions.md#grouped-beside-small-alone);
 * no line for a week with no group.
 */
function togetherLine({ grouped, aloneSmall }) {
  if (!grouped?.plans) return [];
  const alone =
    aloneSmall.plans < FEW_BUILDS
      ? `a short plan or fix alone, too few to compare (${aloneSmall.plans})`
      : `$${aloneSmall.dollars.toFixed(2)} a short plan or fix alone (${plans(aloneSmall.plans)})`;
  return [
    `Average cost: $${grouped.dollars.toFixed(2)} a plan built together, an equal share of its group's cost (${plans(grouped.plans)}); ${alone}.`,
  ];
}

/** How many of the answers were the option marked as recommended, as a share. */
export const recommendedShare = ({ answered, recommended }) =>
  percent(answered ? (100 * recommended) / answered : 0);

/**
 * How many questions the owner was asked and how he answered, beside the
 * review before's (decisions.md#asked-only-when-costly); no line for numbers
 * kept before these were counted.
 */
function questionsLine({ counts }, before, owner) {
  const now = counts?.questions;
  if (!now) return [];
  if (!now.asked) return [`Questions put to ${owner}: none.`];
  const last = before?.numbers.counts?.questions;
  const said = `Questions put to ${owner}: ${now.answered} answered, and in ${now.recommended} of them (${recommendedShare(now)}) he chose the option marked as recommended; ${now.asked - now.answered} more he did not answer.`;
  return [
    last
      ? `${said} The last report before this one, for the seven days to ${dayWords(before.until)}: ${last.answered} answered, and in ${recommendedShare(last)} he chose the option marked as recommended.`
      : said,
  ];
}

/**
 * Who paid for a pause over an hour and for compactions, and what the turns
 * the keep-warm message started cost (decisions.md#kept-warm).
 */
function pausesLine({ pauses, compactions, warm }) {
  const paid = ({ n, cost }) =>
    n === 1
      ? `once, which cost ${dollars(cost)}`
      : `${n} times, which cost ${dollars(cost)} in all`;
  const verb = "paused over an hour and then paid for their whole context again";
  const did = (who, one) => (one.n ? `${who} did so ${paid(one)}` : `${who} never did`);
  const sent = Object.values(warm).reduce(
    (a, one) => ({ n: a.n + one.n, cost: a.cost + one.cost }),
    {
      n: 0,
      cost: 0,
    },
  );
  const kept = !sent.n
    ? "The queue never sent a quiet chat a message to keep its context stored."
    : sent.n === 1
      ? `The queue sent a quiet chat a message once to keep its context stored, and the turn that message started cost ${dollars(sent.cost)}.`
      : `The queue sent quiet chats ${sent.n} messages in all to keep their context stored, and the turns those messages started cost ${dollars(sent.cost)} in all.`;
  return [
    `Pauses and compactions: ${pauses.executor.n ? `executors' chats ${verb} ${paid(pauses.executor)}` : `executors' chats never ${verb}`}; ${did("planners' chats", pauses.planner)}; ${did("the assistant's chat", pauses.assistant)}.`,
    compactions.assistant.n
      ? `The assistant's chat was compacted ${paid(compactions.assistant)}.`
      : "The assistant's chat was never compacted.",
    kept,
  ].join(" ");
}

/**
 * The flags of the weekly review's file that the review before did not have;
 * a kept flag whose signal is gone, renamed since, is left out.
 */
export function freshFlags(review) {
  return (review?.fresh || []).filter(
    (key) => key === "trial" || SIGNALS.some((signal) => signal.key === key),
  );
}

/** When the weekly review last ran, and its new flags (`freshFlags`), sent to the assistant's chat or not yet. */
export function lastRunLine(review) {
  if (!review?.at)
    return "The weekly review has not run yet; the queue runs it in the background once a week.";
  const ran = `The weekly review last ran on ${dayWords(review.at)}`;
  const fresh = freshFlags(review);
  if (!fresh.length) return `${ran}, with no flag that the review before did not have.`;
  const before = reviewBefore(review.reviews, review.since);
  const names = fresh
    .map((key) =>
      key === "trial" ? "a trial that has ended" : SIGNALS.find((s) => s.key === key).name,
    )
    .join("; ");
  return `${ran}. Flags it had that ${before ? `the review of ${dayWords(before.at)}` : "no review before it"} did not, ${review.told ? "sent" : "not yet sent"} to the assistant's chat: ${names}.`;
}

/** How many reviews' numbers the file keeps. */
export const KEPT_REVIEWS = 12;

/**
 * The weekly review's file after a review of `numbers` at `now`, from the one
 * before (`old`): `{ at, since, until, numbers, flags, standing, fresh, told,
 * reviews }`, `flags` the keys flagged, `standing` those flagged and told before
 * that this week did not measure (a week of few builds), so the next week that
 * does flags nothing anew, `fresh` the flags the review before had in neither,
 * `told` true when none is fresh, `reviews` the last `KEPT_REVIEWS`, this one's
 * included, so a week is compared with the one before once its transcripts are gone.
 * `ended`, the last day of the project's trial once it has passed, adds
 * `"trial"` to `fresh` once per trial, the file keeping `trial: <ended>`
 * (decisions.md#worth-by-trial).
 */
export function nextReview(old, numbers, now = Date.now(), { ended = "" } = {}) {
  const kept = Array.isArray(old?.reviews) ? old.reviews : [];
  const before = reviewBefore(kept, numbers.since);
  const known = [...(before?.flags || []), ...(before?.standing || [])];
  // A new flag the review before could not send is still new while it holds.
  const unsent = old && !old.told ? old.fresh || [] : [];
  const values = signalsOf(numbers, before?.numbers);
  const flags = values.filter((one) => one.flagged).map((one) => one.key);
  // `buildChange` is against the review before, so it never stands for another week.
  const standing = values
    .filter((one) => one.key !== "buildChange" && !measured(one.value).length)
    .map((one) => one.key)
    .filter((key) => known.includes(key) && !unsent.includes(key));
  const fresh = flags.filter((key) => unsent.includes(key) || !known.includes(key));
  if (ended && (old?.trial !== ended || unsent.includes("trial"))) fresh.push("trial");
  const entry = { at: now, since: numbers.since, until: numbers.until, numbers, flags, standing };
  const reviews = [...kept.filter((one) => one.since !== numbers.since), entry].slice(
    -KEPT_REVIEWS,
  );
  const trial = ended || old?.trial;
  return { ...entry, fresh, told: !fresh.length, reviews, ...(trial ? { trial } : {}) };
}

/** Whether the weekly review is due: no file, or its last run over seven days before `now`. */
export function reviewDue(review, now = Date.now()) {
  return !(review?.at && now - review.at < 7 * 24 * HOUR);
}
