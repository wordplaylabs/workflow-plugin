---
name: cold-read
description: How to have a text read cold before another agent or a person works from it. Readers who know only the text and the context named for it flag each word they cannot define and each sentence they read two ways, and you rewrite: one reader once for a plan, a short plan or a brief, two in rounds for a project's own doc read whole, one once for its passages, three in rounds for what a user reads. Use before handing on a plan, a short plan or a brief, when a project's file asks for a doc to be read cold, and before a text is posted on GitHub for people to read, or when asked whether a text can be followed by someone who was not there when it was written.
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
| a doc of the project that its own agents and contributors read, new or rewritten whole | whole, when the project file's paragraph on cold reading names it (under any heading; a project file with no such paragraph has no doc read) | the files that paragraph names, or none | two, on `opus` and `fable`, two rounds at most |
| the passages added or reworded in such a doc | their parts alone, by "A passage's part" | the same | one, on `opus`, once |
| a doc that paragraph names as one a user of the product reads | whole, or the passages added or reworded, as that paragraph says | the same | three, on `fable`, `opus` and `sonnet`, three rounds at most |
| on GitHub, an issue's or a pull request's title and body, or a comment that answers nobody's, such as a review, any of them on a page a second person reads (one other than the owner that the project file's **People** heading gives a login, on that page, by "A text posted on GitHub") | its open copy (what a person sees without opening anything), by "A text posted on GitHub" | the files the project file's paragraph on cold reading names for a text on GitHub, else those it names as context for all its docs alike, else none; then, for a comment, the page it goes on (the issue or pull request, with the comments it answers), by "A text posted on GitHub" | three, on `fable`, `opus` and `sonnet`: two rounds at most when the whole open copy is read, one round when only passages of it are (its new lines, by "A body written again") |
| on GitHub, any other text: such a title and body or comment that no second person reads, a comment that answers a person, or lines added to the issue of rare cases (the standing issue titled "Rare cases the reviews left for later") | the same | the same | one, on `sonnet`, once |

A plan or a short plan that makes a person's act lose something for good
is checked by the first paragraph of "The strings a person sees" before
it is read, even when it adds or changes no string.

Nothing else is context: not the chat, not the code, not a file the
text names outside its header, and not the handbook. A reader judges
the writing and need not know how the agents work, so the handbook is
context only where a header or the project file's paragraph names it,
as any doc is.

A plan or a brief is read as a draft,
`plans/<topic>/draft.md`, which no executor takes, and written to
its place in `plans/` only once the loop has ended, since a file there
can be taken as soon as it is written. The draft is then deleted. A
short plan is read where it is, `plans/<topic>.md`: the queue gives one
the assistant writes to no executor until `plans start` names it.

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

## A passage's part

A passage of a doc the project's own agents read is given with its part
of that doc and no other line: the list item that holds it, or else the
paragraph, from its first line to its last; the section, when the
passage is a heading. Passages in one part share it. Write the part on
the `Text` line:

    Text: <path> lines <first>-<last>, only the passages beginning "<first words>", "<first words>".

Two parts of one doc are `<path> lines 64-66 and 80-92`. A flag on a
word or a name that another line of the doc explains is refused: whoever
works by the doc has all of it.

## The strings a person sees

A plan or a short plan that makes a person's act lose something for
good, a new act or one already there, checks the strings shown at that
act's last step, in every place the act can be done, even when it
changes none of them. For each place where none tells of the loss, add
the warning, shown at that step, to the plan's "The words" table. In the
same table, change any of those strings that says the act can be undone.

When the "The words" table of a plan or a short plan adds or changes a
string a person sees, cut those strings in the table by the first of the
three rules below. Copy them, each with the place its row names and
nothing of the other columns, to `plans/<topic>/words.md`, beside the
draft, and start that file's three readers in the turn that starts the
plan's one reader:

    Text: plans/<topic>/words.md, whole.
    Context: none.
    For: a person using <the product>, who meets each string in the place its row names and sees no other column.

