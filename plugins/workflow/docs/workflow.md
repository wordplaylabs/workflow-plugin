# The workflow

Two forms, in any project: the queue, where an assistant answers and
routes, planners write plans and executors build them, as many at once
as the project's `executors` says; and the compact form's one maker.
The owner's part is the decisions. Each rule is named by its bold
lead-in, which the agent files cite; they hold the steps, and why each
rule was decided is its entry in `decisions.md`, cited at the end of
its paragraph.

## The agents

**Plan, then build, in two sessions.** A change of any size is planned by
one session and built by another, with the context cleared between: the
plan is the spec for one change, and the project's docs are the standing
context. Each agent runs as the whole session: `workflow:planner` (Fable, effort high) writes the
plan; `workflow:executor` (Opus, `--effort high`, which outranks a
settings file's effort) builds it through the checks, the reviews and
the push; `workflow:assistant` (Opus, effort medium, the agent a project's plain
chats open as) answers and routes; `workflow:maker` (Opus, effort high) is the compact
form's one chat, which decides, builds and records.
(decisions.md#plan-then-build)

**The owner talks to one chat.** `<Project> Assistant` is the only chat
that asks him anything or tells him anything: a planner's question
reaches him there, in the planner's words, and every plan built is said
there. Planners and executors work behind it, in no list of his, so no
start of one alerts his phone: when he asks what one is doing, the
assistant reads its conversation and tells him. What he writes in one,
from a terminal on its machine, is passed to the assistant. With none
open, or the open one cold (no turn for 55 minutes or more, so its
prompt cache, kept an hour, has expired or is about to), whoever has something for it opens one (`plans
start --agent assistant`). The chat sets no scheduled prompt
(a prompt that Claude Code sends a chat on a clock): while a plan, a brief or a
note from GitHub waits or is worked on, the queue looks every half
hour for a fault (a building plan whose executor is not running, an
executor's start put off until later, a note nobody handled, the open
chat held half an hour by a question with a message waiting behind it)
and sends the chat a message only when it finds one; a chat held by a
question is replaced by a fresh one, as a cold one is
(decisions.md#queue-check, decisions.md#question-moves-on). It is compacted where it
is: the queue starts it with Claude Code's auto-compact window, the
setting that decides when Claude Code compacts the chat (it compacts
about 52k tokens under it), at the `assistant` entry of the project
file's `reuse` key (180k tokens when it gives none) until five of the
project's assistant compactions are measured, and after that at the
window worked out from them ("A chat is kept while it is cheaper than
a fresh one"), never under 100k; a compaction is told
what to keep, and the
chat goes on with nothing said to him; nothing it owes is kept in a
file of its own. One assistant chat is open, the one the queue started
or he wrote in, whichever happened last (`.claude/assistant.json`): a chat of
the name he writes in becomes the open one at that prompt and is told
which chat it replaced; a chat over its ceiling with no
window, opened before the queue set one or by hand, is replaced by a
copy of itself started with the window (`claude --bg --resume`), the
copy first and the old one stopped once the copy is listed, tried again
each minute while it is busy; any other chat of the name sends a
worker's message on to the open chat and, when the queue started it, is
stopped once idle, or at once when its question was handed to the open
chat; a chat he opened by hand is left running, and becomes the open
chat again when he writes in it. A chat with no process is not open, so one
is opened beside its row; none is opened while `claude agents` cannot
be read; what the queue sends goes to the open chat, and a cold, idle
open chat is replaced by a fresh one when a message is for it: the
fresh chat is started first and the old one stopped once the fresh one
is confirmed running, and an old one the queue did not start (opened in
a terminal or the Claude app) is left running, as the queue stops only
its own chats, and sent none of the queue's messages
(decisions.md#cold-takes-fresh); and
`plans end <id> --now` ends one he names. (decisions.md#one-chat)

**An agent file is the agent's instructions, and a start prompt names
the work.** Each agent file says what the agent does, in the order it
does it, each rule once and in the file of the agent that acts on it,
as an instruction with the handbook rule it rests on named in
parentheses, never the history of how it was decided; a negative is
paired with what to do instead; emphasis words are not used; an agent
file is fifteen thousand characters at most, which a test holds, and
one over it gives a procedure to the step file read at that step or
loses a repeat (decisions.md#agent-file-length); a procedure the agent
runs in one phase of one mode is a file the agent
reads at that step, named in the agent file, thirty thousand
characters at most, which a test holds, and split by step once it is
over (decisions.md#step-file-length); a line the agent would
find by opening a file the plan or the project file names is left out;
and a string the scripts parse (a section heading, a line `plans`
reads, a message's first line) is written out exactly, in backticks.
The step files are `docs/push.md` (the executor's push and what follows
it), `docs/handing-on.md` (the assistant's short plan and brief, and the
daily prompt), `docs/after-a-build.md` (what the assistant does when a
plan is built or planned: the follow-ups and the decisions taken),
`docs/github.md`, `docs/landing.md`,
`docs/description.md`, and `docs/github-writing.md`, which says how a
text for GitHub and a commit message are worded. The prompt the queue starts a chat with is one line: the path and what
it is (`Plan plans/<x>.md: it is a brief.`, `Build plans/<x>.md.`, `Built: plans/<x>.md.`, `Daily: <the file>.`), and a hook's words
are the state and the facts, with the rule named by its heading in the
agent file where the agent must act. (decisions.md#agent-file-is-instructions)

**An agent's report is short.** What is said to the owner, by the
assistant or the maker, leads with what changed for him and what waits
on him, a behavior as When … then …, then where the record is (the
plan's path, the pull request's link), in at most ten lines; a planner's
or an executor's final message is the record alone, what it wrote or
pushed and how it was handed on, since the `Planned:` or `Built:`
message to the assistant carries what was for him; a "Built" section opens with its landing line, then one
line for the "Done when" lines that hold, with the commands run and
their counts, one line per line that does not hold or was checked
another way, the deviations, the decisions taken for the owner, "Needs
a decision", the Codex paragraph
and the Usage line, and nothing the plan already says.
(decisions.md#report-is-short)

**A brief or a plan is a prompt for the agent that reads it**, and is
written as one. Four parts, in this order, under these headings: *What
was asked*, the outcome and why, in the owner's words as a paragraph of
the writer's; *Decided*, what is already settled, each with its reason
(left out when nothing is); *Done when*, each line a check the reader can
run or see and that comes back pass or fail, with the command where there
is one and a number where there is one; *Where to look*, the reference to
follow by its path, the earlier decisions by their plan or entry, and the
artifact itself (the message quoted, the log, the address), never a
description of it. The answer's form is the reader's agent file, so the
prompt does not repeat it. A line whose removal would cause the reader no
mistake is cut; what the reader will find by opening the file it is
pointed at is not copied in. The executor's briefs to its subagents, the
planner's `For` brief and the plan's own sections are the same four parts
with the plan's detail between them. (decisions.md#brief-is-a-prompt)

For example, the brief that asked for this rule:

```
# Briefs and plans are written as prompts for the agent that reads them

Brief for the planner, 2 November 2026, by the assistant with Javi.
The planner's plan replaces this file.

## What was asked

The planner reads every brief and the executor every plan, so each is a
prompt: Javi wants them written by Anthropic's current prompt guidance,
and the docs every agent reads written the same way.

## Done when

- The assistant's brief, the short plan and the planner's plan each
  follow the guidance.
- One real brief and one real plan, rewritten under the new rules, are
  shorter and still complete.
- When a rewritten file is read cold, then no two readers of its last
  round share a flag, and each says what the file asks and how to check
  it is done.

## Where to look

- The guidance:
  https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/overview,
  https://code.claude.com/docs/en/best-practices (cut any line whose
  removal causes no mistake) and
  https://code.claude.com/docs/en/prompt-library.md (the outcome, a
  check, a reference, a measurable target, the artifact, the answer's
  form).
- The example: the first project's
  `plans/audit-duplication-and-reinvention.md`, rewritten on 2 November
  from 466 to about 250 words by those patterns, its content approved by
  Javi.
- What changes: `agents/assistant.md` (the short plan and the brief),
  `agents/planner.md` (the plan's shape), `agents/executor.md` (where it
  reads them) and `docs/workflow.md`.
```

**A behavior is written as a scenario**, When <what the person does>,
then <what they see>, one per line: in a brief's and a plan's "Done
when", in a plan's decisions where they state a behavior, and in the
agents' messages to the owner. "**When** I connect Google from the
account page, **then** a toast at the bottom says "Google is connected"
and goes after a few seconds." Each scenario in a plan's "Done when"
names the test that checks it or says it is looked at on screen, and for
one looked at on screen the executor names the screenshot that shows it;
the executor writes one test per scenario where one fits; a
check by command (a test, a lint, a grep) stays a command.
(decisions.md#behavior-as-scenario)

**What an agent writes for another to read is read cold.** Its writer
knows the chat, the code and the words coined on the way, so the text
reads clearly to it whatever it says. A cold reader
(`workflow:cold-reader`) is given the text and only the context named
for it: no chat, no repository, no history and no handbook but where a
header or the project file names it as a doc, since a reader judges the writing and need not know how the agents work. It
reports the words it cannot define from what it has read so far, the
sentences it can read two ways, and what the text asks, in its own
words; it reports nothing on the text's header (its lines above the
first section) or its `## Read cold` section, which are lines the queue
reads to file the text. The writer explains or replaces the words,
rewrites the sentences, and refuses a request for a reason or for what
a named file holds. A round is the readers started at once on one
version of the text; a round's rewrite is read by new readers, and the
rounds end with the one in which no two readers flag the same thing.
How much reading a text gets goes by who will read it. A plan, a short
plan or a brief, before it is handed on: one reader on the model
`sonnet`, once, with the project's `CLAUDE.md` and, for a plan or a
short plan, the docs its header names after "Read with", each at the
part named in parentheses after its path, or whole when no part is
named. A doc the
project's own agents and contributors read: two readers, on `opus` and
`fable`, two rounds at most, when it is read whole; one, on `opus`,
once, for the passages added or reworded in it, given with the list
item or paragraph that holds them and no other line of the doc. What a user of the product reads (the
strings of a plan's "The words" table and the docs the project file
names as a user's): three readers, on `fable`, `opus` and `sonnet`,
three rounds at most; they screen the words and do not stand in for a
test with users. A text posted on GitHub for people to read is read
before it is posted, its title and what is outside a collapsed block,
the writer's own words only: by one reader on `sonnet`, once; by those
three readers, in place of the one, only when a second person reads
the page it is on and the text is that issue's title and body, that
pull request's title and description or a comment on that issue or
pull request that answers nobody's, lines added to the issue of rare
cases keeping the one; a second person is anyone other than the owner whom the
project file's **People** heading gives a login, who opened that issue or
pull request, is asked to review it, has reviewed it or has commented
on it; those three read in two rounds at
most when the text is read whole and one when only passages of it
are; a comment's readers are
given the issue or pull request it goes on, a flag on what its reader
knows is refused, no definition is added and the text is never longer
after its reading; the readers of any text on GitHub also report each
line that breaks the rules of `docs/github-writing.md`; what its reading found is a line of
`plans/github/read-cold.md`, never in the text. A plan, a short plan or a brief ends with a last
section, `## Read cold, <date>`, saying what its reading found. A plan
or a brief is read as a draft the queue does not see, written to its
place in `plans/` once its reading has ended; a short plan is read in
`plans/`, where the queue keeps it from every executor until `plans
start` names it. A project's docs are read cold
only when its project file names them, with the context that file
names: a doc new or rewritten from top to bottom is read whole, any
other by the passages added or reworded, and the line the `cold-read`
skill writes, saying what the reading found, goes in the "Built" of the
plan that changed the doc. The steps are the
`cold-read` skill. (decisions.md#read-cold)

**The checkout is for reading**: the planner and the assistant read the
project there, at the branch as of the last start; one that finds the
tree dirty (`git status`) reads the file from the branch (`git show
origin/<branch>:<path>`) and says so. (decisions.md#reading-beside-a-build)

**The planner and the assistant read the specifics themselves and hand out
only bounded, read-only sweeps**: one answer shape, a turn limit, nothing
that writes; beside them only the cold readers of what they write ("What
an agent writes for another to read is read cold"), and for the
assistant the reviewer of two twins ("A brief can be planned twice,
apart"). (decisions.md#bounded-sweeps)

**A plan is built once it is written**, and a short plan as soon as
`plans start` has named it: order is asked only when another plan already
waits, and a dependency is written into the plan.
(decisions.md#built-once-written)

**Which session a topic goes to.** The assistant ends every topic in one
of four exits: answered; a call for a person the project names, said in
a line, with a message drafted only when the owner asks; a short plan
for the executor; or a brief for the planner, which holds the four
parts. A change described in a few sentences, inside rules the
project holds, with at most two strings resting on a product looked up
(any number free), no schema or privacy change and no person's rule
reversed, is a short plan; anything else is a brief.
(decisions.md#which-session)

**An idea is asked about before anything is written**: the assistant
answers it, then asks the owner with the question tool whether it becomes
an issue (in a project with an Issues heading and `land: pull-request`),
a brief or nothing yet; a clear bug, an objective fix or a request to
build, plan or file asks nothing, and a doubt between the two is asked
(the assistant's "Where each topic ends"). (decisions.md#idea-asked-first)

**Every new topic starts in the assistant's chat**, and what he writes in
a worker's chat is passed there. A planner's chat holds
the plans it wrote until an executor's `## Building` line takes each. The
owner carries no message between agents, and no chat sends him a
command to run. (decisions.md#new-topic-to-assistant)

**What he writes in a worker's chat is passed on, and the assistant
writes it.** A planner or an executor sends his words to the assistant
chat, `From <owner>: said in <chat's name>, <d Month>.`, then his words,
and does nothing else with them; the assistant puts them to him once
and writes the short plan, brief or follow-up. A change he asks the
assistant for, to a plan a live planner holds, goes to that planner as
`Change from <owner>: plans/<x>.md.` with his words, and is his word:
it goes in "Decided" with no second question. A person's comment on a
plan's issue reaches its planner the same way, as `Change from
<name>: plans/<x>.md.` under the commenter's name, and goes in
"Decided" too (decisions.md#comment-answered). A message that only
informs is information; one that asks anything else is reported and
not acted on. (decisions.md#chat-that-heard-it)

**Handed to the assistant** is one route for every worker's message to
him: `plans start --agent assistant [<path>]` (the path of the plan or
brief the message is about), run first, names one chat to send to, by
its name and bracketed id: the open one alone, or one it opens when none is open or the
open one is cold; then one message to that chat as named, its first line one of
four: `Question for <owner>: plans/<x>.md.` and `Planned:
plans/<x>.md.` from a planner, `Built: plans/<x>.md.` from an executor
after every push, `From <owner>: said in <chat's name>, <d Month>.`
from either. A message for another project's assistant chat goes by
`plans send <Project>`, which hands it to that project's queue, on this
machine or another; one it cannot hand over yet is kept and tried
again, and the assistant tells the owner once that it waits ("Another
project's chat" in `docs/handing-on.md`). A message sent instead by
that chat's name, for a project `plans send` does not know yet, goes
only to a chat the list of chats shows as running, never to one it
marks `offline`, and one that is not sent is told to the owner as not
sent.
(decisions.md#handed-to-the-assistant,
decisions.md#another-projects-chat, decisions.md#sibling-projects)

**Asked only when it is costly to undo.** The assistant, for itself or
after a build, and a planner in its own plan take an open decision by
its recommended option, and do not ask the owner, wherever a short plan
could undo it ("Which session a topic goes to"): how a thing looks, its
words, its place, a small behavior, and a finding the result review ends
`As the plan says`. He is asked, whatever raised it: money; privacy or
a legal text; the loss of anyone's data; weaker security; what cannot be
undone or is published; whether a feature is made, and its direction or scope; the
reversal of a rule that carries a person's name; a part that belongs to
another person; and what he wrote in a worker's chat (a planner's or an
executor's), before it is acted on. A doubt whether a decision is one of
these is asked. Where no option is clearly the better, the product
people know is looked up first, by the `design-research` skill, and its
way is the recommended option. A planner writes each decision it takes
on a line with no number in the plan's "Decisions for <owner>", where a
numbered one is a question to him, and in its `Planned:` message, `Taken for <owner>: <the question, in a clause>. <The option>: <what he will see>.`
The assistant writes each, its own and a planner's, in
`plans/decisions-taken.md` marked `New:`; its next summary lists those
lines, each as what he will see, and takes the mark off. A reply of his
that names another choice is a follow-up plan. The follow-up of
such small decisions is one plan for all that one build left, and
carries no `Result review:` line, so a topic does not come round again.
(decisions.md#asked-only-when-costly)

**Asked in plain words.** The owner reads a question on his phone, in the
question tool's dialog, with none of the chat in front of him: first what
it is about, in his words, then the situation in two or three sentences,
then what each choice means to him and costs him. Nothing is called by its
name in the code, nothing in backticks; the header is the topic in a word
or two; each label is what he gets, each description what it costs; the
recommended option first and marked; one decision per question, up to four
a call. A choice is named by what he gets, never by its place ("the
first option") or by an earlier message he may not have in front of him;
and no question asks whether to hold work, since work goes on unless he
said to hold it. `scripts/plain-words.mjs` refuses a question that names
code, is one sentence or names a choice by its place. Not this: header `Connect`,
question `Should the connect script keep the terminal open after the
hand-over, or exit on Ctrl+C?`, options `Keep open` / `Exit`. But this:
header `Hand-over`, question `This is about what a reader sees after they
hand a document over to someone else, the change you asked for this
morning. Today the page they land on stays open until they close it
themselves, which some readers take as the hand-over having failed. The
choice is whether that page closes on its own once the hand-over is
confirmed.`, options `Closes on its own (Recommended)`, description `The
reader sees a confirmation and the page goes; costs nothing unless they
wanted to go back to it`; `Stays open`, description `As today; costs the
readers who think it failed`. (decisions.md#asked-in-plain-words)

## The project file

**A project's part is one file, `.claude/workflow.md`**: frontmatter the
hooks read and a body the agents read; `plans init` writes a starter, the
name defaulting to the directory's and the branch to the remote's
default, or the branch checked out. (decisions.md#project-file)

```
---
name: Docs                # the project's name in session names
branch: test              # the branch the executor pushes, fast-forward
run: checks.yml           # the workflow that does what the local checks cannot (a deploy), read after a push straight to the branch; omit when CI only repeats them
land: pull-request        # a pull request per topic, and one more for each day's small fixes (once that day's pull request is merged, the day's later small fixes get a new pull request); omit to push everything
timezone: Europe/Madrid   # the project owner's time zone, by its name in the IANA time zone database: the day a small fix belongs to, and the date in the title of that day's pull request, are that zone's; omit to use the machine's clock
ui:                       # paths a user sees, for the edit-time hook; a one-file catalogue with no paths of its own governs them all
  - "src/components/**"
catalogue: docs/patterns  # the design catalogue: a directory or one file; omit for none
inherits:                 # catalogues this one overrides by id, farthest first
  - ../.claude/decisions
tools:                    # tool names whose calls change what a person sees
  - "mcp__server__write_.*"
mcp:                      # MCP configs every chat here gets (plans chat, plans start)
  - .mcp/server.json
deny:                     # MCP tools an agent here may never call, by agent
  assistant:
    - "mcp__server__write_.*"
form: compact             # one chat decides and builds; omit for the full queue
executors: 2              # how many executors build at once, each in its own worktree; omit for one; a machine's plugin option executors (see Installing) may lower it there, and .claude/workflow.local.md may replace it for one checkout and its worktrees
resources:                # heavy steps that only so many executors may run at once; a step takes a slot with plans hold; `machine` (the whole machine's slots: one, or the machine's plugin option machine_slots) needs no line here, every project has it
  browser: 1
reuse: 200000             # the context above which a finished session retires while this project has under five sessions of the agent: one number, or a map of executor and planner; with history the queue works the ceiling out from this project's transcripts; a map's assistant is the assistant chat's auto-compact window, 180000 when the map gives none, until five of its compactions are measured, then the queue works the window out from them
daily: /file-reports      # a prompt the assistant chat is given once a day, at 07:00 by the machine's clock; or a map of prompt and at (hh:mm)
labels:                   # for each label named under it, a prompt the assistant chat is given when one of the repository's own GitHub Actions workflows (github-actions[bot]) opens an issue with that label already on it, or comments on an open issue that has it; needs land: pull-request and a "## Issues" heading in this file
  tests-failed: /plan-failures
reports:                  # when a file that one of the paths matches is written or rewritten, such as the report of a job that runs for hours, the assistant chat is told and does what the prompt line below says; the queue looks every five minutes
  prompt: /read-report
  paths:
    - "runs/**/report.md"
reviews:                  # the reviews before a push. With no reviews key, four: plan, code-review, codex and result. The result review runs only where the plan asks for it by a line beginning "Result review:"; of the other three, a small build (see "A small build runs the plan review alone") runs the plan review alone. A project whose form is compact (the form key above) runs no review unless this key names some
  - code-review
sensitive:                # path globs where a change of any size gets every review, such as a schema or the code that reads or writes people's data
  - "prisma/**"
note: \JaviAI             # the writing plugin's note command; omit for notes in the report
reply: \javi              # the command the author answers notes with
---
```

**`form: compact` is the compact form**: one chat, `workflow:maker`,
decides and builds, and the queue's hooks do nothing. A project moves
between the forms by this line alone; `branch` may be omitted, and the
maker then commits nothing; it reads no `land`. (decisions.md#compact-form)

**A project's chats open as its agent, from the project's own
settings.** A plain `claude` in a project with a project file opens as
`workflow:assistant`, or as `workflow:maker` with `form: compact`, by
the `agent` key of its `.claude/settings.local.json`, each person's
own and git-ignored. `/workflow:setup` writes it; the session-start
hook writes it where no settings file of the project or the person
names an agent, or the one that applies is the other of the two, moves
it when the form changed, and says in the owner's own chat that the
next one opens as it. An agent anyone else named, any but the two, is
left alone. The plugin sets none itself, and a folder with no
project file opens as Claude Code's own.
(decisions.md#chats-open-as-the-agent)

**One person's setup is in `.claude/workflow.local.md`**, beside the
project file and ignored by git: frontmatter alone, between two `---`
lines, each of the last five keys meaning what it means in the project
file. (decisions.md#private-project-file)

```
---
projects:                 # where this project sends a message for another project's queue (plans send): that project's checkout's path on this machine, or its webhook's address
  Other: /home/me/other
senders:                  # the public key of each project whose messages this one's webhook takes, in the form that project's plans send --key prints
  Other: <key>
# these five replace the project file's value whole when written here
timezone: Europe/Madrid
executors: 3
reuse: 200000
daily: /file-reports
mcp:
  - .mcp/own-server.json
---
```

It takes these seven keys and no other, since any other is the
project's rule and one checkout would build by other rules unseen.
`projects` and `senders` in the project file are not read. For each of
the five, the value here is used whole in place of the project file's,
and the two are never merged; a key here with nothing under it gives
the plugin's default, whatever the project file says. The queue reads
the file from the main checkout, the folder the worktrees are made from,
at every use, since a worktree holds no file git ignores, and the
plugin adds it to `.git/info/exclude` when a chat starts. The assistant
writes it, on the owner's word in its own chat and never on a
message's. `plans check` names a key in the wrong file, and a private
file git tracks or does not ignore. A message refused because its
sender is not under `senders` is counted, and `plans` gives the count
for a day after the last one, with nothing of the message in it.

**`land: pull-request` lands by pull request.** A plan's author writes
where it lands in a `Lands` line under its header paragraph; absent the
key, the executor pushes everything to the branch and the line means
nothing; `docs/landing.md` holds the executor's steps, and
`docs/description.md` how a pull request's description and title are
written.
(decisions.md#land-by-pull-request)

- **A topic** (`Lands: topic <name>.`): one branch named for the topic,
  a commit per plan, pushed after each; its pull request opens by itself
  when a plan of it is built and no other plan of it is ready, handed
  over or being built, and nobody marks a
  topic ready; a plan with no `Lands` line is a topic of its own; the
  pull request it lands in or is
  stacked on may follow the name (`; lands in #52.`), and `plans` says a
  `Lands` line it cannot read and the topics still waiting for a pull
  request, each with why. (decisions.md#topic-landing)
  A later plan joins an open pull request, however many plans it
  holds: the description is written again, its screenshots attached with `gh pr edit --attach`, and nothing
  is posted. (decisions.md#joined-pull-request)
- **A fix** (`Lands: fix.`): where a plan lands when it joins no open
  pull request and no topic `plans` lists: the day's fixes pull
  request. Such a plan gets a topic of its own in two cases. One:
  the owner will foreseeably want to look at it alone and give his
  opinion, or to try it locally, before it merges. The other: it has an
  `Issue` line, since its issue tells the people there that the plan
  is built as a draft pull request. A decision in its "Decided" is no
  reason for a topic of its own, and neither is a change a person sees:
  a label's wording, a removed detail, a bug's fix and a change to
  tests are fixes, since trying them once merged is enough. The author
  of the `Lands` line judges and the executor follows the line. A
  project sets another bar in place of the first case by saying, under
  `## Pull requests` in its file, which plans get a pull request of
  their own; a heading that says only how related plans group leaves
  this bar standing.
  (decisions.md#fix-landing)
- **A fix wanted now** (`Lands: fix, now.`, on the owner's word only):
  pushed straight to the branch, its `run` read, and listed in the day's
  fixes. (decisions.md#fix-now-landing)
- **A refresh** (`Lands: refresh.`): the assistant's, after a merge; no
  commit of its own. (decisions.md#merge-refreshes-the-rest)

**The description is a short list of what changed**: the owner's
paragraphs when he wrote some, a `Closes` line only for an issue that
could not be linked, `Builds on`, and one `Related` list naming each
related pull request, issue or branch once, then `Changes`, the main changes, five bullets at most, each a
bold lead and one plain sentence of what a person can now do or see,
with one screenshot under a bullet only where it shows it; a bullet that
replaces another person's call says so by name and is always among them,
past five if need be; under them a closed `Other changes` section, the
smaller changes a short line each and then the commits no plan here
accounts for with their author; housekeeping, a merge of the base, a
refresh, a test's timeout or flake, a fix to the pull request's own
work, in neither unless it is all there is; then where to try it; on one
screen with the section closed, pictures aside. The day's fixes are
listed the same way. The decisions stay in the catalogue, whose diff the
pull request shows. Its title is one sentence saying what the whole pull
request does now, written again when a plan adds what it does not cover;
a title a person wrote stays. (decisions.md#pull-request-title) The
merge is the people's, and no agent merges.
(decisions.md#short-description)

**How plans group into pull requests is the project's rule, under
`## Pull requests` in its file**, read by the author of a `Lands` line;
the plugin suggests one in `/workflow:setup` and keeps only what the queue cannot do without: a plan that
rests on an open draft pull request of the queue's own lands in it,
and one that rests on another person's pull request is stacked on it, since
the queue never pushes to another's branch. To rest on a pull request is
to use what it adds; landing in it, the plan's `Lands` is that pull
request's topic. Without the heading, a plan resting on the queue's own
pull request marked ready is stacked on it, and one that shares files
with an open pull request gets a `Related` line and lands by the test
of "A fix". (decisions.md#stack-only-on-use,
decisions.md#pull-requests-heading)

**A pull request takes every related plan.** A plan that would land
in an open pull request of the queue's own lands in it however many
plans it holds, and nothing is stacked for its size: its description
shows five main changes and folds the rest. A plan is stacked only on
another person's pull request, or on the queue's own marked ready
where the project's heading does not share.
(decisions.md#stack-only-on-use)

**A branch is brought up to date by merging, never force-pushed**, a
conflicting pull request at a plan's start included, pushed to its own
head branch only. (decisions.md#merge-never-force)

**The executor refreshes only the queue's own pull requests, with the
checks alone**: those a plan in its `plans/` names as its own, the pull
request its "Built" opened or joined or its `Lands` topic's branch, never
one a `Related` line names. (decisions.md#refresh-only-your-own)

**A merge refreshes the queue's other pull requests it left
conflicting.** When a pull request merges into a branch, the queue checks
with git, changing no branch, whether that branch would merge cleanly into
each of its own open pull requests on it, or stacked on the merged one.
Only a conflict reaches the assistant, by the webhook, and the assistant
writes one refresh plan for those in conflict, `Lands: refresh.`, put
first on the owner's standing word; the executor merges the base into each
and pushes it to its own branch. One merely behind its base is left as it
is; another person's is left until the owner says so. The owner is told
which were refreshed when he next writes in his own assistant chat.
(decisions.md#merge-refreshes-the-rest) The queue's own stacked on the
merged one are moved to the merged one's base by the queue, before the
check, as soon as it reads the merge, since a branch deleted after its merge closes every pull
request still based on it; one it could not move, or found already
closed because its base branch was deleted, reaches the assistant, which
moves it or opens its work again as a new pull request. (decisions.md#stack-retargeted-on-merge)

**A topic's pull request opens as a draft and stays one until its owner
has reviewed it himself, and ready once he marks it**: he marks it ready
on GitHub, the one act that asks anyone else's reading, and the plugin
refuses an agent's `gh pr ready` that would mark one; a later plan's work
joins it as it is, its checks run again, and the merge stays his.
(decisions.md#draft-until-reviewed)

**`mcp` names the MCP configs a chat here needs**, which `plans chat` and
every chat the queue starts pass on the command line; `plans chat` opens
the maker or the assistant in a project with `mcp` or `inherits`, and
prints a config's path, never the file. (decisions.md#mcp-configs)

**A settings file by agent holds what only that agent's chats get**:
`.claude/settings.executor.json` and `.claude/settings.planner.json` in
the checkout (`settings.assistant.json` and `settings.maker.json` are
read the same when a person writes one), which `plans chat` and every
chat the queue starts as that agent pass with `--settings`, Claude
Code merging it over the project's settings. Each is the person's own
and ignored by git, as the local settings are, so the name of a
connector (an MCP server of the owner's claude.ai account or of a
plugin) stays out of a repository others can read; `plans check` says
a file that is no JSON object. A file turns a connector off whole by
an entry of its `deniedMcpServers` key, the Claude Code setting that
names servers a chat does not load. When a plan's text holds the name
of a connector the executor's file turns off, the name as `claude mcp
list` prints it or its tool prefix (`mcp__claude_ai_Example__`), the
executor started on that plan has it on, and an executor kept from its
last plan is retired before such a plan, a new one starting on it with
the connector on; the planner's file has no such exception. To give
those chats back a tool the file turns off in `permissions.deny` (the
Claude Code setting that refuses tools), or a connector it turns off in
`deniedMcpServers`, a person takes its entry out of the file; a chat
started after that has it.
(decisions.md#settings-by-agent)

**`deny` keeps an agent off a tool the project gives another**: it maps a
plugin agent to MCP tool-name patterns matched whole (a connector named
alone means its every tool), which `scripts/tool-denials.mjs` refuses in
every chat, a subagent included; `plans check` lints it. (decisions.md#deny-key)

**The body's headings are the executor's steps for this project**:
**Before a build**, **While working** (which tests for one change),
**Before the push** (screenshots, checks, suites, in order, a step that
takes a slot written as `plans hold`), **After the
push** (what to watch), **Reading** (which tools read code and docs),
**Products** (the product people know for each kind of thing, which
`design-research` follows first), **People** (whose calls are theirs,
what each decides, and each one's GitHub login in backticks, whose tasks
put to the queue on GitHub are acted on wherever they write them), **Issues** (`Detail:`, a skill or command that
turns a plan into an address an issue links, and `Check:`, a command that
fails on what may not leave the repository; its presence turns issues on
with `land: pull-request`, since issues need pull requests),
**Pull requests** (how plans group into pull requests) and **Writing**
(texts the project's people wrote, which what the queue writes on
GitHub follows first); the body may
also name the tools that publish under the owner's name, which no agent
calls. (decisions.md#body-headings)

**A project is set up in a short interview**, `/workflow:setup`, asked
once with its kind's defaults (`kinds.md`), each thing's cost said; run
again, it keeps the answers. (decisions.md#setup-interview)

**A project turns off the connectors it does not use**: the setup turns
off the claude.ai connectors no chat here needs, whole, by a
`deniedMcpServers` entry with the server's name as `claude mcp list`
prints it (`claude.ai Example`), in place of an
`mcp__claude_ai_<connector>` entry in `permissions.deny`, which it
removes: such an entry took the connector's tools away, but the text
the connector adds to a chat stayed loaded in every chat; in
`.claude/settings.json`, or
`.claude/settings.local.json` when the first is tracked in a public
repository or one with collaborators, touching no other entry of
`permissions.deny`. Of the connectors left on, those the owner says
only the assistant calls are turned off in the executor's and the
planner's settings files. (decisions.md#connectors-off)

**A project with no project file is not the workflow's**: the hooks do
nothing there, and `plans start` refuses. (decisions.md#no-project-file)

## Decisions

**The catalogue is the record.** The project file's `catalogue` names a
directory (a `README.md` with the everywhere rules and a table of the
files, then one file per kind of thing a person sees) or one file, each
rule a bold list item with its tier and date right after the bold
statement or ending the rule. The tier is read there and nowhere else: a
parenthesis inside the statement (`**Per-step (per row) toggle.**`) or in
the middle of the body is never one, and a fenced example is no rule. An
entry may open with an id, ``- `presenter-bold` **The presenter's name is
bold.** (Javi, 2026-10-21)``, cited as `file#id`; it names the plans that
decided it. A change to a rule rewrites its entry, the rule and its
reasons as they stand, and adds no dated note; a rule that reverses an
earlier call keeps that line struck through under it, and one that only
sharpens it keeps none. How a rule was decided before is never lost:
every change to an entry is in the repository's history, read with
`git log -p -- <the catalogue's file>` and searched for the entry's id.
What is not there was not decided.
(decisions.md#catalogue-is-the-record)

**The catalogue is only for well-formed opinions, researched or given by
a person; anything not in it is assumed to have no reason and is free to
change.** An entry is a person's call with its why, or a product or
source followed, named; a detail nobody decided for a reason is judged
against the principles, changed on sight and never recorded, until it
turns out to matter. (decisions.md#only-well-formed-opinions)

**A catalogue inherits others.** `inherits` lists catalogues above the
project's, farthest first; the project's entry of the same id overrides
an inherited one and says `overrides <file>#<id>`. `plans check` lints
every catalogue named: a missing tier and date, an id used twice, an
override naming no inherited id, an entry at the agent's choice.
(decisions.md#catalogue-inherits)

**The tier says who may change a rule.** A person's name is their call; a
named product (`as GitHub does`), a written source (`per <source>`) or a
measurement (`observed in <x>`) is replaced only by a better-grounded one,
named. `the agent's choice` is retired: an entry at it is a fault, until
it is re-tiered, confirmed as a person's call or deleted. A reversed rule stays
struck through under its replacement; a retired one says "retired".
(decisions.md#tier-says-who)

**A decision has a name; a part has none.** Nobody owns a file, a screen
or a feature: anyone changes anything through a plan, the reviews and a
pull request, where a disagreement is settled. A rule with a person's
name is their call: a change to it brings its reason, and the description names who decided the rule it
replaces. **People** names calls, not parts.
(decisions.md#decision-has-a-name)

**A change one person started is anyone's to go on with.** Another
person's commits on a pushed branch are kept as theirs, the executor
squashing only its own, and listed among the changes with their author.
(decisions.md#anyone-goes-on)

**The plans account for the queue's commits.** Every queue commits as
`Claude <noreply@anthropic.com>`; a plan's "Built" names its commit and
its merges by hash, so the description lists every commit on the branch
no plan in this checkout accounts for and no merged pull request down the
stack already showed, with their author, among the changes; none is left
out by author or title.
(decisions.md#plans-account-for-commits)

**A string rests on what produced it.** Every word a person sees is in the
plan's "The words" with what produced it: an entry or house rule
(`file#id`), a product named in Sources, a person, or free, with the
principle it follows. Only a string that carries a decision is researched;
only a new screen or flow is asked about first, any other control after
the research, when it leaves a choice the house rules do not settle. For
a new screen or flow, an executor does not ask: it researches how the
product people know does it, follows it, and names it in Built ("An
executor never waits on the owner").
The executor types nothing outside "The words"; each string's row gives
its kind, the catalogue file or section that governs it, and what shows
it, and the plan review checks the diff against it. (decisions.md#string-rests-on-source)

**A rule whose reason is gone is put to the owner, not followed**: keep,
change or retire, by the question tool, the rule standing until he
answers; a plan that deletes a thing lists the rules resting on it.
(decisions.md#reason-gone-ask)

**A decision is recognized in three places**: a plan's "Decided" and the
entries it drafts; an edit under `ui`, where the edit-time hook shows the
entries that cover it or, when it draws a control, says that none does;
and the chat, where the owner's correction is recorded under his name in
the same turn.
(decisions.md#recognized-three-places)

**A decision is found again in three ways**: the README's everywhere
rules, loaded always; a catalogue file's `paths` and `signals` (a one-file
catalogue with no `paths` governs every `ui` path), which
`scripts/catalogue-context.mjs` matches before an edit or a `tools` call,
each entry, and the hook's instruction, shown once per session; and, for an edit whose text draws a control or carries
words a person could read, a small model's naming of the catalogue's files
or sections it touches, loaded beside them (one call per distinct text,
sixty a session, twenty
seconds each, a log line per call; none without a catalogue); and the
`design-research` skill, when nothing covers a thing.
(decisions.md#found-three-ways)

**What an agent must hear about the catalogue is said at the edit**,
beside the tool's result and unseen by the owner; no hook refuses a
stop to ask what a turn changed or recorded, so a turn ends with one
reply. The hook that runs before an edit,
`scripts/catalogue-context.mjs`, reads a catalogue file as the edit
will leave it and says how many rules the edit writes without their
tier and date and how many entries at the retired tier, the agent's
choice, quoting the first of each. A rule the file held already, and a
file a shell command wrote, are `plans check`'s.
(decisions.md#said-at-the-edit)

## The queue

**A plan's state is in its file**, which `plans` reads and prints: `##
Built` (its commit, the hash after `commit` or the first in its opening
paragraph that is no session id, seven digits or more, and a `Pull request #<n>`, `Pushed straight to
<branch> as a fix` or `On topic <name>` line); `## Dropped, <date>`,
written by the plan's author on the owner's word with one line of why, is
dropped: never ready, never started, refused by path, out of the asking
deferral; `## Building, <date>, session <id>`, the executor's while that
session lives, named by its id or a unique start of it, eight characters
or more; `## Draft of "Built", <date>`, the executor's record before
`plans add` closes it, a heading that keeps the plan unbuilt; `## Handing over`, resumed first;
`## Stopped, <date>`, written by `plans change`, holds the plan from
every executor until it is taken out; `## Resumed, <date>, session
<id>, at step <n>`, which an executor resuming the plan writes as the
`## Handing over` heading's replacement, so that no Handing over section
is left, takes the plan for that session while it lives, as a Building
line does, when the plan has no Building line and no Handing over section; an `Issue: #<n>.` line
with no `## Ready, <date>` is planned, waiting on GitHub; a ready or
planned plan with a `Twin` line, the line `plans start --twice` writes,
or one another file's `Twin` line names, is held while its twin, the
other file of the two, is there and not dropped ("A brief can be planned
twice, apart"); else a `Plan
only` or `Short plan` header dated 24 October 2026 or later is ready. A
short plan the assistant's chat writes is held from every executor
until `plans start <path>` names it: ready, and passed over whenever
the queue picks a plan for an executor. The hold is in
`.claude/executor.held.json`, since `plans start` lifts the hold, not
an edit of the plan, and `plans` says `not handed on` on the
plan's row. (decisions.md#short-plan-held) In pull
request mode `plans` names what each brief and plan looks related to, and
the author answers with a `Related` line.
(decisions.md#plan-state-in-file, decisions.md#related-line)

**The prompt hook gives the queue's listing whole once a session.** The
prompt hook, which runs at each prompt a chat is given, gives an
executor's or a planner's first prompt what `plans` prints and the
session's id; each later prompt is given only the lines that changed
since the prompt before, under `Changed in the queue since <hh:mm>`,
then the lines no longer there under `No longer listed:`, and nothing
at all, the id included, when none changed. A line
whose only change is a clock time, a context size or a count of minutes
has not changed. After a compaction the listing is given whole again;
`plans` prints it whole at any time. (decisions.md#listing-given-once)

**A plan put first is built next.** On the owner's word, or, for a
refresh plan, the assistant's on his standing word, `plans first
<path>` writes `First: <date> <time>.` above the first `## ` section of a
waiting plan or brief, where the queue reads it, whatever the header's
shape; the queue puts the files so marked ahead of the
rest, the latest marked on top, then oldest first, a handed-over plan
still before all, and `plans` says `first since` on each. The executor
takes it at the point between two plans and never stops the one in
hand: the tool hook refuses a Building line on another plan while a
ready plan put first is free, one it would not refuse as still asking. The
planner carries a brief's line into its plan, and its tool hook
refuses a write that drops it. The line counts only
while its file waits; `plans first --undo <path>` takes it out.
(decisions.md#plan-put-first)

**A queue has as many executors as its project file's `executors`
says**, or the private file's, one by default, numbered. A machine whose plugin option
`executors` (a setting of the plugin on that machine, set with `claude
plugin configure`) is lower runs only that many in each project's
queue, never more than the file's; `plans`, on the line that lists the
executors, says the option lowered the file's number
(decisions.md#executors-per-machine). Each works
in its own worktree, holds its number's lock
(`.claude/executor.<n>.lock`) and builds one plan at a time, and the
lowest-numbered free one takes the next plan it may build; a usage
reset starts as many as are free. Its Stop hook holds the stop on a red
or unfinished `run` of its push, or a pull request of the plans it took
with a failed check no webhook brings to the assistant, whose fix is pushed
where the red one was, before anything else, then names
the next plan free for it to a session it may reuse ("A chat is kept
while it is cheaper than a fresh one"), else
retires it and starts the next executor in its number, judged at every
stop while a plan waits, the plan it was named included. A plan the usage limit cuts
off, `plans end --now` ends, or whose executor a start finds with no
process, is handed over (work committed, a
"Handing over" section naming the branch and the worktree, stop) and
is resumed in the worktree it was built in; twice at the same step, or six times, it
is written "Built" with the item and handed to the assistant. A
cutoff by one model's limit alone (`You've hit your Fable limit · resets
<when>`), not the whole account's, goes at once to a new Opus session:
an executor's plan handed over as above, a planner's brief even before
its Planning line. Until that reset each start of an agent on that model
is on Opus, as the line of `plans` listing the planners says; a cutoff
by Opus's limit, or the account's, waits for its reset. When
the Stop hook retires a session whose Building line still stands on a
plan that is not built, the hook writes that plan's "Handing over"
section first, committing nothing: it names the branch, the worktree,
the commits not pushed and the files left uncommitted. Only then is the
next executor started in that worktree, on that plan, to resume it.
When the hook cannot write the section, the session is not retired and
nothing is started; it is told to write the section itself, and a later
stop retires it. A "Built" section written before the plan's commit
never makes the plan built: a section that still holds a placeholder an
executor wrote for a value it did not have yet, such as `@@SHA@@` for
the commit, and names no commit after the word "commit" and no pull
request; and a section that names no commit, no pull request and no
landing without one (a refresh, a topic, no pull request to open, a
push refused) while a Building line stands. Every hand-over the queue
writes renames such a section `## Draft of "Built"`, its date kept, so
the plan stays unbuilt once the Building line is out and while it is
resumed; an executor writes its record under that heading itself ("A
plan is its executor's until its record is closed"). `plans` lists such a plan by its other lines:
building while its Building line's session lives, handed over with a
Handing over section, else ready.
(decisions.md#executor-pool, decisions.md#model-limit-falls-back)

**A plan waits on another** when it rests on a plan not yet built, which
its header paragraph names, or lands on the topic of a plan being built;
`plans` says which and why, a Building line on the waiting plan is
refused, and the next free plan is taken meanwhile. A file two plans
both change holds neither back: they are built at the same time, and the
second to land merges the first one's change into its own, a conflict
settled from the two plans and the checks run again. Landing on the
same day's branch holds none of the day's fixes back: each is built on a
branch of its own and lands on the day's branch, so they are built side
by side. A plan's author
names another as one it rests on when it uses what that plan adds or
changes what that plan changes: the same function, rule or string, or
something that plan moves, renames or deletes. The author judges that;
when the plan's own file in `plans/` is written, the queue tells its
author which plans not yet built change a code file it changes. A plan
is claimed for the executor it is named to, so two never take one.
(decisions.md#plan-waits-on)

**A heavy step takes a slot.** The project file's `resources` names
what only so many executors may run at once (`browser: 1`), and a
step of **Before the push** takes one by running as `plans hold
<name> -- <command>`: it waits its turn, oldest first, runs, and
frees the slot when it ends or its process dies. How many executors
write code is `executors`; how many run a heavy step at once is the
resource's number, so the first can be more than the machine runs of
the second. A resource named `machine` is the machine's own, there
without a line in the project file: one slot, or as many as the
machine's plugin option `machine_slots` gives (see Installing); a number
a project file gives it changes nothing. Its record of who holds a slot
is kept in the plugin's data folder (the one Claude Code keeps for the
plugin outside any checkout), so every queue run by the same
operating-system user on that machine shares the slots, and no more test
runs, builds or browser runs written `plans hold machine -- <command>`
run at once than the machine has slots, of this project and every other
together. On a machine given more than one slot, each such command is
written to start fewer workers (the parallel processes a test runner or
a bundler starts) than the machine has cores, so that the commands
running at once share the cores rather than each filling them. `plans`
prints a `machine:` line with the slots and how many are taken: while a
slot is taken or waited for, and also with none taken where the option
gives more than one. `plans` says the load average over the last five
minutes when it is over twice the machine's cores, and `plans times` how
long builds took from their Building line to their push. The executor
that built a plan runs its checks and reviews and fixes what they find:
the reviews read, each in a context of its own, and take no slot. From
24 November a word `plans` does not know exits 2, so a step written for
a newer copy fails on an older one rather than passing having run
nothing; a copy from before then still passes it.
(decisions.md#resource-slots, decisions.md#machine-slot)

**A push is not waited on.** The executor runs the project's checks
once, under **Before the push**, pushes and starts the next plan: it
watches no pull request's checks, which repeat them. Where a pull
request's checks run a suite whole, the project file's **Before the
push** is written to run only the tests of what the change touched.
A run that fails
on a pull request of the queue's own, whatever set it off, reaches the
assistant by the app's webhook, as `failed` in `plans/github/<n>.md`: it reads the
failed log and the diff, reruns the failed jobs once when the diff
does not explain the failure, and writes the fix's short plan,
landing in that pull request, when it does or the rerun fails too.
When the rerun fails again on a pull request behind its base, that
pull request is refreshed in place of the fix's short plan.
An app that is not sent an event the queue reads, with no
Actions permission or without one of the webhook's events on its
registration (the Issues, the Issue comment, the Pull request review
and the Pull request review comment events are asked of it only where
issues are on), or with the permission and events not yet accepted on
its installation, is said at the start of the owner's own chat, once
until what it lacks changes, and in `plans`' webhook line for as long
as it lacks it; meanwhile, every five minutes, its listener reads what
GitHub does not send, until GitHub sends all of it. What CI does that the local checks cannot (a deploy, a check that
needs the hosted machine or a secret) is the project file's `run`,
read after a push straight to the branch, and nothing else is. The
executor's Stop hook names a failed check the webhook does not bring,
never one still running: every one where no webhook listens (no
secret, or its listener down), and a check by another service (a
commit status, another app's check) where one does. It reads the
checks with the person's token and, when GitHub refuses that, with the
app's where the project has one; a read both are refused is said in
`plans`, with what the token needs. Failed is a conclusion of failure,
timed out or startup failure, or a commit status of failure or error.
(decisions.md#push-not-waited-on)

**A plan is its executor's until its record is closed.** The executor
writes its record, "Built", under `## Draft of "Built", <date>`, its
Building line standing, and `plans add` closes it, renaming the draft
heading to `## Built` and taking the Building line out, once the draft holds a
line beginning `After the push:` with what the project file's **After
the push** showed. Until then the Stop hook neither retires the session
nor names it another plan, its worktree goes to no other executor, and
no plan that rests on its plan is free. The first stop with the closed
record staged and not committed is refused, and the stops after it are
not refused for that record. A session that ends first
hands the plan over, the hand-over naming the commit the draft names,
and the next executor goes on from "After" in the plugin's push steps.
(decisions.md#record-closed-by-add)

**A free plan never waits while an executor is free**: a plan the Stop hook
named to a session that stops without taking it goes to a fresh
executor, the session retired on it; `plans start` gives the next free
plan to the lowest-numbered free executor, an idle chat with room by
the message it prints, an empty number by a fresh start; and a planner's
or an assistant's Stop hook, a retired executor's, or the end timer
that finds a free plan, a free executor (one listed with no process is
free) and the queue open starts
one under "Starts are bounded", two at one moment starting one.
`plans` says under its executors that the next hook or timer starts one,
or why none does. (decisions.md#plans-reach-an-executor)

**A chat is kept while it is cheaper than a fresh one**: a finished
session takes the next plan or brief while its context is under the
ceiling the queue works out for this project and agent, the wash of
`context-cost` from inputs measured in its transcripts, raised by what
the chat read or wrote of the files the work names (at most each
file's size), and not raised at all for a brief or a plan the chat
itself wrote, never over 480k, its cache still warm; the project
file's `reuse` (200k for an executor, 160k for a planner by default)
serves only while the project has under five sessions of the agent.
A chat in the middle of its work is kept warm, its prompt cache kept
from expiring: an executor with its build under way, and the open
assistant chat while a plan, a brief or a note from GitHub waits or is
worked on, are each sent, once quiet fifty minutes, `Keeping this
chat warm: nothing for a person to do.` with a line saying why. The
chat goes on with any work it can do now, or else answers `ok` and ends
its turn. A turn inside the cache's hour reads the context for a
fortieth of what writing the whole context again costs after the hour.
The messages stop once those sent in a row have cost half of one such
rewrite of the whole context (20 messages on Opus 5.5), and start again after the chat
takes a turn of another kind. A planner, a finished executor (one with
no build under way), the assistant chat with nothing waiting or worked
on, and any chat with a question open are sent none. The assistant chat
then goes cold after its hour, and the owner's next message there pays
to write its context again; a message from the queue or a worker opens
a fresh chat in its place instead (decisions.md#cold-takes-fresh).
The assistant chat's auto-compact window is worked out from its own
compactions once five are measured. The queue finds the context size
at which compacting costs least, where reading a larger context at
every turn costs as much as compacting more often, from what a
compaction leaves, what it writes again and how many tokens a turn
adds; the window is that size plus 52k tokens, since Claude Code
compacts about 52k tokens under its window. An open assistant chat whose window is
under four fifths of the window worked out is replaced by a copy with
the new window. `plans cost` measures what the ceilings are worked out
from: each session's turns, context and cost by
agent, from the transcripts, at the prices the script names with the
date they were read, each model at its own. `plans tokens` prices a
week, by default the one the last weekly review measured or else the
seven full days before today, by kind of token (context read again from the
cache, new context written to it, output, each chat's first turn,
context paid for again after a pause, compactions) and by agent, a
subagent's cost added to the chat that started it, with the cost to
build and to plan a plan, who paid for pauses and compactions and what
keeping chats warm cost; and it checks eleven signals, each a measure of
waste such as how little an executor's turn (one response of the
model with its tool calls) does or the share of the week spent on
reviews, against a limit set in `scripts/tokens.mjs`. In the signal of
what an executor's turn does, a shell call counts by the commands it
runs one after another (those joined by `;`, `&&`, `||` or a line
break; a pipe is one command; `cd`, `echo`, an assignment of plain
text and the like, which only set up or print, are none; an assignment
that takes its value from a command, as `n=$(grep -n x a.md)` does,
counts one, for that command; and a shell call counts one at least)
and any other tool call counts one, since an
executor fills a turn by chaining commands more often than by several
calls. In the signal of
what a chat loads at its start, the list of tool names Claude Code
gives a chat, and the text its connectors add, count once in each
stretch between two compactions, so again after each compaction, at
the length of their text as the model reads it, not of the
transcript's JSON. Another signal checks the median first turn of the
week's new executor chats, and of its new planner chats, against a
limit of 40,000 tokens: that turn holds everything a chat is given at
its start, the full definitions of the tools given to it whole
included. Once a week the
queue measures the same, its weekly token review, with no model call:
`plans cost --summary`, which the queue already starts in the
background to measure the reuse inputs again, does it when the last
review is seven days old. It sends the assistant's chat `Tokens: plans
tokens.` only when a signal is past its limit and was not past it in
the review before ("The token review" in `docs/handing-on.md`). (decisions.md#context-cost,
decisions.md#shared-is-what-is-held, decisions.md#reuse-check-cheap,
decisions.md#token-review, decisions.md#kept-warm,
decisions.md#compaction-window)

**Starts are bounded**: at most `executors` at a time; none while the five-hour
window is above 80 percent or the seven-day above 95, deferred to the
reset; none after a quick death; none once the last five of a kind, in
a day, ended with nothing built, planned or written, however many
started and pushed before them; `plans pause` and `plans resume` on the
owner's "pause the queue" and "resume the queue". After a quick death
or five with nothing the owner decides: on his yes, the assistant runs `plans start --owner-said "<his words>"`,
which starts one more and logs the words. No hook and no executor
passes it, and it passes nothing else.
(decisions.md#starts-bounded)

**A daily prompt is the queue's, never a chat's.** The `daily` key, in
the project file or in `.claude/workflow.local.md`, names a prompt, and
the queue gives it to the open assistant chat once a day, at 07:00 by
the machine's clock or the key's `at`, opening the chat when none is
open or the open one is cold: `Daily: <the file>.`, the file whose key
is used, on which the assistant reads the key and does what it says by
its own rules ("The daily prompt" in
`docs/handing-on.md`). A time that passed while the machine was off,
the queue paused or no chat could be reached is made up once, at the
next chat's start, `plans` or start, however many days went by. `plans`
says when it was last given, and `plans daily` gives it when it is due.
A scheduled prompt a chat keeps ends with that chat, so nothing that
must run every day is one. (decisions.md#daily-prompt)

**An issue from a GitHub Actions workflow gives the assistant a prompt
of the project's.** The project file's `labels` key names a prompt for
a label, `<label>: <prompt>` a line. When one of the repository's own
GitHub Actions workflows, writing as `github-actions[bot]`, opens an
issue that carries the label, or comments on an open issue that
carries it, the queue notes it as it notes any event from GitHub: it
writes a line beginning `prompt` and naming the label in
`plans/github/<n>.md`, the file it keeps for that issue's events. The
assistant then does what the label's prompt says, in the way it does
the daily one, and once for each label, however many of that label's
`prompt` lines the file holds that it has not handled yet. A comment
on a closed issue or on a pull request gives nothing, and neither does
any other bot's writing. The key needs what brings an issue's events to the queue, both `land:
pull-request` and an **Issues** heading; `plans check` says so when
either is missing. (decisions.md#label-prompt)

**A file a job writes gives the assistant a prompt of the project's.**
The project file's `reports` key names a prompt and, under `paths`, the
files it is for, each a path from the checkout's root that may hold `*`,
`{a,b}` and a double star for folders at any depth: the report of a job that runs for hours outside any
chat, such as a simulation. Every five minutes the queue looks for a
file a path matches that was written or rewritten since the assistant
chat was last told of it. Once such a file has stood unchanged for a
minute, the queue sends the open assistant chat `Report: <path>.` in
one message that names every file the look found, opening the chat
when none is open or the open one is cold. The assistant then does what the key's prompt
says, in the way it does the daily one, with those files as what it is
about ("The daily prompt" in `docs/handing-on.md`). A file there before
the queue first read the key is not told, nor one there before a path
was added to the key when only that path matches it. One written while the machine
was off or the queue paused is told at the first look after. After five
failed sends to one chat nothing more is sent to it until a file a path
matches is written, the same one again or another, or another chat is
the open one. `plans` says what was last
told, and `plans reports` looks at once. The queue enters no folder
named `.git` or `node_modules`, nor `.claude/worktrees`, and tells no
file whose path holds a space. (decisions.md#report-prompt)

**Only the assistant's chat is a Remote Control chat**, of one name,
`<Project> Assistant`. A planner or an executor is a background chat
on its machine, named after the project and the machine, `<Project>
Executor 2 (lab)`, and started without Remote Control. The Claude app
lists a Remote Control chat in the folder of the repository Claude Code
reads from the checkout's git remote `origin`; a remote whose host is
an IP address or a name with no dot, or no `origin`, gives no
repository: "No folder". The project, not the plugin, ends "No
folder": give `origin` a host name it holds, with a dot, end the
assistant's chat, start a new one. Seen for GitHub's and, on 2
December, a project's own server, its old address kept by
`git config url.<old address>.insteadOf <new address>`.
(decisions.md#session-names, decisions.md#chat-filed-by-origin)

**A finished chat ends an hour after it goes quiet**, by `claude stop`,
which keeps its conversation; a replaced one three minutes after its
successor starts; one with a question or a prompt open never, except
an earlier assistant chat whose question was handed to the open chat,
which is stopped at once; the
assistant's never for going quiet ("The owner talks to one chat"); a
chat in the middle of its work is kept warm instead ("A chat is kept
while it is cheaper than a fresh one"). `plans end` ends this queue's finished chats now, `plans end <id>` one
of them.
(decisions.md#chat-ends-after-an-hour)

**A chat waits for the owner only while a question or a prompt is open
in it**: `plans` says `waiting for input` from the prompt Claude Code
reports standing, never from its reading of the last turn; a chat whose
turn is over reads `idle` and is a finished chat, and one with no
process `not running`. (decisions.md#waiting-is-an-open-prompt)

**`plans end <id> --now` ends a named chat whatever it is doing**, writes
its plan a "Handing over, <date>, ended with plans end --now" section,
releases the lock and starts a fresh session on it; an assistant chat
named is stopped with nothing started in its place; it is never run to
change a plan ("A plan is changed under its build only by stopping the
build"); the assistant runs it on the owner's word, or its own for a
chat that is stuck. (decisions.md#end-now)

**A plan is changed under its build only by stopping the build.**
`plans change <path>`, run by the assistant on the owner's word, ends
the chat building a plan whose work is not pushed and writes the plan
a "Stopped" section; no executor takes the plan while the section
stands, and the build starts again from its first step once the
change is written. A pushed plan is changed by a follow-up plan. The
steps are in `docs/handing-on.md`, "A change to a plan being built".
(decisions.md#changed-under-build)

**A hiccup is fixed, not asked about**: a stuck or stale executor, a
plan the queue leased wrongly, a run that fails on what the diff does
not explain, a refused upload or an issue a merge did not close is
fixed by the assistant by whatever
works, `plans end <id> --now`, `plans start`, a rerun or the command
again, and the owner is neither asked nor told. The same fix is tried
twice at most for one fault, and one still there is told as a failure,
with what was tried; never a merge, a forced or production push, or a
start past the owner's word this way. (decisions.md#hiccups-fixed)

**Archiving a chat in the Claude app does not stop it**; `claude stop` or
`plans end` does. (decisions.md#archiving)

**An executor builds in its own worktree**,
`.claude/worktrees/executor-<n>`, which the queue makes with git,
starts the executor's chat in and keeps between plans; `plans/` in it
is a link to the checkout's, a project that tracks
`.claude/settings.local.json` in git is refused, and the git-ignored
files it needs come by `.worktreeinclude`, the `.env` files with none,
and an untracked project file always; any of these files that changed
in the checkout after its last copy is copied again whenever the queue
starts an executor's chat in that worktree. Where `plans/` is kept in git
the worktree leaves it out, the link in its place, and `plans add
<path>` stages a plan's files from the checkout for the executor's
commit. The queue's files stay in the checkout, which nobody builds
in: `plans start` moves it to `origin/<branch>` when it holds no
commit of its own, carrying its edits as git does, and stays, naming
them, for an edited file the branch changed or an untracked file the
move would overwrite; a file under `plans/` never holds it and is left
as it reads. The executor's number is `WORKFLOW_EXECUTOR` in its chat,
set in the worktree's `.claude/settings.local.json`, for the project's
ports and databases; it edits only its worktree and `plans/`, a brief
for another project's `plans/` and its memory notes aside.
(decisions.md#executors-in-worktrees)

**Each project's queue runs apart from every other, in parallel**: a
change to the workflow goes through the plugin's own queue; a queue's
lock, pause and deferrals are in its checkout and its sessions named for
it.
(decisions.md#queues-in-parallel)

**A checkout is a queue**: two machines' checkouts of one repository are
two queues, sharing only the branch, a message or a brief one writes
into the other's `plans/`. (decisions.md#checkout-is-a-queue)

**Briefs are queued like plans**: a file headed `Brief for the planner`,
taken by the planner's `## Planning, <date>, session <id>` line; `plans
start --agent planner` starts a planner under the executor's bounds.
(decisions.md#briefs-queued)

**A planner with room left takes the next brief**: the oldest brief it
is under its ceiling for, in a session it may reuse ("A chat is kept
while it is cheaper than a fresh one"); else it retires. A brief a
planner took, and a plan or a draft it wrote, is its work in hand until
its `Planned:` message hands the plan on. A planner with work in hand is
neither named a brief nor retired at a stop, and a start that opens a
fresh planner opens it beside that one, never in its place. `plans`
lists each `plans/<topic>/draft.md` with no `plans/<topic>.md` under
`Draft files not yet made into a plan`: with the planner working on it,
or, when none is, as the assistant's to delete or make into its plan.
`plans start`, whoever runs it, hands a brief to a live planner only
when that planner is under its ceiling for the brief and not waiting on
a question, by message when it is idle and by its Stop hook when it is
busy. Either way the brief is leased to that planner, held for it alone
for thirty minutes, each brief its own lease: `plans` says
who holds it and until when, the holder's Planning line in it ends the lease, a brief
sent by message is named by no other planner's stop while its lease
lasts and its holder lives, a brief a fresh planner is started on is leased to it the same
way from the start, so no other start takes it before that planner's
Planning line, and at the lease's end a timer the queue sets with the lease starts a fresh planner on it
unless its holder is still busy with room, which takes it at its stop
while the lease renews for another thirty minutes, each time it ends
with its holder still busy with room (decisions.md#brief-leased).
(decisions.md#planner-takes-next-brief,
decisions.md#in-hand-until-handed-on, decisions.md#draft-seen)

**A brief can be planned twice, apart.** For a change that matters, the
owner may have one brief planned by two planners, neither of which sees
the other's work. The assistant runs `plans start --twice --agent planner
plans/<x>.md`, which renames the brief to `plans/<x>-a.md`, copies it to
`plans/<x>-b.md`, writes in each `Twin: plans/<other>.md, planned
apart.` above its first `## ` section, and starts a new planner on each.
The two copies are twins. A twin brief goes only to a planner started on
it: no live planner is sent it, the queue waits for none to take it, and
no planner's stop names it. The plan written into a twin keeps the line
and is held while the other twin is there and not dropped: no start
takes it, with no path or with its path, the tool hook refuses a
Building line on it, and `plans` lists it under "Two plans of one brief,
waiting for <owner> to choose". Once both twins are plans and neither is
still asking the owner ("Asked once"), the queue sends the assistant
`Twins: plans/<a>.md and plans/<b>.md are both written and wait for
<owner> to choose the one to build.`, once. The assistant has a
`workflow:reviewer`, which wrote neither, compare the two, asks the
owner which to keep, and writes `## Dropped` in the other. That drop
lets the kept plan go like any other plan; there is no command to free
it (handing-on.md, "Two takers"). (decisions.md#twins)

**Asked once.** A decision a plan leaves to the owner is asked for its
planner by the assistant, once, by the planner's `Question for` message,
and by nobody else; a question a plan did not
foresee is decided by its executor, never asked ("An executor never
waits on the owner"). For thirty minutes from the
question the plan is the planner's: `plans` lists it under "Asking
<owner>", no executor takes it, by default or by path, unless the owner
says to the assistant to build it now (his word goes in "Decided" first), and
the tool hook refuses a Building line on it. The planner writes "Decided"
only once every decision is answered, which lets the plan go at once, and
sends it to the executor. Talking does not restart the window; another
question does. Past it, or once the planner's chat has ended, the executor
builds each undecided decision by its recommended option and writes it in
"Decided" as taken for the owner, unanswered, which the assistant lists
in the log; a later, different answer is
a follow-up plan. A planner the owner opened himself holds nothing.
(decisions.md#asked-once)

**An executor never waits on the owner.** It has no question tool, and
no step of a build waits for his word. A question it would put to him (a
decision the plan leaves open, one the plan did not foresee, a choice
inside the plan that the build or a review turns up) it decides: by the
plan's recommended option, or with none by the one the plan, the docs
and the catalogue ground best, the cheapest to undo where they are
silent. It sends the decision to be checked, `Decision to check:
plans/<x>.md.`, to the plan's planner while `plans` lists that chat as
holding the plan and not waiting for input, else to the assistant's
chat, and goes on; the answer, `Checked: plans/<x>.md.`, read before the
plan's commit, agrees or names another of its options, which is built
instead. Each decision is a `Taken on <owner>'s standing word` line of
"Built" and a line of the project's `plans/decisions-taken.md`, which
the assistant keeps for the owner to read when he likes, checking itself
any that went unchecked; a different word from him is a follow-up plan.
Never decided this way: a merge, a push to the default or a production
branch, a forced push, the reversal of a rule with a person's name, a
change outside the plan; each is a "Needs a decision" item for the
assistant. The assistant still asks him, for itself and for a planner,
what "Asked only when it is costly to undo" leaves to him.
(decisions.md#executor-never-waits)

**The group's message.** A change to another person's part (a rule whose
tier carries their name, or a thing **People** gives them) is built as
any plan, and the pull request is where it is discussed; the brief and
the plan say `Touches <name>'s part`, so the owner knows. No agent drafts
a message for another person unless the owner asked for one in the
conversation; asked, it is in his words, ready to paste. A group that has
already agreed is written in "Decided". (decisions.md#group-message)

**A topic the people discuss is a GitHub issue**: one sentence of what
should be true, the decisions under it, its body written once, when it
is made, and never edited by an agent after, but the one standing issue
of the reviews' rare cases (decisions.md#findings-by-impact); the plan behind it is one
collapsed comment, the planner's, found again by its hidden first line
and edited in place on a change, or the project's Detail address in that
comment; anyone opens one, the assistant writes them on the owner's
word, the executor links the pull request to each issue its
plans carry, with no line in its description, and the queue closes each when it
merges, whatever branch it merges into. A plan or a brief quoted
anywhere on GitHub is collapsed under a one-line summary.
(decisions.md#issue-is-the-overview, decisions.md#closes-its-issues)

**An issue nobody plans yet carries no status label and no plan line**
until a brief carries its number, and its topic ends as answered, with
the issue's address. (decisions.md#issue-alone)

**The queue speaks on GitHub as the project's own app**, through `plans
gh`, pull requests included; the push and a picture's upload alone are
the person's token. (decisions.md#project-app)

**What the queue writes on GitHub is short and leads with its
point**: an issue, a pull request's title and description, a
comment, a review, a summary and a commit message are written as
`docs/github-writing.md` says, read by every agent before it writes
one: the point first, for people already on the project, one idea a
sentence of 20 words at most, a comment or a review 800 characters
at most outside collapsed blocks, names from the code in backticks, figures as
before → after, nothing that adds nothing, a correction as an edit,
the project's own words and none of the workflow's; a title and a
commit message's first line 70 characters at most, a commit message
that line, five bullets at most and its plan's path. A project's
own examples, under its project file's **Writing** heading, are
followed first. The cold readers of a text posted on GitHub report
each line that breaks that file's rules. (decisions.md#github-writing)

**A plan with an issue is built once planned**: the planner writes its
Ready section on the owner's standing word, labels the issue `status:
ready` and starts it, unless he said to hold that one, which `plans`
lists as planned until the label `status: ready` or his word writes the
section, comments folded by whose call each is; the issue's stage is one
`status:` label, `planning`, `planned`, `ready`, `building`.
(decisions.md#ready-before-built)

**What people with write access write on GitHub reaches the queue by the
app's webhook**: `plans webhook` listens on the container behind the
host's reverse proxy, checks each delivery's signature, notes each event in
`plans/github/`, starts the assistant on it, or sends the open one its
line, and closes each issue a merged pull request is linked to,
names in a `Closes` line or its plans carry; a close that fails, and
links it could not read, are noted for the assistant, as a failed run
is; a comment from a person **People** names by login
is an event on any issue or pull request, another writer's only where it
mentions the app, where it is on an issue a plan carries or names `Related`, or where it is on one of the queue's own
pull requests; a failed run and a merge arrive the same way in
any project with `land: pull-request`; a box a named person ticks in
the app's offer is an event too, and no other edit of a comment is; a delivery the queue takes nothing from is answered and
not kept; `plans github` reads what was missed, says any list GitHub would not give it,
in its own output and in `plans` until a read gets everything, and does
not move its line past what it missed; `plans` says when it last heard
GitHub and when none listened; a listener an older copy of the
plugin started is replaced by the first start that finds it; the assistant
answers as the app, writes the brief, or writes Ready and starts the
build, and acts without the owner on a task put to the queue by a
person **People** names, asking him only what is plainly his; what such a
person writes of the work on an issue no plan carries, without putting
it to the queue, gets an eyes reaction at once and then one reply as
the app, which gives a second look and offers to take the work on, with
a box to tick for yes, and nothing is started until they say yes, by
the box or in words. A comment on an
issue a brief or a plan carries or names goes where the plan is, to
the planner that holds it or into a follow-up once it is being
built, and its writer is answered once as the app; once the plan is
written, the planner answers again, as the app too, when the plan
changed on their word or differs from what they asked. What corrects or
settles something a comment of the queue's own already says is written
into that comment, and something new and different is a comment of its
own (decisions.md#comment-answered).
(decisions.md#github-webhook, decisions.md#note-sent-to-open-chat,
decisions.md#people-act-on-github)

**The day's fixes.** With `land: pull-request`, the day's `Lands: fix.`
plans are batched in one pull request, `Small fixes, <d Month yyyy>`, from
`fixes-<yyyy-mm-dd>`, opened ready with the first fix and rewritten with
each next one, with no comment. Each fix is built on a branch of its own
and lands on the day's branch by a fast-forward push, its commit moved
onto any fix that landed while it was built, and the description is
written by one
executor at a time. It lists each fix's commit title and screenshots,
and under `Already on <branch>` the fixes pushed straight.
A fix after the day's pull request was merged or closed opens the day's
next part at once, `Small fixes, <d Month yyyy>, part two` from
`fixes-<yyyy-mm-dd>-2` (then part three from `-3`), and later fixes join
it; none waits for another day. The day is the owner's: by the `timezone` key, else the
machine's clock. `plans fixes` says the day's branch, its pull request
or the title one opens with, and each fixes branch left without one,
for which the next plan's start opens one.
(decisions.md#days-fixes, decisions.md#owners-day,
decisions.md#fixes-side-by-side)

**The executor works in one thread**: a subagent only for the reviews
(`workflow:reviewer` against the plan, `workflow:result-reviewer` of the
result), a sweep that would flood its context (`Explore`), a failure
unexplained after two attempts, or one long verbose read
(`general-purpose`), at most four a plan in all, never during a suite,
each with a four-part brief; beside them only the cold readers of the
docs a plan changed, where the project file asks for them, and of what
it posts on GitHub ("What an agent writes for another to read is read
cold"); never a second executor; `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`
is 1. Each response of the model takes in the whole context again, so in
each response the executor does all that waits on no result still to
come, as several tool calls or one chained command: it reads the outline
of every file a plan names before the ranges of any, from then on finds
and reads a function or a passage by one command, writes a step's edits
together before it runs their tests, starts together the build's
reviews that wait on no other, takes few responses for what follows a build's push, and cuts
a command's long output before it comes back. It has no
`ScheduleWakeup`, Claude Code's tool that sends a chat its prompt again
after a delay: a command or an agent it left running brings it back
when that ends, so it does not wait by `sleep`.
(decisions.md#one-thread, decisions.md#reads-together)

**A small build runs the plan review alone.** Once a plan's work is
committed, the executor runs `plans reviews <start> plans/<topic>.md`,
`<start>` being the commit just before the plan's own first commit, as
step 2 of push.md's "Before the push" gives it, resumed plans included,
so the diff holds this plan's commits alone. The command decides from
the diff which of the reviews the project file's `reviews` key names the
build runs (`plan`, the review of the diff against the plan;
`code-review`, Claude Code's `/code-review` skill; `codex`, the second
model below; `result`, "The result review") and prints one line,
beginning `Reviews:`, that names them; the executor runs those. A build
is small when it changes 30 lines or fewer, added and deleted together,
`plans/`, lockfiles and `*.snap` files not counted; when every file it
changes is text, none of them binary such as an image; when no changed
path matches a `ui` or a `sensitive` glob of the checkout's project file
or of the one in the build's own worktree, so a glob the build adds in
its own commits counts, and one it drops still counts; and when its
plan's "The words" section has no table row, so the plan changes no
string a person reads. A small build runs every review the `reviews` key
names but `code-review` and `codex`: the plan review, and a plugin skill
the list names, such as `writing:review`; any other build runs the whole
list, as does one whose diff or plan cannot be read; but `result` runs
only where the plan asks ("The result review"). A list without `plan`,
or with neither `code-review` nor `codex`, is run as it is, whatever the
size, `result` still only where the plan asks. "Built" carries the line,
so which builds were small is a grep. A project's `trial` key leaves the
code review or Codex out of some larger builds by lot, and the line says
so ("A part is worth what builds lose without it"). The 30-line rule rests on 840 built plans
of two projects: at 30 lines or fewer, 74 percent of Codex's runs and 63
percent of the code review's fixed nothing, and a finding the code
review fixed cost $1.68 there against $0.50 above it.
(decisions.md#reviews-by-size)

**A second model reviews a plan's diff.** Codex reads the branch in a
throwaway worktree and writes the bugs it finds, and nothing else, to
`plans/<topic>/codex-review.md`, through `scripts/codex-review.sh`, once
per plan, under a timeout; a small build whose list names the plan
review runs no Codex ("A small build runs the plan review alone"); the
executor checks each finding and lists its verdict in "Built". Codex
never holds a build back: when it cannot run, the build goes on.
(decisions.md#second-model)

**The plan review reads the screenshots too.** The executor's brief to the
reviewer names each screenshot and the catalogue files the Words table's
kinds name, and the review says what on screen is unlike those rules;
nothing without screenshots or a catalogue. A scenario's screenshot is
read for its "then" ("A behavior is written as a scenario").
(decisions.md#screens-reviewed)

**The result review.** A plan that gives a person something new to see
or do (a screen, a control, a flow, a message, a command's output), and
researched it in the products people know, carries a line `Result
review: <why, in a clause>.` above its first section, written by the
planner; a fix (`Lands: fix.` or not) carries it only when it changes
how such a thing behaves for the person, and the clause says so. The
owner's word, passed on by the assistant, adds it to any plan; a short
plan carries it only on that word. A follow-up made only of
small decisions a build left ("Asked only when it is costly to undo")
carries none. `plans reviews` reads the line
whatever the build's size and names `result` last in its `Reviews:` line
when the `reviews` key names it, as the default list does; a project's
own list names it to have it. The executor runs it last, before the
suites: `workflow:result-reviewer` is given the plan, each screenshot
with what it shows and, where **Before the push** gives one, the command
that opens the running result, never the diff or how it was built. It
asks, in order, whether the result does what was asked, whether it works
as the products the plan names do, a difference the plan itself chose
included, and whether anything is odd, missing or surprising. Each
finding ends `Not as the plan says.`, fixed in the build; `As the plan
says: <its reason>.`, left as built and a "Needs a decision" item, which
the assistant takes and does not ask, unless its kind is one that
"Asked only when it is costly to undo" leaves to him: kept as built, and always so where it is rare, the plan weighed
the product's way and says why it left it, or the choice is the owner's
own in "Decided"; changed, in the build's one follow-up, only where a
product the plan names or a catalogue entry speaks for the change and
none of these holds; none goes to the rare list;
or `The plan does not say.`, decided by the executor.
(decisions.md#result-review)

**Each review reads the plan's own commits.** Codex, the plan review
and `/code-review` are each given the range from the commit the plan's
branch was taken at to its head, so a topic's earlier plans are not
reviewed again at every build; a finding in code those commits did not
change is left and counted in "Built", but for a Critical or High one
of Codex's that cannot be refuted. (decisions.md#review-reads-the-plan)

**A finding is followed up by its impact.** A "Needs a decision" item
from a review says whether it **loses work**, breaks a **main path** or
is **rare**, with the scenario that shows it, and one with no scenario
is rare. The assistant writes a follow-up plan for the first two; the
rare ones go into the project's one standing issue for later, or a
line of the summary in a project without issues, and become a plan only on the
owner's word. (decisions.md#findings-by-impact)

**A part is worth what builds lose without it.** A part of a build, here,
is one of its reviews or its cold readers. `plans worth` reports,
from the record of every build the queue keeps in `.claude/builds.json`,
what each part costs a build, from the transcripts, and what each review
found and fixed, from the plan's "Built"; the weekly token review and
the command itself bring the record up to date. A build came back when
its `run` failed (a `Run failed:` line in its "Built"), or when a later
plan's `Follows:` line names it with the cause `run` (its `run` failed
on what it pushed), `later` (a fault found after its push) or `owner`
(the owner asked for what it made to be changed) and `plans start`
recorded that line within seven days of the build's push;
handing-on.md, "A plan that corrects a built one", says when a plan
carries the line. Of what the
owner says, only his own request for a change counts, as `owner`; his
silence, or a vague "it's okay", counts for nothing, and he rates no
build. A project file's `trial: <code-review | codex> until
<yyyy-mm-dd>` leaves that review out, by lot, of half of the builds of
31 to 300 changed lines that touch no `sensitive` path and whose plan
has no `Touches` line and no `Result review:` line; `plans reviews`
draws the lot, and a plan gets the same half at every call. Never left
out: the plan review, the project's checks, suites and `run`, the result
review a plan asks for, the cold readers of what a user reads, and
those of a text a second person reads on GitHub.
`plans tokens` lists every limit of the weekly token review as not yet
tested; a later plan marks a limit tested only once a finished trial's
result has settled it.
(decisions.md#worth-by-trial)

**What every project shows changes the plugin; what one shows changes
its setup.** Once a week each project writes the numbers of `plans
tokens`, `plans times`, `plans cost` and `plans worth`, with the dates
they cover and the project's and machine's names, and no text of the
project, to `~/.claude/workflow-numbers/mine/<project>/<machine>.json`.
A program the owner sets up to copy files across machines brings
every machine's files to `~/.claude/workflow-numbers/all/`; the plugin
sends nothing and names no server. `plans numbers` compares every
project's last four weeks; a project is judged once it has two weeks.
A limit of `plans tokens` past in every project judged points at the
workflow, so the fix is in the plugin; past in some only, at what
those projects set up differently, so the fix is in their setup. With
fewer than two projects measuring a number, or fewer than two judged,
no fix is named for it. The figure for all projects together weighs
each by its dollars, so it follows the biggest spender, and gives no
verdict. Two projects' builds under a trial of one review are added
into one result, beside each one's counts.
(decisions.md#numbers-compared)

## Changing the workflow

**A change to the workflow is planned and built in the plugin's own
repository**: `/workflow:change` keeps its checkout beside the project,
writes the brief or short plan into its `plans/` and starts its queue;
`plans` acts on the repository it runs in; CI moves `main` on a green
`test`, and every machine picks the change up at its next session.
(decisions.md#change-in-plugin-repo)

**A change the plugin leaves for the project it came from goes back as a
brief.** The brief carries `From: <Project>, <path>.`, and the plan keeps
it; the planner writes that project's half as a `## For <Project>:
plans/<topic>.md` section in the four parts, and after the push the
executor writes it into that checkout's `plans/` and starts its planner,
the Stop hook holding the first stop until the file exists.
(decisions.md#leave-back-as-brief)

**The plugin's repository is public and names no project**: no tracked
file holds a host's address, a personal email, a token or the name of a
project the workflow runs in, and `test/public.test.ts` refuses each.
The one exception is the repository's own address, as "Installing"
gives it. (decisions.md#public-names-no-project)

**A script changes a state file through `scripts/store.mjs`.** A state
file is JSON the queue's scripts keep between runs; its guard is a file
beside it that a process creates to keep the others from changing it
meanwhile. A change waits a few seconds for the guard. Without it by
then, it writes nothing and tells its caller so. Three are written even
without the guard: a change to the holds, a claim given up and an
executor's lock given up.
(decisions.md#one-lock-one-update)

**A timer's command line never changes, and a new command is a row of
the table `COMMANDS`**, both in `scripts/plan-queue.mjs`. A timer is a
process that script starts, which waits until `<at>`, a time in
milliseconds, and then does the work of the table's row `<word>`. Older
copies of the plugin run beside newer ones and know a timer by
`plan-queue.mjs <word> --timer <at>` in its command line, so the
script's own `startTimer`, `timerRuns` and `stopTimer` alone start one,
ask whether it runs and stop it. The text `plans help` prints is made
from the table's rows.
(decisions.md#one-timer-one-table)

**The reports that read the chat logs share `scripts/chat-logs.mjs`.** A
chat log is the file in which Claude Code keeps one chat. The commands
`plans cost`, `plans times`, `plans tokens`, `plans worth` and `plans
numbers` take from that script how a log is read, what a turn (one
response of the model) cost, which day a time falls on and how a date is
printed. In all five a day starts at midnight by the machine's clock. A
report that must work out or print one number its own way keeps a
function of its own for that number alone, with the reason in a comment
beside it.
(decisions.md#reports-one-reader)

**One process answers each hook event, and only the listing reads a
saved list of the chats.** At two events, a prompt and the moment before
a tool call, the plugin has several checks, and `scripts/hook.mjs` runs
them one after another: a new check for either event is added in that
file, not as a new command in `hooks/hooks.json`, which names the
command of each event. Every script that runs `claude agents`, which
lists the running chats, saves what it printed for three seconds. Only
`plans` typed alone, which prints the queue (the listing), may use the
saved list. Anything that starts, ends or messages a chat runs `claude
agents` itself and never uses the saved list.
(decisions.md#one-process-an-event)

## Installing

```
claude plugin marketplace add wordplaylabs/workflow-plugin#main
claude plugin install workflow@workflow --config owner="<name>"
```

A newcomer pastes one line into Claude Code, "Install the workflow
plugin from https://github.com/wordplaylabs/workflow-plugin by following
its INSTALL.md", and Claude runs these two commands, merges the settings
below with the person's yes, and offers `/workflow:setup`; `INSTALL.md`'s
JSON block is a copy of this one, and a test fails while they differ.
(decisions.md#install-one-line)

```json
"extraKnownMarketplaces": {
  "workflow": {
    "source": { "source": "github", "repo": "wordplaylabs/workflow-plugin", "ref": "main" },
    "autoUpdate": true
  }
},
"enabledPlugins": { "workflow@workflow": true },
"statusLine": {
  "type": "command",
  "command": "node \"$HOME/.claude/plugins/data/workflow-workflow/statusline.mjs\""
},
"worktree": { "bgIsolation": "none" },
"env": { "CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH": "1" }
```

The owner's name is the plugin option `owner`; the machine's label is
`machine` (`echo '{"machine":"<label>"}' | claude plugin configure
workflow@workflow --values-stdin`); the most executors each project's
queue runs at once on the machine is `executors`, which lowers a
project file's number and never raises it; unset, the project file's
number; how many commands that take the resource `machine`, written
`plans hold machine -- <command>`, run at once on the machine, across
every project's queue, is `machine_slots`; unset, one. An option is one
machine's, for all its projects, and `.claude/workflow.local.md` is one
checkout's: `executors` there replaces the project file's number, and
the option still lowers it; `machine_slots` is the option's alone.

**The plugin checks its own install at every session's start.** An
installed copy missing any of the plugin's files is said in the
session's first context and `plans`'s first line, with the files and
the fix (the files put back from the marketplace's clone at the copy's
commit, or the newer version installed when there is one; nothing is
deleted; a copy loaded from a folder, or an older version than the
installed one, gets no command, only a new chat). The session's context
carries the line and the steps the check writes for it: the agent says
the line to the owner first, asks once whether to install again, runs
the fix and the check again on yes, and does nothing else in that chat;
each agent file keeps one sentence pointing at the line.
(decisions.md#install-checks-itself)

**`plans` is a command in the owner's terminal too.** A SessionStart
hook writes `~/.local/bin/plans`, where Claude Code's own installer puts
`claude`, a shell wrapper that runs the installed copy named by Claude
Code's install record at each call, so a plugin update changes what it
runs with no step from anyone, and a rebuilt container has it back after
its first chat. A PATH without `~/.local/bin` is said in the owner's
own chats at each start while it holds, with the line to add, and never
in a chat the queue started, which nobody reads; a copy the record names
that is gone is said by the wrapper, with the update command; a file
there that is not the plugin's is left alone and said.
(decisions.md#plans-in-the-terminal)

**A push needs a token in the container**: a fine-grained `GH_TOKEN` on
the host (Contents and Workflows read and write, Actions and Metadata
read; with `land: pull-request`, Pull requests read and write, Checks
and Commit statuses read), carried in by the devcontainer's
`"containerEnv": { "GH_TOKEN": "${localEnv:GH_TOKEN}" }`, which the setup
writes, with `gh auth setup-git --hostname github.com` from the
dotfiles; its value is in no file, and `gh auth status` says when it
expires. A project with issues carries its app's id and private key the
same way, `WORKFLOW_APP_ID` and `WORKFLOW_APP_KEY` (the PEM's text),
from which `plans gh` mints the app's token, and its webhook's secret
and port, `WORKFLOW_WEBHOOK_SECRET` and `WORKFLOW_WEBHOOK_PORT` (8789
when unset). The app has Issues, Pull requests and Actions read and
write and is subscribed to the events the webhook reads: Issues, Issue
comment, Pull request, Pull request review, Pull request review comment
and Workflow run; without Actions and Workflow run no failed run reaches the
queue, and without one of the others its notes do not. The push stays
the person's token. `plans gh`
with no app says the same, and `plans webhook` with no secret names the
same events, both from the webhook's own list. Any
of the four variables left out of
the environment is read, when the queue uses it, from the private dotenv
file that `WORKFLOW_SECRETS_FILE` names (a relative path from the
checkout's root), and never put into the environment, so the key stays
out of every other program's environment. (decisions.md#push-token)

**Screenshots on a pull request** or an issue are uploaded with the
owner's own gh login and written into text the project's app posts, by
`plans gh pr create --attach`, `plans gh pr edit --attach` and the
same for an issue: a stored image is the one thing under his name,
never a post. A picture that does not go up posts nothing, and `plans
gh` says why. A project with no app attaches with gh's own flag under
the person's login, which needs gh 2.99 or newer (from GitHub's apt
repository; Debian's is 2.23). (decisions.md#screenshots-attach)

The research-writing skills are a second plugin, `writing@workflow`, that
a project turns on in its `.claude/settings.json`.
