import { describe, expect, it } from "vitest";
import { agentsChoice, untiered } from "../../plugins/workflow/scripts/catalogue.mjs";
import "./helpers";

describe("agentsChoice", () => {
  const text = `# Words

- **Bare today.** (the agent's choice, 29 October)
- **With a clause.** (the agent's choice, 29 October, nothing found in GitHub or Gmail)
- **With a sentence.** (the agent's choice, 29 October) GitHub and Gmail differ.
- **Bare and older.** (the agent's choice, 2 May)
- **Bare in ISO.** (the agent's choice, 2026-10-29)
- **A person's, bare.** (Javi, 29 October)
- **A product's.** (as GitHub does, 29 October)
- **A source's.** (per GOV.UK, 29 October)
`;

  it("lists every entry at the retired tier, reasoned or not, never a person's or a product's", () => {
    expect(agentsChoice(text)).toEqual([
      "**Bare today.** (the agent's choice, 29 October)",
      "**With a clause.** (the agent's choice, 29 October, nothing found in GitHub or Gmail)",
      "**With a sentence.** (the agent's choice, 29 October) GitHub and Gmail differ.",
      "**Bare and older.** (the agent's choice, 2 May)",
      "**Bare in ISO.** (the agent's choice, 2026-10-29)",
    ]);
  });

  it("reads a rule's tier from its own tag, never from the struck-through rule kept under it", () => {
    const history = `- **Save, not Submit.** (Javi, 29 October)
  ~~**Submit.**~~ (the agent's choice, 1 January)
- **Over history.** (the agent's choice, 29 October)
  ~~**Older.**~~ (Javi, 1 January) He said so.
`;
    expect(agentsChoice(history)).toEqual([
      "**Over history.** (the agent's choice, 29 October) ~~**Older.**~~ (Javi, 1 January) He said so.",
    ]);
  });

  it("reads the tier only right after the bold statement or at the rule's end, never a parenthesis inside the statement or mid-body", () => {
    expect(
      agentsChoice("- **Per-step (per row) toggle.** (the agent's choice, 29 October)\n"),
    ).toEqual(["**Per-step (per row) toggle.** (the agent's choice, 29 October)"]);
    // A product's tag inside the statement does not make the tier.
    expect(
      agentsChoice(
        "- **Sorted (as GitHub does, 1 May) by date.** (the agent's choice, 29 October)\n",
      ),
    ).toEqual(["**Sorted (as GitHub does, 1 May) by date.** (the agent's choice, 29 October)"]);
    // Nor does the retired tag inside the statement or the body.
    expect(
      agentsChoice(
        "- **Grid (the agent's choice, 2 May) keys.** (Javi, 29 October)\n- **Rows.** (Javi, 29 October) Once (the agent's choice, 2 May).\n",
      ),
    ).toEqual([]);
    expect(untiered("- **X.** (as GitHub does, 29 October)\n")).toEqual([]);
    // A tag-shaped parenthesis in the body, or in the statement, is no tier.
    expect(
      untiered(
        "- **Rows toggle.** Each row (Javi, 29 October) has one.\n- **Per-step (per row, 2 May) toggle.**\n",
      ),
    ).toEqual([
      "**Rows toggle.** Each row (Javi, 29 October) has one.",
      "**Per-step (per row, 2 May) toggle.**",
    ]);
    // The tag that ends the rule is its tier.
    expect(untiered("- **Rows toggle.** Each row has one switch. (Javi, 21 October)\n")).toEqual(
      [],
    );
    expect(agentsChoice("- **Save.** Saves the draft. (the agent's choice, 29 October)\n")).toEqual(
      ["**Save.** Saves the draft. (the agent's choice, 29 October)"],
    );
    // A closed parenthesis inside a source's name is part of the tier.
    expect(
      untiered("- **Use sentence case.** (per Microsoft Writing Style Guide (2024), 29 October)\n"),
    ).toEqual([]);
  });

  it("reads no rule inside a fenced example, and reads the README's rules", () => {
    const readme =
      "# Decisions\n\nAn entry looks like this:\n\n```md\n- **Example.** (the agent's choice, 29 October)\n- **No tier.**\n```\n\n- **Real.** (the agent's choice, 29 October)\n";
    expect(agentsChoice(readme)).toEqual(["**Real.** (the agent's choice, 29 October)"]);
    expect(untiered(readme)).toEqual([]);
  });
});
