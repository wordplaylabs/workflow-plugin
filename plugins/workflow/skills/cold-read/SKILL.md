---
name: cold-read
description: How to have a text read cold before another agent or a person works from it. Three readers who know only the text and the context named for it flag each word they cannot define and each sentence they read two ways, you rewrite, and new readers read it again, three rounds at most, one for a short plan. Use before handing on a plan, a short plan or a brief, when a project's file asks for a doc to be read cold, or when asked whether a text can be followed by someone who was not there when it was written.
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

| The text | Read | Context, in this order |
|---|---|---|
| a plan, or a short plan (the assistant's plan for a small change) | whole | the handbook; the project's `CLAUDE.md`; the docs its header (the lines between its title and its first `## ` section) names after the words "Read with", not the plans it rests on |
| a brief (the assistant's request to the planner) | whole | the handbook; the project's `CLAUDE.md` |
| a doc of the project | as the project file's paragraph on cold reading says (under any heading; a project file with no such paragraph has no doc read): whole, or the passages added or reworded | the files that paragraph names, or none |

Nothing else is context: not the chat, not the code, not a file the
text points at.

A plan, a short plan or a brief is read as a draft,
`plans/<topic>/draft.md`, which the queue does not see, and written to
its place in `plans/` only once the loop has ended, since a file there
can be taken as soon as it is written. The draft is then deleted.

## A round

Start three readers in one turn, `workflow:cold-reader`, one each on
the models `fable`, `opus` and `sonnet` (the Agent tool's `model`).
When the Agent tool refuses one of those models, that reader runs on
`opus`, and a flag only the two `opus` readers share counts as one
reader's. Give each these lines and nothing more, least of all what you
expect it to trip on: a `Text` line for each file of the text, then one
`Context` line and one `For` line.

    Text: <path>, whole.
    Context: <paths, in reading order | none>.
    For: <who reads it and what they do with it, in a line>.

For passages, a file's `Text` line is `Text: <path>, only the passages
beginning "<first words>", "<first words>".` Several docs changed by
one piece of work are one text, a `Text` line each, read with one
`Context` line; when one of them is a context file of another, the
`Context` line is none and that file's `Text` line comes first.

A reader that gives no answer in its form is started once more, new,
on its model. Then, from the answers there are:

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
- **Refused**: a flag that asks for a reason or a history; one that
  asks for an example the text's own reader does not need for its work;
  one that asks for what that reader will find in a file the text
  names.

A rewrite changes words, never a decision, and keeps the text under the
length its kind is held to (a short plan six thousand characters, a
plan thirty thousand, any other text no longer than before the first
round).

## When it stops

- A short plan has one round, whatever it found. After it, fix what it
  found by the rules of "A round", stop, and, when two readers shared a
  flag, say it was not read again.
- Two readers share a flag when they name the same word or the same
  sentence, or misread the same thing the same way. A refused flag
  counts as no flag.
- A round in which no two readers share a flag is the last: fix what
  single readers flagged, by the rules above, and stop.
- Otherwise, for any text but a short plan, rewrite, and run the next
  round with three new readers. A reader that has read the text is no
  longer cold, so none is sent the rewrite.
- Three rounds at most, nine readers for a text. After the third, fix
  what it found by the rules of "A round", stop, and say it was not
  read again.

## What you write down

One line. In a plan, a short plan or a brief it goes under a last
section headed `## Read cold, <date>`, after every other section; a
section added later goes above it; for a doc, in the "Built" section
the executor (the agent that builds a plan) writes in its plan, after
`Read cold:`. `"<word>"` is a flagged word, or
a flagged sentence's first words; "Left as written" names each flag of
any round you did not act on, with why; one round is written `1 round`.

`<n> rounds, <m> readers. The last round: <nothing two readers shared | two readers shared "<word>", …, fixed after it and not read again>. Left as written: <"<word>" (<why>), … | nothing>.`
