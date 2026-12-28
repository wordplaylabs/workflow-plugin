// **The project's part of the workflow** (docs/workflow.md, "The project
// file"): `.claude/workflow.md`, its frontmatter read here by the hooks,
// its body by the agents. The frontmatter holds four shapes only (a
// scalar, a list of strings, a map of lists, a comment after `#`), parsed by
// hand so the plugin needs no dependency.
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { homedir, hostname } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { keyPair, publicKeyOf } from "./messages.mjs";
import { data, readJson, update } from "./store.mjs";

export const PROJECT_FILE = join(".claude", "workflow.md");

/**
 * **One person's setup for a project** (decisions.md#private-project-file):
 * a file of the main checkout that git ignores, frontmatter alone, read by
 * `readFrontmatter` as the project file is.
 */
export const LOCAL_FILE = join(".claude", "workflow.local.md");
/** The keys only the private file takes. */
export const LOCAL_ONLY = ["projects", "senders", "machines", "assistant"];
/** Those of `LOCAL_ONLY` that name another project or machine, so one in the project file is named: it once took the first two. */
const MOVED = ["projects", "senders", "machines"];
/** The keys either file takes, the private file's whole value used when it has the key. */
export const LOCAL_TOO = ["timezone", "executors", "reuse", "daily", "mcp"];

/**
 * The frontmatter's keys (`values`): `key: value`; `key:` followed by
 * `  - item` lines; or `key:` followed by indented `name:` lines, each with
 * its own `- item` lines indented as deep or deeper, or with one item on its
 * own line (`name: item`), a map of lists (`deny`). A top-level key closes
 * the map. With them, the lines it could not read (`unread`): `{ line, text,
 * under, item }`, `line` the file's line number, `under` the key the line
 * sits under, `item` whether it is a `- item` line. Comments and blank lines
 * are not lines here. As YAML reads them, a list's items may sit at their
 * key's own indent, and a `#` inside quotes is no comment.
 */
