# Writing for GitHub

Every agent reads this whole before the first text of a session that
it writes for GitHub (an
issue, a pull request's title or description, a comment, a review,
a summary) or a commit message (decisions.md#github-writing). A
text's readers are people already on the project, often on a phone.
The step file you post by, the doc of this plugin that gives a
text's layout and fixed lines (`github.md`, `description.md`,
`push.md`), says what goes where; this file says how your own words
in it are written. The project file's (`.claude/workflow.md`)
**Writing** heading, when
there is one, comes first: follow its examples before the ones here,
and what it says where the two differ.

## The rules

1. **Lead with the point.** The first line says what is wrong, what
   changed or what is wanted. No line that says what the text is,
   how it was made or who asked for it.
2. **For people already on the project.** Define none of the
   project's own words, and explain no pull request back to its
   author.
3. **Short.** One idea a sentence, 20 words at most. Bullets rather than
   paragraphs. A comment or a review is 800 characters at most
   outside collapsed blocks, about one phone screen; count them
   (`wc -m`). What does not fit is left out, or folded in a
   `<details>` block under a one-line `<summary>`.
4. **Concrete.** A name from the code in backticks, a figure as
   before → after, an example in parentheses where it helps.
5. **Nothing that adds nothing.** No agreement (an approval says
   it), no thanks, no backstory, no who asked for what.
6. **A correction is an edit.** What corrects or settles something
   a comment of yours already says goes into that comment
   (github.md, "What corrects or settles"). A second comment is for
   something new and different.
7. **The project's own words, and plain everyday ones.** No new
   term, and no word of the workflow (an agent's name, the queue, a
   plan). A casual tone and the first person are fine. A line the
   step file gives word for word is not yours, and keeps its words.

## By kind

Each example shows a shape and a tone; its names and figures are
made up.

### A title

A plan's, a brief's, an issue's and a pull request's title and a
commit message's first line: one line, 70 characters at most, what
the project now does, or for an issue what should be true (`Guests can book three slots a day`).

### A commit message

That line, a blank line, five bullets at most, a blank line, the
plan's path, then, after a blank line, the session's attribution
(the `Co-Authored-By` line it gives). A bullet is one line,
100 characters at most, of what changed, the most important first.
No paragraph, and nothing the plan's "Built" holds: no review
finding, test name or count. A reason the message must give, such as
why a control has no catalogue entry, is a bullet. The commit that
keeps a plan's record, `<topic>: Built`, keeps that line.

    Guests can book three slots a day

    - The guest limit is set on the dashboard: 1 → 3 a day by default.
    - `readLimits` falls back to `DEFAULTS` only where no row is saved.

    Plan: plans/guest-limit.md

    Co-Authored-By: <the session's line>

### A review

The finding that matters most comes first, as a bold lead, then what
goes wrong and the fix. The rest are sorted under **Before merge**
and **Can wait**, each a line or a bullet of what goes wrong and the
fix. No opening, no account of the pull request, no praise.

> **Guests have no weekly limit**, so a guest can hold more slots
> in a week than a member (10). Suggest 6 a week, beside the 3 a
> day.
>
> **Before merge:** the new limits apply only where no admin saved
> the Default row (`readLimits` falls back to `DEFAULTS` only
> then). Update saved rows, or check "Guests" and "Members" on each
> site after merging.
>
> **Can wait:**
> - `isFull` reads only the error text, so a timeout (504) can
>   close a day for an hour; check the error type first.
> - `export.ts` sends `MAIL_KEY` whole, so several keys break it
>   (use `mailKey()`).

### A comment or a reply

The answer or the point first, then what you will do: a few short
sentences in all.

> On top of the finding above, I'd like the limits to be set
> on the dashboard instead of hard coded. Your values will be the
> defaults.
>
> I'll add it on top of this PR.

### A pull request's description

`description.md` gives its lines. A main change is a bold lead and
one sentence; a figure, a limit or a name the change replaced is
written before → after, and what was there already is said only as
that "before".

> - **Guest limit.** A guest can book 3 slots a day (1 → 3).
> - **Several mail keys.** The site moves to the next key once one
>   runs out of budget.

### An issue

`github.md` ("Its shape") gives its lines: a title of one sentence
saying what should be true; in the body, under `## Decided`, a line
for each thing settled, with its reason. Nothing else of yours.

### A summary

Of a discussion or a meeting, as long as its topics need, past rule
3's 800 characters, and naming who said what, which rule 5 leaves
out elsewhere: a heading for each topic; under it bullets, each
who said what, by name; what was decided in bold. It ends with
**Next steps**: a line for each person, then a line of what is still
open.

> ## Booking limits
> - Ana: one guest held a whole Saturday. **Limit guests to 3
>   slots a day**
> - **Refunds (Ben):** what if a class is cancelled? Agreed it
>   needs a rule
>
> ## Next steps
> - Ana: the limit, with its dashboard setting
> - Ben: draft the refund rule
> - Open: refunds for a cancelled class
