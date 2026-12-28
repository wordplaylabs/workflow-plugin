// **What people write on GitHub reaches the queue on its own**
// (decisions.md#github-webhook): the app's webhook posts each event to
// `plans webhook` on the container, which checks its signature, keeps it
// in `.claude/github-inbox/`, and turns it into the queue's events;
// `plans github` reads what a container that was down missed, into the
// same events. This file is the pure part and the listener; what is done
// with an event is `plan-queue.mjs`'s. `node:` modules only.
import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { MONTHS } from "./chat-logs.mjs";

/**
 * **A delivery is GitHub's when its signature says so** (GitHub's
 * "Validating webhook deliveries"): `X-Hub-Signature-256` is `sha256=` and
 * the HMAC SHA-256 of the raw body under the secret, in hex, compared in
 * constant time. A missing header, a legacy `sha1=` one or no secret is no.
 */
export function verifyDelivery(secret, rawBody, signatureHeader) {
  if (!secret || typeof signatureHeader !== "string" || !signatureHeader.startsWith("sha256="))
    return false;
  const expected = Buffer.from(
    `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`,
  );
  const given = Buffer.from(signatureHeader);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The labels of an issue or a pull request, by name. */
export const labelsOf = (thing) =>
  (thing?.labels || []).map((label) => label?.name || label).filter(Boolean);

/**
 * **The events the webhook reads**, `event` as GitHub sends it in
 * `X-GitHub-Event` and `label` as the app's settings name it, in the order
 * the lines that set up the app give them: `noAppWords` and `noSecretWords`
 * build their list from this, and a test ties it to `itemsOfDelivery`'s
 * branches.
 */
export const WEBHOOK_EVENTS = Object.freeze([
  { event: "issues", label: "Issues" },
  { event: "issue_comment", label: "Issue comment" },
  { event: "pull_request", label: "Pull request" },
  { event: "pull_request_review", label: "Pull request review" },
  { event: "pull_request_review_comment", label: "Pull request review comment" },
  { event: "workflow_run", label: "Workflow run" },
]);

/**
 * **The words of the box in the app's offer** (decisions.md#people-act-on-github):
 * `github.md` gives the same words, `- [ ] Yes, plan and build it`, and a test
 * ties the two.
 */
export const OFFER_BOX = "Yes, plan and build it";

/**
 * **The offer's box in a text**: its line, the indent taken off, when a line
 * is a list item whose box is one of `marks` followed by `OFFER_BOX`; `""`
 * with none.
 */
function boxLine(text, marks) {
  for (const raw of String(text || "").split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (marks.some((mark) => line === `- [${mark}] ${OFFER_BOX}`)) return line;
  }
  return "";
}

/** The offer's box ticked in a text, `- [x] Yes, plan and build it`, or `""`. */
export const tickedLine = (text) => boxLine(text, ["x", "X"]);

/**
 * **Whether a text holds the offer's box, and ticked**: `"ticked"` when a line
 * is a list item ticked (`- [x] ` or `- [X] `, after any indent) followed by
 * `OFFER_BOX`, else `"open"` when a line is that item with `- [ ] `, else `""`.
 */
export function offerBox(text = "") {
  if (tickedLine(text)) return "ticked";
  return boxLine(text, [" "]) ? "open" : "";
}

/**
 * **A delivery as the queue's items**, one shape for a delivery and for
 * `plans github`'s read: `{ deliveryId, kind, number, title, labels, state,
 * author, at, text, url, merged, pull, label, head, id }`, `state` the issue's
 * or pull request's as GitHub sends it (`open`, `closed`; a read's items
 * carry none, being of open issues), `id` GitHub's
 * `node_id` of a comment, a review or an inline comment, `kind` one of `opened`
 * (an issue), `labeled`, `comment`, `ticked` (the offer's box ticked in an
 * issue's comment, `author` who ticked and `of` who wrote the comment, `text`
 * the ticked line), `review`, `closed` (a pull request), `undrafted` (a
 * draft pull request marked ready for review, `author` who marked it) and
 * `failed` (a run that failed on a pull request, with `workflow`, `run` and
 * `sha`), `pull` true on a pull request; a `closed` and an `undrafted` one
 * have `base` and `fork` too. An event the queue takes nothing
 * from is no item, and no edit of a comment but that tick is one.
 */
export function itemsOfDelivery(event, payload = {}, deliveryId = "") {
  const issue = payload.issue;
  const pr = payload.pull_request;
  const base = (thing, pull) => ({
    deliveryId,
    number: thing?.number || 0,
    title: thing?.title || "",
    labels: labelsOf(thing),
    state: thing?.state || "",
    url: thing?.html_url || "",
    pull,
  });
  if (event === "issues" && issue && !issue.pull_request) {
    if (payload.action === "opened")
      return [
        {
          ...base(issue, false),
          kind: "opened",
          author: issue.user?.login || "",
          at: issue.created_at || "",
          text: issue.body || "",
        },
      ];
    if (payload.action === "labeled")
      return [
        {
          ...base(issue, false),
          kind: "labeled",
          label: payload.label?.name || "",
          author: payload.sender?.login || "",
          at: issue.updated_at || "",
          text: "",
        },
      ];
    return [];
  }
  if (event === "issue_comment" && payload.action === "created" && issue)
    return [
      {
        ...base(issue, Boolean(issue.pull_request)),
        kind: "comment",
        id: payload.comment?.node_id || "",
        author: payload.comment?.user?.login || "",
        at: payload.comment?.created_at || "",
        text: payload.comment?.body || "",
        url: payload.comment?.html_url || issue.html_url || "",
      },
    ];
  // **A tick of the offer's box is the one edit read**
  // (decisions.md#github-webhook): GitHub saves it as an edit of the comment,
  // by the delivery's sender.
  if (
    event === "issue_comment" &&
    payload.action === "edited" &&
    issue &&
    !issue.pull_request &&
    offerBox(payload.changes?.body?.from) === "open" &&
    offerBox(payload.comment?.body) === "ticked"
  ) {
    return [
      {
        ...base(issue, false),
        kind: "ticked",
        id: payload.comment.node_id || "",
        author: payload.sender?.login || "",
        of: payload.comment.user?.login || "",
        at: payload.comment.updated_at || "",
        text: tickedLine(payload.comment.body),
        url: payload.comment.html_url || issue.html_url || "",
      },
    ];
  }
  if (
    (event === "pull_request_review" && payload.action === "submitted") ||
    (event === "pull_request_review_comment" && payload.action === "created")
  ) {
    const said = payload.review || payload.comment || {};
    return [
      {
        ...base(pr, true),
        head: pr?.head?.ref || "",
        kind: "review",
        id: said.node_id || "",
        author: said.user?.login || "",
        at: said.submitted_at || said.created_at || "",
        text: said.body || "",
        url: said.html_url || pr?.html_url || "",
      },
    ];
  }
  // **A failed run is an item** (decisions.md#github-webhook): `completed`
  // comes whatever the outcome, so only the failing conclusions, on a branch
  // of this repository, a fork's branch may share a name. Whatever set it
  // off, a push to the branch as much as the pull request: a run is judged by
  // its pull request, in `githubEvents`, and one on a branch with no pull
  // request of the queue's own is no event (decisions.md#github-webhook).
  if (event === "workflow_run" && payload.action === "completed") {
    const run = payload.workflow_run;
    if (
      !run ||
      !FAILED_CONCLUSIONS.includes(run.conclusion) ||
      !run.head_repository?.full_name ||
      run.head_repository.full_name !== payload.repository?.full_name
    )
      return [];
    return [
      {
        deliveryId,
        kind: "failed",
        pull: true,
        // Empty on some runs: the queue fills it from the head branch.
        number: run.pull_requests?.[0]?.number || 0,
        head: run.head_branch || "",
        title: run.display_title || "",
        labels: [],
        url: run.html_url || "",
        at: run.updated_at || "",
        text: "",
        author: run.triggering_actor?.login || run.actor?.login || "",
        workflow: run.name || "",
        run: run.id,
        attempt: run.run_attempt || 1,
        sha: String(run.head_sha || "").slice(0, 8),
      },
    ];
  }
  // Closed, or a draft marked ready for review: the two actions read of a
  // pull request (decisions.md#merge-refreshes-the-rest).
  const undrafted = payload.action === "ready_for_review";
  if (event === "pull_request" && (payload.action === "closed" || undrafted) && pr)
    return [
      {
        ...base(pr, true),
        head: pr.head?.ref || "",
        base: pr.base?.ref || "",
        // From a fork: its head names a branch of another repository, and a
        // fork deleted since leaves `head.repo` null.
        fork:
          pr.head?.repo === null ||
          Boolean(
            pr.head?.repo?.full_name &&
            pr.base?.repo?.full_name &&
            pr.head.repo.full_name !== pr.base.repo.full_name,
          ),
        ...(undrafted
          ? { kind: "undrafted", at: pr.updated_at || "" }
          : {
              kind: "closed",
              merged: Boolean(pr.merged),
              at: pr.merged_at || pr.closed_at || "",
            }),
        author: payload.sender?.login || "",
        text: pr.body || "",
      },
    ];
  return [];
}

/**
 * **The conclusions that make a check failed**, in the webhook and the Stop
 * hook alike (decisions.md#github-webhook): `cancelled` was superseded by a
 * later push or stopped by a person, `action_required` waits on a person,
 * on the pull request's page, and only GitHub sets `stale`; none is
 * anybody's to fix.
 */
export const FAILED_CONCLUSIONS = ["failure", "timed_out", "startup_failure"];

/**
 * **Whether a delivery is kept** (decisions.md#merge-refreshes-the-rest):
 * only an event the webhook reads, whose body is JSON and makes an item; an
 * event the queue takes nothing from (Workflow job, a run not yet
 * completed, a pull request pushed to) is answered and not kept.
 */
export function keeps(event, rawBody) {
  if (!WEBHOOK_EVENTS.some((one) => one.event === event)) return false;
  try {
    // A body of `null` or a shape the parser trips on is kept nothing of, and
    // never stops the listener.
    return itemsOfDelivery(event, JSON.parse(rawBody) || {}).length > 0;
  } catch {
    return false;
  }
}

/**
 * **The issues a pull request closes** (decisions.md#closes-its-issues): the
 * numbers of the whole `Closes #<n>.` lines and of an older `For #<n>.` line
 * above the description's first `## ` heading, where the template puts them,
 * outside a fenced block or an HTML comment, the full stop optional, in order,
 * each once; `[]` with none. Lines end in `\n`, `\r\n` or `\r`. A fence and an
 * HTML comment are told as GitHub's page tells them (CommonMark's fenced code,
 * HTML blocks and raw HTML): a `<!--` first on its line hides every line up to
 * the one holding `-->`; one further along a line hides only what its own
 * paragraph closes, and is plain text when the paragraph ends first; a heading
 * is told on the line as written, outside a fence or a block comment; a fence
 * closes only at its mark alone on a line, and a four-space line is code only
 * when no paragraph or list item runs on into it. `<!-->` and `<!--->` are
 * empty comments, and a backslash before a `<!--` or a backtick makes it text.
 * The limits are in the entry.
 */
export function closesOf(text = "") {
  const numbers = [];
  const lines = String(text).split(/\r\n?|\n/);
  // The open fence: its mark, whether a block quote holds it, and the content
  // indent of the list item that does, 0 with none.
  let fence = null;
  let comment = false;
  let list = false;
  // The content indent of the open list's last item.
  let indent = 0;
  const read = (line) => {
    const m = /^(?:Closes|For) #(\d+)\.?[ \t]*$/.exec(line);
    if (m && !numbers.includes(Number(m[1]))) numbers.push(Number(m[1]));
  };
  // A line with up to `n` leading spaces taken off.
  const dedent = (raw, n) => raw.replace(new RegExp(`^ {0,${n}}`), "");
  // The line as its innermost container holds it, for telling a fence: block
  // quote markers or an item's marker taken off, or in a list the item's indent.
  const inner = (raw) => {
    const quote = QUOTES.exec(raw);
    if (quote) return raw.slice(quote[0].length);
    const item = ITEM_MARK.exec(raw);
    if (item) return raw.slice(item[1].length + Math.min(item[2].length, 1));
    return list ? dedent(raw, indent) : raw;
  };
  // Whether a line starts something a paragraph does not run on into: a line
  // in a block quote continues the quote's paragraph unless what it holds is
  // blank or starts something.
  const starts = (raw, quoted) => {
    if (BLANK.test(raw)) return true;
    if (quoted && QUOTES.test(raw)) {
      const rest = raw.replace(QUOTES, "");
      return BLANK.test(rest) || (!INDENTED.test(rest) && interrupts(rest, false));
    }
    return (
      (list || !INDENTED.test(raw)) &&
      (QUOTES.test(raw) || interrupts(raw, list) || (list && OPENS_FENCE.test(inner(raw))))
    );
  };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (fence) {
      // A fence ends with the block quote or the list item that holds it.
      const ended = fence.quoted
        ? !QUOTES.test(raw)
        : fence.indent > 0 && !BLANK.test(raw) && !raw.startsWith(" ".repeat(fence.indent));
      if (!ended) {
        const line = fence.quoted ? raw.replace(QUOTES, "") : dedent(raw, fence.indent);
        const mark = CLOSES_FENCE.exec(line)?.[1];
        if (mark && mark[0] === fence.mark[0] && mark.length >= fence.mark.length) fence = null;
        continue;
      }
      fence = null;
    }
    if (comment) {
      read(outsideComments(raw).trimStart());
      continue;
    }
    if (BLANK.test(raw)) continue;
    // A list runs from an item's line to a line indented by less than two spaces.
    const item = !BREAK.test(raw) && ITEM_MARK.exec(raw);
    if (item) {
      list = true;
      const spaces = item[2].length;
      indent = item[1].length + (spaces >= 1 && spaces <= 4 ? spaces : 1);
    } else if (!/^(?: {2}|\t)/.test(raw)) list = false;
    if (INDENTED.test(raw) && !list) continue;
    if (BREAK.test(raw)) continue;
    const mark = OPENS_FENCE.exec(inner(raw));
    if (mark) {
      fence = { mark: mark[1] || mark[2], quoted: QUOTES.test(raw), indent: list ? indent : 0 };
      continue;
    }
    if (OPENS_COMMENT.test(raw)) {
      read(outsideComments(raw).trimStart());
      continue;
    }
    if (/^ {0,3}## /.test(raw)) break;
    if (HEADING.test(raw)) continue;
    // A paragraph: this line and every one it runs on into, read as one text;
    // a line of `=` or `-` under it makes it a heading and is taken with it.
    const quoted = QUOTES.test(raw);
    let end = i + 1;
    while (end < lines.length && !starts(lines[end], quoted)) end++;
    for (const line of withoutInlineComments(lines.slice(i, end).join("\n")).split("\n"))
      read(line);
    const under = lines[end] ?? "";
    i = SETEXT.test(quoted && QUOTES.test(under) ? under.replace(QUOTES, "") : under)
      ? end
      : end - 1;
  }
  return numbers;

  // A block comment's line with its comments taken out, raw HTML with no code
  // spans; `comment` stays set when one runs on.
  function outsideComments(raw) {
    let line = "";
    let rest = raw;
    for (;;) {
      if (comment) {
        const end = rest.indexOf("-->");
        if (end < 0) return line;
        comment = false;
        rest = rest.slice(end + 3);
      }
      const start = rest.indexOf("<!--");
      if (start < 0) return line + rest;
      line += rest.slice(0, start);
      rest = rest.slice(start + 4);
      const empty = /^-?>/.exec(rest);
      if (empty) rest = rest.slice(empty[0].length);
      else comment = true;
    }
  }
}

/** A blank line: nothing but spaces and tabs, a no-break space being text. */
const BLANK = /^[ \t]*$/;
/** A fence opens: three or more backticks with no backtick after them, or tildes. */
const OPENS_FENCE = /^ {0,3}(?:(`{3,})[^`]*|(~{3,}).*)$/;
/** A fence closes: its mark alone on its line. */
const CLOSES_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
/** A block comment opens: `<!--` first on its line, after block quote and list item markers. */
const OPENS_COMMENT = /^[ \t]*(?:(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t]))[ \t]*)*<!--/;
/** A list item's marker and the spaces after it. */
const ITEM_MARK = /^( {0,3}(?:[-+*]|\d{1,9}[.)]))((?:[ \t]+|$))/;
/** A list item that may interrupt a paragraph outside a list: one with text, numbered 1 if numbered. */
const FIRST_ITEM = /^ {0,3}(?:[-+*]|0*1[.)])[ \t]+[^ \t]/;
const HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
/** A thematic break. */
const BREAK = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|(?:-[ \t]*){3,})$/;
/** A heading's underline, under a paragraph. */
const SETEXT = /^ {0,3}(?:=+|-+)[ \t]*$/;
/** An HTML block that may interrupt a paragraph (CommonMark's kinds 1 and 6). */
const OPENS_HTML =
  /^ {0,3}<(?:(?:pre|script|style|textarea)(?:[ \t>]|$)|\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[ \t>]|\/>|$))/i;