export function readFrontmatter(text) {
  const block = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
  const out = {};
  const unread = [];
  let list = null;
  let sub = null;
  let subIndent = 0;
  block.split("\n").forEach((raw, index) => {
    const line = uncommented(raw);
    if (/^\s*(#|$)/.test(line)) return;
    // The opening `---` is the file's line 1.
    const at = { line: index + 2, text: line.trim(), under: list, item: /^\s*-\s/.test(line) };
    const indent = /^\s*/.exec(line)[0].length;
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item && list) {
      // An item belongs to the agent above when indented as deep as the
      // agent's line or deeper, as YAML reads it; a shallower one would join
      // a list it is not under (Javi).
      if (sub && indent < subIndent) unread.push(at);
      else (sub ? out[list][sub] : out[list]).push(unquote(item[1].trim()));
      return;
    }
    // An indented `name:` under a key with no value opens a sub-list there;
    // the key's value becomes a map the first time, with no prototype, so a
    // name is only ever a name. Under a list that has items already, the line
    // is skipped: no item is lost. `name: item` on one line
    // is a sub-list of that one item, or the agent would be dropped unseen.
    const nested = /^\s+([\w:-]+):(?:\s+(.*))?$/.exec(line);
    if (nested && list) {
      if (Array.isArray(out[list])) {
        if (out[list].length) return;
        out[list] = Object.create(null);
      }
      sub = nested[1];
      subIndent = indent;
      // An agent named twice keeps both lists, or the first would be lost.
      out[list][sub] ??= [];
      const one = nested[2]?.trim();
      // A flow list (`[a, b]`) is no pattern: a regular expression would
      // read it as one class.
      if (one?.startsWith("[")) unread.push(at);
      else if (one) out[list][sub].push(unquote(one));
      return;
    }
    const pair = /^([\w-]+):\s*(.*)$/.exec(line);
    if (!pair) {
      unread.push(at);
      return;
    }
    const [, key, value] = pair;
    sub = null;
    if (value.trim() === "") {
      out[key] = [];
      list = key;
    } else {
      out[key] = unquote(value.trim());
      list = null;
    }
  });
  return { values: out, unread };
}

/**
 * A frontmatter line without its comment. A value in quotes, with nothing but
 * a comment after the quote that closes it, keeps a `#` of its own: in double
 * quotes a backslash escapes the next character, in single ones two quotes are
 * one. Any other line is cut at its first ` #`.
 */
function uncommented(raw) {
  const quoted = /^(\s*(?:-|[\w:-]+:)\s+(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'))\s*(?:\s#.*)?$/.exec(
    raw,
  );
  return quoted ? quoted[1] : raw.replace(/\s+#.*$/, "");
}

function unquote(value) {
  const quoted = /^(["'])(.*)\1$/.exec(value);
  return quoted ? quoted[2] : value;
}

const USER_SETTINGS = join(homedir(), ".claude", "settings.json");

/** A plugin option's values, `{ value, from }`, first that wins: exported to hooks as `CLAUDE_PLUGIN_OPTION_<KEY>`, then the user settings' `pluginConfigs`; the unset ones left out. */
function optionRead(key, env, settings) {
  const name = `CLAUDE_PLUGIN_OPTION_${key.toUpperCase()}`;
  return [
    { value: env[name], from: `from the environment variable ${name}` },
    {
      value: readJson(settings)?.pluginConfigs?.["workflow@workflow"]?.options?.[key],
      from: "from the plugin's settings",
    },
  ].filter((one) => one.value);
}

/** The values alone, as text. */
const optionValues = (key, env, settings) =>
  optionRead(key, env, settings).map((one) => String(one.value));

/**
 * **The person the agents work for**, by the plugin's `owner` option:
 * exported to hooks as `CLAUDE_PLUGIN_OPTION_OWNER`, else read from the user
 * settings' `pluginConfigs`, else "the owner".
 */
export function owner(env = process.env, settings = USER_SETTINGS) {
  return optionValues("owner", env, settings)[0] || "the owner";
}

/**
 * **This machine's name in session names**, by the plugin's `machine`
 * option, read as `owner` is; unset, the hostname, which is what Claude
 * Code names a Remote Control session by. `{ name, set, rejected }`: the
 * first value of a hostname's characters (letters, digits, underscores,
 * dots and hyphens) is used; one that is not is passed over and named in
 * `rejected`, and the hostname gets the same characters, so a name the
 * queue gives is always one it reads back.
 */
export function machine(env = process.env, settings = USER_SETTINGS) {
  const values = optionValues("machine", env, settings);
  const label = values.find((one) => /^[\w.-]+$/.test(one));
  if (label) return { name: label, set: true, rejected: "" };
  return {
    name: hostname().replace(/[^\w.-]+/g, "-") || "this-machine",
    set: false,
    rejected: values[0] || "",
  };
}

/**
 * Where `plans option` keeps this machine's numbers: in the data folder, which
 * every project's queue on the machine reads anew at each look, unlike a
 * chat's environment. By the machine's label, so a data folder copied between
 * two machines gives neither the other's number.
 */
const optionsFile = (env, settings) =>
  join(data(env), `options.${machine(env, settings).name}.json`);

/**
 * **The machine's own key and the projects it names**
 * (decisions.md#machine-approved-once), in the data folder by the machine's
 * label, as `plans option`'s numbers are: `machine.<label>.pem`, the private
 * key, and `machine.<label>.json`, `{ "<name>": { key, address } }`, with
 * `fetch: true` where this machine has no address and its projects fetch that
 * project's messages there (decisions.md#machine-fetches).
 */
const machineFile = (kind, env, settings) =>
  join(data(env), `machine.${machine(env, settings).name}.${kind}`);

/** This machine's key pair, made at its first use. */
export const machineKey = (env = process.env, settings = USER_SETTINGS) =>
  keyPair(machineFile("pem", env, settings));

/** An address a message is posted to: one word that begins `http://` or `https://`. */
const isAddress = (at) => /^https?:\/\/\S+$/.test(at);

/** Whether a project can be named for the machine: a name the private file reads, a key that loads and an address. */
export const machineLinkFits = (name, { key, address } = {}) =>
  /^[\w:][\w:-]*$/.test(name ?? "") && Boolean(publicKeyOf(key)) && isAddress(address ?? "");

/**
 * The projects every project on this machine sends to and takes messages
 * from, `[{ name, key, address }]`, with `fetch: true` where they fetch, an
 * entry that does not fit left out.
 */
export function machineLinks(env = process.env, settings = USER_SETTINGS) {
  return Object.entries(readJson(machineFile("json", env, settings)) || {})
    .filter(([name, link]) => machineLinkFits(name, link ?? {}))
    .map(([name, { key, address, fetch }]) => ({
      ...{ name, key, address },
      ...(fetch === true ? { fetch } : {}),
    }));
}

/** Names a project for the machine, or with `link` null no longer names it. */
export function setMachineLink(name, link, env = process.env, settings = USER_SETTINGS) {
  update(
    machineFile("json", env, settings),
    (was) => {
      const { [name]: _was, ...rest } = was || {};
      const next = link ? { ...rest, [name]: link } : rest;
      return Object.keys(next).length ? next : null;
    },
    { force: true },
  );
}

/** The numbers `plans option` reads and sets. */
export const NUMBER_OPTIONS = ["machine_slots", "executors", "max_load"];

/** An option's values, `{ value, from }`, first that wins: the one `plans option` set, then `optionRead`'s. */
const optionWays = (key, env, settings) => [
  { value: readJson(optionsFile(env, settings))?.[key], from: "set by the plans option command" },
  ...optionRead(key, env, settings),
];

/**
 * **A number option's values, first that wins**: `{ n, from }` for each that
 * is a number of 1 or more, `n` its whole part: the one `plans option` set,
 * then the environment's, then the settings'
 * (decisions.md#executors-per-machine).
 */
export function optionCounts(key, env = process.env, settings = USER_SETTINGS) {
  return optionWays(key, env, settings)
    .map(({ value, from }) => ({ n: Math.floor(Number(value)), from }))
    .filter(({ n }) => Number.isFinite(n) && n >= 1);
}

/** The option that names this machine's second machine (decisions.md#second-machine). */
export const SECOND_OPTION = "second_machine";

/**
 * One word `ssh` and `rsync` both take as a destination, a `Host` of the
 * machine's `~/.ssh/config` or `user@host`: never one that begins with `-`,
 * which they would read as an option, nor one with a `:` or a `/`, where
 * `rsync` ends a host.
 */
export const DESTINATION = /^[^\s:/-][^\s:/]*$/;

/** The option's values that are a destination, `{ value, from }`, first that wins, as `optionCounts` reads a number's. */
export function secondMachines(env = process.env, settings = USER_SETTINGS) {
  return optionWays(SECOND_OPTION, env, settings).filter(
    ({ value }) => typeof value === "string" && DESTINATION.test(value),
  );
}

/** Sets an option on this machine, a number or the second machine's word, or with neither takes back what was set. */
export function setOption(key, n = 0, env = process.env, settings = USER_SETTINGS) {
  update(
    optionsFile(env, settings),
    (was) => {
      const { [key]: _was, ...rest } = was || {};
      const next = n ? { ...rest, [key]: n } : rest;
      return Object.keys(next).length ? next : null;
    },
    { force: true },
  );
}

/** A number option's first value, else 0. */
const countOption = (key, env, settings) => optionCounts(key, env, settings)[0]?.n || 0;

/**
 * **How many executors this machine runs at most**, by the plugin's
 * `executors` option (`optionCounts`), else 0, no cap. `project()` gives the
 * smaller of it and the project file's `executors`
 * (decisions.md#executors-per-machine).
 */
export function executorsCap(env = process.env, settings = USER_SETTINGS) {
  return countOption("executors", env, settings);
}

/**
 * **How many slots the resource `machine` has on this machine**, by the
 * plugin's `machine_slots` option (`optionCounts`), else one. It is the
 * machine's, shared by every project on it, and no project file changes it
 * (decisions.md#machine-slot).
 */
export function machineSlots(env = process.env, settings = USER_SETTINGS) {
  return countOption("machine_slots", env, settings) || 1;
}

/**
 * **The load at which this machine counts as busy**, by the plugin's
 * `max_load` option (`optionCounts`), else 0, and the limit is the machine's
 * cores (decisions.md#machine-slot).
 */
export function maxLoad(env = process.env, settings = USER_SETTINGS) {
  return countOption("max_load", env, settings);
}

/** This plugin's name, its agents' prefix (`workflow:executor`), from its manifest beside `scripts/`. */
function pluginName(dir = join(dirname(fileURLToPath(import.meta.url)), "..")) {
  try {
    return JSON.parse(readFileSync(join(dir, ".claude-plugin", "plugin.json"), "utf8")).name;
  } catch {
    return "workflow";
  }
}

/** Read once: the hooks ask on every call. */
const PLUGIN = pluginName();

/**
 * The plugin's agent a hook's input is for: `workflow:executor` or a bare
 * `executor` is "executor". Another plugin's agent of the same short name
 * (`other:reviewer`) is none of this plugin's, so "", and no list here holds
 * it.
 */
export function kindOf(input, plugin = PLUGIN) {
  const type = String(input?.agent_type || "");
  const colon = type.lastIndexOf(":");
  if (colon < 0) return type;
  return type.slice(0, colon) === plugin ? type.slice(colon + 1) : "";
}

/**
 * **Whether the owner reads the chat a hook's input is for**
 * (decisions.md#one-chat): not a planner's, an executor's or a reviewer's
 * (the plan review's or the result review's), which work behind the
 * assistant; any other chat, with no agent or with another, is one he reads.
 */
export function ownerReads(input) {
  return !["planner", "executor", "reviewer", "result-reviewer"].includes(kindOf(input));
}

/**
 * Whether a pattern compiles alone. One that does has its parentheses
 * balanced outside escapes and classes, so wrapped in `^(?:...)$` it cannot
 * close the group early and match more than whole names (`mcp__a)|(.*`).
 */
export function compiles(pattern) {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

/** Whether one of `patterns` matches `name` whole, as `tools` and `deny` are read; a pattern that does not compile alone never matches. */
export function matches(patterns, name) {
  return patterns.some((pattern) => compiles(pattern) && new RegExp(`^(?:${pattern})$`).test(name));
}

const escape = (text) => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");

/** A path glob (`*`, `**`, `{a,b}`) as a regular expression over repository paths. */
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          re += "(?:.*/)?";
        } else re += ".*";
      } else re += "[^/]*";
    } else if (c === "{") {
      const end = glob.indexOf("}", i);
      // A brace never closed is a character, or the loop would start over.
      if (end < 0) {
        re += escape(c);
        continue;
      }
      re +=
        "(?:" +
        glob
          .slice(i + 1, end)
          .split(",")
          .map(escape)
          .join("|") +
        ")";
      i = end;
    } else re += escape(c);
  }
  return new RegExp("^" + re + "$");
}

/**
 * One alternative at the top of a `deny` pattern widened to its connector's
 * every tool, when it names a connector alone, the old `disallowedTools`
 * form (`mcp__claude_ai_lab`, `^mcp__lab$`): literal characters, groups and
 * alternatives only between optional anchors, a name starting `mcp__`, and
 * no `__` once that start is set aside, so no tool's name
 * (`mcp__<server>__<tool>`) matches it whole. An `mcp__` inside a server's
 * name (`mcp__github_mcp__delete`) is no start. Else null.
 */
function connectorPart(alt) {
  const [, open, core, close] = /^(\^?)(.*?)(\$?)$/.exec(alt);
  const alone =
    /^[\w\-()|?:]+$/.test(core) &&
    /(^|[(|:])mcp__/.test(core) &&
    !core.replace(/(^|[(|:])mcp__/g, "$1").includes("__");
  return alone ? `${open}${core}__.*${close}` : null;
}

/** Whether a `deny` pattern, or one of its alternatives at the top, names a connector alone. */
export function connectorAlone(pattern) {
  return alternatives(pattern).some((alt) => connectorPart(alt) !== null);
}

/** A `deny` pattern as the hook reads it: each alternative naming a connector alone widened to `<it>__.*`, its every tool. */
export function everyTool(pattern) {
  return alternatives(pattern)
    .map((alt) => connectorPart(alt) ?? alt)
    .join("|");
}

/**
 * Whether a pattern could match an MCP tool's name (`mcp__...`): some way
 * through it agrees with `mcp__` as far as both go. Read left to right, a
 * literal must be the next character of `mcp__`, a group is read through
 * each of its alternatives, and anything else (a wildcard, a class, an
 * escape, a quantifier, a lookaround) could, so the pattern passes. An
 * alternation (`(mcp__a|mcp__b)__.*`) passes; `Bash` or `(Bash|Read)` does
 * not. For a pattern that compiles alone.
 */
export function couldNameMcp(pattern) {
  return alternatives(pattern).some((alt) => reaches(alt, "mcp__"));
}

const QUANTIFIER = "?*+{";
const META = "\\^$.|?*+()[]{}";

function reaches(alt, want) {
  for (let i = 0; i < alt.length; i++) {
    if (!want) return true;
    const c = alt[i];
    const quantified = QUANTIFIER.includes(alt[i + 1] ?? "x");
    if (c === "(") {
      const end = closing(alt, i);
      if (end < 0 || QUANTIFIER.includes(alt[end + 1] ?? "x")) return true;
      let inner = alt.slice(i + 1, end);
      if (inner.startsWith("?:")) inner = inner.slice(2);
      else if (/^\?<[^=!]/.test(inner)) inner = inner.replace(/^\?<[^>]*>/, "");
      else if (inner.startsWith("?")) return true;
      const rest = alt.slice(end + 1);
      return alternatives(inner).some((one) => reaches(one + rest, want));
    }
    if (c === "^") continue;
    if (META.includes(c) || quantified) return true;
    if (c !== want[0]) return false;
    want = want.slice(1);
  }
  return !want;
}

/** The index of the `]` closing the class opened at `open`, past escapes. */
function classEnd(s, open) {
  for (let i = open + 1; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "]") return i;
  }
  return s.length;
}

/** The index of the `)` closing the group opened at `open`, past escapes and classes; -1 when none. */
function closing(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "[") i = classEnd(s, i);
    else if (s[i] === "(") depth++;
    else if (s[i] === ")" && --depth === 0) return i;
  }
  return -1;
}

