// The catalogue's readers, shared by the edit-time hook
// (catalogue-context.mjs) and `plans check` (plan-queue.mjs), so both read a
// rule and its tier alike (docs/workflow.md, "The catalogue is the record").
import { existsSync, readdirSync } from "node:fs";
import { basename, join, relative } from "node:path";

/** The `.md` files of a catalogue location, a directory at any depth (its README, the rules for everywhere, among them) or one file. */
export function catalogueFiles(path) {
  if (path.endsWith(".md")) return existsSync(path) ? [{ path, name: basename(path) }] : [];
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith(".md"))
        out.push({ path: full, name: relative(path, full).replaceAll("\\", "/") });
    }
  };
  walk(path);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** A rule's opening: the list item, its id in backticks when it has one, and its bold statement, which holds no `**` of its own. */
const OPENING = /^- (?:`([\w.-]+)` )?\*\*((?:[^*]|\*(?!\*))+?)\*\*\s*/;

/** A product's or a source's name: no parenthesis of its own but a closed one, "Style Guide (2024)". */
const NAME = String.raw`(?:[^()]|\([^()]*\))+?`;

/** A tier and date, as the catalogue writes them (the first project's check). */
const TAG = String.raw`\((?:\p{Lu}[\p{L}'-]+(?: \p{Lu}[\p{L}'-]+)*|as ${NAME} do(?:es)?|per ${NAME}|observed in ${NAME}|the agent's choice), (?:\d{1,2} [A-Z][a-z]+(?: \d{4})?|\d{4}-\d{2}-\d{2})(?:,[^)]*)?\)`;
const TAG_FIRST = new RegExp(`^${TAG}`, "u");
const TAG_LAST = new RegExp(`(${TAG})\\.?\\s*$`, "u");

/**
 * **A rule's tier is read in one of two places**: the tag right after its bold
 * statement, `**Rule.** (Javi) The body.`, or the tag that ends its first
 * paragraph, `**Rule.** The body. (Javi)`. A parenthesis inside the statement
 * ("Per-step (per row) toggle.") or in the middle of the body is never the
 * tier; a closed one inside a source's name is part of it; a struck-through
 * predecessor kept under the rule is history. Returns {id, statement, tag
 * (without its parentheses)}, or null for a rule without its tier and date. The
 * edit-time hook and `plans check` both read the tier here.
 */
export function tierOf(rule) {
  const open = OPENING.exec(rule);
  if (!open) return null;
  const body = rule.slice(open[0].length).split("~~")[0];
  const first = TAG_FIRST.exec(body);
  const last = first ? null : TAG_LAST.exec(body);
  const tag = first ? first[0] : last ? last[1] : "";
  if (!tag) return null;
  return {
    id: open[1] || "",
    statement: open[2],
    tag: tag.slice(1, -1),
  };
}

/**
 * The rules of a catalogue file, the one reader the edit-time hook and
 * `plans check` share: each rule is a list item opening with bold text
 * (an id may come first), read as its first paragraph on one line (its
 * continuation lines, up to a nested item), with its line number. A fenced
 * code block is an example, never a rule. `untiered` keeps those without
 * their tier and date.
 */
export function paragraphs(text) {
  const lines = text.split("\n");
  const items = [];
  let fence = "";
  lines.forEach((line, i) => {
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (open && (!fence || (open[1][0] === fence[0] && open[1].length >= fence.length))) {
      fence = fence ? "" : open[1];
      return;
    }
    // A rule may open with its id in backticks: - `id` **Rule.** (tier, date)
    if (fence || !/^- (?:`[\w.-]+` )?\*\*/.test(line)) return;
    let item = line;
    for (
      let j = i + 1;
      j < lines.length && /^ {2}\S/.test(lines[j]) && !/^ {2}- /.test(lines[j]);
      j++
    )
      item += " " + lines[j].trim();
    items.push({ item, line: i + 1 });
  });
  return items;
}

/** The rules' text alone, without their line numbers. */
const rules = (text) => paragraphs(text).map(({ item }) => item);

export function untiered(text) {
  return rules(text)
    .filter((rule) => !tierOf(rule))
    .map((rule) => rule.slice(2));
}

/** The retired agent's choice tier, and its date. */
const AGENTS_CHOICE = /^the agent's choice, (\d{1,2} [A-Z][a-z]+(?: \d{4})?|\d{4}-\d{2}-\d{2})\b/;

/**
 * **The agent's choice is retired** (docs/workflow.md, "The tier says who
 * may change a rule"): the catalogue holds only well-formed opinions, a
 * person's call or a product or source followed, so every rule of a
 * catalogue file at that tier is listed, reasoned or not. The tag stays in the
 * grammar so the fault can name it: an entry dropped from it would read as
 * one without its tier and date. A rule's tier is read by `tierOf`; a
 * struck-through predecessor kept under it is history. Presence is what a
 * script can check, as Rust's and ESLint's lints do, never whether a
 * detail mattered.
 */
export function agentsChoice(text) {
  return rules(text)
    .filter((rule) => AGENTS_CHOICE.test(tierOf(rule)?.tag ?? ""))
    .map((rule) => rule.slice(2));
}
