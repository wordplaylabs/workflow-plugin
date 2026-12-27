import { describe, expect, it } from "vitest";
import { sharedCode as shared } from "../../plugins/workflow/scripts/plan-queue.mjs";
import "./helpers";

describe("sharedCode", () => {
  // The files the plans below name, the repository's.
  const docs = ["docs/labs.md", "notes/x.MDX", "a/b.markdown", "a/b.TXT", "a/c.rst", "a/d.adoc"];
  const REPO = ["src/w.js", "src/x.js", "src/y.js", "src/z.js", ...docs];
  type Plan = { path: string; text: string; state: string };
  const sharedCode = (plan: Plan, plans: Plan[]) => shared(plan, plans, { repo: REPO });
  const plan = (title: string, body: string, head = "") =>
    `# ${title}\n\nPlan only, 1 December 2026, for Javi.${head}\n\n## The change, part by part\n\n${body}\n`;
  const at = (path: string, text: string, state = "ready") => ({ path, text, state });
  const b = at("plans/b.md", plan("B", "Change src/x.js and src/y.js."));

  it("names a plan not built that changes a code file the plan changes, with the files", () => {
    const a = at("plans/a.md", plan("A", "Change src/x.js and src/y.js."), "building");
    expect(sharedCode(b, [a, b])).toEqual([
      { path: "plans/a.md", files: ["src/x.js", "src/y.js"] },
    ]);
    for (const state of ["ready", "planned", "handed"])
      expect(sharedCode(b, [{ ...a, state }, b]).map((one) => one.path)).toEqual(["plans/a.md"]);
    for (const state of ["built", "dropped", "brief"])
      expect(sharedCode(b, [{ ...a, state }, b])).toEqual([]);
  });

  it("names none that rests on the plan, or that the plan rests on", () => {
    const a = at("plans/a.md", plan("A", "Change src/x.js."));
    const rests = at("plans/b.md", plan("B", "Change src/x.js.", " It rests on plans/a.md."));
    expect(sharedCode(rests, [a, rests])).toEqual([]);
    const restedOn = at("plans/a.md", plan("A", "Change src/x.js.", " It rests on plans/b.md."));
    expect(sharedCode(b, [restedOn, b])).toEqual([]);
  });

  it("names none of the plan's topic", () => {
    const lands = "\n\nLands: topic queue.";
    const a = at("plans/a.md", plan("A", "Change src/x.js.", lands));
    const mine = at("plans/b.md", plan("B", "Change src/x.js.", lands));
    expect(sharedCode(mine, [a, mine])).toEqual([]);
  });

  // When a fix is written that changes src/x.js while another fix, ready and
  // not built, changes it too, then it is named.
  it("names another of the day's fixes that changes a code file the fix changes", () => {
    const fix = (path: string) => at(path, plan("F", "Change src/x.js.", "\n\nLands: fix."));
    expect(sharedCode(fix("plans/f.md"), [fix("plans/e.md"), fix("plans/f.md")])).toEqual([
      { path: "plans/e.md", files: ["src/x.js"] },
    ]);
    const now = at("plans/n.md", plan("N", "Change src/x.js.", "\n\nLands: fix, now."));
    expect(sharedCode(now, [fix("plans/e.md"), now])).toEqual([
      { path: "plans/e.md", files: ["src/x.js"] },
    ]);
  });

  it("reads a short plan's files under The change (Codex C2)", () => {
    const short = (path: string, title: string) =>
      at(
        path,
        `# ${title}\n\nShort plan, 1 December 2026, by the assistant.\n\n## The change\n\nChange src/x.js.\n\n## Building it\n\nRun the checks.\n`,
      );
    expect(sharedCode(short("plans/s.md", "S"), [b, short("plans/s.md", "S")])).toEqual([
      { path: "plans/b.md", files: ["src/x.js"] },
    ]);
  });

  it("names none that shares no file", () => {
    const other = at("plans/a.md", plan("A", "Change src/z.js."));
    expect(sharedCode(b, [other, b])).toEqual([]);
  });

  it("names none that shares only prose, whatever the ending's case", () => {
    const prose = at("plans/a.md", plan("A", `Change ${docs.join(", ")} and src/z.js.`));
    const mine = at("plans/c.md", plan("C", `Change ${docs.join(", ")} and src/w.js.`));
    expect(sharedCode(mine, [prose, mine])).toEqual([]);
    // Shared prose beside shared code: only the code is named.
    const both = at("plans/a.md", plan("A", "Change docs/labs.md and src/x.js."));
    const withDoc = at("plans/b.md", plan("B", "Change docs/labs.md and src/x.js."));
    expect(sharedCode(withDoc, [both, withDoc])).toEqual([
      { path: "plans/a.md", files: ["src/x.js"] },
    ]);
  });

  it("two plans that name one file differently are told of each other", () => {
    const whole = at("plans/a.md", plan("A", "Change src/x.js."));
    const last = at("plans/c.md", plan("C", "Change `x.js`."));
    expect(sharedCode(whole, [whole, last])).toEqual([{ path: "plans/c.md", files: ["src/x.js"] }]);
    expect(sharedCode(last, [whole, last])).toEqual([{ path: "plans/a.md", files: ["src/x.js"] }]);
  });

  it("a name that is no file makes no note", () => {
    const one = at("plans/a.md", plan("A", "Change page/route.get and `page/route.get`."));
    const two = at("plans/c.md", plan("C", "Change page/route.get and `page/route.get`."));
    expect(sharedCode(one, [one, two])).toEqual([]);
    expect(sharedCode(two, [one, two])).toEqual([]);
  });
});