/** A pattern's alternatives at the top, past escapes, classes and groups. */
function alternatives(s) {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "[") i = classEnd(s, i);
    else if (s[i] === "(") depth++;
    else if (s[i] === ")") depth--;
    else if (s[i] === "|" && !depth) {
      out.push(s.slice(from, i));
      from = i + 1;
    }
  }
  out.push(s.slice(from));
  return out;
}

/** The plugin's agents, by their files in `agents/` beside `scripts/`, sorted: a new agent needs no edit here. */
export function pluginAgents(dir = join(dirname(fileURLToPath(import.meta.url)), "..", "agents")) {
  try {
    return readdirSync(dir)
      .filter((name) => name.endsWith(".md"))
      .map((name) => basename(name, ".md"))
      .sort();
  } catch {
    return [];
  }
}

/**
 * The remote's default branch (`origin/HEAD`), else "main". With
 * `checkedOut`, when the file is written (`plans init`): in the folder's own
 * repository with no remote at all, the branch checked out (a new
 * repository's too, before its first commit), since it is the only one
 * there is. Never at run time, where the branch checked out is a batch's.
 */
export function defaultBranch(root, { checkedOut = false } = {}) {
  const git = (...args) => {
    try {
      return execFileSync("git", args, {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      return "";
    }
  };
  const remoteDefault = git("symbolic-ref", "--short", "refs/remotes/origin/HEAD").replace(
    /^origin\//,
    "",
  );
  if (remoteDefault) return remoteDefault;
  if (checkedOut && existsSync(join(root, ".git")) && !git("remote"))
    return git("symbolic-ref", "--short", "HEAD") || "main";
  return "main";
}

/**
 * **The checkout a folder belongs to** (decisions.md#executors-in-worktrees):
 * for a linked worktree, whose `.git` is a file whose `gitdir:` line ends
 * `/.git/worktrees/<name>`, the folder before that `/.git/`; else the folder
 * itself, a checkout, a submodule (whose `gitdir:` is under `.git/modules/`)
 * or no repository alike. One small file read, no process. A repository made
 * with a separate git folder records nowhere where its checkout is, and `git
 * worktree list` names the git folder for it; so a `gitdir:` folder holding a
 * `commondir` file is a linked worktree's, and a worktree at
 * `<checkout>/.claude/worktrees/<name>`, where the queue makes them, belongs
 * to that checkout when the checkout's `.git` names the same git folder. Any
 * other gives the folder itself.
 */
export function checkoutOf(dir) {
  let text = "";
  try {
    text = readFileSync(join(dir, ".git"), "utf8");
  } catch {
    // A folder `.git`, or none: the folder is its own.
    return dir;
  }
  const gitdir = /^gitdir:\s*(.+?)\s*$/m.exec(text)?.[1];
  if (!gitdir) return dir;
  const match = /^(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(resolve(dir, gitdir));
  if (match) return match[1];
  const parent = /^(.*)[\\/]\.claude[\\/]worktrees[\\/][^\\/]+$/.exec(resolve(dir))?.[1];
  if (!parent) return dir;
  try {
    const own = resolve(dir, gitdir);
    const common = resolve(own, readFileSync(join(own, "commondir"), "utf8").trim());
    const named = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(join(parent, ".git"), "utf8"))?.[1];
    return named && realpathSync(resolve(parent, named)) === realpathSync(common) ? parent : dir;
  } catch {
    // No `commondir`, no checkout `.git` file, or a folder gone: the folder's own.
    return dir;
  }
}

/**
 * `{ name, branch, run, land, ui, sensitive, areas, catalogue, inherits, tools, mcp, deny, executors, capped,
 * resources, second, written, local, assistant, projects, senders, machines, form, reuse, daily, trial, timezone, labels, reports, reviews, body, pullRequests, people, found }` for the project
 * at `root`: the name defaults to the directory's, the branch to the
 * remote's default (else main; `plans init` writes the branch checked out
 * in a repository with no remote), `run`, `ui` and `catalogue` to none, `land` to
 * "push" ("pull-request" when the frontmatter says so: the executor opens a
 * pull request to the branch instead of pushing it), `form` to "full"
 * ("compact" when the frontmatter says so: one chat, no queue),
 * `pullRequests` to "" (the text under the body's `## Pull requests`: how
 * the project's plans group into pull requests), `people` to [] (the
 * logins in backticks under the body's `## People`, by `peopleOf`).
 *
 * `assistant` ("paseo" when Paseo runs the assistant chat, else ""),
 * `projects`, `senders` and `machines` are the private file's alone, but that
 * the projects this machine names are added to the first two
 * (decisions.md#machine-approved-once), `machine: true` on such a one of
 * `projects`, where the file has no line of its own for the name; and each key of
 * `LOCAL_TOO` is the private file's whole value when the key is written
 * there (decisions.md#private-project-file). `local` says what came of it:
 * `found`, the file is there; `bare`, its text has no frontmatter;
 * `unread`, its lines the parser could not read; `uses`, the `LOCAL_TOO` keys taken from it;
 * `unknown`, its keys it does not take; `left`, the `MOVED` keys the
 * project file still has, which are not read.
 */
export function project(root) {
  let text = "";
  const checkout = checkoutOf(root);
  // A linked worktree without its own project file reads the checkout's
  // (decisions.md#executors-in-worktrees): an executor's tree is the
  // project's, at another commit.
  for (const dir of new Set([root, checkout]))
    try {
      text = readFileSync(join(dir, PROJECT_FILE), "utf8");
      break;
    } catch {
      // No project file here: the next, then the defaults.
    }
  const { values: front, unread } = readFrontmatter(text);
  // The main checkout's, since a worktree holds no file git ignores.
  let own = null;
  try {
    own = readFileSync(join(checkout, LOCAL_FILE), "utf8").replace(/\r\n/g, "\n");
  } catch {
    // No private file: no key of one.
  }
  const { values: mine, unread: mineUnread } = readFrontmatter(own ?? "");
  const uses = LOCAL_TOO.filter((key) => Object.hasOwn(mine, key));
  const { timezone, executors, reuse, daily, mcp } = Object.fromEntries(
    LOCAL_TOO.map((key) => [key, uses.includes(key) ? mine[key] : front[key]]),
  );
  const cap = executorsCap();
  const name = typeof front.name === "string" && front.name ? front.name : basename(root);
  // The projects this machine names, but this one, under a key of the private
  // file that has no line for them: a line by hand wins, even a wrong one.
  const links = machineLinks().filter((one) => one.name !== name);
  const linksBeside = (written) => {
    const byHand = new Set(mapValues(written).map(([one]) => one));
    return links.filter((one) => !byHand.has(one.name));
  };
  const siblings = [
    ...projectsOf(mine.projects),
    ...linksBeside(mine.projects).map((one) => ({
      ...{ name: one.name, at: one.address, kind: "address", machine: true },
      ...(one.fetch ? { fetch: true } : {}),
    })),
  ];
  // One the machine names to fetch at, and a line by hand here only posts to,
  // sends this project nothing: it would open a listener on a machine with no
  // address (decisions.md#machine-fetches).
  const sends = (one) =>
    !one.fetch || siblings.some(({ name, fetch }) => name === one.name && fetch);
  // A map where a list belongs is no list.
  const list = (value) =>
    Array.isArray(value) ? value : typeof value === "string" && value ? [value] : [];
  // The remote's default is asked of git only when a caller reads the branch:
  // every hook reads `found`, in every session.
  let branch = typeof front.branch === "string" && front.branch ? front.branch : null;
  const body = text.replace(/^---\n[\s\S]*?\n---\n?/, "");
  return {
    name,
    get branch() {
      branch ??= defaultBranch(root);
      return branch;
    },
    run: typeof front.run === "string" ? front.run : "",
    land: front.land === "pull-request" ? "pull-request" : "push",
    ui: list(front.ui),
    // The path globs where a change of any size gets every review, such as a
    // schema or the code that reads or writes people's data
    // (decisions.md#reviews-by-size).
    sensitive: list(front.sensitive),
    // The path globs of the project's areas, whose small plans one executor
    // builds together (decisions.md#plans-built-together); none, and every plan
    // is built alone.
    areas: Array.isArray(front.areas) ? front.areas : [],
    // A directory or one `.md` file; `inherits` the catalogues it overrides
    // by id, farthest first; `tools` the tool names (regular expressions)
    // whose calls change what a person sees; `mcp` the MCP configs every chat
    // here gets, from `plans chat` or `plans start`.
    catalogue: typeof front.catalogue === "string" ? front.catalogue : "",
    inherits: list(front.inherits),
    tools: list(front.tools),
    mcp: list(mcp),
    // `deny`: the MCP tool names (regular expressions) an agent here may
    // never call, by agent; a flat list under the key names no agent.
    deny:
      front.deny && typeof front.deny === "object" && !Array.isArray(front.deny)
        ? Object.fromEntries(
            Object.entries(front.deny).map(([agent, patterns]) => [agent, list(patterns)]),
          )
        : {},
    // The keys as written, each from the file it was read from, and the
    // project file's lines the parser could not read, for `plans check`.
    written: {
      deny: front.deny,
      executors,
      resources: front.resources,
      second: front[SECOND_OPTION],
      daily,
      trial: front.trial,
      labels: front.labels,
      areas: front.areas,
      reports: front.reports,
      timezone,
      assistant: mine.assistant,
      projects: mine.projects,
      senders: mine.senders,
      machines: mine.machines,
      unread,
    },
    local: {
      found: own !== null,
      // Text with no frontmatter round it, so none of it is read.
      bare: Boolean(own?.trim()) && !/^---\n([\s\S]*?\n)?---/.test(own),
      unread: mineUnread,
      uses,
      unknown: Object.keys(mine).filter((key) => ![...LOCAL_ONLY, ...LOCAL_TOO].includes(key)),
      left: MOVED.filter((key) => Object.hasOwn(front, key)),
    },
    // How many executors build at once, each in its own worktree: a whole
    // number, 1 by default, and no more than this machine's `executors`
    // option; `capped` is the number written when the option lowers it, else 0.
    executors: Math.min(executorsOf(executors), cap || Infinity),
    capped: cap && cap < executorsOf(executors) ? executorsOf(executors) : 0,
    // How many executors run each heavy step at once, by the resource's
    // name (decisions.md#resource-slots): `plans hold` takes a slot.
    resources: resourcesOf(front.resources),
    // How a heavy command runs on the machine's second machine, and what comes
    // back (decisions.md#second-machine): `{ run, back }`, or null.
    second: secondOf(front[SECOND_OPTION]),
    form: front.form === "compact" ? "compact" : "full",
    // The context, in tokens, above which a finished session retires, by
    // agent and by whether the work waiting is related to its own.
    reuse: reuseOf(reuse),
    // The prompt the queue gives the assistant chat once a day
    // (decisions.md#daily-prompt): `{ prompt, at, minutes }`, or null.
    daily: dailyOf(daily),
    // The review a trial leaves out of some builds by lot, and its last day
    // (decisions.md#worth-by-trial): `{ part, until }`, or null.
    trial: trialOf(front.trial),
    // The owner's time zone, which dates the day's fixes
    // (decisions.md#owners-day): an IANA name, or "" for the machine's clock.
    timezone: timezoneOf(timezone),
    // The prompt the assistant chat is given for each label, when the
    // repository's own workflow writes on an issue carrying it
    // (decisions.md#label-prompt): `[{ label, prompt }]`.
    labels: labelPromptsOf(front.labels),
    // The prompt the assistant chat is given when a job writes a file one of
    // the paths matches (decisions.md#report-prompt): `{ prompt, paths }`, or
    // null.
    reports: reportsOf(front.reports),
    // The app that runs the assistant chat in place of the Claude app
    // (decisions.md#assistant-in-paseo).
    assistant: mine.assistant === "paseo" ? "paseo" : "",
    // Where each sibling project's queue takes a message, and whose messages
    // this project's listener takes (decisions.md#sibling-projects).
    projects: siblings,
    senders: Object.assign(
      sendersOf(mine.senders),
      Object.fromEntries(
        linksBeside(mine.senders)
          .filter(sends)
          .map((one) => [one.name, one.key]),
      ),
    ),
    // The machines whose every project this one takes messages from and sends
    // to (decisions.md#machine-approved-once).
    machines: machinesOf(mine.machines),
    // The reviews before a push: all four in the full form, the result
    // review where a plan asks for it, none in the compact form, unless the
    // project names its own (decisions.md#result-review).
    reviews: front.reviews
      ? list(front.reviews)
      : front.form === "compact"
        ? []
        : ["plan", "code-review", "codex", "result"],
    body,
    // How plans group into pull requests is the project's rule, read by
    // whoever writes a `Lands` line (decisions.md#pull-requests-heading).
    pullRequests: (
      /^## Pull requests[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(body)?.[1] ?? ""
    ).trim(),
    // Whose comments on GitHub are events wherever they are written
    // (decisions.md#people-act-on-github).
    people: peopleOf(body),
    found: Boolean(text),
  };
}

/**
 * The GitHub logins the body's `## People` gives, as CODEOWNERS writes
 * them: every span in backticks under the heading, up to the next `## ` or
 * the end, that is a login whole (an optional `@`, a letter or digit, then
 * up to 38 letters, digits, hyphens or underscores), lower-cased, each
 * once, in the order written; [] with no heading. A word in backticks that
 * is no person reads as a login and does no harm: an event still needs it
 * to be the author of a comment, with write access.
 */
export function peopleOf(body) {
  const under = /^## People[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(body)?.[1] ?? "";
  const logins = [...under.matchAll(/`@?([A-Za-z\d][\w-]{0,38})`/g)].map((one) =>
    one[1].toLowerCase(),
  );
  return [...new Set(logins)];
}

/**
 * A key's value as written, for one that takes a single value: a list's items
 * joined, and a map, which has no text of its own, "a map".
 */
export function valueWords(value) {
  if (Array.isArray(value)) return value.join(" ").trim();
  return value && typeof value === "object" ? "a map" : String(value ?? "").trim();
}

/** The `executors` key as a whole number of 1 or more; 1 when absent or no such number. */
export function executorsOf(value) {
  const n = /^\d+$/.test(valueWords(value)) ? Number(valueWords(value)) : 0;
  return n >= 1 ? n : 1;
}

/** A resource's name, as `plans hold` takes it and its files are named. */
export const RESOURCE_NAME = /^[a-z0-9-]+$/;

/** The plugin's own resource, one slot: whose command runs on the second machine. */
export const SECOND_RESOURCE = "second-machine";

/**
 * The `resources` key as a map of a name to its slots, a whole number of 1 or
 * more each; a value that is no such number is left out, which `plans check`
 * says, and the name then has one slot as any name the file does not give.
 * `machine` is left out whatever its value: the machine's slots are every
 * project's, set by the machine's plugin option `machine_slots`, so no project
 * file changes them (decisions.md#machine-slot); so is `second-machine`, the
 * plugin's own, which `plans check` says.
 */
export function resourcesOf(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([name, written]) => {
      const one = slotsWritten(written);
      return !["machine", SECOND_RESOURCE].includes(name) &&
        RESOURCE_NAME.test(name) &&
        /^[1-9][0-9]*$/.test(one)
        ? [[name, Number(one)]]
        : [];
    }),
  );
}

