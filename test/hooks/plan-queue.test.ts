import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { QUEUE_IGNORES } from "../../plugins/workflow/scripts/project.mjs";
import {
  allowedWhileLocked,
  agentEffort,
  canStart,
  checksVerdict,
  pullThenRun,
  freePlans,
  sessionsOf,
  cutoffEdit,
  endedEdit,
  goneEdit,
  decideStop,
  inThisRepo,
  lockHeldByOther,
  parseDay,
  pathsIn,
  fromOf,
  issueOf,
  firstOf,
  firstUnread,
  readyOf,
  carriesOf,
  carryOf,
  readPlans,
  buildingBy,
  liveId,
  sameSession,
  whoTook,
  resetTime,
  limitLine,
  modelLimit,
  heldLimits,
  fallbackModel,
  fallbackWords,
  limitWait,
  stateOf,
  draftBuilt,
  retiredEdit,
  today,
  unreadPlans,
  TAKEN_LOG,
  writtenAt,
  withoutStatus,
  otherServices,
} from "../../plugins/workflow/scripts/plan-queue.mjs";
import { statusFrom } from "../../plugins/workflow/scripts/statusline.mjs";
import {
  here,
  repo,
  temp,
  g,
  stateFile,
  header,
  fakeClaude,
  withOrigin,
  listIn,
  listWith,
} from "./helpers";

