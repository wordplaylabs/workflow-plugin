---
name: cold-read
description: How to have a text read cold before another agent or a person works from it. Readers who know only the text and the context named for it flag each word they cannot define and each sentence they read two ways, and you rewrite: one reader once for a plan, a short plan or a brief, two in rounds for a project's own doc, three in rounds for what a user reads. Use before handing on a plan, a short plan or a brief, when a project's file asks for a doc to be read cold, or when asked whether a text can be followed by someone who was not there when it was written.
---

# Having a text read cold

You wrote the text knowing what its reader does not: the chat, the code
you read, the words you coined on the way. So it reads clearly to you
whatever it says. A cold reader knows only the text and the context
named for it; each word it cannot define is one you explain or replace
(the handbook's "What an agent writes for another to read is read
cold"). The handbook is the workflow plugin's `docs/workflow.md`, at the
path your agent file gives; the project file is the project's
`.claude/workflow.md`.

## What is read, and with what context

| The text | Read | Context, in this order | Readers |
|---|---|---|---|
| a plan, a short plan (the assistant's plan for a small change) or a brief (the assistant's request to the planner) | whole | the project's `CLAUDE.md`; for a plan or a short plan the docs its header (the lines between its title and its first `## ` section) names after the words "Read with", each in part or whole by "A doc a header names", not the plans it rests on | one, on `sonnet`, once |
| the strings a person sees that a plan or a short plan adds or changes | its "The words" table, by "The strings a person sees" | none | three, on `fable`, `opus` and `sonnet`, three rounds at most |
| a doc of the project that its own agents and contributors read | as the project file's paragraph on cold reading says (under any heading; a project file with no such paragraph has no doc read): whole, or the passages added or reworded | the files that paragraph names, or none | two, on `opus` and `fable`, two rounds at most |
| a doc that paragraph names as one a user of the product reads | the same | the same | three, on `fable`, `opus` and `sonnet`, three rounds at most |

Nothing else is context: not the chat, not the code, not a file the
text names outside its header, and not the handbook. A reader judges
the writing and need not know how the agents work, so the handbook is
context only where a header or the project file's paragraph names it,
as any doc is.

A plan, a short plan or a brief is read as a draft,
`plans/<topic>/draft.md`, which the queue does not see, and written to
its place in `plans/` only once the loop has ended, since a file there
can be taken as soon as it is written. The draft is then deleted.

## A doc a header names

A doc named after "Read with" with one or more names in parentheses
after its path, as in `docs/labs.md` ("Creator pages and search
engines"), is context at those parts alone. A doc with no parentheses
is context whole.

A name is the first words of a heading of the doc, or of one of its
paragraphs or list items, read past the `**`, the `- ` or the backtick
they open with. When a heading and another line both begin with the
name, the part is the heading's. A heading's part runs to the line before the next
heading of its level or a higher one. A paragraph's or a list item's
part runs to its last line, with the lines indented under an item.
Find the part's first and last line (`grep -n` for the name) and write
their numbers on the reader's `Context` line, as "A round" shows.

A name the doc does not hold is one of two things. When it is a rule of
the handbook, in bold at the start of one of its paragraphs, nothing is
given for that name, neither a part of the doc nor the handbook; the
doc's other named parts are given, and a doc whose every name is such
a rule is given whole. Otherwise the header is wrong: correct the name
to the doc's own words before the reading.

## The strings a person sees

When the "The words" table of a plan or a short plan adds or changes a
string a person sees, copy its strings, each with the place its row
names and nothing of the other columns, to `plans/<topic>/words.md`,
beside the draft, and start its three readers in the turn that starts
the plan's one:

    Text: plans/<topic>/words.md, whole.
    Context: none.
    For: a person using <the product>, who meets each string in the place its row names and sees no other column.

A string keeps the words its row rests on: where a flagged word or
sentence comes from the catalogue entry, a house rule, the product the
string follows or the owner, leave it and name it under "Left as written" in the line of
"What you write down". Write each rewritten string back into the
draft's table, copy the strings to `words.md` again before a next
round, and delete `words.md` when you delete the draft, which is
written to `plans/` only once these rounds end too. These readers screen the words. They do not stand in for a test with the
people who use the product, which only the owner can arrange.

## A round

Start the text's readers in one turn, `workflow:cold-reader`, each on
its model from the table (the Agent tool's `model`). When the Agent
tool refuses a reader's model, that reader runs on `opus`, and a flag
that only it and the reader already on `opus` share counts as one
reader's. Give each these lines and nothing more, least of all what you
expect it to trip on: a `Text` line for each file of the text, then one
`Context` line and one `For` line.

    Text: <path>, whole.
    Context: <paths, in reading order | none>.
    For: <who reads it and what they do with it, in a line>.

For passages, a file's `Text` line is `Text: <path>, only the passages
beginning "<first words>", "<first words>".` Several docs changed by
one piece of work and read by the same row of the table are one text,
a `Text` line each, read with one `Context` line; when one of them is a context file of another, that
file comes off the `Context` line and its `Text` line comes first. A doc
given in part is written `<path> lines <first>-<last>` on the
`Context` line, and `<path> lines 64-66 and 80-92` for two parts.

A reader that gives no answer in its form is started once more, new,
on its model; when that one gives none either, the line counts only the
readers that answered, `0 readers` included. Then, from the answers there are:

- **A word.** Explain it in a clause where it is first used, or use the
  everyday word; a word inside a string of a plan's "The words" table
  (its list of the strings a person sees) is explained in that
  string's row. Do it for every word two readers flag. Do it for a
  word one reader flags unless the context or an earlier line of the
  text does explain it.
- **A sentence** two readers flag, or that two say wrongly in the same
  way under "In my words" (the reader's own account of the text):
  rewrite it so it reads one way. One that a single reader flags is
  rewritten when you too can read it both ways.
- **Refused**: a flag that asks for a reason or a history; one that asks
  for an example the text's own reader does not need for its work; one
  that asks for what that reader will find in a file the text names; one
  on the text's header or its `## Read cold` section, which are lines
  the queue reads to file the text; in a text the project's agents or
  contributors read, one on a word of the workflow itself, such as an
  agent's name, the queue, or a section name every plan has ("Done
  when"). The text's own reader knows such a word from its agent file
  and the handbook, which the cold reader was not given.

A rewrite changes words, never a decision, and keeps the text under the
length its kind is held to (a short plan six thousand characters, a
plan thirty thousand, any other text no longer than before the first
round).

## When it stops

- A plan, a short plan or a brief has one reader and one round. Fix
  what it flagged, by the rules of "A round" for one reader's flag,
  and rewrite any sentence its "In my words" gets wrong; then stop.
- With two or three readers, two share a flag when they name the same
  word or the same sentence, or misread the same thing the same way.
  A refused flag counts as no flag.
- A round in which no two readers share a flag is the last: fix what
  single readers flagged, by the rules above, and stop.
- Otherwise rewrite, and run the next round with new readers on the
  same models. A reader that has read the text is no longer cold, so
  none is sent the rewrite.
- Two rounds at most, four readers, for a doc the project's own agents
  read; three rounds, nine readers, for what a user reads. After the
  last round allowed, fix what that round found by the rules of "A
  round", stop, and say the fix was not read again.

## What you write down

One line. In a plan, a short plan or a brief it goes under a last
section headed `## Read cold, <date>`, after every other section; a
section added later goes above it; for a doc, in the "Built" section
the executor (the agent that builds a plan) writes in its plan, after
`Read cold:`. `"<word>"` is a flagged word, or
a flagged sentence's first words; "Left as written" names each flag of
any round you did not act on, with why; one round is written `1 round`.

`<n> rounds, <m> readers. The last round: <nothing two readers shared | two readers shared "<word>", …, fixed after it and not read again>. Left as written: <"<word>" (<why>), … | nothing>.`

With one reader the line is `1 round, 1 reader. Fixed: <"<word>", … |
nothing>. Left as written: <"<word>" (<why>), … | nothing>.` The line
for a plan's strings is the `<n> rounds, <m> readers` line, begun with
`The words:`, after the plan's line in the same section.