/** A `resources` value as written: the parser gives a nested key's value as a list; a map is "". */
export function slotsWritten(value) {
  if (Array.isArray(value)) return value.join(" ").trim();
  return typeof value === "object" && value ? "" : String(value ?? "").trim();
}

/**
 * **The ceiling while a project has no history**
 * (decisions.md#reuse-check-cheap): the context, in tokens, above which a
 * finished session retires rather than take the next plan or brief, used
 * while the project has under five sessions of the agent. With history the
 * queue works the ceiling out where a kept session and a fresh one cost the
 * same over a job of T turns:
 *
 *     C = (S + R) x (1 + w / (T x r))
 *
 * S the agent's fresh start here (its median first-turn context), R the
 * tokens the waiting work shares with the chat, w the one-hour cache write
 * and r the cache read a million tokens (Fable 5.1 $20 and $0.25, Opus 5.5 $8
 * and $0.20, read), never over 480k. The defaults are the owner's.
 */
export const REUSE_DEFAULT = Object.freeze({
  executor: 200_000,
  planner: 160_000,
  assistant: 180_000,
});

/**
 * The `reuse` key as `{ executor, planner, assistant }`: one number sets the
 * executor's and the planner's; a map sets each it names, each missing one
 * the default. A value that is no number above zero is the default. The
 * assistant's is its chat's auto-compact window, above which a chat started
 * without one is replaced by a copy with it (decisions.md#one-chat), until
 * five of its compactions are measured (decisions.md#compaction-window).
 */