/** The block quote markers a line starts with. */
const QUOTES = /^(?: {0,3}>[ \t]?)+/;
const INDENTED = /^(?: {4}| {0,3}\t)/;

/** Whether a line, outside a quote's own markers, interrupts a paragraph; `inList` lets any item. */
function interrupts(line, inList) {
  return (
    OPENS_FENCE.test(line) ||
    OPENS_COMMENT.test(line) ||
    OPENS_HTML.test(line) ||
    HEADING.test(line) ||
    BREAK.test(line) ||
    SETEXT.test(line) ||
    (inList ? ITEM_MARK : FIRST_ITEM).test(line)
  );
}

/**
 * A paragraph with the comments that open and close inside it taken out, read
 * left to right as CommonMark does: a code span first when its backticks come
 * first, its line ends made spaces, and a `<!--` the paragraph never closes
 * left as the text it is. A backslash escapes the `<` or the backtick after it,
 * outside a span; inside one it is text. The backtick runs and comment openings
 * are found once, so a long description of unmatched ones is not searched again
 * for each.
 */
function withoutInlineComments(text) {
  const marks = [...text.matchAll(/`+|<!--/g)];
  // Each length's backtick runs, by their place in `marks`, and how far a
  // search for a closing run has come in each, so no run is passed twice.
  const runs = new Map();
  const passed = new Map();
  marks.forEach(([mark], k) => {
    if (mark === "<!--") return;
    if (!runs.has(mark.length)) runs.set(mark.length, []);
    runs.get(mark.length).push(k);
  });
  let out = "";
  let at = 0;
  let open = false;
  for (let k = 0; k < marks.length; k++) {
    let from = marks[k].index;
    // Inside a span or a comment already taken.
    if (from < at) continue;
    let mark = marks[k][0];
    let slash = from;
    while (slash > at && text[slash - 1] === "\\") slash--;
    if ((from - slash) % 2) {
      if (mark === "<!--" || mark.length === 1) continue;
      from += 1;
      mark = mark.slice(1);
    }
    const to = from + mark.length;
    if (mark === "<!--") {
      const empty = /^-?>/.exec(text.slice(to, to + 2));
      // Once no `-->` is ahead, none is for a later `<!--` either.
      const close = empty ? to + empty[0].length : open ? -1 : text.indexOf("-->", to) + 3;
      if (!empty && close < 3) {
        open = true;
        continue;
      }
      out += text.slice(at, from);
      at = close;
      continue;
    }
    const same = runs.get(mark.length) || [];
    let p = passed.get(mark.length) || 0;
    while (p < same.length && same[p] <= k) p++;
    passed.set(mark.length, p);
    if (p === same.length) continue;
    const end = marks[same[p]].index + mark.length;
    out += text.slice(at, from) + text.slice(from, end).replace(/\n/g, " ");
    at = end;
  }
  return out + text.slice(at);
}

/**
 * An empty seen file; `items` holds GitHub's ids of the comments and reviews
 * seen, and `opened:<n>` for an issue's opening, newest last; `labeledAt` the
 * time each `labeled` key was last told.
 */
export const NOTHING_SEEN = Object.freeze({
  deliveries: [],
  items: [],
  permissions: {},
  labeled: [],
  labeledAt: {},
  runs: [],
  merges: [],
  readAt: "",
});

/**
 * **The name a repository's own GitHub Actions workflow writes under**, its
 * `GITHUB_TOKEN`'s, which GitHub limits to the repository that holds the
 * workflow (decisions.md#label-prompt).
 */
export const ACTIONS_BOT = "github-actions[bot]";

/** Deliveries kept to tell a redelivery, newest last. */
const DELIVERIES_KEPT = 500;

/**
 * Comments, reviews and openings kept by id, newest last: every one seen
 * since the last read's line, which can be weeks old; past that, a read may
 * note the oldest again.
 */
const ITEMS_KEPT = 5000;

/**
 * **The queue's events from GitHub's items** (decisions.md#github-webhook),
 * pure: `{ events, seen, unjudged }`, each event `{ kind, number, by, at, text, url,
 * title, permission, pull }`, in the items' order. `context` says what the
 * checkout's plans hold: `carried` (the issues a plan or a brief carries),
 * `planned` (a planned plan's issues), `related` (the issues a brief or a
 * plan still to build names on its `Related` line), `own` (the queue's own pull requests),
 * `slug` (the app's), `people` (the logins the project file's **People**
 * gives, lower-cased), `labels` (the labels the project file's `labels` key
 * names, lower-cased) and `issuesOff` (every delivery is marked seen, and only
 * failed runs, merges and drafts marked ready are events). A comment from a person `people` names
 * is an event on any issue and any pull request, a review or an inline
 * comment of theirs when it has words; another writer's only where it
 * mentions the app, on an issue a plan carries or names `Related`
 * (decisions.md#comment-answered) or on the queue's own pull request
 * (decisions.md#people-act-on-github). Kinds: `issue` (an issue opened,
 * unlabelled), `plan` (`status: planning` set on an issue nothing carries),
 * `mention` (`@<slug>` in a comment), `comment` (on an issue), `ticked` (a
 * person `people` names ticked the box of the app's own offer, told once by
 * the comment's id, `ticked:<id>`), `review` (on a
 * pull request), `ready` (`status: ready` on a planned plan's issue), `merged` (a
 * pull request merged, told once by its number, `issues` the ones its
 * description closes, by `closesOf`, whoever wrote it, or `[]` with issues
 * off, with `base` and `head`; nobody is gated, since only a person with write access merges),
 * `undrafted` (a draft of the queue's own, not from a fork, marked ready for
 * review, with `base` and `head`; nobody is gated, since only a person with
 * write access marks one),
 * `failed` (a run that failed on the queue's
 * own pull request, `by` its workflow, with `run` and `sha`), `prompt` (the
 * repository's own workflow, `ACTIONS_BOT`, opened an issue or commented on an
 * open one, not a pull request, carrying a label of `labels`: `label` the
 * first of them in the file's order, no text and no permission;
 * decisions.md#label-prompt). A reader's item,
 * one whose author's permission is not write or admin in `seen.permissions`,
 * and the app's own are never events, but a failed run is nobody's writing and
 * is judged by its pull request alone; a delivery seen is skipped, and so is a
 * comment, a review or an issue's opening seen before, by GitHub's id of it
 * (`seen.items`), whichever of a delivery and a read brought it first. An
 * item whose author's permission is unknown, not a key of
 * `seen.permissions` and not a bot's, is left unseen, its delivery too, so
 * the next read judges it: `unjudged` names those authors, once each. A
 * label is told again when put on after it was last told: `seen.labeledAt`
 * keeps when.
 */
export function githubEvents(seen = NOTHING_SEEN, items = [], context = {}) {
  const carried = new Set(context.carried || []);
  const planned = new Set(context.planned || []);
  const related = new Set(context.related || []);
  const own = new Set(context.own || []);
  const people = new Set((context.people || []).map((login) => login.toLowerCase()));
  const prompted = (context.labels || []).map((label) => label.toLowerCase());
  const slug = context.slug || "";
  const next = {
    ...NOTHING_SEEN,
    ...seen,
    deliveries: [...(seen.deliveries || [])],
    items: [...(seen.items || [])],
    permissions: { ...(seen.permissions || {}) },
    labeled: [...(seen.labeled || [])],
    labeledAt: { ...(seen.labeledAt || {}) },
    runs: [...(seen.runs || [])],
    merges: [...(seen.merges || [])],
  };
  const known = new Set(next.items);
  const events = [];
  const unjudged = new Set();
  for (const item of items) {
    if (item.deliveryId) {
      if (next.deliveries.includes(item.deliveryId)) continue;
      next.deliveries.push(item.deliveryId);
    }
    const merge = item.kind === "closed" && item.merged;
    // With issues off, a delivery is still marked seen, so turning issues on
    // later replays none of it; a failed run, a merge and a draft marked ready
    // are events either way (decisions.md#merge-refreshes-the-rest).
    const undrafted = item.kind === "undrafted";
    if (context.issuesOff && item.kind !== "failed" && !merge && !undrafted) continue;
    if (item.kind === "failed") {
      // **A run is told once, by its id and attempt**, whether a delivery or
      // a read brought it. The app's own pull request is set off by the app:
      // no author gate; one whose number is unknown is nobody's.
      const key = `${item.run}:${item.attempt || 1}`;
      if (next.runs.includes(key) || !item.number) continue;
      if (!own.has(item.number) && !(item.head && own.has(item.head))) continue;
      next.runs.push(key);
      events.push({
        kind: "failed",
        number: item.number,
        by: item.workflow || "",
        at: item.at || "",
        text: "",
        url: item.url || "",
        title: item.title || "",
        run: item.run,
        sha: item.sha || "",
      });
      continue;
    }
    if (merge) {
      // **A merge is told once, by its number**, whether a delivery or a read
      // brought it, and passes no author gate.
      if (next.merges.includes(item.number)) continue;
      next.merges.push(item.number);
      events.push({
        kind: "merged",
        number: item.number,
        issues: context.issuesOff ? [] : closesOf(item.text),
        base: item.base || "",
        head: item.head || "",
        fork: Boolean(item.fork),
        by: item.author || "",
        at: item.at || "",
        url: item.url || "",
        title: item.title || "",
        text: "",
      });
      continue;
    }
    if (undrafted) {
      // **A draft of the queue's own marked ready**, and no other's; a
      // redelivery is told by its delivery id, and no author gate is passed.
      if (item.fork || !(own.has(item.number) || (item.head && own.has(item.head)))) continue;
      events.push({
        kind: "undrafted",
        number: item.number,
        base: item.base || "",
        head: item.head || "",
        by: item.author || "",
        at: item.at || "",
        url: item.url || "",
        title: item.title || "",
        text: "",
      });
      continue;
    }
    // A seen file from before items were kept by id holds a time per issue
    // and pull request: what a read brings from no later than it was told then.
    const before = (item.pull ? seen.pulls : seen.issues)?.[item.number];
    if (!item.deliveryId && before && item.at && item.at <= before) continue;
    // **An item is seen once, by GitHub's id of it**, whichever of a delivery
    // and a read brought it first, before the author gates, so one that was no
    // event when heard is not judged again; an issue's opening by its number.
    // A tick is seen by its comment's id only once a named person's made an
    // event, so one that started nothing does not hide a later one.
    const ticked = item.kind === "ticked";
    const key = itemKey(item);
    if (key && known.has(key)) continue;
    const author = item.author || "";
    // **The repository's own workflow writing on a labelled issue is a
    // prompt** (decisions.md#label-prompt): the one writing of a bot that is
    // an event, judged before any permission, with none of its words.
    const label =
      author === ACTIONS_BOT &&
      (item.kind === "opened" || item.kind === "comment") &&
      !item.pull &&
      item.state !== "closed"
        ? prompted.find((one) => (item.labels || []).some((on) => on.toLowerCase() === one))
        : undefined;
    if (label) {
      if (key) {
        known.add(key);
        next.items.push(key);
      }
      events.push({
        kind: "prompt",
        number: item.number,
        label,
        by: author,
        at: item.at || "",
        url: item.url || "",
        title: item.title || "",
        text: "",
      });
      continue;
    }
    // **An author whose permission is unknown is not judged**
    // (decisions.md#github-webhook): the item stays unseen, its delivery
    // too, for the next read; a bot is no person and is judged as a reader.
    if (
      author &&
      !(slug && author === `${slug}[bot]`) &&
      !author.endsWith("[bot]") &&
      !Object.hasOwn(next.permissions, author)
    ) {
      if (item.deliveryId) next.deliveries = next.deliveries.filter((id) => id !== item.deliveryId);
      unjudged.add(author);
      continue;
    }
    const see = () => {
      if (!key) return;
      known.add(key);
      next.items.push(key);
    };
    if (!ticked) see();
    if (!author || (slug && author === `${slug}[bot]`)) continue;
    const permission = next.permissions[author];
    if (permission !== "write" && permission !== "admin") continue;
    const event = (kind, extra = {}) =>
      events.push({
        kind,
        number: item.number,
        by: author,
        at: item.at || "",
        text: item.text || "",
        url: item.url || "",
        title: item.title || "",
        permission,
        ...extra,
      });
    const mentions = slug && new RegExp(`(^|[^\\w-])@${slug}\\b`, "i").test(item.text || "");
    const ours = own.has(item.number) || Boolean(item.head && own.has(item.head));
    const named = people.has(author.toLowerCase());
    if (item.kind === "opened") {
      // An issue opened with a label is labelled too, and that item is the one that counts.
      if (!item.labels?.length) event("issue");
    } else if (item.kind === "labeled") {
      const key = `${item.number}:${item.label}`;
      // Told already at or after this time: a read's and a delivery's of one
      // putting on are told once.
      if (item.at && next.labeledAt[key] && item.at <= next.labeledAt[key]) continue;
      const once = () => {
        if (!next.labeled.includes(key)) next.labeled.push(key);
        if (item.at && !(next.labeledAt[key] >= item.at)) next.labeledAt[key] = item.at;
      };
      if (item.label === "status: planning" && !carried.has(item.number)) {
        once();
        event("plan");
      } else if (item.label === "status: ready" && planned.has(item.number)) {
        once();
        event("ready");
      }
    } else if (item.kind === "comment") {
      if (mentions) event("mention");
      // A label reads `carried` alone; a comment counts on a `Related` issue too.
      else if (named || (item.pull ? ours : carried.has(item.number) || related.has(item.number)))
        event(item.pull ? "review" : "comment");
    } else if (ticked) {
      // A named person's tick of the app's own offer is their yes.
      if (named && slug && item.of === `${slug}[bot]`) {
        see();
        event("ticked");
      }
    } else if (item.kind === "review") {
      // A review with no words on another person's pull request asks nothing.
      if (ours || (named && (item.text || "").trim())) event(mentions ? "mention" : "review");
    }
  }
  next.deliveries = next.deliveries.slice(-DELIVERIES_KEPT);
  next.runs = next.runs.slice(-DELIVERIES_KEPT);
  next.merges = next.merges.slice(-DELIVERIES_KEPT);
  next.items = next.items.slice(-ITEMS_KEPT);
  return { events, seen: next, unjudged: [...unjudged] };
}

/**
 * **The key an item is seen by** in `seen.items`: `opened:<n>` for an issue's
 * opening, `ticked:<id>` for a tick of the offer's box, GitHub's id otherwise.
 */
export function itemKey(item) {
  if (item.kind === "opened") return `opened:${item.number}`;
  if (item.kind === "ticked") return item.id ? `ticked:${item.id}` : "";
  return item.id || "";
}

/** "3 November 2026 21:58", as the note writes a time. */
function noteTime(at) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} ${hh}:${mm}`;
}

/**
 * **An event as its note** (decisions.md#github-webhook): the heading
 * when the note is new (`first`), the number alone for a `prompt`, then a line of the event and its text
 * as written, indented four spaces.
 */
export function noteFor(event, { first = false } = {}) {
  // A workflow's issue title is its words too: a prompt's note is headed by
  // the number alone (decisions.md#label-prompt).
  const head = !first
    ? ""
    : event.kind === "prompt"
      ? `# GitHub #${event.number}\n\n`
      : `# GitHub #${event.number}: ${event.title}\n\n`;
  const text = (event.text || "")
    .split(/\r\n?|\n/)
    .map((line) => (line.trim() ? `    ${line}` : ""))
    .join("\n")
    .replace(/\n+$/, "");
  // A workflow's writing on a labelled issue: the label, never its words
  // (decisions.md#label-prompt).
  if (event.kind === "prompt")
    return `${head}prompt, ${noteTime(event.at)}, ${event.by} wrote on an issue labelled "${event.label}": ${event.url}\n\n`;
  // A failed run's line names its workflow, run and commit; nobody wrote it.
  if (event.kind === "failed")
    return `${head}failed, ${noteTime(event.at)}, ${event.by} run ${event.run} on ${event.sha}: ${event.url}\n\n`;
  // A pull request stacked on the merged one that was not moved to its base:
  // its number and head, or `closed pull requests not read` in their place
  // when the event has none, the merged one's address, and under it why
  // (decisions.md#stack-retargeted-on-merge).
  if (event.kind === "unretargeted")
    return `${head}unretargeted, ${noteTime(event.at)}, ${event.pull ? `#${event.pull.number} ${event.pull.head}` : "closed pull requests not read"}: ${event.url}\n    ${event.why}\n\n`;
  // An issue a merge did not close, or `linked issues not read` in its place
  // when the event has none: the pull request's address, and under it why
  // (decisions.md#closes-its-issues).
  if (event.kind === "unclosed")
    return `${head}unclosed, ${noteTime(event.at)}, ${event.issue ? `issue #${event.issue}` : "linked issues not read"}: ${event.url}\n    ${event.why}\n\n`;
  // A merge's line names the base and who merged; under it, what it left
  // conflicting, or `conflicts: not read` (decisions.md#merge-refreshes-the-rest).
  if (event.kind === "merged") {
    const conflicts = event.conflicts || {};
    const pulls = (list, login = false) =>
      list.map((one) => `#${one.number} ${one.head}${login ? ` (${one.login})` : ""}`).join(", ");
    const lines = conflicts.unread
      ? ["    conflicts: not read"]
      : [
          conflicts.own?.length ? `    conflicting: ${pulls(conflicts.own)}` : "",
          conflicts.stacked?.length ? `    stacked on it: ${pulls(conflicts.stacked)}` : "",
          conflicts.theirs?.length
            ? `    another person's, left: ${pulls(conflicts.theirs, true)}`
            : "",
        ].filter(Boolean);
    return `${head}merged, ${noteTime(event.at)}, into ${event.base} by ${event.by}: ${event.url}\n${lines.map((line) => `${line}\n`).join("")}\n`;
  }
  // A draft marked ready: who marked it and, under it, by how many commits it
  // is behind its base, or that it was not read
  // (decisions.md#merge-refreshes-the-rest).
  if (event.kind === "undrafted")
    return `${head}undrafted, ${noteTime(event.at)}, by ${event.by}: ${event.url}\n    ${event.behind ? `behind ${event.base}: ${event.behind}` : "behind: not read"}\n\n`;
  return `${head}${event.kind}, ${noteTime(event.at)}, by ${event.by} (${event.permission}): ${event.url}\n${text ? `${text}\n` : ""}\n`;
}

/**
 * **The listener** (decisions.md#github-webhook): every verified POST is
 * `heard()`, kept by `keep(id, event, rawBody)` when the queue takes
 * something from it (`keeps`), and answered 202 before `after()` runs the
 * work, GitHub wanting an answer within ten seconds; one it takes nothing
 * from is answered 202 with nothing kept and no work
 * (decisions.md#merge-refreshes-the-rest); an unverified one is answered
 * 401 with nothing kept, anything but a POST 405. A POST with an
 * `x-workflow-from` header is a message from another project's queue
 * (decisions.md#another-projects-chat), never GitHub's: `message(headers,
 * raw)` gives `{ status, json, after }`, the answer and the work after it, or
 * `{ status, headers, body }`, a message given to the project that asked for it
 * (decisions.md#messages-fetched), or a promise of either, and with no
 * `message` it is answered 401. Every answer
 * `message` gives says `x-workflow-takes: files`, so a sender tells a refusal
 * from a listener from before files (decisions.md#files-beside-a-message). The server, listening on `port`
 * (of `host`, when given).
 */
export function listen({ port, host, secret, keep, heard = () => {}, after = () => {}, message }) {
  const server = createServer((request, response) => {
    if (request.method !== "POST") {
      response.writeHead(405).end();
      return;
    }
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      // GitHub caps a payload at 25 MB.
      if (size > 26_000_000) request.destroy();
      else chunks.push(chunk);
    });
    request.on("end", async () => {
      const raw = Buffer.concat(chunks);
      if (request.headers["x-workflow-from"] !== undefined) {
        let answer = { status: 401 };
        const takes = message ? { "x-workflow-takes": "files" } : {};
        try {
          if (message) answer = await message(request.headers, raw);
        } catch {
          answer = { status: 500 };
        }
        // A message given to the project that asked for it (decisions.md#messages-fetched).
        if (answer.body)
          response
            .writeHead(answer.status, {
              ...takes,
              ...answer.headers,
              "content-type": "application/octet-stream",
            })
            .end(answer.body);
        else if (answer.json)
          response
            .writeHead(answer.status, { ...takes, "content-type": "application/json" })
            .end(JSON.stringify(answer.json));
        else response.writeHead(answer.status, takes).end();
        if (answer.after) setImmediate(answer.after);
        return;
      }
      if (!verifyDelivery(secret, raw, request.headers["x-hub-signature-256"])) {
        response.writeHead(401).end();
        return;
      }
      const id = String(request.headers["x-github-delivery"] || "").replace(/[^\w-]/g, "");
      const event = String(request.headers["x-github-event"] || "");
      const body = raw.toString("utf8");
      const kept = keeps(event, body);
      try {
        heard();
        if (kept) keep(id || `local-${Date.now()}`, event, body);
      } catch {
        response.writeHead(500).end();
        return;
      }
      response.writeHead(202).end();
      if (kept) setImmediate(after);
    });
  });
  if (host) server.listen(port, host);
  else server.listen(port);
  return server;
}