Three rules keep a string short:

- **Cut it before the first round** to two things at most: what
  happened, and what the person can do, the second only when it is not
  obvious. It never tells what follows once they have done it. Words a
  catalogue entry, a house rule or the owner requires stay, and so does
  a loss that cannot be undone, told before the act, in words such as
  "This can't be undone." A string shown at the last step before
  such an act must tell of the loss: add it now, before you count,
  unless another string shown at the same moment on the same page does;
  where the length below leaves no room, give the warning a string of
  its own there. Where the project's own rule for its wording gives a
  length, no string is longer.
- **It never grows by its reading.** Count each string's characters
  once it is cut: after no round has it more. Answer a flag by a plainer
  word, a cut or a new order, never by an explanation added to the
  string. A flag that none of these answers is left, named under "Left
  as written", and counts as no flag in "When it stops".
- **Its place answers for it.** The person meets the string on its
  page, just after what they did; the readers know the place by name
  alone, and nothing of that act. A flag that the page or the act
  answers is refused.

A string keeps the words its row rests on: where a flagged word or
sentence comes from the catalogue entry, a house rule, the product the
string follows or the owner, leave it and name it under "Left as written" in the line of
"What you write down". A loss that cannot be undone, told before the
act, may be reworded, never cut. Write each rewritten string back into the
draft's table, copy the strings to `words.md` again before a next
round, and delete `words.md` when you delete the draft, which is
written to `plans/` only once these rounds end too. For a short plan,
read in its place, the rewritten strings go into the plan's own "The words" table
and `words.md` is deleted once the rounds end. These readers screen the words. They do not stand in for a test with the
people who use the product, which only the owner can arrange.

## A text posted on GitHub

The people of a project read an issue, a pull request and a comment on
GitHub with none of the chats, plans or agents' words behind them. A
step file is a doc of the plugin you post by, such as its
`docs/github.md` or `docs/description.md`; the posted file is the file
the text is posted from. You have written the text by the plugin's
`docs/github-writing.md`, beside the handbook (its `docs/workflow.md`).

- **When**: before the command that posts the text, and before the
  project's `Check` of its file (the command the project file's
  **Issues** heading names), since a rewrite is new text. The agent
  that wrote the text has it read.
- **A second person reads it** when the page the text is on shows one:
  a person other than the owner whom the project file's **People**
  heading gives a login in backticks, who opened that pull request or issue, is asked to review
  it, has reviewed it or has commented on it. Read
  the page once before the text's first round, as it then stands: for a pull request `gh pr view <n> --json
  author,reviewRequests,reviews,comments --jq '[.author.login,
  .reviewRequests[].login, .reviews[].author.login,
  .comments[].author.login] | map(select(. != null)) | unique | .[]'`,
  for an issue `gh issue view <n> --json author,comments --jq
  '[.author.login, .comments[].author.login] | unique | .[]'`. When
  one of the logins printed is one **People** gives a person other than
  the owner, a second person
  reads that page: its title, its body and each comment that answers
  nobody's, as you write them there, are read by the table's three
  readers, in place of the one. A pull request or an issue not yet made
  has no page, and a project whose file gives no login has nobody to
  match: in both, no second person reads, and the text you write has
  the one reader.
- **The open copy** is what the readers are given: the posted file's
  path with `.open.md` in place of `.md`. Its first line is `# <the
  title>` when you set or rewrite a title. Then the body as a person
  sees it without opening anything: each `<details>` block cut to its
  `<summary>` line, each HTML comment and each picture's line left out.
  A text with no title of yours and nothing to cut is its own open
  copy. A round's rewrite goes into the posted file and its title, and
  the open copy is made again from them before the next round.