function reuseOf(value) {
  const number = (one) => {
    const n = Number(Array.isArray(one) ? one[0] : one);
    return n > 0 ? n : 0;
  };
  const one = typeof value === "string" ? number(value) : 0;
  if (one) return { executor: one, planner: one, assistant: REUSE_DEFAULT.assistant };
  const map = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    executor: number(map.executor) || REUSE_DEFAULT.executor,
    planner: number(map.planner) || REUSE_DEFAULT.planner,
    assistant: number(map.assistant) || REUSE_DEFAULT.assistant,
  };
}

/** The time of day a `daily` prompt is given when its key gives none, by the machine's clock. */
export const DAILY_AT = "07:00";

/**
 * The `daily` key as `{ prompt, at, minutes }` (decisions.md#daily-prompt):
 * a non-empty string is the prompt, given at `DAILY_AT`; a map gives its
 * `prompt` and `at`, each a one-item list from the parser. `at` is `hh:mm`
 * (`6:30` read as `06:30`), `minutes` since midnight; an `at` that is no time
 * of day is `DAILY_AT`, which `plans check` says. Null with no prompt.
 */
export function dailyOf(value) {
  const text = (one) => (Array.isArray(one) ? one.join(" ") : String(one ?? "")).trim();
  const map = value && typeof value === "object" && !Array.isArray(value) ? value : null;
  const prompt = map ? text(map.prompt) : typeof value === "string" ? value.trim() : "";
  if (!prompt) return null;
  const time = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(map ? text(map.at) : "");
  const [hours, mins] = time ? [Number(time[1]), Number(time[2])] : DAILY_AT.split(":").map(Number);
  return {
    prompt,
    at: `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`,
    minutes: hours * 60 + mins,
  };
}

/**
 * The `trial` key as `{ part, until }` (decisions.md#worth-by-trial):
 * `<code-review | codex> until <yyyy-mm-dd>`, the review a trial leaves out
 * of some builds by lot and the trial's last day, a day of the calendar.
 * Null for anything else, which `plans check` says.
 *
 * Only these two are ever left out, never the plan review, the project's
 * checks, suites and `run`, a result review a plan asks for, nor the cold
 * readers.
 */