describe("plan-queue", () => {
  const plan = (path: string, extra: object = {}) => ({
    path,
    asks: false,
    ...extra,
  });

  describe("stateOf", () => {
    // plans/queue-reads-iso-dates.md: a plan or brief dated 2026-10-24 is listed.
    it("reads an ISO date like a written one", () => {
      const date = parseDay("24 October 2026");
      expect(stateOf(header("2026-10-24"))).toMatchObject({ state: "ready", date });
      expect(stateOf("# B\n\nBrief for the planner, 2026-10-24.\n")).toMatchObject({
        state: "brief",
        date,
      });
      expect(
        stateOf(`${header("2026-10-24")}## Built, 26 October 2026\n\nCommit 1234abcd.\n`),
      ).toMatchObject({ state: "built", date });
      expect(parseDay("2026-13-01")).toBeNaN();
      // Codex, 26 October: a date that does not parse is not ready.
      expect(stateOf(header("2026-13-01"))).toMatchObject({ state: "old" });
      expect(parseDay("2026-10-26x")).toBeNaN();
    });

    it("reads a brief, a ready plan and one that asks", () => {
      expect(stateOf("# B\n\nBrief for the planner, 24 October 2026.\n")).toMatchObject({
        state: "brief",
        stale: false,
        day: "24 October 2026",
      });
      expect(stateOf(header("24 October 2026"))).toMatchObject({ state: "ready", asks: false });
      const asking = `${header("24 October 2026")}## Decisions for Javi\n\n1. **The shape.** One or two.\n`;
      expect(stateOf(asking)).toMatchObject({ state: "ready", asks: true });
      expect(stateOf(`${asking}\n## Decided, 24 October 2026\n\n- One.\n`)).toMatchObject({
        asks: false,
      });
      expect(stateOf(`${header("24 October 2026")}## Decisions for Javi\n\nNone.\n`)).toMatchObject(
        { asks: false },
      );
    });

    it("reads a Building line as building only while its session lives", () => {
      const text = `${header("24 October 2026")}## Building, 24 October 2026, session abc\n`;
      expect(stateOf(text, { live: ["abc"] })).toMatchObject({ state: "building", session: "abc" });
      expect(stateOf(text, { live: null })).toMatchObject({ state: "building" });
      expect(stateOf(text, { live: ["xyz"] })).toMatchObject({ state: "ready", stale: true });
    });

    // plans/short-session-id-is-live.md: a line may name its session by a
    // unique start of eight characters or more, as git reads a short hash.
    const full = "abcd1234-0000-4000-8000-000000000001";
    const twin = "abcd1234-ffff-4000-8000-000000000002";
    const shortLine = (id: string) =>
      `${header("25 November 2026")}## Building, 25 November 2026, session ${id}\n`;

    it("a Building line naming a live session by its first eight characters is live", () => {
      expect(stateOf(shortLine("abcd1234"), { live: ["other", full] })).toMatchObject({
        state: "building",
        session: full,
      });
      expect(stateOf(shortLine("abcd1234-0000"), { live: [full] })).toMatchObject({
        state: "building",
        session: full,
      });
      expect(liveId("abcd1234", [full])).toBe(full);
    });

    it("a short id two live sessions begin with is nobody's", () => {
      expect(stateOf(shortLine("abcd1234"), { live: [full, twin] })).toMatchObject({
        state: "ready",
        stale: true,
      });
      expect(liveId("abcd1234", [full, twin])).toBe("");
      // The whole id stays its own, whatever else begins like it.
      expect(liveId(full, [full, twin])).toBe(full);
    });

    it("an id under eight characters is never matched", () => {
      expect(stateOf(shortLine("abcd123"), { live: [full] })).toMatchObject({
        state: "ready",
        stale: true,
      });
      expect(liveId("abcd123", [full])).toBe("");
    });

    it("a Planning line naming a live session by a short id is live", () => {
      const brief =
        "# B\n\n## Planning, 25 November 2026, session abcd1234\n\nBrief for the planner, 25 November 2026.\n";
      expect(stateOf(brief, { live: [full] })).toMatchObject({ state: "planning", session: full });
      expect(stateOf(brief, { live: [full, twin] })).toMatchObject({ state: "brief", stale: true });
    });

    it("with the sessions unread, a short id reads as live", () => {
      expect(stateOf(shortLine("abcd1234"), { live: null })).toMatchObject({
        state: "building",
        session: "abcd1234",
      });
      // And is its session's, where the callers compare it with a whole id.
      expect(sameSession("abcd1234", full)).toBe(true);
      expect(sameSession(full, full)).toBe(true);
      expect(sameSession("abcd123", full)).toBe(false);
      expect(sameSession("abcd1234", twin.slice(0, 7))).toBe(false);
    });

    it("a session's own short Building line is its own", () => {
      for (const written of ["abcd1234", "abcd1234-00", full])
        expect(buildingBy(full).test(shortLine(written))).toBe(true);
      for (const written of ["abcd123", "abcd1234-ffff", `${full}9`, "abcd1234x"])
        expect(buildingBy(full).test(shortLine(written))).toBe(false);
      // A session whose id is under eight characters is matched whole only.
      expect(buildingBy("abc").test(shortLine("abc"))).toBe(true);
      expect(buildingBy("abc").test(shortLine("ab"))).toBe(false);
    });

    // plans/dropped-plan-state.md: a plan or a brief dropped on Javi's word.
    it("reads a Dropped section as dropped, before Built, and not in a fenced example", () => {
      const dropped =
        "\n## Dropped, 30 October 2026\n\nDropped on Javi's word: #31 already decides\nit.\n";
      expect(stateOf(`${header("30 October 2026")}${dropped}`)).toMatchObject({
        state: "dropped",
        kind: "Plan only",
        droppedDay: "30 October 2026",
        why: "#31 already decides it",
      });
      expect(stateOf(`# B\n\nBrief for the planner, 30 October 2026.\n${dropped}`)).toMatchObject({
        state: "dropped",
        kind: "Brief",
        why: "#31 already decides it",
      });
      // Nobody writes both; the drop is the last word.
      expect(
        stateOf(
          `${header("30 October 2026")}${dropped}\n## Built, 30 October 2026\n\nCommit 1234abcd.\n`,
        ),
      ).toMatchObject({ state: "dropped" });
      // A plan that shows the section in a fenced example, or a heading that only starts with the word, is not.
      expect(
        stateOf(
          `${header("30 October 2026")}## The section\n\n\`\`\`\n## Dropped, 30 October 2026\n\`\`\`\n`,
        ),
      ).toMatchObject({ state: "ready" });
      // A tilde fence, and a four-backtick one holding three (Codex, 30 October).
      for (const fence of [
        "~~~markdown\n## Dropped, 30 October 2026\n~~~\n",
        "````\n```\n## Dropped, 30 October 2026\n```\n````\n",
      ])
        expect(
          stateOf(`${header("30 October 2026")}## The section\n\n${fence}`),
          fence,
        ).toMatchObject({ state: "ready" });
      expect(stateOf(`${header("30 October 2026")}## Dropped ideas\n\nNone.\n`)).toMatchObject({
        state: "ready",
      });
    });

    it("reads Built with its commit, an old plan, and nothing for a note", () => {
      const built = `${header("24 October 2026")}## Built, 24 October 2026\n\nOn branch x, commit 61c4a812.\n`;
      expect(stateOf(built)).toMatchObject({
        state: "built",
        sha: "61c4a812",
        builtDay: "24 October 2026",
      });
      const named = `${header("24 October 2026")}## Built, 24 October 2026\n\nExecutor [8411646d], commit 0d3505f8.\n`;
      expect(stateOf(named)).toMatchObject({ sha: "0d3505f8" });
      // plans/executor-over-ceiling-hands-on.md, part 4: the commit line, in
      // any case and at seven digits, before a session id later in the section.
      const at = (opening: string, rest = "") =>
        stateOf(`${header("5 November 2026")}## Built, 5 November 2026\n\n${opening}\n${rest}`);
      expect(
        at(
          "Commit 63708ca on branch `x`, pushed to `master` at 15:42.",
          "\n- Both earlier plans' `## Building … session 632d8f1c` lines removed.\n",
        ),
      ).toMatchObject({ sha: "63708ca" });
      expect(at("commit 63708ca8fa6ead31ac3fbabf76d62fc20e1d6418")).toMatchObject({
        sha: "63708ca8",
      });
      expect(at("Pushed to `master` as 744af17 from branch `x`.")).toMatchObject({
        sha: "744af17",
      });
      expect(at("by Docs Executor 3 (session 0858c8cd) as `15829f0`")).toMatchObject({
        sha: "15829f0",
      });
      // Codex, C1: a whole UUID, or one in backticks, is a session id too.
      expect(
        at("Executor (session 0858c8cd-1234-4567-89ab-0123456789ab) pushed as 15829f0."),
      ).toMatchObject({ sha: "15829f0" });
      expect(at("Executor (session `0858c8cd`), run 19123456789, as 15829f0.")).toMatchObject({
        sha: "15829f0",
      });
      expect(at("Executor [0858c8cd-1234-4567-89ab-0123456789ab] as 15829f0.")).toMatchObject({
        sha: "15829f0",
      });
      // /code-review: a bare UUID, a run written "Run:" or as a link, upper
      // case, and the opening's commit before a later merge's.
      expect(at("Executor 3 (0858c8cd-1234-4567-89ab-0123456789ab) pushed 744af17.")).toMatchObject(
        { sha: "744af17" },
      );
      expect(at("Run: 19123456789, pushed as 744af17.")).toMatchObject({ sha: "744af17" });
      expect(
        at("https://github.com/o/r/actions/runs/19123456789 green, pushed as 744af17."),
      ).toMatchObject({ sha: "744af17" });
      expect(at("Commit ABCDEF1 pushed.")).toMatchObject({ sha: "abcdef1" });
      expect(
        at(
          "Pull request #12 (https://github.com/o/r/pull/12) to test from branch x, commit 1234abcd; draft.",
          "\nMerged test 5 November, commit abcdef12: none.\n",
        ),
      ).toMatchObject({ sha: "1234abcd" });
      expect(stateOf(header("20 October 2026"))).toMatchObject({ state: "old" });
      expect(stateOf("# Notes\n\nSome notes.\n")).toBeNull();
    });

    it("reads a handed-over plan, and calls it stuck at six or twice at one step", () => {
      const handed = `${header("24 October 2026")}## Handing over, 24 October 2026\n\nStep in hand: 4\n\nOn branch \`queue-work\`.\n`;
      expect(stateOf(handed)).toMatchObject({
        state: "handed",
        step: "4",
        branch: "queue-work",
        stuck: false,
      });
      const resumed = (steps: string[]) =>
        steps.map((n, i) => `## Resumed, 24 October 2026, session s${i}, at step ${n}\n`).join("");
      expect(stateOf(handed + resumed(["1", "2", "3", "4", "5", "6"]))).toMatchObject({
        stuck: true,
      });
      expect(stateOf(handed + resumed(["1", "2", "3", "4", "5"]))).toMatchObject({ stuck: false });
      expect(stateOf(handed + resumed(["3", "3"]))).toMatchObject({ stuck: true });
      expect(stateOf(handed + resumed(["3", "4"]))).toMatchObject({ stuck: false });
    });

    // plans/handed-plan-stays-in-queue.md: a hand-over written between the
    // title and the header pushed the header past line 12, and the plan fell
    // out of every list.
    const handOver = [
      "## Handing over, 27 October 2026",
      "",
      "Step in hand: 1",
      "",
      "On branch `grip-work`, one work commit.",
      "Done: nothing yet.",
      "In progress: step 1, the store.",
      "What failed: the usage window ran out.",
      "Left: steps 2 to 5.",
      "Specs run: none.",
      "",
      "The task list was in the final message.",
      "Nothing pushed.",
      "",
    ].join("\n");
    const short =
      "Short plan, 27 October 2026, by the assistant with Javi; the executor builds\nit.\n\n## What was asked\n\nA thing.\n";

    it("reads a plan whose long Handing over section sits above its header as handed", () => {
      const text = `# A plan\n\n${handOver}${short}`;
      // The header is past the twelve lines the queue read before.
      expect(text.split("\n").findIndex((line) => line.startsWith("Short plan"))).toBe(15);
      expect(stateOf(text)).toMatchObject({
        state: "handed",
        kind: "Short plan",
        day: "27 October 2026",
        step: "1",
        branch: "grip-work",
      });
    });

    it("reads Building and Resumed lines above the header as building while live, handed once not", () => {
      const resumedHeading = handOver.replace(
        "## Handing over, 27 October 2026",
        "## Resumed, 28 October 2026, session r1, at step 1",
      );
      const text = `# A plan\n\n## Building, 28 October 2026, session abc\n\n${handOver}${resumedHeading}${short}`;
      expect(stateOf(text, { live: ["abc"] })).toMatchObject({
        state: "building",
        session: "abc",
        resumed: ["1"],
      });
      expect(stateOf(text, { live: [] })).toMatchObject({
        state: "handed",
        stale: true,
        step: "1",
      });
    });

    // plans/resumed-plan-is-taken.md: a plan resumed by a live executor was
    // read as ready and handed to a second executor.
    it("reads a plan resumed by a live session as building and offers it to no other executor", () => {
      const id = "5bc16e0d-1111-2222-3333-444444444444";
      const text = `# A plan\n\n## Resumed, 3 December 2026, session ${id}, at step before the push\n\nStep in hand: before the push\n\n${short}`;
      const read = (live: string[]) => ({ path: "plans/a.md", text, ...stateOf(text, { live }) });
      expect(read([id])).toMatchObject({
        state: "building",
        session: id,
        since: "3 December 2026",
      });
      expect(freePlans([read([id])])).toEqual([]);
      // Named by a unique start of eight, as a Building line is.
      const short8 = text.replace(id, id.slice(0, 8));
      expect(stateOf(short8, { live: ["other", id] })).toMatchObject({
        state: "building",
        session: id,
      });
      // The session ended: offered as before.
      expect(read(["other"])).toMatchObject({ state: "ready" });
      expect(freePlans([read(["other"])]).map((p) => p.path)).toEqual(["plans/a.md"]);
      // Handed over again, its old Resumed heading takes nothing, live or not.
      const again = text.replace("## Resumed", `${handOver}## Resumed`);
      expect(stateOf(again, { live: [id] })).toMatchObject({ state: "handed" });
      // A gone builder's Building line hides no live resumer (Codex C1).
      const built = `# A plan\n\n## Building, 2 December 2026, session gone1234\n\n${text.slice("# A plan\n\n".length)}`;
      expect(stateOf(built, { live: [id] })).toMatchObject({ state: "building", session: id });
      // Resumed twice, the newer below the older: the live one takes it (Codex C2).
      const twice = text.replace(
        "Step in hand",
        "## Resumed, 3 December 2026, session later5678, at step 3\n\nStep in hand",
      );
      expect(stateOf(twice, { live: ["later5678"] })).toMatchObject({
        state: "building",
        session: "later5678",
        resumed: ["before", "3"],
      });
      // A fenced example takes nothing (Codex C5).
      const fenced = `${header("24 October 2026")}\n\`\`\`\n## Resumed, 3 December 2026, session ${id}, at step 2\n\`\`\`\n`;
      expect(stateOf(fenced, { live: null })).toMatchObject({ state: "ready" });
      // Ended with plans end --now, a resumed plan is handed over (Codex C3).
      const ended = endedEdit(text, { sessionId: id, day: "3 December 2026" });
      expect(ended).toContain("## Handing over, 3 December 2026, ended with plans end --now");
      expect(stateOf(ended, { live: [id] })).toMatchObject({ state: "handed" });
    });

    // plans/retired-mid-build-hands-over.md: when an executor's "Built" is a
    // draft, a placeholder still in it or no commit named while its Building
    // line stands, then the plan is read as taken or handed over, not built.
    it("reads a draft Built as taken or handed over, never as built", () => {
      const id = "58100000-1111-2222-3333-444444444444";
      const building = `# A plan\n\n## Building, 3 December 2026, session ${id}\n\nPlan only, 3 December 2026, for Javi.\n\n`;
      const placeholder = `${building}## Built, 3 December 2026\n\nPushed to test as commit @@SHA@@.\n`;
      expect(draftBuilt(placeholder)).toBe(true);
      expect(stateOf(placeholder, { live: [id] })).toMatchObject({
        state: "building",
        session: id,
      });
      // No commit named while the Building line stands.
      const unnamed = `${building}## Built, 3 December 2026\n\nThe reviews ran; the commit follows.\n`;
      expect(stateOf(unnamed, { live: [id] })).toMatchObject({ state: "building", session: id });
      // Its session gone, the plan is not built: a start hands it over as gone.
      expect(stateOf(unnamed, { live: [] })).toMatchObject({ state: "ready", stale: true });
      // Handed over by the Stop hook, it reads as handed.
      const handed = retiredEdit(placeholder, {
        sessionId: id,
        branch: "three-ways",
        tree: "executor-2",
        day: "3 December 2026",
      });
      expect(stateOf(handed, { live: [id] })).toMatchObject({
        state: "handed",
        branch: "three-ways",
        tree: "executor-2",
      });
      const noCommit = retiredEdit(unnamed, { sessionId: id, day: "3 December 2026" });
      expect(stateOf(noCommit, { live: [] })).toMatchObject({ state: "handed" });
      // A placeholder reads as a draft even with the Building line out.
      const out = placeholder.replace(/## Building[^\n]*\n\n/, "");
      expect(stateOf(out, { live: [] }).state).not.toBe("built");
      // A Built that names its commit is built, its Building line left or not,
      // and one with its Building line out and no commit (Not pushed) too.
      const named = placeholder.replace("@@SHA@@", "1a2b3c4d");
      expect(draftBuilt(named)).toBe(false);
      expect(stateOf(named, { live: [id] })).toMatchObject({ state: "built", sha: "1a2b3c4d" });
      const notPushed = unnamed
        .replace(/## Building[^\n]*\n\n/, "")
        .replace("The reviews ran; the commit follows.", "Not pushed: gh is missing.");
      expect(stateOf(notPushed, { live: [] })).toMatchObject({ state: "built" });
      const pull = unnamed.replace("The reviews ran", "Pull request #12. The reviews ran");
      expect(stateOf(pull, { live: [id] })).toMatchObject({ state: "built", pr: 12 });
      // The hand-over renames the draft, so the resumer's Resumed heading in
      // place of it leaves the plan taken, not built (Codex C5, /code-review).
      expect(noCommit).toContain('## Draft of "Built", 3 December 2026');
      expect(noCommit).not.toMatch(/^## Built/m);
      const resumer = "58200000-1111-2222-3333-444444444444";
      const resumed = noCommit.replace(
        /^## Handing over[^\n]*/m,
        `## Resumed, 4 December 2026, session ${resumer}, at step 3`,
      );
      expect(stateOf(resumed, { live: [resumer] })).toMatchObject({
        state: "building",
        session: resumer,
      });
      // The resumer's own Built is read, not the draft (/code-review).
      const done = `${handed.replace(/^## Handing over[^\n]*/m, `## Resumed, 4 December 2026, session ${resumer}, at step 3`)}\n## Built, 4 December 2026\n\nPushed to test as commit 9f8e7d6c.\n`;
      expect(stateOf(done, { live: [resumer] })).toMatchObject({ state: "built", sha: "9f8e7d6c" });
      // A placeholder quoted beside the commit named by the word is no draft (/code-review).
      const quoted = `${building}## Built, 3 December 2026\n\nPushed to test as commit 1a2b3c4d. A placeholder (\`@@SHA@@\`) is a draft.\n`;
      expect(stateOf(quoted.replace(/## Building[^\n]*\n\n/, ""), { live: [] })).toMatchObject({
        state: "built",
        sha: "1a2b3c4d",
      });
      // A refresh, a topic, no pull request or a push refused land with no
      // commit to name, and are built with the Building line still in (/code-review).
      for (const line of [
        "Refreshed pull requests #3 and #4.",
        "On topic three-ways, its pull request opens later.",
        "No pull request: the topic's branch is gone.",
        "Not pushed: gh is missing.",
      ])
        expect(
          stateOf(unnamed.replace("The reviews ran; the commit follows.", line), { live: [id] })
            .state,
        ).toBe("built");
      // A stuck plan's "Built" written under its Handing over section is built (Codex C7).
      const stuck = `# A plan\n\n## Handing over, 3 December 2026\n\nStep in hand: 2\n\nPlan only, 3 December 2026, for Javi.\n\n## Built, 3 December 2026\n\nNeeds a decision: this plan was handed over twice at step 2.\n`;
      expect(stateOf(stuck, { live: [] }).state).toBe("built");
      // The planner is not told a draft is built (Codex C8).
      expect(whoTook(placeholder, [{ sessionId: id, name: "Executor 581" }])).toBe(
        "Executor 581 [58100000] on 3 December 2026",
      );
      expect(whoTook(named)).toBe("built, commit 1a2b3c4d");
    });

    it("reads a brief with a Planning line still as a brief, and keeps a plan's Building it", () => {
      const brief =
        "# B\n\n## Planning, 28 October 2026, session p1\n\nBrief for the planner, 28 October 2026.\n";
      expect(stateOf(brief, { live: ["p1"] })).toMatchObject({ state: "planning", session: "p1" });
      expect(stateOf(brief, { live: [] })).toMatchObject({ state: "brief", stale: true });
      // "## Building it" is the plan's own section, not the queue's line.
      expect(withoutStatus(`${header("24 October 2026")}## Building it\n\n1. A step.\n`)).toContain(
        "1. A step.",
      );
    });

    // plans/plans-as-github-issues.md, part 3: a plan with an issue waits for Ready.
    it("reads a plan with an Issue line and no Ready as planned, and with one as ready", () => {
      const planned = `${header("3 November 2026")}Lands: topic t.\nIssue: #12.\n\n## What was asked\n`;
      expect(stateOf(planned)).toMatchObject({ state: "planned", issue: 12 });
      expect(issueOf(planned)).toBe(12);
      const ready = `${planned}\n## Ready, 4 November 2026\n\nReady on GitHub, 4 November.\nKeep the order on the phone (Henry, 4 November, comment on #12)\n`;
      expect(stateOf(ready)).toMatchObject({ state: "ready", issue: 12 });
      expect(readyOf(ready)).toEqual({
        readyDay: "4 November 2026",
        by: "github",
        lines: ["Keep the order on the phone (Henry, 4 November, comment on #12)"],
      });
      expect(
        readyOf(`${planned}\n## Ready, 4 November 2026\n\nReady on Javi's word, 4 November.\n`),
      ).toMatchObject({ by: "owner", lines: [] });
      // A brief carries its issue to the plan.
      expect(
        stateOf("# B\n\nBrief for the planner, 3 November 2026.\n\nIssue: #12.\n"),
      ).toMatchObject({ state: "brief", issue: 12 });
      // In a fenced example it is no line, and a Ready in a fence no section.
      const fenced = `${header("3 November 2026")}\`\`\`\nIssue: #12.\n\`\`\`\n\n## What was asked\n`;
      expect(issueOf(fenced)).toBe(0);
      expect(stateOf(fenced)).toMatchObject({ state: "ready", issue: 0 });
      expect(stateOf(`${planned}\n\`\`\`\n## Ready, 4 November 2026\n\`\`\`\n`)).toMatchObject({
        state: "planned",
      });
      // Built, building and dropped are read before planned.
      expect(stateOf(`${planned}\n## Built, 5 November 2026\n\nCommit 1234abcd.\n`)).toMatchObject({
        state: "built",
      });
    });
  });

  it("finds the paths a plan names, once each, and not inside an address", () => {
    const text =
      "Change `apps/forum/src/x.ts` and packages/editor/src/y.tsx, read docs/editor.md. " +
      "Again `docs/editor.md`; see https://example.org/docs/a.md.";
    expect(pathsIn(text)).toEqual([
      "apps/forum/src/x.ts",
      "packages/editor/src/y.tsx",
      "docs/editor.md",
    ]);
  });

  describe("checksVerdict", () => {
    const run = (status: string, conclusion = "") => ({
      __typename: "CheckRun",
      status,
      conclusion,
    });
    const context = (state: string) => ({ __typename: "StatusContext", state });
    it("is green for no checks and for passing ones", () => {
      expect(checksVerdict([])).toBe("green");
      expect(checksVerdict(null as never)).toBe("green");
      expect(
        checksVerdict([
          run("COMPLETED", "SUCCESS"),
          run("COMPLETED", "NEUTRAL"),
          run("COMPLETED", "SKIPPED"),
          context("SUCCESS"),
        ]),
      ).toBe("green");
    });
    it("is running for a queued or running check and a pending context", () => {
      expect(checksVerdict([run("QUEUED")])).toBe("running");
      expect(checksVerdict([run("COMPLETED", "SUCCESS"), run("IN_PROGRESS")])).toBe("running");
      expect(checksVerdict([context("PENDING")])).toBe("running");
      expect(checksVerdict([context("EXPECTED")])).toBe("running");
    });
    it("is red for a failed check or context, and red beats running", () => {
      for (const conclusion of ["FAILURE", "TIMED_OUT", "STARTUP_FAILURE"])
        expect(checksVerdict([run("COMPLETED", conclusion)]), conclusion).toBe("red");
      expect(checksVerdict([context("ERROR")])).toBe("red");
      expect(checksVerdict([context("FAILURE")])).toBe("red");
      expect(checksVerdict([run("IN_PROGRESS"), run("COMPLETED", "FAILURE")])).toBe("red");
      expect(checksVerdict([context("PENDING"), context("ERROR")])).toBe("red");
    });
    // plans/failed-runs-the-webhook-misses.md, part 3: one meaning of failed, the webhook's.
    it("is green for a cancelled, waiting or stale check: nobody's to fix", () => {
      for (const conclusion of ["CANCELLED", "ACTION_REQUIRED", "STALE"])
        expect(checksVerdict([run("COMPLETED", conclusion)]), conclusion).toBe("green");
    });
  });

  // plans/failed-runs-the-webhook-misses.md, part 4: what no Actions event carries.
  describe("otherServices", () => {
    it("keeps a status context and a check run that is no Actions run, and drops an Actions job", () => {
      const status = { __typename: "StatusContext", state: "FAILURE", context: "ci/external" };
      const app = {
        __typename: "CheckRun",
        status: "COMPLETED",
        conclusion: "FAILURE",
        detailsUrl: "https://app.example.com/checks/12",
      };
      const actions = {
        __typename: "CheckRun",
        status: "COMPLETED",
        conclusion: "FAILURE",
        detailsUrl: "https://github.com/o/r/actions/runs/5/job/6",
      };
      expect(otherServices([status, app, actions])).toEqual([status, app]);
      expect(otherServices(null as never)).toEqual([]);
      expect(checksVerdict(otherServices([actions]))).toBe("green");
    });
  });

  describe("decideStop", () => {
    const failed = { id: 7, status: "completed", conclusion: "failure", onHead: true };

    it("refuses on a red or unfinished run of this push, and ignores another sha", () => {
      expect(decideStop({ run: failed })).toMatchObject({ refuse: true });
      expect(decideStop({ run: failed })!.reason).toContain("(7) is failed");
      // A later turn's first stop refuses again: nothing remembers the run.
      expect(decideStop({ run: failed })).toMatchObject({ refuse: true });
      expect(
        decideStop({ run: { ...failed, status: "in_progress", conclusion: null } })!.reason,
      ).toContain("in progress");
      expect(decideStop({ run: { ...failed, onHead: false } })).toBeNull();
      expect(decideStop({ run: { ...failed, conclusion: "success" } })).toBeNull();
    });

    // plans/executor-never-watches-ci.md, part 4: failed checks only, never running ones.
    it("refuses on a pull request's failed checks with its own words, and lets a continued stop pass", () => {
      const pull = {
        id: "21@61c4a812",
        status: "completed",
        conclusion: "failure",
        onHead: true,
        pull: { number: 21, url: "https://github.com/o/r/pull/21" },
      };
      const first = decideStop({ run: pull });
      expect(first).toMatchObject({ refuse: true, runId: "21@61c4a812" });
      expect(first!.reason).toBe(
        "The checks on pull request #21 (https://github.com/o/r/pull/21) have failed, and no webhook brings that to the assistant here. Read the failed job's log (`gh run view <run id> --log-failed`, the id from `gh pr checks 21 --json link`), fix it and push the branch; the new checks are not waited on.",
      );
      // With a webhook listening, another service's check, in its own words
      // (plans/failed-runs-the-webhook-misses.md, part 4).
      expect(decideStop({ run: { ...pull, pull: { ...pull.pull, other: true } } })!.reason).toBe(
        "A check by another service on pull request #21 (https://github.com/o/r/pull/21) has failed, and the webhook brings only Actions runs to the assistant. Read it (`gh pr checks 21 --json name,state,link`), fix it and push the branch; the new checks are not waited on.",
      );
      // Checks still running are not waited on.
      expect(decideStop({ run: { ...pull, status: "in_progress", conclusion: null } })).toBeNull();
      expect(decideStop({ run: pull, continuing: true, refusedRun: "21@61c4a812" })).toBeNull();
      // Two pull requests not green: both named, and both in the id.
      const two = { ...pull, id: "21@61c4a812,22@0badc0de", pull: { ...pull.pull, also: [22] } };
      expect(decideStop({ run: two })!.reason).toContain(
        " Pull request #22 has failed checks too.",
      );
      const three = { ...two, pull: { ...pull.pull, also: [22, 23] } };
      expect(decideStop({ run: three })!.reason).toContain(
        " Pull requests #22 and #23 have failed checks too.",
      );
      // A project's run on a fix pushed straight rides along, in progress or failed, as before.
      const riding = pullThenRun(pull, {
        id: 9,
        status: "in_progress",
        conclusion: null,
        onHead: true,
        workflow: "Checks",
      });
      expect(decideStop({ run: riding })!.reason).toContain(
        "The Checks run on your push (9) is in progress too: `gh run watch 9 --exit-status`.",
      );
      expect(decideStop({ run: two, continuing: true, refusedRun: "21@61c4a812" })).toMatchObject({
        refuse: true,
      });
      // A push to the branch is a new commit, so a new id, asked about again.
      expect(
        decideStop({
          run: { ...pull, id: "21@0badc0de" },
          continuing: true,
          refusedRun: "21@61c4a812",
        }),
      ).toMatchObject({ refuse: true, runId: "21@0badc0de" });
    });

    // plans/executor-retired-before-deploy-check.md, part 3.
    it("refuses the stop once on a record staged and not committed", () => {
      const words = (paths: string) =>
        `The record of a built plan is staged in this worktree and not committed: ${paths}. Commit it as "<topic>: Built" with the session's attribution and push it, as "After" in the plugin's docs/push.md says; then stop.`;
      expect(decideStop({ staged: ["plans/a.md"] })).toEqual({
        refuse: true,
        told: ["staged:plans/a.md"],
        reason: words("plans/a.md"),
      });
      // Told once: the next stop goes on as it would.
      expect(decideStop({ staged: ["plans/a.md"], told: ["staged:plans/a.md"] })).toBeNull();
      expect(
        decideStop({
          staged: ["plans/a.md"],
          told: ["staged:plans/a.md"],
          waiting: [plan("plans/b.md")],
        }),
      ).toMatchObject({ refuse: true, told: ["plans/b.md"] });
      // A plan still in hand: its stop is not this one's.
      expect(decideStop({ staged: ["plans/a.md"], current: plan("plans/a.md") })).toBeNull();
      const seven = [..."abcdefg"].map((x) => `plans/${x}.md`);
      expect(decideStop({ staged: seven })).toMatchObject({
        told: seven.map((path) => `staged:${path}`),
        reason: words("plans/a.md, plans/b.md, plans/c.md, plans/d.md, plans/e.md and 2 more"),
      });
      // Once per record: b, staged after a was told, is refused once in its turn (Codex C6).
      expect(
        decideStop({ staged: ["plans/a.md", "plans/b.md"], told: ["staged:plans/a.md"] }),
      ).toMatchObject({ refuse: true, told: ["staged:plans/b.md"] });
    });

    // plans/simpler-agents.md, part 3: the state and the facts, no landing steps.
    it("names the waiting plan and no landing steps to an executor taking more", () => {
      const waiting = [plan("plans/a.md")];
      expect(decideStop({ waiting })!.reason).toBe(
        "A plan is waiting and this session can take it: plans/a.md (no context known). Build it next.",
      );
    });

    it("lets a continued stop pass the run it was refused for, and no other", () => {
      expect(decideStop({ run: failed })).toMatchObject({ refuse: true, runId: 7 });
      expect(decideStop({ run: failed, continuing: true, refusedRun: 7 })).toBeNull();
      // A new push in the continued turn: its run is asked about.
      expect(
        decideStop({ run: { ...failed, id: 8 }, continuing: true, refusedRun: 7 }),
      ).toMatchObject({ refuse: true, runId: 8 });
      const waiting = [plan("plans/a.md")];
      expect(decideStop({ run: failed, continuing: true, refusedRun: 7, waiting })).toMatchObject({
        refuse: true,
        told: ["plans/a.md"],
      });
    });

    it("names waiting plans to a fresh session, oldest first, and not twice", () => {
      const waiting = [plan("plans/a.md"), plan("plans/b.md", { asks: true })];
      const out = decideStop({ waiting });
      expect(out).toMatchObject({ refuse: true, told: ["plans/a.md", "plans/b.md"] });
      expect(out!.reason).toContain(
        'plans/a.md, plans/b.md (decisions unanswered: the recommended options, "Asked once")',
      );
      // Told and still waiting: not named twice, the session is retired on them
      // (plans/executor-takes-next-ready-plan.md, part 1).
      expect(decideStop({ waiting, told: ["plans/a.md", "plans/b.md"] })).toEqual({
        retire: true,
        declined: true,
        paths: ["plans/a.md", "plans/b.md"],
        why: "the plans named at the last stop are still waiting, untaken",
      });
      expect(decideStop({ waiting: [plan("plans/a.md")], told: ["plans/a.md"] })!.why).toBe(
        "the plan named at the last stop is still waiting, untaken",
      );
      expect(decideStop({})).toBeNull();
    });

    // plans/executor-takes-next-ready-plan.md: Executor 54 in a project was
    // named nine plans at 90k, built one, and stopped at 127k with eight
    // still ready; the hook passed, and they sat two hours.
    it("retires a session that stops with the plans it was named untaken, whatever its context", () => {
      const now = Date.now();
      const eight = ["topic-rename", "b", "c", "d", "e", "f", "g", "h"].map((x, i) =>
        plan(`plans/${x}.md`, i ? {} : { lands: { name: "topic-rename" } }),
      );
      const told = ["plans/ai-client-on-sdk.md", ...eight.map((one) => one.path)];
      const out = decideStop({
        waiting: eight,
        told,
        usage: { context: 127_000, at: now },
        fallback: 200_000,
        inputs: {},
        now,
      });
      expect(out).toMatchObject({
        retire: true,
        paths: eight.map((one) => one.path),
        why: "the plans named at the last stop are still waiting, untaken",
      });
    });

    // plans/parallel-executors.md, part 2: the stop names one plan, the first free.
    it(
      "hands Executor 54's first plan to a fresh executor at its stop, end to end",
      { timeout: 30_000 },
      () => {
        const dir = mkdtempSync(join(tmpdir(), "queue-declined-"));
        const id = "e5400000-0000-0000-0000-000000000000";
        try {
          execFileSync("git", ["init", "-q"], { cwd: dir });
          withOrigin(dir);
          mkdirSync(join(dir, ".claude"));
          mkdirSync(join(dir, "plans"));
          writeFileSync(
            join(dir, ".claude", "workflow.md"),
            "---\nname: Words\nbranch: test\n---\n",
          );
          const names = ["topic-rename", "b", "c", "d", "e", "f", "g", "h"];
          // Oldest first, by the files' times, the topic's plan the first.
          names.forEach((name, i) => {
            const file = join(dir, "plans", `${name}.md`);
            writeFileSync(
              file,
              `# ${name}\n\nPlan only, 6 November 2026, for Javi.\n${i ? "" : "\nLands: topic topic-rename.\n"}`,
            );
            const at = new Date(Date.now() - (10 - i) * 60_000);
            utimesSync(file, at, at);
          });
          const paths = names.map((name) => `plans/${name}.md`);
          writeFileSync(
            stateFile(id),
            JSON.stringify({ agent: "executor", told: ["plans/ai-client-on-sdk.md", ...paths] }),
          );
          const transcript = join(dir, "54.jsonl");
          writeFileSync(
            transcript,
            `${JSON.stringify({
              type: "assistant",
              timestamp: new Date().toISOString(),
              message: { usage: { input_tokens: 10, cache_read_input_tokens: 126_990 } },
            })}\n`,
          );
          const starts = join(dir, ".claude", "starts.log");
          const { WORKFLOW_LIVE: _, ...rest } = process.env;
          const said = execFileSync("node", [join(here, "plan-queue.mjs"), "stop"], {
            input: JSON.stringify({
              session_id: id,
              agent_type: "executor",
              transcript_path: transcript,
            }),
            encoding: "utf8",
            env: {
              ...rest,
              CLAUDE_PROJECT_DIR: dir,
              // A list that reads: an unread one starts no executor.
              WORKFLOW_CLAUDE: fakeClaude(temp("words-claude-")),
              WORKFLOW_STARTS_LOG: starts,
              WORKFLOW_USAGE_FILE: join(dir, ".claude", "usage.json"),
            },
          });
          const context = JSON.parse(said).hookSpecificOutput.additionalContext;
          // The checkout's sync speaks between the two, as at any retirement.
          expect(context).toMatch(
            /^Retired: the plan named at the last stop is still waiting, untaken\. /,
          );
          expect(context).toContain(
            `Words Executor 1 (lab) was started on: ${paths[0]}, in executor-1.`,
          );
          const line = JSON.parse(readFileSync(starts, "utf8").trim());
          expect(line).toMatchObject({ name: "Words Executor 1 (lab)", paths: [paths[0]] });
          expect(line.why).toContain(
            "was retired: the plan named at the last stop is still waiting, untaken.",
          );
          expect(JSON.parse(readFileSync(stateFile(id), "utf8")).retired).toBe(true);
        } finally {
          rmSync(stateFile(id), { force: true });
          rmSync(dir, { recursive: true, force: true });
        }
      },
    );

    it("passes a retired session", () => {
      expect(decideStop({ retired: true, waiting: [plan("plans/a.md")], run: failed })).toBeNull();
    });

    // plans/executor-over-ceiling-hands-on.md, part 1: a session named plans
    // at 187k and stopping at 202k is retired on them.
    it("retires a session over the ceiling on the plans it was told", () => {
      const now = Date.now();
      const at = (minutes: number, k: number) => ({
        context: k * 1000,
        at: now - minutes * 60_000,
      });
      const both = [plan("plans/a.md"), plan("plans/b.md")];
      const told = ["plans/a.md", "plans/b.md"];
      const fresh = decideStop({ waiting: [plan("plans/a.md")], usage: at(0, 300), now });
      expect(fresh).toMatchObject({ retire: true, paths: ["plans/a.md"] });
      expect(fresh!.why).toContain("over the ceiling of 200k (no history yet: today's numbers)");
      // Under the ceiling, told and still waiting: retired as declined.
      expect(decideStop({ waiting: both, told, usage: at(0, 187), now })).toMatchObject({
        retire: true,
        declined: true,
        paths: ["plans/a.md", "plans/b.md"],
      });
      const over = decideStop({ waiting: both, told, usage: at(0, 202), now });
      expect(over).toMatchObject({ retire: true, paths: ["plans/a.md", "plans/b.md"] });
      expect(over!.why).toContain("over the ceiling of 200k");
      const one = decideStop({
        waiting: both,
        told: ["plans/a.md"],
        usage: at(0, 150),
        now,
      });
      // a told and still waiting: b is not named, both go to a fresh executor.
      expect(one).toMatchObject({
        retire: true,
        paths: ["plans/a.md", "plans/b.md"],
        why: "the plan named at the last stop is still waiting, untaken",
      });
    });

    it("starts a handed plan whatever the count, and hands a stuck one to the assistant instead", () => {
      const handed = { path: "plans/h.md", stuck: false, resumed: [] };
      expect(decideStop({ handed: [handed], waiting: [plan("plans/a.md")] })).toEqual({
        handover: handed,
      });
      const stuck = { path: "plans/h.md", stuck: true, resumed: ["3", "3"] };
      const twice = decideStop({ handed: [stuck] })!.context!;
      expect(twice).toContain("handed over twice at step 3");
      const six = { ...stuck, resumed: ["1", "2", "3", "4", "5", "6"] };
      const often = decideStop({ handed: [six] })!.context!;
      expect(often).toContain("handed over 6 times");
      // plans/executor-never-waits.md: no executor asks the owner.
      for (const context of [twice, often]) {
        expect(context).not.toContain("question tool");
        expect(context).toContain("hand it to the assistant");
      }
    });

    it("neither hands more nor retires a session with a plan of its own still being built", () => {
      const current = { path: "plans/mine.md" };
      expect(decideStop({ current, waiting: [plan("plans/a.md")] })).toBeNull();
      expect(decideStop({ current, run: failed })).toMatchObject({ refuse: true });
    });

    it("while paused, refuses only on the run", () => {
      expect(decideStop({ paused: true, waiting: [plan("plans/a.md")] })).toBeNull();
      expect(decideStop({ paused: true, run: failed })).toMatchObject({ refuse: true });
      expect(
        decideStop({ paused: true, handed: [{ path: "plans/h.md", stuck: false, resumed: [] }] }),
      ).toBeNull();
    });
  });

  // plans/project-follow-ups-reach-the-project.md, part 4.
  describe("a brief for the project a plan came from", () => {
    const head = "# T\n\nPlan only, 31 October 2026, for Javi.\n";
    it("reads the From line, wrapped or not, past a status section and outside a fence", () => {
      const of = (line: string) => fromOf(`${head}${line}\n\n## What was asked\n`);
      expect(of("From: Docs, /workspaces/docs.")).toEqual({
        project: "Docs",
        path: "/workspaces/docs",
      });
      expect(of("From: Docs, /workspaces/docs")).toEqual({
        project: "Docs",
        path: "/workspaces/docs",
      });
      expect(of("From: Docs,\n/workspaces/docs.")).toEqual({
        project: "Docs",
        path: "/workspaces/docs",
      });
      expect(of("From: My-Docs, /home/u/a.b.")).toEqual({
        project: "My-Docs",
        path: "/home/u/a.b",
      });
      expect(of("From: my_docs, /Users/j/My Projects/docs.")).toEqual({
        project: "my_docs",
        path: "/Users/j/My Projects/docs",
      });
      expect(of("From: Docs, workspaces/docs.")).toBeNull();
      expect(of("")).toBeNull();
      expect(of("```\nFrom: Docs, /workspaces/docs.\n```")).toBeNull();
      expect(
        fromOf(
          `# T\n\n## Planning, 31 October 2026, session s\n\nPlan only, 31 October 2026, for Javi.\nFrom: Docs, /workspaces/docs.\n`,
        ),
      ).toEqual({ project: "Docs", path: "/workspaces/docs" });
      // A From line in the body is no header line.
      expect(fromOf(`${head}\n## Notes\n\nFrom: Docs, /workspaces/docs.\n`)).toBeNull();
    });
    it("reads every For section outside a fence, the file as written", () => {
      expect(carriesOf(`${head}\n## For Docs: plans/catalogue-sorted.md\n\nTitle: x.\n`)).toEqual([
        { project: "Docs", file: "plans/catalogue-sorted.md" },
      ]);
      expect(
        carriesOf(`${head}\n## For Docs: plans/a.md\n\n## For Docs: plans/b.md\n`).map(
          (c) => c.file,
        ),
      ).toEqual(["plans/a.md", "plans/b.md"]);
      expect(carriesOf(`${head}\n\`\`\`\n## For Docs: plans/a.md\n\`\`\`\n`)).toEqual([]);
      expect(carriesOf(head)).toEqual([]);
    });
    it("gives a plan its from and carries, and a brief neither", () => {
      const plan = stateOf(
        `${head}From: Docs, /workspaces/docs.\n\n## Built, 31 October 2026\n\nx\n\n## For Docs: plans/x.md\n`,
      )!;
      expect(plan.state).toBe("built");
      expect(plan.from).toEqual({ project: "Docs", path: "/workspaces/docs" });
      expect(plan.carries).toEqual([{ project: "Docs", file: "plans/x.md" }]);
      const brief = stateOf(
        "# B\n\nBrief for the planner, 31 October 2026.\n\n## For Docs: plans/x.md\n",
      )!;
      expect(brief).not.toHaveProperty("from");
      expect(brief).not.toHaveProperty("carries");
    });
    it("finds what each built plan owes: a brief there that names the plan, at its name or the next free one", () => {
      const files: Record<string, string> = {
        "/w/docs/plans/y.md": "# Y\n\nBrief for the planner, by E from /p/plans/a.md (commit 1).\n",
        "/w/docs/plans/z.md": "# Someone else's\n",
        "/w/docs/plans/z-2.md": "# Z\n\nfrom /p/plans/d.md\n",
      };
      const read = (at: string) => {
        if (!(at in files)) throw new Error("ENOENT");
        return files[at];
      };
      const plans = [
        {
          path: "plans/a.md",
          from: { project: "Docs", path: "/w/docs" },
          carries: [
            { project: "Docs", file: "plans/x.md" },
            { project: "Docs", file: "plans/y.md" },
          ],
        },
        { path: "plans/b.md", from: null, carries: [{ project: "Docs", file: "plans/z.md" }] },
        {
          path: "plans/c.md",
          from: { project: "Other", path: "/w/other" },
          carries: [{ project: "Docs", file: "plans/z.md" }],
        },
        {
          path: "plans/d.md",
          from: { project: "Docs", path: "/w/docs" },
          carries: [{ project: "Docs", file: "plans/z.md" }],
        },
        {
          path: "plans/e.md",
          from: { project: "Docs", path: "/w/docs" },
          carries: [{ project: "Docs", file: "plans/z.md" }],
        },
      ];
      expect(carryOf(plans, { read }).map((one) => [one.path, one.file, one.missing])).toEqual([
        ["plans/a.md", "plans/x.md", "file"],
        ["plans/a.md", "plans/y.md", ""],
        ["plans/b.md", "plans/z.md", "from"],
        ["plans/c.md", "plans/z.md", "from"],
        // Written as z-2.md, since z.md is another's.
        ["plans/d.md", "plans/z.md", ""],
        // Another's file of the name is no brief of this plan's.
        ["plans/e.md", "plans/z.md", "file"],
      ]);
      expect(carryOf(plans, { read })[0].checkout).toBe("/w/docs");
    });
    it("refuses the stop once per brief not written, after a red run and before anything else", () => {
      const owed = {
        path: "plans/a.md",
        project: "Docs",
        file: "plans/x.md",
        checkout: "/w/docs",
        missing: "file",
      };
      const first = decideStop({ carry: [owed] })!;
      expect(first).toMatchObject({ refuse: true, told: ["for:plans/a.md:plans/x.md"] });
      expect(first.reason).toBe(
        'plans/a.md leaves work for Docs (its section "For Docs: plans/x.md") and /w/docs/plans/x.md is not written. Write the brief there from the section, by your agent file, and start that queue: cd /w/docs && plans start --agent planner plans/x.md, or what its line says to do; then say so in "Built". A change the plugin leaves for the project it came from goes back as a brief.',
      );
      expect(decideStop({ carry: [owed], told: ["for:plans/a.md:plans/x.md"] })).toBeNull();
      const from = decideStop({ carry: [{ ...owed, checkout: "", missing: "from" }] })!;
      expect(from.reason).toContain("but names no checkout for it: no From line");
      expect(from.reason).toContain('Add "From: Docs, <path>."');
      expect(decideStop({ carry: [{ ...owed, missing: "" }] })).toBeNull();
      const failed = { id: 7, status: "completed", conclusion: "failure", onHead: true };
      expect(decideStop({ carry: [owed], run: failed })!.reason).toContain("(7) is failed");
      const second = { ...owed, file: "plans/y.md" };
      expect(decideStop({ carry: [owed, second] })!.told).toEqual(["for:plans/a.md:plans/x.md"]);
      expect(
        decideStop({ carry: [owed, second], told: ["for:plans/a.md:plans/x.md"] })!.told,
      ).toEqual(["for:plans/a.md:plans/y.md"]);
      // Before the waiting plans, which would retire or hand on the session.
      expect(decideStop({ carry: [owed], waiting: [{ path: "plans/w.md" }] })!.told).toEqual([
        "for:plans/a.md:plans/x.md",
      ]);
    });
  });

  describe("canStart", () => {
    const now = Date.UTC(2026, 9, 24, 12);
    const usage = (five: number, seven = 10) => ({
      at: now / 1000 - 60,
      five_hour: { used_percentage: five, resets_at: now / 1000 + 3600 },
      seven_day: { used_percentage: seven, resets_at: now / 1000 + 86400 },
    });

    it("refuses while paused, and while an executor holds the lock", () => {
      expect(canStart({ now, paused: "today", usage: usage(10) })).toMatchObject({ refuse: true });
      const lock = { sessionId: "abc", pid: 1, name: "Executor 2" };
      expect(canStart({ now, lock, alive: () => true, usage: usage(10) }).why).toContain(
        "Executor 2",
      );
      expect(
        canStart({ now, lock: { ...lock, released: 1 }, alive: () => true, usage: usage(10) }),
      ).toMatchObject({
        start: true,
      });
      expect(canStart({ now, lock, alive: () => false, usage: usage(10) })).toMatchObject({
        start: true,
      });
    });

    it("defers to the window's reset when usage is high", () => {
      expect(canStart({ now, usage: usage(81) })).toMatchObject({
        defer: true,
        until: now + 3600_000 + 120_000,
        why: "the five-hour window is at 81 percent",
      });
      expect(canStart({ now, usage: usage(10, 96) })).toMatchObject({
        defer: true,
        until: now + 86400_000 + 120_000,
      });
      expect(canStart({ now, usage: usage(80, 95) })).toMatchObject({ start: true });
    });

    it("ignores a high number written before its window reset", () => {
      const past = { ...usage(99), five_hour: { used_percentage: 99, resets_at: now / 1000 - 60 } };
      expect(canStart({ now, usage: past })).toMatchObject({ start: true });
    });

    it("starts and says so when usage is unknown", () => {
      expect(canStart({ now }).note).toContain("Usage unknown");
      expect(canStart({ now, usage: { ...usage(99), at: now / 1000 - 3600 } })).toMatchObject({
        start: true,
      });
    });

    it("refuses after a quick death, and names the next executor", () => {
      const last = { at: now - 5 * 60_000, name: "Executor 3" };
      expect(canStart({ now, log: [last], usage: usage(10) }).why).toBe(
        'The last executor (Executor 3) ended within ten minutes with nothing built, and usage was not the cause; starting another would repeat it. Javi decides: a yes starts one more, by plans start --owner-said "<the words>".',
      );
      expect(
        canStart({ now, log: [last], progressAt: now - 60_000, usage: usage(10) }),
      ).toMatchObject({
        start: true,
        name: "Executor 4",
      });
      expect(canStart({ now, usage: usage(10) })).toMatchObject({ name: "Executor 1" });
    });

    // plans/loop-guard-counts-failures.md, parts 1 and 2.
    describe("the loop guard counts five in a row with nothing done", () => {
      // As starts.log writes them, oldest first.
      const line = (minutesAgo: number, n: number, kind = "Executor") => ({
        at: now - minutesAgo * 60_000,
        name: `Executor ${n}`.replace("Executor", kind),
        paths: ["plans/x.md"],
        five: 10,
        seven: 10,
      });
      // Five within an hour, the newest twenty minutes old: no quick death.
      const five = [60, 50, 40, 30, 20].map((ago, i) => line(ago, i + 1));
      const looping = "The last five executors ended with nothing built; something is looping.";

      it("lets a day of executors that each built start a twenty-fifth", () => {
        const day = Array.from({ length: 24 }, (_, i) => line((24 - i) * 55, i + 1));
        expect(
          canStart({ now, log: day, progressAt: now - 60_000, usage: usage(10) }),
        ).toMatchObject({ start: true, name: "Executor 25" });
      });

      it("refuses five with nothing built since, and starts four", () => {
        expect(
          canStart({ now, log: five, progressAt: now - 2 * 3600_000, usage: usage(10) }),
        ).toEqual({
          refuse: true,
          why: `${looping} Javi decides: a yes starts one more, by plans start --owner-said "<the words>".`,
        });
        expect(canStart({ now, log: five.slice(1), usage: usage(10) })).toMatchObject({
          start: true,
        });
      });

      it("counts no start older than a day, and none before the newest progress", () => {
        // Four in the day and one older: the old one is not counted.
        const aged = [line(25 * 60, 1), ...five.slice(1)];
        expect(canStart({ now, log: aged, usage: usage(10) })).toMatchObject({ start: true });
        // Progress between the second and the third.
        expect(
          canStart({ now, log: five, progressAt: now - 45 * 60_000, usage: usage(10) }),
        ).toMatchObject({ start: true, name: "Executor 6" });
      });

      it("starts one more on the owner's word, past either refusal", () => {
        const said = "Yes, we should continue";
        expect(canStart({ now, log: five, said, usage: usage(10) })).toMatchObject({
          start: true,
          name: "Executor 6",
          past: looping,
        });
        const last = { at: now - 5 * 60_000, name: "Executor 3" };
        expect(canStart({ now, log: [last], said, usage: usage(10) })).toMatchObject({
          start: true,
          past: expect.stringMatching(/^The last executor \(Executor 3\) ended within ten minutes/),
        });
        // A start with nothing to pass carries no past.
        expect(canStart({ now, said, usage: usage(10) })).not.toHaveProperty("past");
      });

      it("passes nothing else: the pause, the usage windows and a live executor answer as before", () => {
        const said = "Yes, we should continue";
        expect(canStart({ now, log: five, said, paused: "today", usage: usage(10) })).toMatchObject(
          { refuse: true, why: expect.stringContaining("The queue is paused") },
        );
        expect(canStart({ now, log: five, said, usage: usage(81) })).toMatchObject({
          defer: true,
          why: "the five-hour window is at 81 percent",
        });
        const lock = { sessionId: "abc", pid: 1, name: "Executor 5" };
        expect(
          canStart({
            now,
            log: five,
            said,
            lock,
            alive: () => true,
            usage: usage(10),
            unread: true,
          }),
        ).toMatchObject({
          refuse: true,
          why: "claude agents could not be read, so no executor is started: start again once plans lists the sessions.",
        });
      });

      it("counts a GitHub note an assistant handled as written, and not one with an event after", () => {
        const dir = mkdtempSync(join(tmpdir(), "written-notes-"));
        try {
          const none = join(dir, "decisions-taken.md");
          writeFileSync(
            join(dir, "40.md"),
            "# Pull request #40\n\ncomment, 15 November 2026 15:00, by a\n\n## Handled, 15 November 2026\n\nAnswered.\n",
          );
          const handled = statSync(join(dir, "40.md")).mtimeMs;
          expect(writtenAt([], none, dir)).toBe(handled);
          writeFileSync(
            join(dir, "40.md"),
            "# Pull request #40\n\n## Handled, 15 November 2026\n\nAnswered.\n\ncomment, 15 November 2026 16:00, by a\n",
          );
          expect(writtenAt([], none, dir)).toBe(0);
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      });

      it("counts no planner still at work beside which the start goes", () => {
        const planners = [60, 50, 40, 30, 20].map((ago, i) => line(ago, i + 1, "Planner"));
        const busy = {
          sessionId: "p5",
          name: "Planner 5",
          status: "busy",
          usage: { context: 300_000 },
        };
        expect(canStart({ kind: "planner", now, log: planners, usage: usage(10) })).toMatchObject({
          refuse: true,
          why: expect.stringContaining(
            'The last five planners ended with nothing planned; something is looping. Javi decides: a yes starts one more, by plans start --agent planner --owner-said "<the words>".',
          ),
        });
        expect(
          canStart({
            kind: "planner",
            now,
            log: planners,
            sessions: [busy],
            brief: "plans/b.md",
            usage: usage(10),
          }),
        ).toMatchObject({ start: true, name: "Planner 6" });
      });
    });
  });

  it("lets only another live, unreleased session lock this one out, and reading through", () => {
    const lock = { sessionId: "other", pid: 5 };
    expect(lockHeldByOther(lock, "me", () => true)).toBe(true);
    expect(lockHeldByOther(lock, "me", () => false)).toBe(false);
    expect(lockHeldByOther({ ...lock, released: 1 }, "me", () => true)).toBe(false);
    expect(lockHeldByOther({ ...lock, sessionId: "me" }, "me", () => true)).toBe(false);
    expect(lockHeldByOther(null, "me", () => true)).toBe(false);
    expect(allowedWhileLocked("git status")).toBe(true);
    expect(allowedWhileLocked("plans")).toBe(true);
    expect(allowedWhileLocked("plans --all")).toBe(true);
    expect(allowedWhileLocked("plans start")).toBe(false);
    expect(allowedWhileLocked("npm run build")).toBe(false);
  });

  // plans/executor-retired-before-deploy-check.md, part 4: a session that
  // ends while it waits on its deploy leaves a plan the next one finishes.
  it("a hand-over names the commit a draft of Built gives", () => {
    const text = (record: string) =>
      `${header("15 December 2026")}## Building, 15 December 2026, session abc\n\n## What was asked\n\n## Draft of "Built", 15 December 2026\n\n${record}\n`;
    const options = { sessionId: "abc", branch: "queue", day: "15 December 2026" };
    const out = cutoffEdit(text("Pushed to test as commit 1A2B3C4D5E."), options);
    expect(out).toContain(
      "Read the branch's commits and the task list's state in the final messages above.\n\nThe draft of \"Built\" names commit 1a2b3c4d. When a remote branch holds it (git branch -r --contains 1a2b3c4d), the plan's work is pushed: go on from \"After\" in the plugin's docs/push.md, with the project file's After the push, the draft's missing lines and plans add.\n\n## What was asked",
    );
    expect(stateOf(out)).toMatchObject({ state: "handed" });
    expect(out.match(/names commit/g)).toHaveLength(1);
    // No commit named: no such paragraph, by every hand-over.
    const none = text("Pushed to test as commit @@SHA@@.");
    expect(cutoffEdit(none, options)).not.toContain("names commit");
    // A loose hash, such as the base the work was rebased on, is no commit of the draft's.
    expect(
      cutoffEdit(text("Rebased on 1a2b3c4d5; pushed to test as commit @@SHA@@."), options),
    ).not.toContain("names commit");
    expect(goneEdit(none, options)).not.toContain("names commit");
    expect(goneEdit(text("Pushed to test as commit 1a2b3c4d."), options)).toContain(
      'The draft of "Built" names commit 1a2b3c4d.',
    );
  });

  it("hands a cut-off plan over in place of its Building line, at the window's reset", () => {
    const text = `${header("24 October 2026")}## Building, 24 October 2026, session abc\n\n## What was asked\n`;
    const out = cutoffEdit(text, { sessionId: "abc", branch: "queue", day: "24 October 2026" });
    expect(out).not.toContain("## Building");
    expect(out).toContain("## Handing over, 24 October 2026, by the hook\n\nStep in hand: unknown");
    expect(out).toContain("branch `queue`");
    expect(stateOf(out)).toMatchObject({
      state: "handed",
      branch: "queue",
      step: expect.stringMatching(/^unknown/),
    });
    const high = {
      five_hour: { used_percentage: 100, resets_at: 2000 },
      seven_day: { used_percentage: 20, resets_at: 9000 },
    };
    expect(resetTime(high)).toBe(2000);
    expect(resetTime(null, '{"rate_limit_info":{"resetsAt":1500}}\n{"resetsAt":1700}')).toBe(1700);
  });

  // plans/planner-falls-back-to-opus.md: a model's own limit, read from the cutoff's words.
  it("reads a model's own limit from a cutoff's line, with and without a reset, and not the account's", () => {
    const now = Date.UTC(2026, 11, 5, 19, 48);
    const fable =
      "You've hit your Fable limit · resets Dec 10, 5am (UTC). Run /usage-credits to continue or switch models with /model.";
    expect(limitLine(fable, now)).toEqual({
      model: "fable",
      name: "Fable",
      resets: Date.UTC(2026, 11, 10, 5, 0),
    });
    expect(limitLine("You've hit your Fable limit", now)).toEqual({
      model: "fable",
      name: "Fable",
      resets: 0,
    });
    // A time with no day is the next one; a zone is read as its wall clock.
    expect(
      limitLine("You\u2019ve hit your Opus limit · resets 9:30pm (Europe/Madrid).", now),
    ).toEqual({ model: "opus", name: "Opus", resets: Date.UTC(2026, 11, 5, 20, 30) });
    expect(limitLine("You've hit your Opus limit · resets 5am (UTC)", now)?.resets).toBe(
      Date.UTC(2026, 11, 6, 5, 0),
    );
    // A day already past this year is next year's.
    expect(limitLine("You've hit your Sonnet limit · resets Jan 2, 5am (UTC)", now)?.resets).toBe(
      Date.UTC(2027, 0, 2, 5, 0),
    );
    // The account's whole window names no model.
    expect(limitLine("You've hit your limit · resets 5am (UTC)", now)).toBeNull();
    expect(limitLine("You've hit your weekly limit · resets Dec 10, 5am (UTC)", now)).toBeNull();
    expect(limitLine("Plan written.", now)).toBeNull();
    // Words that quote the line are no cutoff.
    expect(limitLine(`The log says: ${fable}`, now)).toBeNull();
    // A model among the words before "limit", and a reset written with dots.
    expect(limitLine("You've hit your Opus 4.5 limit · resets 5.30pm (UTC)", now)).toEqual({
      model: "opus",
      name: "Opus",
      resets: Date.UTC(2026, 11, 6, 17, 30),
    });
    expect(limitLine("You've hit your weekly Fable limit", now)?.model).toBe("fable");
    expect(limitLine("You've hit your Fable limit · resets Dec. 10, 5am (UTC).", now)?.resets).toBe(
      Date.UTC(2026, 11, 10, 5, 0),
    );
    expect(
      limitLine("You've hit your Fable limit · resets Dec 10, 5am. Run /usage-credits.", now)
        ?.resets,
    ).toBe(Date.UTC(2026, 11, 10, 5, 0));
    // A transcript's last assistant text; a reset the line lacks from its entry, else an hour on.
    // Claude Code's own cutoff, as its transcript marks it.
    const entry = (text: string, extra: object = {}) =>
      JSON.stringify({
        type: "assistant",
        message: { role: "assistant", model: "<synthetic>", content: [{ type: "text", text }] },
        apiError: "usage_limit_reached",
        ...extra,
      });
    // A reply of the model's own that is only the line is no cutoff.
    expect(
      modelLimit(
        JSON.stringify({
          type: "assistant",
          message: {
            role: "assistant",
            model: "claude-fable-5-2",
            content: [{ type: "text", text: fable }],
          },
        }),
        now,
      ),
    ).toBeNull();
    const user = JSON.stringify({ type: "user", message: { role: "user", content: "Go on." } });
    expect(modelLimit([entry("Working."), user, entry(fable)].join("\n"), now)?.model).toBe(
      "fable",
    );
    expect(
      modelLimit(
        entry("You've hit your Fable limit", {
          apiErrorParams: { rate_limit_info: { resetsAt: 1796878800 } },
        }),
        now,
      )?.resets,
    ).toBe(1796878800 * 1000);
    expect(modelLimit(entry("You've hit your Fable limit"), now)?.resets).toBe(now + 3_600_000);
    // Later words after the cutoff: no cutoff now.
    expect(modelLimit([entry(fable), user, entry("Planned.")].join("\n"), now)).toBeNull();
    expect(modelLimit("", now)).toBeNull();
  });

  it("falls back to Opus while a model's limit is held, and not past its reset", () => {
    const now = Date.UTC(2026, 11, 5, 19, 48);
    const resets = Date.UTC(2026, 11, 10, 5, 0);
    const table = { fable: { name: "Fable", resets } };
    expect(fallbackModel("fable", heldLimits(now, table))).toBe("opus");
    expect(fallbackModel("opus", heldLimits(now, table))).toBe("");
    expect(fallbackModel("fable", heldLimits(now, {}))).toBe("");
    // Past the reset the agent file's own model again.
    expect(heldLimits(resets + 1, table)).toEqual({});
    expect(fallbackModel("fable", heldLimits(resets + 1, table))).toBe("");
    // Opus held too: no fallback, the start waits for a reset.
    expect(
      fallbackModel("fable", heldLimits(now, { ...table, opus: { name: "Opus", resets } })),
    ).toBe("");
    expect(fallbackWords("fable", heldLimits(now, table))).toBe(
      "on Opus until 10 December, 05:00 UTC: Fable's limit is reached",
    );
    expect(fallbackWords("fable", heldLimits(resets + 1, table))).toBe("");
    // No model free: a start waits for the first reset that frees one.
    const opus = { name: "Opus", resets: resets - 3_600_000 };
    expect(limitWait("fable", heldLimits(now, { ...table, opus }))).toEqual({
      until: opus.resets + 120_000,
      why: "Fable's and Opus's limits are reached",
    });
    expect(limitWait("opus", heldLimits(now, { opus }))).toEqual({
      until: opus.resets + 120_000,
      why: "Opus's limit is reached",
    });
    expect(limitWait("fable", heldLimits(now, table))).toBeNull();
    expect(limitWait("fable", heldLimits(now, {}))).toBeNull();
  });

  // plans/handed-plan-stays-in-queue.md: the hook's hand-over goes after the
  // header paragraph, though the Building line sat between the title and the header.
  it("puts the hook's hand-over after the header paragraph, wherever the Building line was", () => {
    const options = { sessionId: "abc", branch: "queue", day: "24 October 2026" };
    const section = `## Handing over, 24 October 2026, by the hook\n\nStep in hand: unknown, the usage limit cut session abc off on branch \`queue\`. Read the branch's commits and the task list's state in the final messages above.\n`;
    const head = "Plan only, 24 October 2026, for Javi; the executor builds it.";
    const above = `# A plan\n\n## Building, 24 October 2026, session abc\n\n${head}\n\n## What was asked\n`;
    expect(cutoffEdit(above, options)).toBe(
      `# A plan\n\n${head}\n\n${section}\n## What was asked\n`,
    );
    // /code-review, 28 October: a heading straight under the header ends its paragraph.
    const tight = `# A plan\n\n${head}\n## Building, 24 October 2026, session abc\n\n## What was asked\n\nA thing.\n`;
    expect(cutoffEdit(tight, options)).toBe(
      `# A plan\n\n${head}\n\n${section}\n## What was asked\n\nA thing.\n`,
    );
    // No header found: the section takes the Building line's place.
    const headless = `# Notes\n\n## Building, 24 October 2026, session abc\n\nSome notes.\n`;
    expect(cutoffEdit(headless, options)).toBe(`# Notes\n\n${section}\nSome notes.\n`);
  });

  it("prints the status line and keeps the usage, or leaves it before the first call", () => {
    const input = {
      model: { display_name: "Opus" },
      context_window: { used_percentage: 41.6 },
      rate_limits: {
        five_hour: { used_percentage: 23.5, resets_at: 1738425600 },
        seven_day: { used_percentage: 41.2, resets_at: 1738857600 },
      },
    };
    const { line, usage } = statusFrom(input, 1_000_000);
    expect(line).toBe("Opus · context 42% · 5h 24% · 7d 41%");
    expect(usage).toEqual({
      at: 1000,
      five_hour: input.rate_limits.five_hour,
      seven_day: input.rate_limits.seven_day,
    });
    expect(statusFrom({ model: { display_name: "Opus" } })).toEqual({ line: "Opus", usage: null });
  });

  it("writes the usage file from the status line script", () => {
    const file = join(repo, "usage.json");
    execFileSync("node", [join(here, "statusline.mjs")], {
      input: JSON.stringify({
        model: { display_name: "Opus" },
        rate_limits: { five_hour: { used_percentage: 5, resets_at: 9 } },
      }),
      encoding: "utf8",
      env: { ...process.env, WORKFLOW_USAGE_FILE: file },
    });
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({
      five_hour: { used_percentage: 5 },
    });
  });

  it("puts a handed-over plan first, then the rest oldest first", () => {
    const dir = join(repo, "order-plans");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "later.md"), header("25 October 2026"));
    writeFileSync(join(dir, "earlier.md"), header("24 October 2026"));
    writeFileSync(
      join(dir, "handed.md"),
      `${header("26 October 2026")}## Handing over, 26 October 2026\n\nStep in hand: 2\n`,
    );
    expect(readPlans(dir).map((p) => p.path)).toEqual([
      "plans/handed.md",
      "plans/earlier.md",
      "plans/later.md",
    ]);
  });

  // plans/priority-queue.md, part 1.
  describe("a plan put first", () => {
    it("firstOf", () => {
      const head = "# P\n\nPlan only, 13 November 2026, for Javi.\n\n";
      const at = (h: number, m: number, sec = 0) =>
        Date.UTC(2026, 10, 13) + ((h * 60 + m) * 60 + sec) * 1000;
      const of = (line: string) => firstOf(`${head}${line}\n\n## What was asked\n`);
      expect(of("First: 13 November 2026 15:42:07.")).toEqual({
        day: "13 November 2026",
        time: "15:42",
        at: at(15, 42, 7),
      });
      expect(of("First: 13 November 2026, 15:42")).toEqual({
        day: "13 November 2026",
        time: "15:42",
        at: at(15, 42),
      });
      expect(of("First: 13 November 2026.")).toEqual({
        day: "13 November 2026",
        time: "",
        at: at(0, 0),
      });
      expect(of("First: 2026-11-13 9:05.")).toEqual({
        day: "2026-11-13",
        time: "09:05",
        at: at(9, 5),
      });
      // Past a status section, as the executor's lines sit above the header.
      expect(
        firstOf(
          "# P\n\n## Planning, 13 November 2026, session s1\n\nBrief for the planner, 13 November 2026.\n\nFirst: 13 November 2026 10:00.\n\n## What was asked\n",
        ),
      ).toMatchObject({ time: "10:00" });
      // Not in a fence, not below the first `## `.
      expect(of("```\nFirst: 13 November 2026 15:42.\n```")).toBeNull();
      expect(firstOf(`${head}## What was asked\n\nFirst: 13 November 2026 15:42.\n`)).toBeNull();
      expect(of("First: soon.")).toBeNull();
      expect(firstUnread(`${head}First: soon.\n\n## What was asked\n`)).toBe(true);
      expect(firstUnread(`${head}First: 13 November 2026 15:42.\n\n## What was asked\n`)).toBe(
        false,
      );
      expect(firstUnread(`${head}## What was asked\n`)).toBe(false);
      // A day the calendar does not have is no day, in both spellings (plans/put-first-review-fixes.md, part 2).
      expect(parseDay("31 February 2026")).toBeNaN();
      expect(parseDay("2026-02-31")).toBeNaN();
      expect(parseDay("29 February 2028")).toBe(Date.UTC(2028, 1, 29));
      expect(of("First: 31 February 2026 10:00.")).toBeNull();
      expect(of("First: 2026-02-31.")).toBeNull();
      expect(firstUnread(`${head}First: 31 February 2026 10:00.\n\n## What was asked\n`)).toBe(
        true,
      );
      expect(of("First: 29 February 2028 10:00.")).toMatchObject({ time: "10:00" });
    });

    it("stateOf, first", () => {
      const line = "First: 13 November 2026 15:42.\n\n";
      const plan = `# P\n\nPlan only, 13 November 2026, for Javi.\n\n${line}`;
      const brief = `# B\n\nBrief for the planner, 13 November 2026.\n\n${line}`;
      const first = (text: string, live: string[] | null = []) =>
        stateOf(text, { live })?.first?.time ?? null;
      expect(first(brief)).toBe("15:42");
      expect(
        first(
          `${brief.replace("# B\n\n", "# B\n\n## Planning, 13 November 2026, session p1\n\n")}`,
          ["p1"],
        ),
      ).toBe("15:42");
      expect(first(plan)).toBe("15:42");
      expect(first(`${plan.replace("for Javi.", "for Javi.\n\nIssue: #4.")}`)).toBe("15:42");
      expect(stateOf(`${plan.replace("for Javi.", "for Javi.\n\nIssue: #4.")}`)?.state).toBe(
        "planned",
      );
      expect(first(`${plan}## Handing over, 13 November 2026\n\nStep in hand: 2\n`)).toBe("15:42");
      expect(
        first(plan.replace("# P\n\n", "# P\n\n## Building, 13 November 2026, session b1\n\n"), [
          "b1",
        ]),
      ).toBeNull();
      expect(first(`${plan}## Built, 13 November 2026\n\nCommit 0123abcd.\n`)).toBeNull();
      expect(
        first(`${plan}## Dropped, 13 November 2026\n\nDropped on Javi's word: gone.\n`),
      ).toBeNull();
      expect(
        first(
          brief.replace("Brief for the planner", "Brief for the planner") +
            "## Dropped, 13 November 2026\n\nGone.\n",
        ),
      ).toBeNull();
      expect(first(plan.replace("13 November 2026, for", "20 October 2026, for"))).toBeNull();
    });

    it("readPlans, put first", () => {
      const dir = join(repo, "first-plans");
      mkdirSync(dir, { recursive: true });
      const first = (time: string) => `First: 13 November 2026 ${time}.\n\n`;
      writeFileSync(join(dir, "oldest.md"), header("10 November 2026"));
      writeFileSync(join(dir, "newer.md"), header("12 November 2026"));
      writeFileSync(join(dir, "b.md"), `${header("13 November 2026")}${first("15:42:07")}`);
      writeFileSync(join(dir, "c.md"), `${header("13 November 2026")}${first("16:05:00")}`);
      writeFileSync(
        join(dir, "handed.md"),
        `${header("11 November 2026")}## Handing over, 12 November 2026\n\nStep in hand: 2\n`,
      );
      expect(readPlans(dir).map((p) => p.path)).toEqual([
        "plans/handed.md",
        "plans/c.md",
        "plans/b.md",
        "plans/oldest.md",
        "plans/newer.md",
      ]);
    });
  });

  it("lists the queue under its headings, in order", () => {
    mkdirSync(join(repo, "plans"), { recursive: true });
    writeFileSync(join(repo, "plans", "ready.md"), header("24 October 2026"));
    writeFileSync(join(repo, "plans", "old.md"), header("20 October 2026"));
    writeFileSync(
      join(repo, "plans", "done.md"),
      `${header("24 October 2026")}## Built, ${new Date().getDate()} ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][new Date().getMonth()]} ${new Date().getFullYear()}\n\nCommit 0123abcd.\n`,
    );
    const out = execFileSync("node", [join(here, "plan-queue.mjs"), "list"], {
      encoding: "utf8",
      // No sessions, not the machine's: its claude agents may take a minute under load.
      env: { ...process.env, CLAUDE_PROJECT_DIR: repo, WORKFLOW_LIVE: "[]" },
    });
    // plans/executor-takes-next-ready-plan.md, part 3: a plan ready, none alive.
    expect(out).toMatch(
      /^Plans on lab, .*The executor: none alive; \d+ plans? ready, and the next hook or timer starts one\./,
    );
    expect(out.indexOf("Ready, oldest first")).toBeLessThan(out.indexOf("Built today"));
    expect(out).toContain("plans/ready.md");
    expect(out).toContain("0123abcd");
    expect(out).toContain("Older, by path only: 1 plan dated");
    // plans/dropped-plan-state.md: on screen only on its day, every one with --all.
    expect(out).not.toContain("Dropped");
    writeFileSync(
      join(repo, "plans", "dropped.md"),
      `${header("24 October 2026")}## Dropped, ${today()}\n\nDropped on Javi's word: #31 already decides it.\n`,
    );
    writeFileSync(
      join(repo, "plans", "dropped-old.md"),
      `${header("24 October 2026")}## Dropped, 25 October 2026\n\nDropped on Javi's word: he no longer wants it.\n`,
    );
    try {
      const listed = (args: string[]) =>
        execFileSync("node", [join(here, "plan-queue.mjs"), ...args], {
          encoding: "utf8",
          env: { ...process.env, CLAUDE_PROJECT_DIR: repo },
        });
      const day = today().replace(/ \d{4}$/, "");
      const shown = listed(["list"]);
      expect(shown.indexOf("Built today")).toBeLessThan(shown.indexOf("Dropped today"));
      expect(shown).toMatch(
        new RegExp(`plans/dropped\\.md +dropped, ${day}: #31 already decides it\\n`),
      );
      expect(shown).not.toContain("plans/dropped-old.md");
      // A drop dated in ISO is today's by the calendar day (Codex, 30 October).
      const now = new Date();
      const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      writeFileSync(
        join(repo, "plans", "dropped-iso.md"),
        `${header("24 October 2026")}## Dropped, ${iso}\n\nDropped on Javi's word: folded into plans/ready.md.\n`,
      );
      expect(listed(["list"])).toMatch(
        /plans\/dropped-iso\.md +dropped, .*: folded into plans\/ready\.md/,
      );
      expect(shown.slice(0, shown.indexOf("Dropped today"))).not.toContain("plans/dropped.md");
      const every = listed(["--all"]);
      expect(every).toMatch(/\nDropped\n/);
      expect(every).toMatch(/plans\/dropped-old\.md +dropped, 25 October: he no longer wants it/);
    } finally {
      rmSync(join(repo, "plans", "dropped.md"));
      rmSync(join(repo, "plans", "dropped-old.md"));
      rmSync(join(repo, "plans", "dropped-iso.md"), { force: true });
    }
    // plans/handed-plan-stays-in-queue.md: a file with no header and no brief line is said.
    expect(out).not.toContain("Not read by the queue");
    writeFileSync(join(repo, "plans", "x.md"), "# Notes\n\nSome notes, no header.\n");
    // Codex, 28 October: a file that cannot be read is said too (a directory
    // stands in for a file the user cannot read).
    mkdirSync(join(repo, "plans", "y.md"));
    try {
      const said = execFileSync("node", [join(here, "plan-queue.mjs"), "list"], {
        encoding: "utf8",
        env: { ...process.env, CLAUDE_PROJECT_DIR: repo },
      });
      expect(said).toContain("Not read by the queue (no header found): plans/x.md");
      expect(said).toContain("Not read by the queue (the file could not be read): plans/y.md");
      expect(said.indexOf("Older, by path only")).toBeLessThan(said.indexOf("Not read by"));
      expect(unreadPlans(join(repo, "plans"))).toEqual({
        headless: ["plans/x.md"],
        failed: ["plans/y.md"],
      });
    } finally {
      rmSync(join(repo, "plans", "x.md"));
      rmSync(join(repo, "plans", "y.md"), { recursive: true });
    }
  }, 30_000);

  // plans/executor-never-waits.md: the assistant's log of decisions taken is not a plan.
  it("leaves the log of decisions taken out of the files it cannot read", () => {
    mkdirSync(join(repo, "plans"), { recursive: true });
    writeFileSync(join(repo, "plans", "x.md"), "# Notes\n\nSome notes, no header.\n");
    writeFileSync(
      join(repo, "plans", "decisions-taken.md"),
      "# Decisions taken for Javi, for his review\n\nKept by the assistant.\n",
    );
    // A plan stuck at one step is the assistant's, not a question to the owner (Codex C3).
    writeFileSync(
      join(repo, "plans", "stuck.md"),
      `${header("24 October 2026")}## Handing over, 24 October 2026\n\nStep in hand: 3\n\n` +
        "## Resumed, 24 October 2026, session s1, at step 3\n## Resumed, 24 October 2026, session s2, at step 3\n",
    );
    try {
      const said = execFileSync("node", [join(here, "plan-queue.mjs"), "list"], {
        encoding: "utf8",
        env: { ...process.env, CLAUDE_PROJECT_DIR: repo },
      });
      expect(said).toMatch(/^Not read by the queue \(no header found\): plans\/x\.md$/m);
      expect(said).not.toContain("decisions-taken");
      expect(TAKEN_LOG).toBe("plans/decisions-taken.md");
      expect(unreadPlans(join(repo, "plans")).headless).toEqual(["plans/x.md"]);
      // An assistant that only logs a decision has written something (/code-review).
      const log = join(repo, TAKEN_LOG);
      expect(writtenAt([], log)).toBe(statSync(log).mtimeMs);
      expect(writtenAt([{ state: "built", mtime: 1 }], join(repo, "plans", "none.md"))).toBe(0);
      expect(writtenAt([{ state: "ready", mtime: 2 ** 50 }], log)).toBe(2 ** 50);
      expect(said).toMatch(/plans\/stuck\.md .*stuck, the assistant takes it/);
      expect(said).not.toContain("stuck, asks");
    } finally {
      rmSync(join(repo, "plans", "stuck.md"));
      rmSync(join(repo, "plans", "x.md"));
      rmSync(join(repo, "plans", "decisions-taken.md"));
    }
  }, 30_000);

  /**
   * **An executor in a worktree is alive** (plans/queue-sees-worktree-
   * executor.md): a background session is moved under `.claude/worktrees/`,
   * and the queue read it as gone.
   */
  describe("inThisRepo", () => {
    const paths = ["/w/project", "/w/project/.claude/worktrees/executor", "/w/sibling"];
    it("counts the checkout, its worktrees and their subdirectories", () => {
      expect(inThisRepo("/w/project", paths)).toBe(true);
      expect(inThisRepo("/w/project/.claude/worktrees/executor", paths)).toBe(true);
      expect(inThisRepo("/w/sibling", paths)).toBe(true);
      expect(inThisRepo("/w/project/.claude/worktrees/executor/apps/forum", paths)).toBe(true);
      expect(inThisRepo("/w/sibling/apps", paths)).toBe(true);
    });
    it("does not count a session with no working directory", () => {
      expect(inThisRepo(undefined, paths)).toBe(false);
      expect(inThisRepo("", paths)).toBe(false);
    });
    it("does not count another repository, or a path that only shares a prefix", () => {
      expect(inThisRepo("/w/elsewhere", paths)).toBe(false);
      expect(inThisRepo("/w/project-other", paths)).toBe(false);
    });
  });

  it("lists a live executor in a worktree as busy, its plan as building, and a worktree no executor's as left over", () => {
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base"],
      {
        cwd: repo,
      },
    );
    const tree = join(repo, ".claude", "worktrees", "executor-1");
    execFileSync("git", ["worktree", "add", "-q", "-b", "nine-work", tree, "HEAD"], { cwd: repo });
    const leftover = join(repo, ".claude", "worktrees", "leftover");
    execFileSync("git", ["worktree", "add", "-q", "--detach", leftover, "HEAD"], { cwd: repo });
    const session = "11111111-2222-3333-4444-555555555555";
    writeFileSync(
      join(repo, ".claude", "executor.1.lock"),
      JSON.stringify({ sessionId: session, name: "Executor 9", pid: process.pid }),
    );
    writeFileSync(
      join(repo, "plans", "busy.md"),
      `# Busy\n\n## Building, 26 October 2026, session ${session}\n\nPlan only, 26 October 2026.\n`,
    );
    const live = [
      { sessionId: session, name: "Executor 9", status: "busy", cwd: join(tree, "apps") },
    ];
    try {
      const out = listWith(live);
      expect(out).toMatch(
        /The executor: Executor 9 \[11111111\], busy, in executor-1 on nine-work, building plans\/busy\.md\./,
      );
      expect(out).toMatch(/\nBuilding\n  plans\/busy\.md +Executor 9, since 26 October 2026/);
      expect(out).not.toMatch(/busy\.md[^\n]*gone/);
      expect(out).toContain("Worktrees under .claude/worktrees: left over: leftover.");
    } finally {
      execFileSync("git", ["worktree", "remove", "--force", tree], { cwd: repo });
      execFileSync("git", ["worktree", "remove", "--force", leftover], { cwd: repo });
      execFileSync("git", ["branch", "-D", "-q", "nine-work"], { cwd: repo });
      rmSync(join(repo, ".claude", "executor.1.lock"), { force: true });
      rmSync(join(repo, "plans", "busy.md"), { force: true });
    }
  });

  it("lists a plan resumed by a live executor under Building with its executor", () => {
    const session = "66666666-2222-3333-4444-555555555555";
    mkdirSync(join(repo, "plans"), { recursive: true });
    writeFileSync(
      join(repo, "plans", "resumed.md"),
      `# Resumed\n\n## Resumed, 3 December 2026, session ${session}, at step 2\n\nStep in hand: 2\n\nPlan only, 26 October 2026.\n`,
    );
    try {
      const out = listWith([{ sessionId: session, name: "Executor 9", status: "busy", cwd: repo }]);
      expect(out).toMatch(/\nBuilding\n  plans\/resumed\.md +Executor 9, since 3 December 2026/);
      expect(out).not.toMatch(/\nReady[^]*resumed\.md/);
    } finally {
      rmSync(join(repo, "plans", "resumed.md"), { force: true });
    }
  });

  // plans/retired-mid-build-hands-over.md: when an executor has drafted its
  // "Built" with a placeholder, then plans lists the plan under Building, and
  // once handed over as handed over, never under Built.
  it("lists a plan with a draft Built under Building with its executor, never as built", () => {
    const session = "58100000-2222-3333-4444-555555555555";
    mkdirSync(join(repo, "plans"), { recursive: true });
    const file = join(repo, "plans", "drafted.md");
    writeFileSync(
      file,
      `# Drafted\n\n## Building, 3 December 2026, session ${session}\n\nPlan only, 26 October 2026.\n\n## Built, 3 December 2026\n\nPushed to test as commit @@SHA@@.\n`,
    );
    const live = [{ sessionId: session, name: "Executor 581", status: "busy", cwd: repo }];
    try {
      const out = listWith(live);
      expect(out).toMatch(/\nBuilding\n  plans\/drafted\.md +Executor 581, since 3 December 2026/);
      expect(out).not.toMatch(/\nBuilt[^]*drafted\.md/);
      writeFileSync(
        file,
        retiredEdit(readFileSync(file, "utf8"), {
          sessionId: session,
          branch: "three-ways",
          tree: "executor-2",
          day: "3 December 2026",
        }),
      );
      const handed = listWith(live);
      expect(handed).toMatch(/\n  plans\/drafted\.md +Plan only, 26 October, handed over, resume/);
      expect(handed).not.toMatch(/\nBuilt[^]*drafted\.md/);
    } finally {
      rmSync(file, { force: true });
    }
  });

  /**
   * **Any live executor counts** (plans/queue-counts-any-executor.md): the
   * executor line is read from the sessions, not from the lock.
   */
  describe("the executor line", () => {
    // plans/executor-takes-next-ready-plan.md, part 3.
    it("says with plans ready and none alive that the next hook or timer starts one, or why none does", () => {
      const dir = mkdtempSync(join(tmpdir(), "queue-none-alive-"));
      try {
        execFileSync("git", ["init", "-q"], { cwd: dir });
        mkdirSync(join(dir, ".claude"));
        mkdirSync(join(dir, "plans"));
        writeFileSync(join(dir, ".claude", "workflow.md"), "---\nname: Lines\nbranch: test\n---\n");
        expect(listIn(dir, [])).toContain("The executor: none alive.\n");
        for (const x of ["a", "b", "c", "d", "e", "f", "g", "h"])
          writeFileSync(join(dir, "plans", `${x}.md`), header("6 November 2026"));
        expect(listIn(dir, [])).toContain(
          "The executor: none alive; 8 plans ready, and the next hook or timer starts one.\n",
        );
        writeFileSync(join(dir, ".claude", "executor.pause"), JSON.stringify({ at: "23:10" }));
        expect(listIn(dir, [])).toContain(
          'The executor: none alive; 8 plans ready, but none starts: The queue is paused since 23:10 ("resume the queue" in any session lifts it).\n',
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    const ids = {
      four: "44444444-0000-0000-0000-000000000000",
      five: "55555555-0000-0000-0000-000000000000",
      hand: "66666666-0000-0000-0000-000000000000",
      chat: "77777777-0000-0000-0000-000000000000",
    };
    afterAll(() => {
      for (const id of Object.values(ids)) rmSync(stateFile(id), { force: true });
      rmSync(join(repo, ".claude", "executor.1.lock"), { force: true });
    });

    it("lists an executor in the checkout with a released lock, and nothing more", () => {
      writeFileSync(
        join(repo, ".claude", "executor.1.lock"),
        JSON.stringify({ sessionId: ids.four, name: "Executor 4", released: 1 }),
      );
      const out = listWith([
        { sessionId: ids.four, name: "Executor 4", status: "busy", cwd: repo },
      ]);
      expect(out).toMatch(/The executor: Executor 4 \[44444444\], busy, in the checkout\.\n/);
    });

    it("says the executors, and retired on the retired one only", () => {
      writeFileSync(stateFile(ids.five), JSON.stringify({ retired: true }));
      const out = listWith([
        { sessionId: ids.four, name: "Executor 4", status: "idle", cwd: repo },
        { sessionId: ids.five, name: "Executor 5", status: "busy", cwd: repo },
      ]);
      expect(out).toMatch(
        /The executors: Executor 4 \[44444444\], idle, in the checkout; Executor 5 \[55555555\], busy, in the checkout, retired\./,
      );
    });

    it("says the plan a retired planner still holds, and the brief one is planning", () => {
      const p2 = "22222222-1111-0000-0000-000000000000";
      const p3 = "33333333-1111-0000-0000-000000000000";
      writeFileSync(
        stateFile(p2),
        JSON.stringify({ agent: "planner", retired: true, plans: ["plans/x.md"] }),
      );
      writeFileSync(stateFile(p3), JSON.stringify({ agent: "planner", brief: "plans/y.md" }));
      mkdirSync(join(repo, "plans"), { recursive: true });
      writeFileSync(
        join(repo, "plans", "y.md"),
        `# Y\n\nBrief for the planner, 26 October 2026.\n\n## Planning, 26 October 2026, session ${p3}\n`,
      );
      try {
        const out = listWith([
          { sessionId: p2, name: "Planner 2", status: "idle", cwd: repo, kind: "background" },
          { sessionId: p3, name: "Planner 3", status: "busy", cwd: repo, kind: "background" },
        ]);
        expect(out).toContain("Planner 2 [22222222], idle, retired, its plan plans/x.md");
        expect(out).toContain("Planner 3 [33333333], busy, planning plans/y.md");
      } finally {
        rmSync(stateFile(p2), { force: true });
        rmSync(stateFile(p3), { force: true });
        rmSync(join(repo, "plans", "y.md"), { force: true });
      }
    });

    it("counts a session its prompt hook marked, and not an ordinary chat", () => {
      writeFileSync(stateFile(ids.hand), JSON.stringify({ agent: "executor" }));
      const out = listWith([
        { sessionId: ids.hand, status: "busy", cwd: repo, kind: "interactive" },
        { sessionId: ids.chat, name: "Assistant", status: "busy", cwd: repo, kind: "interactive" },
      ]);
      expect(out).toMatch(/The executor: 66666666 \[66666666\], busy, in the checkout\./);
      expect(out).not.toContain("77777777");
    });

    it("leaves out the session being replaced and the retired ones when starting", () => {
      const live = [
        { sessionId: ids.four, name: "Executor 4", status: "busy", cwd: repo },
        { sessionId: ids.five, name: "Executor 5", status: "busy", cwd: repo },
      ];
      const states: Record<string, { retired?: boolean }> = { [ids.five]: { retired: true } };
      const all = sessionsOf("executor", live, [], {
        trees: [{ path: repo, branch: "" }],
        stateFor: (id) => states[id] || null,
      });
      expect(all.map((one) => [one.name, one.retired])).toEqual([
        ["Executor 4", false],
        ["Executor 5", true],
      ]);
      const blocking = all.filter((one) => one.sessionId !== ids.four && !one.retired);
      expect(blocking).toEqual([]);
    });
  });

  describe("starting beside a live executor", () => {
    const one = {
      kind: "executor" as const,
      sessionId: "aacbea39-0000-0000-0000-000000000000",
      id: "bg-123",
      name: "Executor 2",
      status: "busy",
      where: "public-sources-edits",
      branch: "codex-answers",
      holdsLock: false,
      retired: false,
      on: "",
    };
    it("refuses while one is alive, whatever the lock", () => {
      const decision = canStart({ sessions: [one], lock: null });
      expect(decision).toMatchObject({ refuse: true });
      expect("why" in decision && decision.why).toBe(
        "An executor is alive: Executor 2 [aacbea39], busy, in public-sources-edits on codex-answers. Have the assistant message it, or end it with plans end aacbea39 --now if it is stuck, then start again.",
      );
    });
    it("starts with none alive and a released lock", () => {
      const decision = canStart({
        sessions: [],
        lock: { sessionId: one.sessionId, released: 1 } as never,
      });
      expect(decision).toMatchObject({ start: true });
    });
    it("names plans end --now for a lock holder the chats were read without", () => {
      const lock = { sessionId: one.sessionId, pid: 1, name: "Executor 2" };
      const decision = canStart({ sessions: [], lock, alive: () => true });
      expect("why" in decision && decision.why).toBe(
        "An executor is alive: Executor 2 [aacbea39]. Have the assistant message it, or end it with plans end aacbea39 --now if it is stuck, then start again.",
      );
    });
    // plans/agents-read-under-load.md
    it("starts no executor while the chats cannot be read, lock or none", () => {
      const why =
        "claude agents could not be read, so no executor is started: start again once plans lists the sessions.";
      const lock = { sessionId: one.sessionId, pid: 1, name: "Executor 2" };
      expect(canStart({ sessions: [], lock, alive: () => true, unread: true })).toEqual({
        refuse: true,
        why,
      });
      expect(canStart({ sessions: [], lock: null, unread: true })).toEqual({ refuse: true, why });
    });
  });

  /** **The checkout follows its branch**: `plans sync`. */
  describe("plans sync", () => {
    let origin: string;
    let clone: string;
    const syncIn = (cwd: string) =>
      execFileSync("node", [join(here, "plan-queue.mjs"), "sync"], {
        encoding: "utf8",
        env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
      }).trim();
    let first: string;

    beforeAll(() => {
      origin = mkdtempSync(join(tmpdir(), "queue-origin-"));
      g(origin, "init", "-q", "--bare");
      clone = mkdtempSync(join(tmpdir(), "queue-clone-"));
      g(clone, "init", "-q");
      g(clone, "remote", "add", "origin", origin);
      writeFileSync(join(clone, "README"), "one\n");
      writeFileSync(join(clone, ".gitignore"), `${QUEUE_IGNORES.join("\n")}\n`);
      mkdirSync(join(clone, ".claude"), { recursive: true });
      writeFileSync(join(clone, ".claude", "workflow.md"), "---\nname: Clone\nbranch: test\n---\n");
      // A file the branch changes, and plans/ kept in git (plans/tracked-plans-worktrees.md).
      writeFileSync(join(clone, "CHANGES"), "one\n");
      mkdirSync(join(clone, "plans"));
      for (const name of ["b", "c", "d"])
        writeFileSync(join(clone, "plans", `${name}.md`), `# ${name.toUpperCase()}\n`);
      g(clone, "add", ".");
      g(clone, "commit", "-q", "-m", "one");
      first = g(clone, "rev-parse", "HEAD");
      mkdirSync(join(clone, "scripts", "hooks"), { recursive: true });
      writeFileSync(join(clone, "scripts", "hooks", "x.mjs"), "// two\n");
      writeFileSync(join(clone, "CHANGES"), "two\n");
      writeFileSync(join(clone, "plans", "a.md"), "# A, the branch's\n");
      writeFileSync(join(clone, "plans", "b.md"), "# B, the branch's\n");
      writeFileSync(join(clone, "plans", "d.md"), "# D, the branch's\n");
      g(clone, "add", ".");
      g(clone, "commit", "-q", "-m", "two");
      g(clone, "push", "-q", "origin", "HEAD:refs/heads/test");
    });
    afterAll(() => {
      rmSync(origin, { recursive: true, force: true });
      rmSync(clone, { recursive: true, force: true });
    });

    it("moves a clean checkout on a branch to origin/test, detached, and says one ahead", () => {
      // plans/executors-build-in-worktrees.md, part 5: nobody builds in the checkout.
      const on = g(clone, "symbolic-ref", "--short", "HEAD");
      const test = g(clone, "rev-parse", "origin/test");
      g(clone, "switch", "-q", "-c", "behind", first);
      expect(syncIn(clone)).toBe(`The checkout is at test, ${test.slice(0, 8)}.`);
      expect(g(clone, "rev-parse", "HEAD")).toBe(test);
      expect(() => g(clone, "symbolic-ref", "-q", "HEAD")).toThrow();
      g(clone, "switch", "-q", on);
      writeFileSync(join(clone, "README"), "ahead\n");
      g(clone, "commit", "-q", "-am", "ahead");
      expect(syncIn(clone)).toBe(
        "Not moved: the checkout is ahead of test; push or drop its commits first.",
      );
      g(clone, "reset", "-q", "--hard", test);
      g(clone, "branch", "-q", "-D", "behind");
    });
    it("names no queue in a project with no project file", () => {
      const bare = mkdtempSync(join(tmpdir(), "queue-bare-"));
      try {
        expect(listIn(bare, [])).toContain("No .claude/workflow.md here: plans init writes one.");
      } finally {
        rmSync(bare, { recursive: true, force: true });
      }
    });
    it("refuses when ahead", () => {
      g(clone, "fetch", "-q", "origin");
      g(clone, "checkout", "-q", "--detach", "origin/test");
      writeFileSync(join(clone, "README"), "other\n");
      g(clone, "commit", "-q", "-am", "other");
      expect(syncIn(clone)).toBe(
        "Not moved: the checkout is ahead of test; push or drop its commits first.",
      );
      g(clone, "checkout", "-q", "--detach", first);
    });
    // plans/tracked-plans-worktrees.md, part 3: the checkout moves past its edits as git switch does.
    /** `git status --porcelain`, its first line's leading space kept. */
    const porcelain = () =>
      execFileSync("git", ["status", "--porcelain"], { cwd: clone, encoding: "utf8" }).replace(
        /\n$/,
        "",
      );
    it("when a tracked file is edited and the branch did not change it, then sync moves and the edit is still there", () => {
      const test = g(clone, "rev-parse", "origin/test");
      g(clone, "checkout", "-q", "--detach", first);
      writeFileSync(join(clone, "README"), "edited\n");
      try {
        expect(syncIn(clone)).toBe(`The checkout is at test, ${test.slice(0, 8)}.`);
        expect(g(clone, "rev-parse", "HEAD")).toBe(test);
        expect(readFileSync(join(clone, "README"), "utf8")).toBe("edited\n");
        expect(porcelain()).toBe(" M README");
      } finally {
        g(clone, "checkout", "-q", "--", "README");
        g(clone, "checkout", "-q", "--detach", first);
      }
    });
    it("when the branch changed a file edited here, then sync does not move and names it", () => {
      g(clone, "checkout", "-q", "--detach", first);
      writeFileSync(join(clone, "CHANGES"), "edited\n");
      // A plan the branch gained, here untracked: its entry is set and set back.
      writeFileSync(join(clone, "plans", "a.md"), "# A, the branch's\n");
      try {
        expect(syncIn(clone)).toBe(
          "Not moved: test changed files that are edited here: CHANGES; commit or discard those edits first.",
        );
        expect(g(clone, "rev-parse", "HEAD")).toBe(first);
        expect(g(clone, "diff", "--cached", "--name-only")).toBe("");
        expect(readFileSync(join(clone, "CHANGES"), "utf8")).toBe("edited\n");
        expect(porcelain()).toBe(" M CHANGES\n?? plans/a.md");
      } finally {
        g(clone, "checkout", "-q", "--", "CHANGES");
        rmSync(join(clone, "plans", "a.md"), { force: true });
      }
    });
    it("when the checkout's plans differ from the branch's, then sync moves and leaves each as it reads", () => {
      const test = g(clone, "rev-parse", "origin/test");
      g(clone, "checkout", "-q", "--detach", first);
      const plan = (name: string) => join(clone, "plans", `${name}.md`);
      writeFileSync(plan("a"), "# A, the branch's\n");
      writeFileSync(plan("b"), "# B, mine\n");
      rmSync(plan("c"));
      try {
        expect(syncIn(clone)).toBe(`The checkout is at test, ${test.slice(0, 8)}.`);
        expect(g(clone, "rev-parse", "HEAD")).toBe(test);
        expect(readFileSync(plan("a"), "utf8")).toBe("# A, the branch's\n");
        expect(readFileSync(plan("b"), "utf8")).toBe("# B, mine\n");
        expect(existsSync(plan("c"))).toBe(false);
        expect(readFileSync(plan("d"), "utf8")).toBe("# D, the branch's\n");
        expect(porcelain()).toBe(" M plans/b.md\n D plans/c.md");
        expect(syncIn(clone)).toBe(`Already at test, ${test.slice(0, 8)}.`);
      } finally {
        g(clone, "checkout", "-q", "--", "plans");
        g(clone, "checkout", "-q", "--detach", first);
      }
    });
    it("moves a clean detached checkout behind test, then says it is there", () => {
      const test = g(clone, "rev-parse", "origin/test");
      expect(syncIn(clone)).toBe(`The checkout is at test, ${test.slice(0, 8)}.`);
      expect(g(clone, "rev-parse", "HEAD")).toBe(test);
      expect(syncIn(clone)).toBe(`Already at test, ${test.slice(0, 8)}.`);
    });
    // plans/executor-over-ceiling-hands-on.md, part 3.
    it("moves past untracked files under plans/", () => {
      const test = g(clone, "rev-parse", "origin/test");
      mkdirSync(join(clone, "plans", "x"), { recursive: true });
      writeFileSync(join(clone, "plans", "x.md"), "# X\n");
      writeFileSync(join(clone, "plans", "x", "sketch.md"), "# Sketch\n");
      try {
        expect(syncIn(clone)).toBe(`Already at test, ${test.slice(0, 8)}.`);
        g(clone, "checkout", "-q", "--detach", first);
        expect(syncIn(clone)).toBe(`The checkout is at test, ${test.slice(0, 8)}.`);
        writeFileSync(join(clone, "plans", "my plan.md"), "# Mine\n");
        g(clone, "checkout", "-q", "--detach", first);
        expect(syncIn(clone)).toBe(`The checkout is at test, ${test.slice(0, 8)}.`);
      } finally {
        for (const mine of ["x.md", "x", "my plan.md"])
          rmSync(join(clone, "plans", mine), { recursive: true, force: true });
      }
    });
    // plans/owners-untracked-files-left-alone.md: git carries an untracked
    // file across a detach unchanged, wherever it is.
    it("when the checkout holds an untracked .env and is behind test, then sync moves it and the .env is still there", () => {
      const test = g(clone, "rev-parse", "origin/test");
      g(clone, "checkout", "-q", "--detach", first);
      writeFileSync(join(clone, ".env"), "SECRET=mine\n");
      try {
        expect(syncIn(clone)).toBe(`The checkout is at test, ${test.slice(0, 8)}.`);
        expect(g(clone, "rev-parse", "HEAD")).toBe(test);
        expect(readFileSync(join(clone, ".env"), "utf8")).toBe("SECRET=mine\n");
        expect(g(clone, "status", "--porcelain")).toBe("?? .env");
      } finally {
        rmSync(join(clone, ".env"), { force: true });
      }
    });
    it("when an untracked file would be overwritten by the move, then sync does not move and names it", () => {
      g(clone, "checkout", "-q", "--detach", first);
      // test tracks scripts/hooks/x.mjs; here it is the owner's, untracked.
      mkdirSync(join(clone, "scripts", "hooks"), { recursive: true });
      writeFileSync(join(clone, "scripts", "hooks", "x.mjs"), "// mine\n");
      try {
        expect(syncIn(clone)).toBe(
          "Not moved: untracked files would be overwritten: scripts/hooks/x.mjs; move them first.",
        );
        expect(g(clone, "rev-parse", "HEAD")).toBe(first);
        expect(readFileSync(join(clone, "scripts", "hooks", "x.mjs"), "utf8")).toBe("// mine\n");
      } finally {
        rmSync(join(clone, "scripts"), { recursive: true, force: true });
      }
    });
    it("when an untracked directory sits where the move puts a file, then sync does not move and names it", () => {
      g(clone, "checkout", "-q", "--detach", first);
      // test tracks the file scripts/hooks/x.mjs; here x.mjs is the owner's directory.
      mkdirSync(join(clone, "scripts", "hooks", "x.mjs"), { recursive: true });
      writeFileSync(join(clone, "scripts", "hooks", "x.mjs", "ü.txt"), "mine\n");
      try {
        expect(syncIn(clone)).toBe(
          "Not moved: untracked files would be overwritten: scripts/hooks/x.mjs; move them first.",
        );
        expect(g(clone, "rev-parse", "HEAD")).toBe(first);
      } finally {
        rmSync(join(clone, "scripts"), { recursive: true, force: true });
      }
    });
    it("moves the primary checkout when run from a worktree, never the worktree", () => {
      g(clone, "checkout", "-q", "--detach", first);
      const tree = join(mkdtempSync(join(tmpdir(), "queue-tree-")), "w");
      g(clone, "worktree", "add", "-q", "--detach", tree, first);
      try {
        const test = g(clone, "rev-parse", "origin/test");
        expect(syncIn(tree)).toBe(`The checkout is at test, ${test.slice(0, 8)}.`);
        expect(g(clone, "rev-parse", "HEAD")).toBe(test);
        expect(g(tree, "rev-parse", "HEAD")).toBe(first);
      } finally {
        g(clone, "worktree", "remove", "--force", tree);
      }
    });
    it("ignores a kind of queue file the project's .gitignore lacks, then moves the checkout", () => {
      // A project set up before the third kind: its .gitignore lacks it.
      g(clone, "checkout", "-q", "--detach", "origin/test");
      writeFileSync(
        join(clone, ".gitignore"),
        ".claude/executor.*\n.claude/planner.*\n.claude/worktrees/\n.claude/app-token.*\n.claude/github-*\n.claude/webhook.*\n.claude/refreshes.*\n.claude/handover.*\n.claude/tokens.*\n.claude/builds.*\n.claude/follows.*\n.claude/twins.*\n.claude/settings.local.json\n.claude/settings.executor.json\n.claude/settings.planner.json\n.claude/settings.assistant.json\n.claude/settings.maker.json\n.claude/workflow.local.md\n.claude/outbox/\n.claude/outbox-timer.json\n.claude/message-key.pem\n.claude/inbox-told.json\nplans/inbox/\n",
      );
      g(clone, "commit", "-q", "-am", "two kinds");
      const behind = g(clone, "rev-parse", "HEAD");
      writeFileSync(join(clone, "README"), "three\n");
      g(clone, "commit", "-q", "-am", "three");
      g(clone, "push", "-q", "origin", "HEAD:refs/heads/test");
      g(clone, "checkout", "-q", "--detach", behind);
      writeFileSync(join(clone, ".claude", "asking.deferred"), "{}\n");
      const exclude = join(clone, ".git", "info", "exclude");
      const before = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
      try {
        const test = g(clone, "rev-parse", "origin/test");
        expect(syncIn(clone)).toBe(
          `Added .claude/asking.*, .claude/handed.*, .claude/assistant.* to .git/info/exclude. The checkout is at test, ${test.slice(0, 8)}.`,
        );
        expect(g(clone, "rev-parse", "HEAD")).toBe(test);
        expect(g(clone, "status", "--porcelain")).toBe("");
        // The tracked .gitignore is left as it is; the line is added once.
        expect(g(clone, "diff", "--name-only")).toBe("");
        expect(syncIn(clone)).toBe(`Already at test, ${test.slice(0, 8)}.`);
        expect(readFileSync(exclude, "utf8").split("\n")).toContain(".claude/asking.*");
        // An assistant chat's start file too (plans/project-follow-ups-reach-the-project.md).
        expect(readFileSync(exclude, "utf8").split("\n")).toContain(".claude/assistant.*");
      } finally {
        rmSync(join(clone, ".claude", "asking.deferred"), { force: true });
        writeFileSync(exclude, before);
      }
    });
    it("ignores Claude Code's worktrees under .claude/, then moves the checkout", () => {
      // A project set up before: its .gitignore has the kinds, not the folder.
      g(clone, "checkout", "-q", "--detach", "origin/test");
      writeFileSync(
        join(clone, ".gitignore"),
        ".claude/executor.*\n.claude/planner.*\n.claude/asking.*\n.claude/handed.*\n.claude/assistant.*\n.claude/app-token.*\n.claude/github-*\n.claude/webhook.*\n.claude/refreshes.*\n.claude/handover.*\n.claude/tokens.*\n.claude/builds.*\n.claude/follows.*\n.claude/twins.*\n.claude/settings.local.json\n.claude/settings.executor.json\n.claude/settings.planner.json\n.claude/settings.assistant.json\n.claude/settings.maker.json\n.claude/workflow.local.md\n.claude/outbox/\n.claude/outbox-timer.json\n.claude/message-key.pem\n.claude/inbox-told.json\nplans/inbox/\n",
      );
      g(clone, "commit", "-q", "-am", "three kinds");
      const behind = g(clone, "rev-parse", "HEAD");
      writeFileSync(join(clone, "README"), "four\n");
      g(clone, "commit", "-q", "-am", "four");
      g(clone, "push", "-q", "origin", "HEAD:refs/heads/test");
      g(clone, "checkout", "-q", "--detach", behind);
      mkdirSync(join(clone, ".claude", "worktrees", "x"), { recursive: true });
      writeFileSync(join(clone, ".claude", "worktrees", "x", "f"), "\n");
      try {
        const test = g(clone, "rev-parse", "origin/test");
        expect(syncIn(clone)).toBe(
          `Added .claude/worktrees/ to .git/info/exclude. The checkout is at test, ${test.slice(0, 8)}.`,
        );
        expect(g(clone, "rev-parse", "HEAD")).toBe(test);
        expect(g(clone, "status", "--porcelain")).toBe("");
        expect(syncIn(clone)).toBe(`Already at test, ${test.slice(0, 8)}.`);
      } finally {
        // The exclude keeps its lines: the tests after this one find
        // nothing to add, as origin/test's .gitignore lacks the folder.
        rmSync(join(clone, ".claude", "worktrees"), { recursive: true, force: true });
      }
    });
    it("says a failed fetch on every answer", () => {
      g(clone, "remote", "set-url", "origin", join(origin, "gone"));
      try {
        g(clone, "switch", "-q", "-c", "side");
        expect(syncIn(clone)).toMatch(
          /^git fetch failed \(.+\), so this is test as last fetched\. The checkout is at test, /,
        );
      } finally {
        g(clone, "checkout", "-q", "--detach", "origin/test");
        g(clone, "branch", "-D", "-q", "side");
        g(clone, "remote", "set-url", "origin", origin);
      }
    });
  });

  /** **The executors run at high effort** (part 4): the agent file's, on the command line. */
  it("passes the agent file's effort to a start, and none without one", () => {
    const agents = join(repo, "agents-fixture");
    mkdirSync(agents, { recursive: true });
    const env = {
      ...process.env,
      CLAUDE_PROJECT_DIR: repo,
      WORKFLOW_STARTS_LOG: join(repo, ".claude", "starts.log"),
      WORKFLOW_USAGE_FILE: join(repo, ".claude", "usage.json"),
      // A list that reads, with no sessions: an unread one starts no executor,
      // and CI has no claude to read.
      WORKFLOW_LIVE: "[]",
    };
    const dry = () =>
      execFileSync("node", [join(here, "plan-queue.mjs"), "start", "--dry", "plans/x.md"], {
        encoding: "utf8",
        env,
      });
    try {
      // The plugin's own executor runs at high effort, scoped by the plugin's name.
      expect(dry()).toContain('"--agent" "workflow:executor" "--effort" "high"');
      writeFileSync(
        join(agents, "executor.md"),
        "---\nname: executor\neffort: high\n---\n\nBody.\n",
      );
      expect(agentEffort("executor", agents)).toBe("high");
      writeFileSync(join(agents, "executor.md"), "---\nname: executor\n---\n\neffort: low\n");
      expect(agentEffort("executor", agents)).toBe("");
    } finally {
      rmSync(agents, { recursive: true, force: true });
    }
  });
});