- **Only your own words are read.** Kept in the open copy, but a flag
  on it is refused: a line the step file gives word for word with only
  a number, a name, a date, an address or a cause filled in; words
  copied as written from a person, a commit's title or a plan, except a
  pull request's title, which is read. A text with none of your words is not
  read at all: the plan comment (the collapsed comment holding the
  whole plan on its issue), the description of the day's fixes pull
  request (the one pull request a day that holds that day's small
  fixes), and a description left as it was when a pull request only
  has its base branch merged in.
- **A body written again** is read only at the open copy's lines that
  the body on GitHub does not hold word for word, given as passages of
  the whole open copy, and at its title when that is written again. The
  readers see the lines around the passages, and a flag on a word those
  lines explain is refused. With no such line and no
  title written again, there is no reading and no record.
- **The page it goes on**, for a comment, a reply or not: the posted
  file's path with `.thread.md` in place of `.md`, holding `# <the
  issue's or pull request's title>`, then that issue's or pull
  request's body as written, then, for a reply, each comment it
  answers, as written, oldest first, under its writer's login. It is
  the last file of the `Context` line. A new issue and a pull request's
  description go on no page and have none.
- **The `For` line**: `For: a person on <the project> who reads this on
  GitHub as <an issue | a pull request's description | a review | a
  summary | a comment | the answer to their comment>, and has seen no
  plan or chat behind it.`
- **The `Rules` line**: `Rules: <the plugin's docs/github-writing.md>`,
  and after it `, .claude/workflow.md lines <first>-<last>` when the
  project file has a `## Writing` heading, that heading's part. A line
  two readers report against the same rule is rewritten so that it
  keeps the rule; one a single reader reports, when you see the rule
  broken too. The fix is a cut, a split or a new order, never added
  words. Refused: a report on a line the step file gives word for
  word, or on a person's words. The readers count nothing; you count
  a title's characters, a comment's or a review's open copy, the words
  a sentence and the bullets.