export function trialOf(value) {
  const text = (Array.isArray(value) ? value.join(" ") : String(value ?? "")).trim();
  const m = /^(code-review|codex)\s+until\s+(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  const [year, month, day] = [Number(m[2]), Number(m[3]), Number(m[4])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { part: m[1], until: `${m[2]}-${m[3]}-${m[4]}` };
}

/**
 * The `timezone` key (decisions.md#owners-day): the IANA name as written
 * when this machine knows it (`Intl.DateTimeFormat` takes it), else "", the
 * machine's own clock, which `plans check` says.
 */
export function timezoneOf(value) {
  const name = valueWords(value);
  if (!name) return "";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return name;
  } catch {
    return "";
  }
}

/**
 * The `labels` key as `[{ label, prompt }]`, in the file's order
 * (decisions.md#label-prompt): from a map of a label to its prompt, `label`
 * the name lower-cased, as GitHub tells labels apart by more than case,
 * `prompt` the name's items joined by a space and trimmed; a label with no
 * prompt is left out, which `plans check` says. `[]` for anything that is no
 * map.
 */
export function labelPromptsOf(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(value).flatMap(([label, items]) => {
    const prompt = (Array.isArray(items) ? items.join(" ") : String(items ?? "")).trim();
    return prompt ? [{ label: label.toLowerCase(), prompt }] : [];
  });
}

/**
 * Whether a `reports` path is one inside the checkout: not empty, not
 * beginning with `/`, and with no `..` segment.
 */
export function reportPathFits(path) {
  return Boolean(path) && !path.startsWith("/") && !path.split("/").includes("..");
}

/**
 * The `reports` key as `{ prompt, paths }` (decisions.md#report-prompt): from
 * a map only, `prompt` its items joined by a space and trimmed, `paths` each
 * item trimmed, one that is empty, begins with `/` or has a `..` segment left
 * out, which `plans check` says. Null with no prompt or no path left.
 */
export function reportsOf(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const items = (one) => (Array.isArray(one) ? one : one === undefined ? [] : [String(one)]);
  const prompt = items(value.prompt).join(" ").trim();
  const paths = items(value.paths)
    .map((one) => String(one).trim())
    .filter(reportPathFits);
  return prompt && paths.length ? { prompt, paths } : null;
}

/**
 * The `second_machine` key as `{ run, back }` (decisions.md#second-machine):
 * from a map only, `run` its items joined by a space, `back` its rsync
 * patterns, none when left out. Null with no `run`, which `plans check` says.
 */
export function secondOf(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const run = (value.run || []).join(" ").trim();
  // `./out/` is a path from the worktree's folder, which rsync writes `/out/`.
  const back = (value.back || [])
    .map((one) => one.trim().replace(/^\.\//, "/"))
    .filter((one) => /[^/]/.test(one));
  return run ? { run, back } : null;
}

/** A map's one value per name, as the frontmatter gives `name: item`. */
function mapValues(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(value).map(([name, items]) => [
    name,
    String((Array.isArray(items) ? items[0] : items) ?? "").trim(),
  ]);
}

/**
 * The `projects` key as `[{ name, at, kind }]`, in the file's order
 * (decisions.md#sibling-projects): `kind` "path" for a value that begins
 * with `/`, a checkout on this machine, and "address" for one that begins
 * with `http://` or `https://`, its queue's listener. **Two values are for a
 * project with no address** (decisions.md#messages-fetched): an address
 * followed by the word `fetch` has `fetch: true`, where this project fetches
 * its own messages, and the word `fetches` alone is `kind` "fetch", a project
 * that fetches its messages here. Any other value is left out, and `plans
 * check` says it.
 */
export function projectsOf(value) {
  return mapValues(value).flatMap(([name, at]) => {
    if (at.startsWith("/")) return [{ name, at, kind: "path" }];
    if (at === "fetches") return [{ name, at: "", kind: "fetch" }];
    if (isAddress(at)) return [{ name, at, kind: "address" }];
    const [address, word, ...more] = at.split(/\s+/);
    return isAddress(address) && word === "fetch" && !more.length
      ? [{ name, at: address, kind: "address", fetch: true }]
      : [];
  });
}

/**
 * The `senders` key as a map of a project's name to its public key, as
 * `plans send --key` prints it: a key that does not load as an Ed25519
 * public key is left out, and `plans check` says it.
 */
export function sendersOf(value) {
  const out = Object.create(null);
  for (const [name, key] of mapValues(value)) if (publicKeyOf(key)) out[name] = key;
  return out;
}

/**
 * The `machines` key as `[{ name, key, address }]`, in the file's order
 * (decisions.md#machine-approved-once): a machine's public key and the
 * address of its webhook, as `plans machine` prints the line there. **The word
 * `fetches` in the address's place** is a machine with no address, whose
 * projects fetch their messages here (decisions.md#machine-fetches): `address`
 * is "" and `fetches` true. Any other value is left out, and `plans check`
 * says it.
 */
export function machinesOf(value) {
  return mapValues(value).flatMap(([name, line]) => {
    const [key, address, ...more] = line.split(/\s+/);
    if (more.length || !publicKeyOf(key)) return [];
    if (address === "fetches") return [{ name, key, address: "", fetches: true }];
    return isAddress(address ?? "") ? [{ name, key, address }] : [];
  });
}

/** What `plans check` says of the three keys (decisions.md#sibling-projects, #machine-approved-once). */
export function siblingFaults(projects, senders, machines) {
  const listed = new Set(machinesOf(machines).map((one) => one.name));
  const kept = new Set(projectsOf(projects).map((one) => one.name));
  const keys = sendersOf(senders);
  return [
    ...mapValues(projects)
      .filter(([name]) => !kept.has(name))
      .map(
        ([name]) =>
          `projects: ${name}'s value is none of a path that begins with /, an address that begins with http:// or https://, such an address followed by the word fetch, and the word fetches.`,
      ),
    ...mapValues(senders)
      .filter(([name]) => !Object.hasOwn(keys, name))
      .map(
        ([name]) =>
          `senders: ${name}'s value is not a public key in the form plans send --key prints.`,
      ),
    ...mapValues(machines)
      .filter(([name]) => !listed.has(name))
      .map(
        ([name]) =>
          `machines: ${name}'s value is not a machine's public key followed by the address of its webhook, or by the word fetches for a machine with no address, as plans machine prints the line.`,
      ),
  ];
}

/** The starter file `plans init` writes, for a project with none. */
export function starter(root) {
  return `---
name: ${basename(root)}
branch: ${defaultBranch(root, { checkedOut: true })}
# run: checks.yml        the workflow that does what the local checks cannot (a deploy), read after a push straight to the branch; omit when CI only repeats them
# land: pull-request    a pull request per topic, and one more for each day's small fixes (once that day's pull request is merged, the day's later small fixes get a new pull request); omit to push everything
# timezone: Europe/Madrid   the project owner's time zone, by its name in the IANA time zone database: the day a small fix belongs to, and the date in the title of that day's pull request, are that zone's; omit to use the machine's clock
# ui:                    paths a user sees: before an agent edits one, the agent is shown the design decisions recorded for that path, kept where the catalogue line below says; omit for none
#   - "src/components/**"
# catalogue: docs/patterns   the design catalogue, the record of the design decisions agents follow: a directory or one file; omit for none
# inherits:              catalogues this one overrides by id, farthest first
#   - ../.claude/decisions
# tools:                 tool names whose calls change what a person sees
#   - "mcp__server__write_.*"
# mcp:                   MCP configs every chat here gets (plans chat, plans start)
#   - .mcp/server.json
# deny:                  MCP tools an agent here may never call, by agent (regular expressions)
#   assistant:
#     - "mcp__server__write_.*"
# form: compact          one chat decides and builds; omit for the full queue
# executors: 2  # how many executors build at once, each in its own worktree; omit for one; a machine's plugin option executors may lower it there
# resources:                # heavy steps that only so many executors may run at once; a step takes a slot with plans hold
#   browser: 1
# second_machine:           # a heavy command (plans hold machine) may run on the machine's second machine (its option second_machine) while this machine is busy; omit and every command runs here
#   run: bash scripts/second-machine.sh   # run on the second machine, in the copy of the worktree, which has no .git, with the heavy command as its arguments; it makes the copy ready, runs the command and exits with its code, or with 75 to have the command run on this machine instead
#   back:                   # what a run writes there that is copied back into the worktree, as rsync patterns
#     - "test-results/"
# reuse: 200000 # the context above which a finished session retires while this project has under five sessions of the agent: one number, or a map of executor and planner; with history the queue works the ceiling out from this project's transcripts; a map's assistant is the assistant chat's auto-compact window, 180000 when the map gives none, until five of its compactions are measured, then the queue works the window out from them
# daily: /file-reports   a prompt the assistant chat is given once a day, at 07:00 by the machine's clock; or a map of prompt and at (hh:mm)
# labels:                for each label named under it, a prompt the assistant chat is given when one of the repository's own GitHub Actions workflows (github-actions[bot]) opens an issue with that label already on it, or comments on an open issue that has it; needs land: pull-request and a "## Issues" heading in this file
#   tests-failed: /plan-failures
# reports:                  # when a file that one of the paths matches is written or rewritten, such as the report of a job that runs for hours, the assistant chat is told and does what the prompt line below says; the queue looks every five minutes
#   prompt: /read-report
#   paths:
#     - "runs/**/report.md"
# projects, senders and machines (plans send, plans machine) are one person's setup: they go in .claude/workflow.local.md, which git ignores, and timezone, executors, reuse, daily and mcp may go there too
# reviews:               the reviews before a push, any of plan, code-review, codex, result or a plugin skill. With no reviews key: plan, code-review, codex and result; the result review runs only where the plan asks for it by a line beginning "Result review:", and of the other three a small build runs the plan review alone
#   - code-review
# sensitive:             path globs where a change of any size gets every review, such as a schema or the code that reads or writes people's data
#   - "prisma/**"
# trial: code-review until 2027-01-31   leave the code review out, at random, of half of the builds of 31 to 300 changed lines that touch no sensitive path, until that day; write codex in place of code-review to leave out Codex's review, by a model that is not Claude; plans worth says what the trial showed
---

# This project's part of the workflow

## Before a build

What a fresh branch needs before the first edit: installs, generated code.

## While working

Which tests to run for one change, and how.

## Before the push

The screenshots, checks and suites, in order, once per batch.

## After the push

What to watch once the push is in: the run, the deploy.

## Pull requests

How plans group into pull requests, when \`land: pull-request\` is on:
related plans share one, or a pull request per topic; omit the heading
to let each plan's author decide.

## Reading

Which tools read code and docs here, if the project has a rule.
`;
}

/**
 * **The queue's kinds of file**, its deferrals: `<kind>.deferred` in a
 * project's `.claude/` for each (`plan-queue.mjs` reads, pauses and re-arms
 * every one), with `executor.<n>.lock`, `executor.pause` and the agents'
 * `executor.<pid>.started` and `planner.<pid>.started` under the same names. A kind
 * here is a deferral; `QUEUE_IGNORES` keeps all of their files out of git.
 */
export const QUEUE_KINDS = ["executor", "planner", "asking", "handed"];

/**
 * What git must not see in a project's `.claude/`: the queue's own files,
 * one line per kind, and the folder of worktrees, which is Claude Code's
 * (its worktree tool, a subagent's `isolation: worktree`), not a kind.
 */
export const QUEUE_IGNORES = [
  ...QUEUE_KINDS.map((kind) => `.claude/${kind}.*`),
  // An assistant chat's start writes `assistant.<pid>.started`; it has no deferral.
  ".claude/assistant.*",
  ".claude/worktrees/",
  // The project's app's token.
  ".claude/app-token.*",
  // What GitHub's webhook brought, and its listener
  // (decisions.md#github-webhook).
  ".claude/github-*",
  ".claude/webhook.*",
  // The refresh plans the owner was told of
  // (decisions.md#merge-refreshes-the-rest).
  ".claude/refreshes.*",
  // The old hand-over file's record, which nothing writes since 28 November
  // and a project may still hold (decisions.md#one-chat).
  ".claude/handover.*",
  // The weekly token review and its guards (decisions.md#token-review).
  ".claude/tokens.*",
  // The record of every build and the Follows lines it reads
  // (decisions.md#worth-by-trial).
  ".claude/builds.*",
  ".claude/follows.*",
  // The timer of the look for chats on a permission prompt, and its guards
  // (decisions.md#prompt-never-waits).
  ".claude/prompts.*",
  // The pairs of twins the assistant was told of, and their guard
  // (decisions.md#twins).
  ".claude/twins.*",
  // The agent a plain chat opens as (`sessionAgent`): Claude Code keeps the
  // file out of git only when it creates it itself.
  ".claude/settings.local.json",
  // Each agent's own settings, a person's as the local ones are
  // (decisions.md#settings-by-agent); never a pattern, since `settings.json`
  // is the project's to track.
  ".claude/settings.executor.json",
  ".claude/settings.planner.json",
  ".claude/settings.assistant.json",
  ".claude/settings.maker.json",
  // One person's setup for the project, theirs alone
  // (decisions.md#private-project-file).
  ".claude/workflow.local.md",
  // The messages between projects (decisions.md#another-projects-chat):
  // those waiting to be handed over and their timer, this project's private
  // key, the messages taken, which of them the assistant chat was told, and
  // the machine each project was last heard from.
  ".claude/outbox/",
  ".claude/outbox-timer.json",
  ".claude/message-key.pem",
  ".claude/inbox-told.json",
  ".claude/message-routes.*",
  // The messages fetched (decisions.md#messages-fetched): how the last fetch
  // at each project went, its timer, and when each project last asked here.
  ".claude/message-fetch.*",
  "plans/inbox/",
];

/**
 * The `QUEUE_IGNORES` lines whose paths git does not ignore yet in the
 * checkout at `cwd`, by any rule of the project's (`.claude/worktrees`
 * without the slash, or `.claude/` whole, counts); null outside a repository.
 */
function unignoredLines(cwd) {
  // A path each line ignores: a file of the kind, or one in the folder.
  const sample = (line) => (line.endsWith("/") ? `${line}x` : line.replace("*", "x"));
  const ignored = spawnSync("git", ["check-ignore", "--no-index", ...QUEUE_IGNORES.map(sample)], {
    cwd,
    encoding: "utf8",
    timeout: 10_000,
  });
  // 0: some are ignored, 1: none are; anything else is no repository.
  if (ignored.status !== 0 && ignored.status !== 1) return null;
  const seen = new Set(ignored.stdout.split("\n").map((line) => line.trim()));
  return QUEUE_IGNORES.filter((line) => !seen.has(sample(line)));
}

/**
 * **A project set up earlier learns a new kind of file**: the
 * `QUEUE_IGNORES` lines git does not ignore yet in the checkout at `cwd`
 * go into the repository's `.git/info/exclude`, which git reads and never
 * tracks, so the line leaves the checkout clean. "Added <lines> to
 * .git/info/exclude." or "" (nothing missing, or not a repository).
 */
export function ignoreQueueFiles(cwd) {
  const run = (args) => spawnSync("git", args, { cwd, encoding: "utf8", timeout: 10_000 });
  const unignored = unignoredLines(cwd);
  if (!unignored?.length) return "";
  const where = run(["rev-parse", "--git-path", "info/exclude"]);
  if (where.status !== 0) return "";
  const file = resolve(cwd, where.stdout.trim());
  try {
    mkdirSync(dirname(file), { recursive: true });
    let text = "";
    try {
      text = readFileSync(file, "utf8");
    } catch {
      // No exclude file yet.
    }
    // A line there already that git still does not honour is overridden by
    // the project's own rule (a `!.claude/**` in its .gitignore): written
    // once, never again.
    const missing = unignored.filter((line) => !text.split("\n").includes(line));
    if (!missing.length) return "";
    writeFileSync(
      file,
      `${text}${text && !text.endsWith("\n") ? "\n" : ""}${missing.join("\n")}\n`,
    );
    return `Added ${missing.join(", ")} to .git/info/exclude.`;
  } catch {
    return "";
  }
}

/** Writes the starter file, or says why not. One line either way. */
export function init(root) {
  const file = join(root, PROJECT_FILE);
  if (existsSync(file)) return `${PROJECT_FILE} exists already; edit it instead.`;
  mkdirSync(join(root, ".claude"), { recursive: true });
  writeFileSync(file, starter(root));
  // The lock, the pause, the deferrals and Claude Code's worktrees stay out
  // of git, or a clean start finds them; a line the project ignores another
  // way is not written twice.
  const ignore = join(root, ".gitignore");
  let text = "";
  try {
    text = readFileSync(ignore, "utf8");
  } catch {
    // No .gitignore yet.
  }
  const missing = (unignoredLines(root) ?? QUEUE_IGNORES).filter(
    (line) => !text.split("\n").includes(line),
  );
  if (missing.length)
    writeFileSync(
      ignore,
      `${text}${text && !text.endsWith("\n") ? "\n" : ""}${missing.join("\n")}\n`,
    );
  return `Wrote ${PROJECT_FILE}: fill in each heading for this project.`;
}

/** The project's own local settings, each person's and git-ignored, where `sessionAgent` writes. */
const LOCAL_SETTINGS = join(".claude", "settings.local.json");

/** The permission modes Paseo's `--mode` takes for a Claude Code chat. */
const PASEO_MODES = ["plan", "default", "acceptEdits", "auto", "bypassPermissions"];

/**
 * What the assistant chat is started with in Paseo
 * (decisions.md#assistant-in-paseo): `agent`, the first one named by the
 * checkout's local, the project's shared and the person's own settings, in
 * that order, as Claude Code reads them, else ""; `mode`, the
 * `permissions.defaultMode` a chat here starts in, the last of the user's,
 * the project's and the local settings that gives one, "default" when Paseo
 * has no such mode or none gives it.
 * Claude Code takes `auto` and `bypassPermissions` from the user's settings
 * alone, so a repository cannot give itself either; `--mode` would, so they
 * are passed over in the project's two files here too.
 */
export function paseoStart(root, { userSettings = USER_SETTINGS } = {}) {
  const project = [LOCAL_SETTINGS, join(".claude", "settings.json")].map((file) =>
    readJson(join(root, file)),
  );
  const user = readJson(userSettings);
  const modeIn = (settings) => settings?.permissions?.defaultMode;
  const mode =
    project.map(modeIn).find((one) => one && !["auto", "bypassPermissions"].includes(one)) ||
    modeIn(user);
  return {
    // `""` names none, as in `sessionAgent`.
    agent:
      [...project, user].map((one) => one?.agent).find((one) => one && typeof one === "string") ||
      "",
    mode: PASEO_MODES.includes(mode) ? mode : "default",
  };
}

/**
 * **A project's chats open as its agent, from the project's own settings**
 * (docs/workflow.md, "The project file"; decisions.md#chats-open-as-the-agent):
 * the plugin sets none, since Claude Code deprecated a plugin's `agent`
 * setting (2.1.323). The agent wanted is `<plugin>:maker` with `form:
 * compact`, else `<plugin>:assistant`, as `plans chat` picks it. Read from the
 * top-level `agent` of the project's local settings, its shared settings and
 * the user settings, each absent or unreadable counting as none:
 *
 * - the local file names the other of the plugin's two: rewritten ("moved");
 * - it names any other agent, or none while the shared file or else the user
 *   settings name an agent that is not the plugin's: left alone, since that
 *   agent is somebody's own and outranked the plugin's default before;
 * - it names none, and the shared file or else the user settings name the
 *   one wanted: left alone, since that one applies already;
 * - otherwise, no file naming one or the one that applies being the
 *   plugin's other (copied there by hand after Claude Code's deprecation
 *   notice, the plugin's default and no choice of somebody's): written into
 *   the local file, which outranks both ("set").
 *
 * The local file's other keys stay in their order, `agent` added last or
 * changed in place, written beside it and renamed. One there that is no JSON
 * object, or one git tracks, is left as it is: a write would dirty the
 * checkout under an executor. `ignoreQueueFiles` runs before the write, and
 * nothing is written where git still would not ignore the file, so it is
 * never an untracked one of the checkout. `{ agent, did }`, `did`
 * "", "set" or "moved"; the path taken at nearly every start, the key already
 * right, reads files and starts no process.
 */
export function sessionAgent(
  root,
  { form = "full", userSettings = USER_SETTINGS, plugin = PLUGIN } = {},
) {
  const agent = `${plugin}:${form === "compact" ? "maker" : "assistant"}`;
  const ours = [`${plugin}:assistant`, `${plugin}:maker`];
  const read = (file) => {
    try {
      return { there: true, value: JSON.parse(readFileSync(file, "utf8")) };
    } catch (error) {
      return { there: error?.code !== "ENOENT", value: undefined };
    }
  };
  const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  const named = (value) =>
    isObject(value) && typeof value.agent === "string" && value.agent ? value.agent : "";
  const file = join(root, LOCAL_SETTINGS);
  const local = read(file);
  if (local.there && !isObject(local.value)) return { agent, did: "" };
  const settings = local.value ?? {};
  const now = named(settings);
  if (now === agent) return { agent, did: "" };
  // An agent named that is neither of the plugin's two is somebody's own; a
  // key with no name in it (`""`, `null`) names none.
  if (now && !ours.includes(now)) return { agent, did: "" };
  // The shared file outranks the user settings, as in Claude Code
  // (decisions.md#chats-open-as-the-agent, decision checked by the
  // assistant).
  const applies =
    now ||
    named(read(join(root, ".claude", "settings.json")).value) ||
    named(read(userSettings).value);
  if (applies === agent || (applies && !ours.includes(applies))) return { agent, did: "" };
  const tracked = spawnSync("git", ["ls-files", "--error-unmatch", "--", LOCAL_SETTINGS], {
    cwd: root,
    stdio: "ignore",
    timeout: 10_000,
  });
  if (tracked.status === 0) return { agent, did: "" };
  ignoreQueueFiles(root);
  // A project rule that overrides the exclude line (`!.claude/**`), or an
  // exclude file that cannot be written, leaves the file unignored: no write,
  // or it is an untracked file anyone's `git add .` takes. Outside a
  // repository (128) there is no checkout to dirty.
  const ignored = spawnSync("git", ["check-ignore", "-q", "--no-index", "--", LOCAL_SETTINGS], {
    cwd: root,
    stdio: "ignore",
    timeout: 10_000,
  });
  if (ignored.status === 1) return { agent, did: "" };
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, `${JSON.stringify({ ...settings, agent }, null, 2)}\n`);
    renameSync(temporary, file);
  } catch (error) {
    // No temporary file is left in the checkout, where nothing ignores it.
    rmSync(temporary, { force: true });
    throw error;
  }
  return { agent, did: now ? "moved" : "set" };
}