- **A word of the workflow itself** (an agent's name, the queue, a
  plan's section) is replaced by an everyday word here, never refused,
  the sentence shortened elsewhere when the word is longer:
  the people who read the post on GitHub are not the project's agents.
- **What its reader already knows gets no definition.** Refused: a
  flag on a word the page it goes on uses, and on a name for the
  product or a thing in it that the project's docs or the files on the
  `Context` line use.
  No definition is added to a text for GitHub: a flagged word its
  reader may not know is replaced by an everyday word, or the sentence
  is reworded.
- **The text stays short.** A rewrite keeps each line's shape as its
  step file gives it (a bullet's bold lead and its one sentence, a
  line's most characters), and the text is never longer, in characters, after a round
  than before the first. A flag whose fix would lengthen the text is left,
  and named under "Left as written" (by "What you write down").
- **Nothing holds a post back.** After the last round allowed, the fix
  is made and the text is posted.
- **The record**: once posted, one line added at the end of
  `plans/github/read-cold.md` by one appending write (`>>`), never a
  rewrite of the file: `- <d Month yyyy>, <the address the post
  printed, or a patched comment's html_url>: <the line of "What you
  write down">`. Then the `.open.md` and `.thread.md` files are deleted.
  Nothing of the reading goes in the text.

## A round

Start the text's readers in one turn, `workflow:cold-reader`, each on
its model from the table (the Agent tool's `model`). When the Agent
tool refuses a reader's model, that reader runs on `opus`, and a flag
that only it and the reader already on `opus` share counts as one
reader's. Give each these lines and nothing more, least of all what you
expect it to trip on: a `Text` line for each file of the text, then one
`Context` line, one `For` line and, for a text posted on GitHub, one
`Rules` line.

    Text: <path>, whole.
    Context: <paths, in reading order | none>.
    For: <who reads it and what they do with it, in a line>.
    Rules: <paths>.

For passages, a file's `Text` line is `Text: <path>, only the passages
beginning "<first words>", "<first words>".` In a doc the project's
own agents read, the path is followed by the lines of the passages'
parts, by "A passage's part". Several docs changed by
one piece of work and read by the same row of the table are one text,
a `Text` line each, read with one `Context` line; when one of them is a context file of another, that
file comes off the `Context` line and its `Text` line comes first. A doc
given in part is written `<path> lines <first>-<last>` on the
`Context` line, and `<path> lines 64-66 and 80-92` for two parts.

A reader that gives no answer in its form is started once more, new,
on its model; when that one gives none either, the line counts only the
readers that answered, `0 readers` included. Then, from the answers there are:

- **A word.** Explain it in a clause where it is first used, or use the
  everyday word. A word inside a string of a plan's "The words" table
  (its list of the strings a person sees) is explained in that
  string's row when the plan's reader flags it, and answered by "The
  strings a person sees" when the string's own readers do. Act on every
  word two readers flag, and on a word one reader flags unless the
  context or an earlier line of the text does explain it.
- **A sentence** two readers flag, or that two say wrongly in the same
  way under "In my words" (the reader's own account of the text):
  rewrite it so it reads one way. One that a single reader flags is
  rewritten when you too can read it both ways.
- **Refused**: a flag that asks for a reason or a history; one that asks
  for an example the text's own reader does not need for its work; one
  that asks for what that reader will find in a file the text names; one
  on the text's header or its `## Read cold` section, which are lines
  the queue reads to file the text; in a text the project's agents or
  contributors read, but not in a text posted on GitHub, one on a word of the workflow itself, such as an
  agent's name, the queue, or a section name every plan has ("Done
  when"). The text's own reader knows such a word from its agent file
  and the handbook, which the cold reader was not given.

A rewrite changes words, never a decision, and keeps the text under the
length its kind is held to (a short plan six thousand characters, a
plan thirty thousand, each string a person sees its own length before
the first round, as "The strings a person sees" says, any other text no
longer than before the first round).

## When it stops

- A plan, a short plan, a brief, the passages of a doc the project's
  own agents read, a text on GitHub that no second person reads, a comment on GitHub that answers a person or lines added to the issue of rare cases has one reader and one round. Fix
  what it flagged, by the rules of "A round" for one reader's flag,
  and rewrite any sentence its "In my words" gets wrong; then stop.
- With two or three readers, two share a flag when they name the same
  word or the same sentence, misread the same thing the same way, or
  report the same line against the same rule.
  A refused flag counts as no flag.
- A round in which no two readers share a flag is the last: fix what
  single readers flagged, by the rules above, and stop.
- Otherwise rewrite, and run the next round with new readers on the
  same models. A reader that has read the text is no longer cold, so
  none is sent the rewrite.
- Two rounds at most, four readers, for a doc the project's own agents
  read when it is read whole; three rounds, nine readers, for what a user reads; for a title, body
  or comment that answers nobody's on a page a second person reads, two rounds, six readers in all, when its
  whole open copy is read, and one round, three readers, when only
  passages are. After the
  last round allowed, fix what that round found by the rules of "A
  round", stop, and say the fix was not read again.

## What you write down

One line. In a plan, a short plan or a brief it goes under a last
section headed `## Read cold, <date>`, after every other section; a
section added later goes above it; for a doc, in the "Built" section
the executor (the agent that builds a plan) writes in its plan, after
`Read cold:`; for a text posted on GitHub, in `plans/github/read-cold.md`,
by "A text posted on GitHub". `"<word>"` is a flagged word, or
a flagged sentence's first words; "Left as written" names each flag of
any round you did not act on, with why; one round is written `1 round`.

`<n> rounds, <m> readers. The last round: <nothing two readers shared | two readers shared "<word>", …, fixed after it and not read again>. Left as written: <"<word>" (<why>), … | nothing>.`

With one reader the line is `1 round, 1 reader. Fixed: <"<word>", … |
nothing>. Left as written: <"<word>" (<why>), … | nothing>.` The line
for a plan's strings is the `<n> rounds, <m> readers` line, begun with
`The words:`, after the plan's line in the same section.
