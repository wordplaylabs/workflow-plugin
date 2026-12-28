# The workflow's decisions

The plugin's own catalogue, in the shape "The catalogue is the record"
asks of every project: one entry per rule of the handbook
(`docs/workflow.md`), which cites each as `decisions.md#<id>`,
with its tier and date and its reason. The rules are in the handbook;
why each was decided is here. An entry says its rule as it stands; how
it was decided before is in this file's history (`git log -p --
plugins/workflow/docs/decisions.md`, searched for the entry's id).

## The agents

- `plan-then-build` **A change is planned by one session and built by
  another, with the context cleared between.** (per Anthropic's best
  practices, 27 October) Anthropic's own advice is to interview with the
  question tool, write a self-contained spec and execute it in a fresh
  session; spec-driven development does the same without its ceremony.
  The plan is the spec for one change; the docs are the standing context
  that outlives it.
- `brief-is-a-prompt` **A brief or a plan is a prompt for the agent that
  reads it, in four parts: what was asked, decided, done when, where to
  look.** (Javi, 2 November) Claude Code's best practices ask for a
  written definition of done and something that comes back pass or fail,
  and cut what the reader would find by looking; its prompt library's
  six patterns (outcome, check, reference, target, artifact, answer's
  form); Anthropic's prompting best practices give the why and number
  steps only when order matters.
- `read-cold` **What an agent writes for another to read is read cold,
  by more readers the more people read it and the longer it lasts: a
  plan, a short plan or a brief by one, once; a project's own doc by
  two, two rounds at most, when it is read whole, and by one, once, for
  its passages; what a user reads by three, three rounds at most; a text
  posted on GitHub by one, once, and by those three, two rounds at most,
  only where a second person the project names reads it. No reader is
  given the handbook, and no string a person sees is made longer by its
  reading.** (Javi, 1 December, the texts posted on GitHub, 5
  December, and one reader for most of them, 9 December, and one reader
  for a doc's passages, 17 December, and the length of a string,
  25 December) A writer cannot unknow what it
  knows, so its own reading finds nothing: the curse of knowledge
  (Camerer, Loewenstein and Weber, 1989; Pinker's The Sense of Style).
  The loop is Anthropic's evaluator-optimizer workflow, which fits where
  the criteria are clear and a reader's feedback improves the text, with
  the stop its post gives agents, a maximum number of iterations. A
  reader's own words set against the writer's intent is the federal
  plain-language guidelines' paraphrase testing, and a term explained
  where it is first used is theirs too. One reader for a plan, a short
  plan or a brief: most changes at Google are reviewed by one reviewer
  (Software Engineering at Google, chapter 9), and GitLab asks for one
  approval and to minimize the number of reviewers (its code review
  guidelines). Once: a model's revision gains in its first step and
  little after (arXiv 2607.28908). On `sonnet`: of one plan's nine
  readers, the `sonnet` reader of the last round flagged four words and
  the `opus` reader none, so the smaller model is the stricter test of
  whether a text can be followed. No handbook: each of the 27 readers of
  five short plans in one project loaded about 45,000 tokens, most of it
  the handbook, the project's `CLAUDE.md` and docs named whole, though a
  reader judges the writing and need not know how the agents work; a doc
  is given at the part the header names, by its lines. Two readers on
  `opus` and `fable` for a project's own doc, which lasts and is read
  many times: larger models critique better (arXiv 2402.13764 and
  2402.14809), and the US plain language guide says to test at least
  twice (digital.gov), with later rounds of model review adding little.
  A plan is read once by an agent who must follow it, and whether it can
  be followed is what `sonnet`, the smaller model, tests best; a
  project's own doc lasts and is read for what to improve, which larger
  models do better, so its two readers are not on `sonnet`. Three
  readers on three models for what a user reads: a panel of different
  models agrees with people better than one large judge (arXiv
  2404.18796), and three rounds of test and redesign is usability
  testing's practice (Nielsen Norman Group); a flag two share is the
  signal, and one alone the writer judges. Those readers screen the
  words and replace no test with people: the one study of models as
  stand-in readers calls the method a screen (JMIR, 2026). A plan, a
  short plan or a brief is read as a draft the queue does not see, since
  a file in `plans/` can be taken the moment it is written. The executor
  counts its readers per text by the skill's table, with no count for a
  plan, since a plan changing two kinds of doc is rare. The people of a
  project read GitHub with none of the chat, the plans or the agents'
  words; an issue, a description and a review are opened by everyone and
  kept, a reply is read once by the person it answers with their comment
  above it. GitHub hides a collapsed section until it is clicked, so
  only the open part is read; the title is read with the body, since
  Google's guide to change descriptions asks that a first line stand
  alone; only the writer's own words are read, a step file's line having
  been read with that file; a description written again is read at its
  new lines, so a push is not slowed by a folded line; the record is by
  the text's address in one file, the text being for the people. A
  review read by three readers in three rounds with no context grew far
  too long with definitions of the project's own words, so a comment's
  readers are given the page it goes on, a flag on what its reader knows
  is refused, and a reading never lengthens the text. The readers of a
  text posted on GitHub also report where it breaks the rules it is
  written by (`github-writing`). In the week of 3 to 9 December one
  project's cold readers took 11.4% of its dollars against a limit of
  5%, 394 of them readers of texts on GitHub, nine to nearly every
  writing of a pull request's description; 33 of 37 such readings went
  to the third round and 30 of those still shared a flag in it, so a
  third round did not end the rewriting. So most texts have one reader,
  and only a pull request he would have a second person review has
  several rounds (Javi). Those are the ones he asks that person to
  review on GitHub, by hand, once it is open, 6 of about 120 in that
  project, and nothing written before tells them apart, neither a
  `Touches` line nor a comment on the plan's issue. So the mark is what
  GitHub's page shows, read at each writing, and a description written
  before he asks has had its one reader. The owner is not a second
  person: he comments on the queue's pull requests himself, so counting
  him would give most pages three readers. Two rounds are for a
  project's own doc read whole; passages, a few bullets, get one. In
  this plugin's week of 10 December its cold readers took 17.4% of the
  dollars against a limit of 5%: 34 readers of changed passages cost
  $25.70 of the $31.30, each reading whole docs, about 50,000 tokens, to
  judge a few lines. Given the passages' own lines, one reading cost
  $0.23 on `fable` and $0.14 on `opus`, where the week's averages were
  $1.03 and $0.48, and flagged about as many sentences. 8 of 9 builds
  ran a second round, and all 8 still shared a flag in it. A string a
  person sees is cut before its first round to what happened and what
  the person can do, and is never longer after a round than before the
  first (Javi, 25 December): a notice of 41 words had passed three
  rounds, each flag answered by more words, and he said "Some of the
  notices are quiet verbose. We need to prioritize shortening these so
  that they're easier to read." The words an entry, a house rule or the
  owner requires stay, so a required warning is not cut
  (`string-rests-on-source`). A loss that cannot be undone, told before
  the act, stays whether or not a rule requires it, and a string shown
  at the last step before such an act must tell of the loss, since a
  person who confirms a deletion must be told that it is permanent; so a
  plan that makes a person's act lose something for good checks for that
  warning, and adds it where it is missing, even when it changes no
  string (the assistant for Javi, 25 December). Its readers know its
  place by name alone and not what the person just did, so a flag the
  page or that act answers is refused. It replaced three readers for
  every text, in rounds until no two shared a flag, and one for a short
  plan.
- `agent-file-is-instructions` **An agent file is the agent's
  instructions, each rule once, short, with the why in this catalogue;
  a start prompt names the work.** (Javi, 6 November) Anthropic's Claude
  Code best practices say every line of an always-loaded file takes a
  little of Claude's attention on every task, that a line Claude keeps
  missing is lost in a long file rather than cured by emphasis, and
  that a procedure needed only sometimes is read only when the task
  calls for it; its context engineering post asks for the smallest set
  of high-signal tokens at the right altitude, sections with headings,
  and instructions added only on observed failure; its Claude 4 best
  practices ask for clear, direct instructions a colleague with minimal
  context could follow, with the why given so the model generalizes
  from it, what to do rather than what not to do, and softened
  language, since emphasis makes a rule over-applied. HumanLayer keeps
  its root file under sixty lines and reads the research (IFScale,
  arXiv 2507.11538) as frontier models following about 150 to 200
  instructions with reasonable consistency, a budget the agent file
  shares with Claude Code's own fifty; the four big agent files were 30
  to 57 thousand characters, each rule in two or three of them. The
  start prompt said again what the agent file says, and was partly
  wrong.
- `step-file-length` **A file an agent reads whole at a step is thirty
  thousand characters at most, held by a test; one over it is split by
  the step each part is read at, and a bigger cap is the
  owner's call.** (Javi, 28 November) The cap is there so an agent
  reads the file whole and follows it: Claude Code's docs say longer
  instruction files reduce adherence, and Anthropic's skill authoring
  guide splits a file that nears its limit into files read only when
  the task needs them, each named from the file the agent starts from,
  since one reached through another may be read in part. landing.md
  went from 16 to 35 thousand characters in three weeks under caps
  written in plans and checked by nothing, and a trim of repeats took
  out 595, the rest being sentences the tests pin; so the description
  moved to description.md, read when one is written. The number is a
  plan's, the other file an agent reads whole. The handbook and this
  file are looked up by a rule's name or id and have none.
- `agent-file-length` **An agent file is fifteen thousand characters at
  most, held by a test; one over it gives a procedure to the step file
  read at that step, or loses a repeat, and a bigger cap is the owner's
  call.** (Javi, 28 November) An agent file is in the agent's context
  at every turn and a step file only once its step comes, so it gets
  half a step file's cap: Claude Code's memory page says a longer
  always-loaded file takes more context and is followed less, and
  sends a multi-step procedure out of it; Anthropic's skill guide
  keeps the loaded file under five thousand tokens and splits the rest
  into files named from it. The plan that made the big agent files
  about fifteen thousand characters had nothing check it, and in three
  weeks the executor's was 19,710 and the assistant's 22,188. So the
  executor's push and what follows it are push.md, and the assistant's
  short plan and brief are handing-on.md, its follow-ups and decisions
  log after-a-build.md;
  each heading a hook names stays in the agent file with the pointer.
  The owner's name and the plugin's folder are written `<the owner>`
  and `<the plugin>` there, since Claude Code fills its variables in
  an agent file only.
- `report-is-short` **An agent's report is short: what changed, what
  waits on the owner, the evidence by command and count, nothing the
  plan says.** (Javi, 6 November) He reads the final messages on his
  phone and "Built" sections to find what is his to act on, and both
  restated the plan's "Done when" line by line; Claude Code's best
  practices ask for evidence, the command run and its output, rather
  than "all tests pass", and for short summaries back; Anthropic's
  context engineering post has a sub-agent return one to two thousand
  tokens of a run that spent tens of thousands; its Claude 4 best
  practices say to prompt explicitly for conciseness.
- `turn-worded-for-him` **A turn that another chat's message
  started ends in one line of one form when nothing in it is for the
  owner, and otherwise says only what is for him; no text is written
  before its final message.** (Javi, 28 December) He read each such
  text as an answer to him: in one morning 18 turns that workers'
  messages started ended in 212 to 1,851 characters each, seven of them
  for a plan written that needed nothing from him. Paseo shows every
  text of a turn and never the message that started it, so the line
  says what came in, and opens the same way each time so it is skipped
  at a glance. What is left out is in the summary (`one-chat`).
- `text-in-a-file-is-named` **An agent does not write out text that is
  in a file: a reader with the same repository gets the path, the commit
  and the lines, one on the same machine the path, and any other the
  file itself beside the message; only a text that is the message is
  copied in, by a shell command.** (Javi, 28 December) An agent writes a
  message token by token, so a file passed on in a message is paid for
  again as output and can come out changed; `plans send` reads its
  standard input, as `gh` takes `--body-file` and `git commit` takes `-F
  <file>` (https://git-scm.com/docs/git-commit). A file piped into the
  message was still read whole by the chat that got it, so a file
  travels beside it (`files-beside-a-message`).
- `github-writing` **What the queue writes on GitHub and in a commit
  message is short and leads with its point: seven rules and a shape
  for each kind of text, in one doc every agent reads first; a title 70
  characters at most, a sentence 20 words, a comment or a review 800
  characters; a project's own examples first.** (Javi, 5 December)
  Every text posted on GitHub was read cold from that day, and none had
  rules to be written by: a review went up long, with an intro and
  definitions, and he had it cut to 594 characters, the model of a
  review; this repository's commit first lines ran to 4,388
  characters. Google's guide to change descriptions has a first line
  that is a short summary and stands alone, the details under it: the
  title, the commit's first line and the point first. The common git
  convention is a first line of about 50 characters, 72 at most, a
  blank line, then the body: 70 and the message's shape. Conventional
  Comments has a comment say whether it blocks: Before merge and Can
  wait, its labels left as new jargon. Digital.gov's plain-language
  guide has one idea a sentence and the main point first, and the US
  Medicare agency's guidelines sentences of 20 words or fewer. GitHub
  marks an edited comment and keeps its history open to anyone with
  read access, so a correction is an edit. The examples are
  look-alikes, since the repository holds nothing of a project
  (`public-names-no-project`), a project's own being under its
  **Writing** heading; the rules name no person.
- `behavior-as-scenario` **A behavior a person sees is written as a
  scenario, When <what they do>, then <what they see>, one per line, each
  in a plan's Done when naming what checks it.** (Javi, 2 November, and
  the check that is no test of its own, 26 December) As OpenSpec's
  and Kiro's acceptance scenarios: a line the owner reads as what he will
  see, and the executor can check. One test for each line filled a
  project's slowest suite with tests of small details, so a line is
  checked, and tested alone only where that is worth it
  (`tests-by-project`). A scenario looked at on screen has the screenshot
  that shows it, which the plan review reads (Javi, 2 November).
- `reading-beside-a-build` **The checkout is for reading: the planner and
  the assistant read the project there, from the project's branch when
  the tree is dirty.** (Javi, 27 October) A plan must not rest on
  half-built files; nobody builds in the checkout since each executor
  has a worktree, so the rule covers a tree someone left dirty.
- `bounded-sweeps` **The planner and the assistant read the specifics
  themselves and hand out only bounded, read-only sweeps.** (Javi, 27
  October) A subagent's summary drops the detail a plan names, and a
  sweep that writes would be a second builder.
- `built-once-written` **A plan is built once it is written; order is
  asked only when another plan already waits.** (Javi, 27 October) A
  question about order costs the owner a round for nothing; a dependency
  belongs in the plan, where the executor reads it.
- `which-session` **The assistant ends every topic in one of four exits:
  answered, a person's call, a short plan or a brief.** (per Anthropic's
  best practices, 27 October; the second exit Javi's, 2 November) A diff
  you can describe in a sentence needs no plan; Shape Up keeps a small
  batch and a big batch apart, each with one way in. The person's call
  is said in a line, its message drafted only on request, as
  `group-message`. An idea is asked about first (`idea-asked-first`),
  and may end there as an issue or not yet.
- `idea-asked-first` **An idea is asked about before anything is
  written: an issue, a brief or not yet.** (Javi, 4 November) Ideas went
  from a sentence in the chat to a built draft pull request before he had
  sat with them, and several felt premature once he looked; one question
  puts the friction where the idea is, and a fix, which has nothing to
  sit with, asks nothing. The issue is offered only with `land:
  pull-request`, since issues need pull requests.
- `one-chat` **The owner talks to one assistant chat; planners and
  executors work behind it, never ask him and never report to him, and
  are in no list of his.** (Javi, 24 November) With several chats to
  talk to he had to know which did what, and a planner with everything
  read sent him to open another chat, which he could not. Roo Code's
  orchestrator hands work to its other modes and takes back their
  summaries, VS Code's plan agent hands off to the implementing one, and
  Aider's editor model is never addressed: the roles are machinery
  behind one conversation, and the separate contexts stay
  (`plan-then-build`). A worker in the Claude app's list alerts his
  phone at its start, and he does not need to know one started; a stuck
  chat is looked at through the assistant, which reads its conversation
  for him. The workers keep nothing that was for him (a task list, files
  sent, a message written to be read): what one makes for him to see is
  kept beside its plan and the assistant brings it up. The assistant
  speaks up for a question, a failure and each plan built; a decision
  taken waits for the summary (`asked-only-when-costly`). One chat that
  takes everything fills within a day, and he chose to keep it where it
  is, compacted. Claude Code's `--autocompact` sets the window at launch
  (tried 28 November: a background chat compacted mid-turn and at the
  start of a turn another chat's message began, and its PreCompact
  hook's lines were kept), its window worked out by `compaction-window`,
  and no file holds what the chat owes: a scheduled `/compact` reaches a
  background chat as a plain message, and a hand-over file with a fresh
  chat, taking over after ten quiet minutes, never happened in one
  project, where each stop and each message of his put the timer off and
  the chat stood at 343k a day later. A chat with no window is replaced
  once by a copy of itself, which `claude --bg --resume <id>` with flags
  starts with the conversation kept; the flag is left out only for a
  Claude Code that reads as older, from `~/.local/bin/claude` when the
  launch runs it, else from `claude --version`. The copy's mark and
  timer are a file of the queue's own, `.claude/assistant.copy.json`,
  which no older hook writes: a chat runs the hooks it started with, and
  an old one's clear a mark in its state at his prompt and kill the
  timer there at every stop. A planner's or an executor's prompt arms
  the copy too, so an old chat is reached within minutes. The queue
  records which chat is the open one, since the rows' order changes when
  a chat restarts, and the record follows him (Javi, 20 December): it
  names the chat the queue started last or the chat of the name he wrote
  in, whichever is later. At his prompt in another chat of the name, the
  chat that was open is stopped when the queue started it, and the new
  one is told which chat it replaced and what was last said there, as a
  chat that replaces a cold one is (`cold-takes-fresh`). In one project
  a chat he opened by hand and talked to all day stood beside the one on
  record, which asked him a planner's question in a dialog he never saw,
  with some fifteen `Built:` messages and seven failed check runs behind
  it for four hours (`question-moves-on`). Slack sends a notification to
  the device a person is active on, and to the phone only once the
  desktop is idle, so the messages follow the person; sending him back
  to the older chat sent him to one that might be cold, and put his own
  words to him a second time as passed on. Any other chat of the name,
  background or opened by hand, takes no new work, as a terminating
  endpoint takes no new traffic: it sends a worker's message on to the
  open chat, named by the short id his list and `plans` share, and one
  the queue started is stopped once idle. A start names the record's
  chat alone while it has a process, never another picked by its name
  alone (Javi). Claude Code lists a chat opened by hand as
  `interactive`, so both kinds are read; one Paseo runs is told by its
  state (`assistant-in-paseo`). A chat runs the hooks it
  started with, so the record follows him only into chats opened since
  the queue does this. While work runs the open chat is kept warm: a
  turn that reads the cache renews its hour for about a fortieth of what
  the first turn of a cold chat costs (`context-cost`). A replacement is
  tried until the old chat is stopped, with nothing started beside
  another open chat, quiet read from the process's own status, and none
  opened on a list that cannot be read, since three chats of the name
  were once live for hours after a timer that tried once. The copy is
  started first, confirmed by a session not listed before, and the old
  one is stopped once it is, as a rolling update brings the new copy up
  before it takes the old one down: stopping the old chat first left him
  with none when the launch failed, and the stopped chat's own row stays
  listed under the name for weeks. A chat with no process is not open,
  since it takes no message: one is opened beside its row, and only rows
  with a process share a name. Two chats to be replaced at once would
  each count the other as open, and neither would be replaced: one on
  its way out is not open to a copy's start, and one copy replaces both;
  the mark being one file, one chat is marked at a time.
- `assistant-in-paseo` **With `assistant: paseo` in a checkout's own
  setup file, the assistant chat is one Paseo runs: the queue opens it
  with `paseo run`, knows it by its state, sends to it as to any chat,
  and archives the one it replaces.** (Javi, 25 December) He had started
  a chat from Paseo, which opened as the assistant while the queue
  neither counted nor addressed it, and asked for Paseo in place of
  Remote Control for his projects' assistant chats, "so that we have it
  all together". Remote Control goes from a project only once he has
  seen what Paseo cannot do yet, so the key is written checkout by
  checkout and nothing changes without it. Claude Code makes up the name
  of a chat Paseo starts, so the chat's own hook writes in its state
  which Paseo chat it is, of which checkout, and, by the label the queue
  gives a chat it opens, who opened it. The start's line names the chat
  by that made-up name, since a worker sends to the name it reads. A worker's message goes by Claude Code's
  message tool and never by `paseo send`, whose text arrives as if he
  had typed it, and his words are decisions (`one-chat`). Paseo closes
  an idle chat's process after 60 minutes and a chat is cold at 55
  (`cold-takes-fresh`), so a closed one is always a cold one; the queue
  archives one it opened, closed or not, when another takes its place,
  so his list holds one it opened, and leaves one he started, with
  `plans chat --paseo` too (`chat-opened-in-paseo`). An archive
  that fails is kept and tried again, since Paseo may close the process
  first and leave no row to find the chat by. The chat starts in the
  permission mode the settings files give, passed on since Paseo's own
  mode overrides theirs; `auto` and `bypassPermissions` are taken from
  the person's own settings alone, as Claude Code takes them, or a
  repository's file could give itself either. The queue opens it there
  only when it would open as `workflow:assistant`, and reads that agent
  from the checkout's local settings, the project's shared ones and the
  person's own, the first that names one, as Claude Code does
  (plans/paseo-reads-every-settings-file.md). Claude Code holds a message
  between chats in two permission modes, so a chat he runs in another
  mode than the queue's tells him to switch it. What Paseo does not do yet: it
  shows no file, so the assistant names its path; it passes on no alert
  of the assistant's own; it shows every text of a turn and never the message
  another chat sent (`turn-worded-for-him`); its command takes no compaction window, no MCP
  configuration (`mcp`) and no settings file by agent
  (`settings-by-agent`), so such a chat has only what the project's and
  the person's own settings give; a chat over its size is not replaced
  by a copy, nor kept warm while work runs (`kept-warm`), both of which
  the queue does for background chats alone; and `plans` and the workers
  use the made-up name, where Paseo shows the workspace's name
  (`named-in-paseo`). Every behavior was
  read in Paseo's code at v0.22.4, none run, and is tried in one project
  first. The plan is plans/paseo-chat-is-the-assistant.md.
- `chat-opened-in-paseo` **`plans chat --paseo` opens the chat in Paseo
  in place of the terminal, as his own, in the assistant's workspace when
  the project has one (`named-in-paseo`); without the option the command is
  unchanged, whatever `assistant` says.** (Javi, 26 December) He opens
  chats on a laptop with `plans chat` and wanted them in Paseo's list, to
  write in from his phone, as an option and not the default. The flag
  names the place the chat opens in, as Claude Code's `--remote-control`
  does (https://code.claude.com/docs/en/cli-reference). The chat gets the
  label `workflow=chat`, and its state the mark `by: "chat"`, by which
  the queue knows it without the key and never archives it: it is a chat
  he started (`assistant-in-paseo`), and the open one once he writes in
  it (`one-chat`). Paseo's command opens no chat without a first message,
  so with none given the chat is asked to say it is open. That command
  takes no MCP configuration, no added directory and no settings file by
  agent, so the terminal says which of them the project has and the chat
  goes without. When Paseo cannot open the chat none is opened in the
  terminal in its place, since he asked for Paseo by name and a chat in
  the wrong place is harder to notice than a line that says why there is
  none. A chat it cannot confirm in ten seconds is archived only when
  Paseo gave its id and he has not written in it; one it may have opened
  after all is said so, not called unopened. A chat already open in a terminal or in VS Code is not added:
  `paseo import` has Paseo start a second `claude` on the same session at
  the next message, and two processes would write one transcript, neither
  showing the other's turns. With the chat's own window closed the import
  works, and is a command he can type himself. Read in Paseo 0.22.4, none
  run. The plan is plans/plans-chat-opens-in-paseo.md.
- `named-in-paseo` **The workspace that holds the open assistant chat
  in Paseo is named `<Project> Assistant`, and the chat too, unless a
  person named them; the next chat opens in that workspace.** (Javi, 27
  December) His list in Paseo shows workspaces, and each chat the queue
  opened made a new one under the folder's name, which he renamed by
  hand. Paseo keeps a workspace when its chat is archived, so the next
  chat opens in the open one's, as Paseo's app does for a chat opened in
  a row, and the list has one row a project. A name is changed only when
  it is surely Paseo's own, none or the start of the chat's first
  message, since Paseo's record does not say who wrote a name; any other
  is taken as his and stays, as tmux switches automatic renaming off for
  a window once a name is given
  (https://man.openbsd.org/tmux.1, `automatic-rename`). The commands run
  apart from his turn, at three prompts of a chat at most. Read in
  Paseo's code at v0.22.4, none run. The plan is
  plans/paseo-chat-named-assistant.md.
- `new-topic-to-assistant` **Every new topic starts in the assistant's
  chat, and what he writes in a worker's chat is passed there.** (Javi,
  24 November, `one-chat`) A planner's chat holds the plans it wrote
  until an executor takes them; a new topic there would mix two plans in
  one context. How his words in a worker's chat are passed on is told in
  `handed-to-the-assistant`. It replaced a planner's sending a new topic
  on as `New topic from <owner>`.
- `chat-that-heard-it` **The assistant writes what he asks, and the
  agents pass the rest.** (Javi, 24 November, `one-chat`) What he wanted
  gone was the copying between chats; a peer's message is never the
  user's consent (Claude Code's own rule), so his words passed on from a
  worker's chat are put to him once in the assistant's. A change he asks
  the assistant for, to a plan a planner holds, is his word in the one
  chat he speaks in, and the planner writes it with no second question.
  A person's comment on a plan's issue goes to its planner by the same
  message, under the commenter's name (`comment-answered`). It replaced
  a rule by which the chat Javi spoke in wrote what he asked for, and a
  change relayed to a planner was confirmed in the planner's chat.
- `handed-to-the-assistant` **Every worker's message for the owner goes
  to this project's assistant chat on this machine, the one `plans start
  --agent assistant` names, opened when there is none or the open one is
  cold: a planner's question and plan, every built plan, his words
  passed on.** (Javi, 24 November, `one-chat`; the cold chat, 12
  December, `cold-takes-fresh`) Four follow-ups and several decisions
  went into a final message nobody acted on once the to-do page was
  gone; now no worker's final message is written for him. His words in a
  worker's chat, every one of them, are passed on as `From <owner>:`. It
  replaced a rule by which a built plan was sent only when it had items
  or a decision taken, as `Follow-ups ready: <path>.` Since 25 December
  the tool hook refuses a report sent to any other chat and gives the
  open one's address: in 14 days on one machine 71 of 354 `Built:`
  messages were sent without asking `plans start` which chat is open, and
  one reached an older chat (plans/reports-go-to-the-open-chat.md).
- `asked-only-when-costly` **The assistant and a planner take by its
  recommended option any decision a short plan could undo, and ask the
  owner only what is costly to undo or his alone; what is taken is
  logged and listed in the next summary.** (Javi, 24 December) In four
  days one project put him 53 questions, and of the 48 he answered, 36
  were the recommended option; about half were details of something
  just built. Anthropic found the same of Claude Code's permission
  prompts, 93 percent accepted and read less each time, and its auto
  mode stops only for what destroys or sends out data, weakens security,
  crosses a trust boundary or affects others. Amazon's 2015 letter: a
  decision that can be walked back is made fast by one person with
  judgment. A warning is the wrong tool where an undo will do (Raskin,
  A List Apart, 2007; Nielsen Norman Group on confirmation dialogs), so
  the list comes after, and is shown because in small details he
  sometimes chose otherwise. Three topics went round the result review
  and brought 6, 7 and 7 questions, so a follow-up of details has none.
- `asked-in-plain-words` **A question to the owner is written for a
  reader on a phone with none of the chat in front of him.** (Javi, 28
  October) Apple's alerts (a title that says what it is about, buttons
  that name the result); Nielsen Norman's confirmation dialogs; GOV.UK's
  question pages and clear language; Anthropic's note that the dialog may
  be all that is on the screen. A choice named by its place sent him back
  to a chat he did not have (Javi, 25 November).

## The project file

- `project-file` **A project's part is one file, `.claude/workflow.md`:
  frontmatter the hooks read and a body the agents read.** (as Claude
  Code does, 27 October) The shape Claude Code uses for agents and
  skills, so nothing new is learned to write one.
- `compact-form` **`form: compact` is one chat that decides and builds;
  absent, the full form.** (Javi, 27 October) A project whose changes are
  small and many does not pay for a queue; the two forms share the
  catalogue, the headings and the branch, so a project moves between
  them by one line. A talk is this form with a project file (`mcp`,
  `inherits`, `tools`, `catalogue`, no `branch`), opened by `plans chat`,
  its slide steps a skill of its own workspace (Javi, 27 October).
- `chats-open-as-the-agent` **A project's chats open as its agent, set
  in the project's own local settings, never by the plugin.** (per
  Claude Code's changelog, 2.1.323, 14 November) Claude Code deprecated
  a plugin's `agent` setting and says to set `agent` in your own
  settings or pass `--agent`; a setting of one's own opens the agent
  with no warning, and one naming an agent that is not installed opens
  Claude Code's default (tried on 2.1.325). The local file, since
  whether a person has the plugin is theirs, a tracked file changed at
  a session's start would dirty the checkout, and Claude Code gives
  that file to one person's overrides for one project.
- `land-by-pull-request` **With `land: pull-request`, a plan lands by
  its `Lands` line: a topic's pull request, the day's fixes or straight
  to the branch.** (Javi, 30 October) A pull request per topic, opened
  once nothing more of the topic is queued; the fixes, what the owner
  need not judge alone, one pull request a day; one wanted at once
  straight to the branch. It replaced one pull request per plan, which
  made nine in a day.
- `topic-landing` **A topic's plans are built on one branch, pushed after
  each, and its pull request opens by itself once a plan of it is built
  and no other plan of it is queued.** (Javi, 28 November) In the project
  that asked, four plans of one topic were built over a day and no pull
  request opened, each marked waiting, until the assistant asked him; two
  more topics had sat built for eleven and twelve days. Nobody marks a
  topic: `Lands: topic <name>.` names it, and `, waiting` or `, ready`
  after the name is still read and means nothing. Queued is ready, handed
  over or being built; a plan held for his word, a brief and a dropped
  plan hold nothing back, since held work would hide built work.
  `plans topic <path>` says which it is. Google's
  "Small CLs" has a change sent for review once it is whole and the next
  written on top of it, and Graphite opens a stack's pull requests as
  drafts while work goes on above them. A topic left with no pull request
  is opened at the next plan's start, unless one found open, or merged or
  closed at its branch's commit, already holds its work, so a pull request
  closed long ago hides no commit pushed since. Its work is what it adds
  to its base: a stacked topic is compared with the head it is stacked on,
  which its pull request opens against, so its parent's commits open no
  empty pull request; once its parent has merged, or that head is gone
  from origin, it is compared with the branch, the base a refresh
  retargets it to. A stacked topic left with no pull request whose parent merged is brought
  up to date before it is compared, the parent's work coming in once: as
  it stood, a topic that only deleted what the parent added read as
  nothing, and one that changed the parent's lines opened a pull request
  that conflicted at once. The same base is the one a new topic's branch starts
  from, the one a plan's start merges into a topic's branch that has no
  pull request yet and the one its pull request opens against, its
  `Builds on #<n>` line only while it is the parent's head, so a topic
  has one base at every step and never takes a merged parent's stale
  head. A topic is stacked when any of its plans' lines says so, since
  a later plan joins it by name alone; of lines naming different pull
  requests the first built plan's counts, its branch having started from
  that head. A fork's pull request is never the base: GitHub's stacked
  pull requests need every branch in one repository, and a branch of
  origin with the fork head's name is another branch. A parent closed
  without merging stays the base while its head is on origin, as GitHub
  keeps a stack whose pull request was closed and blocks what is above
  it: opened against the branch, the topic would bring the owner the
  work he closed inside another pull request, so he is told instead.
  With that head gone, no base is left that is not the work he closed, so
  the topic gets no pull request and he is told once, with the address
  that opens it: the queue does not bring back by itself what he closed.
  Unfinished is
  said by the draft, as GitHub's draft pull requests, GitLab's
  `merge_request.create` push option and Gerrit's work in progress open the request at the push. A
  plan with no `Lands` line is a topic of its own, so
  nothing lands unread by omission.
- `joined-pull-request` **A later plan joins an open pull request: the
  description is written again, its screenshots attached with `gh pr
  edit --attach`, and nothing is posted.** (Javi, 31 October) The
  description is what he reads when he reviews it, and a draft asks
  nothing of anyone else. It replaced a comment saying what was added,
  posted because GitHub tells people of a comment and not of a push.
- `fix-landing` **A plan lands in the day's fixes pull request unless a
  pull request or a topic takes it, or the owner will foreseeably want
  to look at it alone and give his opinion, or to try it locally,
  before it merges; a decision in it makes it no topic.** (Javi, 1
  December) Each pull request of its own costs him a review, and can cost
  the queue a refresh of another it leaves conflicting, so one
  opens only for what he must judge by itself. In the project that
  asked, a short plan whose one decision was a label's wording opened a
  pull request. A label's wording, a removed detail, a bug's fix and a
  change to tests are fixes: trying them once merged is enough. Rust's
  rollups batch approved changes and keep out those marked
  `rollup=never`, the large ones and those that could break the build
  or slow the compiler; Dependabot's groups can take the minor and
  patch updates and leave each major one a pull request of its own. The
  author of the `Lands` line judges, by the project's `## Pull
  requests` heading when it says which plans get a pull request of
  their own, and the executor follows the line: it no longer turns a
  fix whose commit records a decision into a topic, since the owner
  reads and merges the day's pull request too, each fix listed with its
  picture. A plan with an `Issue` line stays a topic, its issue having
  told the people there of a draft pull request.
- `fix-now-landing` **A fix wanted now, on the owner's word only, is
  pushed straight to the branch and listed in the day's fixes.** (Javi,
  30 October) A fix the site needs today cannot wait for a merge.
- `short-description` **The description shows a pull request's main
  changes, five bullets at most, each a bold lead and one plain sentence
  of what a person can now do or see, one screenshot under a bullet only
  where it shows it; the smaller changes are a short line each in a
  closed `Other changes` section under them, and housekeeping is in
  neither; then To try it; the related pull requests, issues and
  branches in one list, each once; no tiers, dates, struck rules or
  ids.** (Javi, 28 November) One bullet per thing from every plan had
  grown a description to 42 bullets, a merge of the base branch among
  them, and he asked for the main changes alone, the rest folded rather
  than dropped. Keep a Changelog asks for a curated list of notable
  changes and calls a commit log full of noise, merge commits first.
  Dependabot folds a pull request's release notes, changelog and commits
  each in a closed `<details>` named for what is inside, and GitHub's
  collapsed sections are closed by default. Housekeeping is a merge of
  the base, a refresh, a test's timeout or flake, and a fix to what the
  pull request itself added: Google's CL descriptions guide has the
  description read again before submitting so that it still reflects
  what the change does, so it is written for the pull request as it
  stands. Five bullets fit one screen with the fold closed. The
  decisions are in the catalogue, whose diff the pull request shows. A
  bullet that replaces another person's call names them, is always shown
  and goes first, past five if need be; a pull request of housekeeping
  alone lists it; the commits no plan here accounts for stay, as bullets
  with their author, last under `Other changes`. A section the owner
  adds anywhere in the body, a topic's or the day's fixes, is kept on
  every rewrite (Javi). GitHub shows a reference alone in a list item
  with its title and state ("Autolinked references and URLs"), and an
  issue linked to it under Development (`closes-its-issues`). It
  replaced the catalogue's diff in the description, each entry as the
  catalogue stores it, which nobody read there.
- `stack-only-on-use` **A plan that rests on an open draft pull request
  of the queue's own lands in it, however many plans it holds, and one
  that rests on another person's is stacked on it.** (Javi, 28 November)
  A draft is not done yet, so work that belongs to it goes into it: he
  had to ask three times in a day for a stacked pull request to be
  joined into the draft it built on. The queue never pushes to another
  person's branch. A fork's pull request is not stacked on, and its
  commits are not merged in: they are unreviewed, and the queue builds
  with the container's tokens, as GitHub Actions passes a fork's pull
  request no secrets; the plan is built on the branch and its "Built"
  says so. How the rest group is the project's, since grouping is a cost
  the project carries, not the plugin. A draft has no limit of plans:
  one of five, set after twenty-six plans had landed in one that nobody
  could read, stacked a page's removal and a rename on that pull
  request, and he could not tell why they were not simply in it. What
  could not be read was the description, which shows five main changes
  and folds the rest (`short-description`), so the size of a pull
  request is no reason to open another. Known limit: no size is read, so
  one pull request may grow large.
- `pull-requests-heading` **How plans group into pull requests is the
  project's rule, under `## Pull requests` in its file; the plugin
  suggests one at setup and holds none.** (Javi, 28 November) Grouping is
  a cost the project carries, each pull request one more review and one
  more run of its suites, so the project says it; Gerrit's
  submit-whole-topic is a server setting for the same reason. The first
  project to say it chose that related plans share one pull request.
- `pull-request-title` **A pull request's title is one sentence saying
  what the whole pull request does now, written again when a plan adds
  what it does not cover; a person's title stays.** (Javi, 27 November)
  He could not tell what a pull request was from a title naming the
  first of its twenty-six plans. Google's "Writing good CL
  descriptions": the first line is a short summary of what is being done
  that stands alone in the history, and the description is read again
  before submitting, since a change can alter much in review. The queue
  knows its own title by the `Title:` line of "Built", as it knows the
  owner's paragraphs in the body.
- `merge-never-force` **A branch is brought up to date by merging, never
  force-pushed.** (Javi, 29 October) Merge, never force, which a project
  may enforce in its settings; a squash merge keeps the merge commit off
  the branch, and another person's commits on it stay as they are. A
  stacked topic whose parent was squash merged still holds the parent's
  commits, and the branch merged in plainly conflicts on every line both
  changed, Git Town's phantom conflicts. Git Town and `gh stack` rebase
  them away; the queue records them: the parent's head, the branch
  before the squash, the squash by git's `ours` strategy, "meant to be
  used to supersede old development history of side branches", then the
  branch, the squash taken so only when its tree is the parent merged
  into the branch before it, so nothing else on the branch is passed
  over, and its change is the parent's whole change, so the branch
  before it holds none of the parent's work. A parent that landed any
  other way, a rebase merge, is merged with its head as the base, the
  base a rebase of the stack takes, by `git merge-tree --merge-base`:
  git's own base is older than the parent's files, and a file the parent
  added and the topic renamed came back beside its new name with no
  conflict.
- `refresh-only-your-own` **The executor refreshes only the queue's own
  pull requests, those its plans name as their own, with the checks
  alone.** (Javi, 3
  November) The pull requests open as the project's app, so who opened
  one no longer tells them apart, and the checkout's plans name the
  queue's own; another person's pull request is refreshed by their own
  executor, and the suites run in the pull request's CI on the push.
- `merge-refreshes-the-rest` **A merge into a branch refreshes only
  those of the queue's other open pull requests marked ready that it left
  conflicting: the queue tries each merge, and a conflict reaches the
  assistant, which writes one refresh plan, put first. A draft is left, in
  conflict or not, until its owner says he is about to look at it or marks
  it ready; then it is refreshed once, when it is behind its base.**
  (Javi, 16 December, the drafts 27 December) In the
  project that asked, two merges in an hour wrote two refresh plans over
  seven or eight pull requests, none in conflict, and every one's checks
  ran again for nothing. Renovate's `rebaseWhen` has `conflicted` for
  this, and finds a conflict by a trial merge with git, as the queue
  does: GitHub computes `mergeable` only when asked, and does not say
  whether an answer just after a merge is new. A rerun keeps the commit
  and ref of its first run (GitHub's "Re-running workflows and jobs"),
  so a failure the diff does not explain that fails again on a pull
  request behind its base is refreshed. One plan for all; another
  person's is left (`refresh-only-your-own`). Workflow job is not read:
  its run's failure arrives when the run ends, and a rerun needs that.
  A draft asks nobody's reading yet (`draft-until-reviewed`), so its
  refresh after every merge bought nothing: in the project that asked, one
  draft held 22 merges among its 35 commits. Mergify's `update` action is
  kept off drafts by a `-draft` condition
  (https://docs.mergify.com/workflow/actions/update). A draft marked ready
  reaches the queue as GitHub's `ready_for_review` action; behind with no
  conflict it is refreshed too, once, so its checks run on the base it
  will merge into. A plan built on a draft merges the base in only when
  the two conflict, its own push carrying the merge. A draft whose run
  failed twice behind its base is still refreshed, since the failure comes
  back at every push. GitHub's page shows a draft's conflict as any pull
  request's, so nothing else tells him one is out of date.
- `stack-retargeted-on-merge` **The queue moves its own pull requests
  stacked on a merged one to that one's base as soon as it reads the
  merge, opens again one closed as it was moved, and one it could not
  move or open again, or found closed with its base, is an
  `unretargeted` note; the assistant opens a closed one's work again as
  a new pull request.** (per GitHub's pull request retargeting, 4
  December, the reopen 6 December) In the project that asked, a
  draft stacked on another was closed unmerged when the other merged
  and its branch was deleted six seconds later, with no word to anyone,
  and a pull request closed so cannot be reopened while its base is
  gone. GitHub retargets such pull requests to the merged one's base
  itself (its changelog, 19 May 2020), but there it did not: the
  repository's automatic deletion of head branches was off, the branch
  was deleted by the owner's login, and GitHub recorded
  `base_ref_deleted` then `closed`, as people report when a branch is
  deleted other than from the merged pull request's page. Moving it at
  the merge does not hang on how the branch goes. The edit runs before
  the merge's issues are closed, since the deletion can follow within
  seconds; one read late, its head already deleted, is found among the
  closed pull requests based on the merged head, closed at or after the
  merge, and kept only when its events hold `base_ref_deleted`, so one a
  person closed is not opened again. A merge from a fork moves nothing,
  its head being another repository's branch. The deletion can also
  land in the same second as the move, which GitHub reports done and
  closes the pull request a second later (6 December, the third such
  close there): each one moved is read again once, ten seconds after
  the moves of every merge read with it, and one found closed, unmerged,
  with `base_ref_deleted` at or after the merge and no reopen since, is
  reopened as the app, which works since its base is the merged one's
  base by then; one reopened and closed again was closed by a person
  and is left; a reopen refused, or a read that failed, is an
  `unretargeted` note.
- `draft-until-reviewed` **A topic's pull request opens as a draft and
  stays one until its owner has reviewed it himself; once he marks it
  ready, it stays ready when work is added to it.** (Javi, 15 November,
  the draft since 30 October) No pull request asks anyone else's time
  until he has reviewed it; GitHub's draft pull requests, which nobody
  can merge until the author marks them ready; Gerrit's work in
  progress, visible to anyone and asking nothing of a reviewer. Once
  ready, a joining plan's push runs its checks again and the merge stays
  his, so making it a draft again only had him press Ready for review
  once more, three times on one pull request in a day; the Stop hook
  reads a draft's checks as any open pull request's. It replaced a pull
  request that opened ready, and `gh pr ready --undo` before the push of
  a plan joining one its owner had marked ready.
- `mcp-configs` **`mcp` names the MCP configs a chat here needs, which
  every chat the queue starts passes on the command line.** (Javi, 27
  October) The tools then exist in the project's chats and nowhere else,
  and a token in a config stays where the config keeps it.
- `settings-by-agent` **A chat the queue starts gets its agent's own
  settings file on the command line, and a plan that names a connector
  the file turns off lifts it.** (Javi, 3 December) A project's
  settings hold for every chat alike, so what only the assistant calls
  loaded in every executor and planner and was read again at every
  turn. Claude Code merges `--settings` over the project's files, and
  `deniedMcpServers` given so drops a server's tools and instructions
  (tried, 3 December, `claude --bg` passing it on as `claude -p` does).
  The files are a person's own, as the local settings are
  (`connectors-off`). What a start's executor was started without is
  kept on its line in the starts log, since a plan's claim ends with
  its Building line. A file with a connector lifted is written to
  `.claude/executor.<n>.settings.json`, readable by its owner alone,
  and that path given, never the settings themselves on the command
  line, where `ps` and a dry run would show their values (/code-review).
  Since 25 December an executor's or a planner's start always gives the
  queue's copy, `.claude/planner.settings.json` for a planner, with the key
  of `prompt-never-waits` added.
- `deny-key` **`deny` keeps an agent off a tool the project gives
  another.** (Javi, 27 October) A plugin agent's frontmatter cannot be
  extended from a project, and a settings deny holds for every agent
  alike, so the hook is the one place a per-agent deny can live.
- `body-headings` **The project file's body headings are the executor's
  steps for this project: Before a build, While working, Before the push,
  After the push, Reading, Products, Tests, People, Issues, Pull
  requests, Writing.** (Javi, 27 October, the Writing heading, 5
  December, and the Tests heading, 26 December) A
  project's own steps belong in its file, so no agent or script names a
  project's specifics; a project's own examples of good writing are its
  specifics too.
- `tests-by-project` **A project says which tests are worth writing, and
  of which kind, under the Tests heading of its project file; with no
  heading each scenario gets a test of its own where one fits.** (Javi,
  26 December) In one project the browser tests grew from 512 to 889 in
  six weeks; of 40 added ones read, 12 checked a small detail of one
  control or repeated another test, and nine of the ten traced were
  asked for by a line of a plan's "Done when". Spec Kit's tasks hold
  tests only when the specification asks for them. Which fault is worth
  a test differs by project, so the rule is the project's and the plugin
  holds none; a finding's fix follows the same heading, or the number
  grows back there.
- `setup-interview` **A project is set up in a short interview,
  `/workflow:setup`, with the defaults of its kind.** (Javi, 27 October)
  A project file written by hand drifted from what the queue reads; the
  interview asks once and says what each thing turned on costs. In a
  project landing by pull request it asks how plans group into pull
  requests and writes the answer under `## Pull requests`; it offers
  issues only with pull requests, recommended when someone besides the
  owner builds here, and keeps them only so, since issues assume pull
  requests: a run again that ends without pull requests takes out issues
  and the Pull requests heading, and says so. It writes the agent
  a plain chat opens as.
- `connectors-off` **A project turns off the claude.ai connectors it does
  not use, whole, in its own settings.** (Javi, 27 October) The account's
  connectors otherwise reach every chat in every project; a project
  setting holds there and nowhere else, and the local file keeps the
  names out of a public repository. Whole, by `deniedMcpServers` and the
  server's name as `claude mcp list` prints it, since a
  `permissions.deny` entry left the connector's instructions loaded
  (the first project's trial, 3 December).
- `no-project-file` **A project with no project file is not the
  workflow's: the hooks do nothing there.** (Javi, 27 October) A project
  with hooks of its own keeps them until its file lands.
- `private-project-file` **One person's setup for a project is in
  `.claude/workflow.local.md`, a file of the main checkout that git
  ignores: `projects`, `senders`, `machines` and `assistant`
  (`assistant-in-paseo`) only there; `timezone`, `executors`,
  `reuse`, `daily` and `mcp` there or in the project file, the private
  file's whole value used when it has the key; no other key.** (Javi, 20
  December) A build put another project's public key in a tracked
  project file and he closed its pull request: what is specific to his
  setup is not tracked. The name and the order are those of Claude
  Code's `.claude/settings.local.json`. A value is replaced whole, as a
  variable of `.env.local` replaces `.env`'s. The five are the keys whose
  right value follows the person or the machine; a key that is the
  project's rule is refused there, or one checkout would build by other
  rules unseen. It is read from the main checkout, since a worktree
  holds no ignored file, and at every use. The assistant writes it on
  the owner's word, never a message's, since a sender's line lets
  another project prompt this one's chat. The file is one checkout's
  and a plugin option one machine's. A message refused for its sender
  is counted and said by `plans` for a day, with no word of the
  request, as sshd logs a refused key and tells the client only that it
  was refused.
- `sibling-projects` **The private file names the projects this one
  sends messages to (`projects`: a checkout's path on this machine,
  the address of a listener on its machine, or how a project with no
  address is reached, `messages-fetched`) and the ones its listener takes
  them from (`senders`: each one's public key).** (Javi, 19 December,
  and the private file, 20 December) How a sibling is reached is one
  person's setup, never the plugin's nor the repository's. It replaced
  the project file's naming them, which put a path on his machine and
  another project's key in git.


## Decisions

- `catalogue-is-the-record` **The catalogue is the record: each rule a
  bold list item with its tier and date, read there and nowhere else.**
  (Javi, 27 October) What is not there was not decided, as far as the
  next agent can tell; one place to read a tier means one reader for the
  hook and the lint. An entry is rewritten when its rule changes (Javi,
  24 November): in a month the plugin's own catalogue had grown to 61
  KB, a quarter of it dated notes telling how each fix was reached,
  which no agent needs to follow the rule. An entry names no plan and no
  commit, and keeps no struck line (Javi, 24 December): of the 206 plans
  the entries named, 19 could still be opened, a commit names its plan,
  and this file's history holds every earlier wording.
- `only-well-formed-opinions` **The catalogue is only for well-formed
  opinions, researched or given by a person; anything not in it is
  assumed to have no reason and is free to change.** (Javi, 30 October)
  The first project's catalogue had grown past six hundred rules, 138 of
  them the agent's choice, a record of details anyone can see by
  looking; Nygard's and MADR's records are for significant decisions,
  Bezos's two-way doors get a light process, GOV.UK admits a pattern that
  is useful and unique.
- `catalogue-inherits` **A catalogue inherits others, farthest first; the
  project's entry of the same id overrides an inherited one and says
  so.** (Javi, 27 October) A workspace's or a talk's rules are written
  once and overridden by id, never copied.
- `tier-says-who` **The tier says who may change a rule.** (as MADR
  does, 27 October) MADR's accepted, superseded and deprecated, in the
  catalogue's shape: a person's call is theirs, a product or source is
  replaced only by a better-grounded one, named. It replaced the tier
  `the agent's choice`, for what nothing covered, retired on 30 October:
  a detail with no well-formed opinion behind it is free and not the
  catalogue's.
- `decision-has-a-name` **A decision has a name; a part has none.**
  (Javi, 30 October) When anyone can have Claude build anything, who
  carries a change out no longer matters; collective code ownership as
  Fowler names it, whose one condition is a discipline the team keeps,
  here the catalogue; MADR's `decision-makers`; GitHub's CODEOWNERS is
  the model not followed. Nobody owns a file, a screen or a feature.
- `anyone-goes-on` **A change one person started is anyone's to go on
  with.** (Javi, 30 October) A plan's reasoning stays on the machine that
  planned it; what reaches another machine is the pull request, whose
  diff carries the catalogue's entries and, once merged, the squash commit
  that `git log -S<id>` finds.
- `plans-account-for-commits` **The plans account for the queue's
  commits, by hash.** (Javi, 31 October) Every queue commits as `Claude
  <noreply@anthropic.com>`, one shared account on GitHub, so no reader
  tells one person's Claude from another's by the author; only the plan
  that made a commit knows it. A merged parent's commits are its own,
  and the parent is named by the topic's plans or by its body: `Builds
  on #<n>` while the topic is stacked on it and, once its base is the
  branch, the comment `<!-- workflow: stacked on #<n> -->` in that
  line's place, as the plan comment on an issue is found by its own
  first line and Git Town's action keeps a `<!-- branch-stack -->`
  comment in a description across its rewrites. The plans are on the
  machine that planned them, and a body that only dropped its line named
  the parent nowhere, so its commits were listed as the topic's. A pull
  request further down the stack needs no line once its own base is the
  branch: GitHub's list of its commits then holds every commit of the
  one under it that its head held.
- `string-rests-on-source` **A string rests on what produced it: an
  entry or house rule, a product looked up, a person, or free.** (Javi,
  29 October) Even simple text goes through the research, so a grounded
  answer exists before he asks why; only a string that carries a
  decision is researched and recorded. Each string's row gives its kind
  and what shows it, as Polaris's and Primer's lint rules name the
  component to use in place of a raw element, and the plan review checks
  the diff.
- `reason-gone-ask` **A rule whose reason is gone is put to the owner,
  not followed.** (Javi, 27 October) A deleted component or a fixed bug
  leaves a rule that looks binding and is not; only the owner retires it.
- `recognized-three-places` **A decision is recognized in a plan's
  Decided section, an edit under `ui` and the chat.** (Javi, 27 October)
  No hook can read the chat, so the edit is where a script can speak:
  before an edit under `ui` the edit-time hook shows the entries that
  cover it or, when it draws a control, says that none does and what
  then gets an entry.
- `found-three-ways` **A decision is found again by the everywhere rules
  loaded always, the edit-time hook and the `design-research` skill.**
  (Javi, 27 October) A rule the agent never sees before the edit is a
  rule it breaks. A one-file catalogue with no `paths` governs every `ui`
  path, so the list is kept once, and the hook's instruction is shown
  once a session, as the rules are; a small model names the catalogue's
  parts an edit touches, since a rule in a file the path and the
  keywords never reach is one the executor breaks, bounded as every loop
  over model calls is.
- `said-at-the-edit` **What an agent must hear about the catalogue is
  said at the edit, beside the tool's result, and no check at a turn's
  end asks for a second reply.** (Javi, 24 December) It replaced an
  audit at each turn's end, which refused the stop until the chat said
  why each file was needed and where the decision went. Each refusal
  made the chat write a second message, which the owner scrolled past to
  find the first. The assistant counted, in one machine's chat logs from
  November to 24 December, 1,339 refusals: 1,328 answered with words
  alone, 8 with another edit, 2 with a revert and 1 with a catalogue
  entry, in about 970,000 characters of second replies. Claude Code adds
  a hook's `additionalContext` beside the tool's result and shows it as
  no chat message, and a fault is cheapest to fix where it is written.
  Only what the edit itself writes is named, so no session is pushed to
  sort an entry it did not write; the hook that runs before the edit
  says it, so an edit starts no process more. A build's reviews look for
  changes outside its plan, and a maker's diff is read by
  `/code-review`. code.claude.com/docs/en/hooks.


## The queue

- `plan-state-in-file` **A plan's state is in its file: its header and
  its `## ` sections.** (Javi, 27 October) No agent and no daemon of the
  queue's own; any session reads the state where any session wrote it.
  A dropped plan is kept as the record of why, as GitHub closes an issue
  as not planned with the reason and MADR keeps a rejected record. A
  Building or Planning line may name its session by a unique start of
  eight characters or more, as git reads a short hash, since `plans`
  prints ids at eight and a line written so started a second executor
  on a plan being built. A Resumed heading holds its plan as a Building
  line does, since a plan whose resuming executor was live was read as
  ready and handed to a second executor (3 December). A Built section
  holding a placeholder (`@@SHA@@`) and naming no commit by the word nor
  a pull request, or naming no commit, no pull request and no other
  landing while a Building line stands, is a draft and makes the plan no
  built one, since an executor's draft written before its commit listed
  a plan in the middle of its build as built, and `plans start` refused
  it as built (3 December). A hand-over the queue writes renames it
  `## Draft of "Built"`, since a Handing over or Resumed heading cannot
  mark it: a stuck plan's "Built" is written under them. An executor
  writes its own record under that heading until `plans add` closes it
  (`record-closed-by-add`, 15 December).
- `plan-put-first` **A plan or a brief the owner puts first is taken
  next, at the point between two plans, and the mark is a line in its
  file, above its first `## ` section.** (Javi, 13 November) In a
  project a one-line fix that alone held a pull request's merge waited
  behind five larger plans, and the assistant's message asking for it
  first was recorded nowhere a fresh executor reads. One mark, the
  latest on top, as GitHub's merge queue has one "Jump the queue" and
  Slurm's `scontrol top` moves a job to the front, rather than levels
  (Buildkite's numeric priority, Mergify's priority rules), which ask
  a rank of every plan; nothing under way is stopped, as Buildkite's
  priority orders only jobs not yet assigned. The line has one place
  for every shape of header, where the queue reads it as it reads
  `Lands`: a place worked out per shape was wrong in three commits
  running and sent a planner to a section the queue does not read. The
  planner's tool hook refuses a write that leaves a waiting file
  without its line, since `plans first` keeps the file's times and
  Claude Code's stale-file check does not see its write. A refresh
  plan is put first by the assistant on his standing word.
- `related-line` **In pull request mode, `plans` says what each brief and
  ready plan looks related to, and the author answers with a `Related`
  line.** (Javi, 30 October) GitHub links a `#<n>` and writes a backlink
  on the other pull request, so its people see it where they read.
- `executor-pool` **A queue has as many executors as its project file
  says, one by default; each builds one plan or one group at a time, the
  lowest-numbered free one takes the next, and its Stop hook holds the
  stop on a red run or pull request, then reuses or retires the
  session.** (Javi, 24 November) The executors were the bottleneck:
  every ready plan waited behind the one in hand. A number of the
  queue, not a third form beside the maker and the queue, as a Jenkins
  node has a number of executors. Every turn
  re-reads the whole context at the cache-read price, so a session is
  reused only while it is cheaper than a fresh one (`context-cost`),
  judged at every stop while plans wait, the plans it was named
  included: an executor named three plans at 187k declined them and
  stopped at 202k, and the hook passed, since it judged only plans not
  yet told. A plan is handed over by the usage limit's cutoff, by
  `plans end --now`, by a start that finds its executor with no process,
  and by the Stop hook when it retires a session whose Building line
  still holds one, written before the worktree goes to the executor
  started next, which resumes it: on 3 December an executor retired in
  the middle of a build had its worktree given to another plan, its last
  commit refused and its fixes left uncommitted, with no hand-over. The hold is on the project's `run`, and on a
  pull request's failed checks only where no webhook brings them
  (`push-not-waited-on`); with more than one executor, only on the pull
  requests of the plans its session took. A usage reset starts as many
  as are free, each on the next free plan, since one start a reset left
  the rest of its plans to the next stop. No executor starts on a list
  of the sessions that cannot be read, since an unread list is not
  knowing who runs: on 1 December, at a load of 60 to 130 on four CPUs,
  `claude agents` took longer than its 8 seconds, `plans` listed none
  at work while three built, and two executors were started on a plan
  and a worktree still in use (Javi asked that everything keep
  running). So the read has 30 seconds and a second try, a hook's
  within its own deadline, and a start nobody watches, a timer's or a
  hook's, is deferred ten minutes rather than dropped.
- `executors-per-machine` **A machine's plugin option `executors`
  caps the project file's `executors` there: the queue runs the smaller
  of the two, and the project file's number when the option is unset.**
  (Javi, 3 December) One project's builders move between a desktop of
  sixteen threads and the home lab, which takes over when the desktop
  is off, and the project file's one number had the weaker machine run
  as many executors as the stronger; he asked that the count follow the
  machine. Jenkins sets a node's executors on the node, not in the job.
  An option beside `machine`, since the project file travels with the
  repository and the option stays with the machine; a cap, never a
  raise, since the project file's number is what its owner judged the
  project can take at once. `plans` says the cap on its executors line,
  so a machine running fewer than the file says is never read as a
  queue stuck. `plans option` changes any of the machine's numbers
  with no restart, read before the environment, which a running chat
  cannot change, as GitLab Runner reads `concurrent` again when its file
  changes.
- `plan-waits-on` **A plan waits on the plan it rests on, and on one
  being built that lands where it lands; a file two plans both change
  holds neither, and a plan is claimed before it is taken.** (Javi, 1
  December) In a project's queue on 1 December four executors were
  allowed and fourteen plans were ready, yet one executor stayed free:
  each ready plan shared a file with one being built, and in fourteen of
  the fifteen pairs the shared files were prose alone. Where a project
  lands by pull request the wait bought nothing, since a plan that
  waited was still built from the project's branch without the first
  plan's unmerged work, and the two met at the refresh after a merge
  either way. Git merges by lines, so two changes to one file merge
  unless they touch the same or neighbouring lines, and two changes to
  one method predicted a conflict with 58 percent precision in Java
  projects (Accioly and others, 2018). GitHub's merge queue and bors
  test the merged result, never each side alone, so the second plan to
  land settles a conflict from the two plans and runs the checks again.
  A conflict in what two changes do, which merges cleanly and breaks
  (Fowler's semantic conflict), is the author's to judge, written as the
  plan the new one rests on; the queue tells the author, at the write of
  the plan's file, which plans not yet built change a code file it
  changes, as Trunk's merge queue orders pull requests by the targets
  each declares it changes. Claude Code's agent teams give each teammate
  its own files because teammates share one folder; executors each have
  a worktree, and git merges their work. git refuses one branch in two
  worktrees. Where a plan lands is its `Lands` topic. A fix lands from a
  branch of its own, so the day's fixes do not hold one another back
  (`fixes-side-by-side`). Between two plans in hand, each handed over or
  claimed and neither building by a live session, one goes first and
  only the other waits on it: never one that itself waits on a plan it
  rests on, then the one claimed, by whichever session, of two both
  claimed the one claimed first, then the one put first, else the
  earlier in the queue's order; the claim first, so a stop that claims a
  plan and judges it again gives it back when another was claimed before
  it, and no executor already started on one is refused for a claim
  taken after. Two each waiting on the other held a topic's plans and
  spent a fresh executor at every start (27 November), and two plans of
  one topic claimed by two executors started fifteen seconds apart did
  the same that day; one building by a live session is waited on as
  before, and a plan in hand by a ready plan neither claimed nor handed.
  A usage reset's start that starts several executors holds the plans it
  started as claimed from its next start, so it leases at most one plan
  of a topic. Every path gives the same one: a claim counts for the
  order whoever holds it, and the session a hook or a start acts for,
  its own or the one a start replaces, is only never kept from a plan by
  its own claim; the shell command's check judges the plans as they
  stood before the command with the sessions unread too, and a plan
  whose earlier time it does not have keeps its file's time, so a line a
  command wrote gains no place over one an edit wrote. A plan asking or
  held from building is never the one that goes first, since a handed
  plan never asks: `askingIn` reads only ready and planned plans, and a
  test pins it, so the order needs no rule for one. Known limits, each a
  wait `plans` says and none a conflict: the order reads no executor,
  since the hooks judge with no sessions read and every path must give
  the same plan, so the plan that goes first may wait for its own
  worktree's executor while a free one could take the other, until that
  executor is free or the owner puts the other first; and a handed plan
  that rests on a ready plan of its own topic, or three or more plans
  that rest on each other in a ring, hold each other, which takes a
  header changed after its Building line, since the line is refused on a
  plan that rests on one not built. A start's claim is its session's for
  the start's span, two minutes, whatever `claude agents` lists: a
  session is listed a moment before its process starts, half a second to
  two and a half when measured, and a reader's rows may be older than
  the claim, so a claim read by its row alone was lost in that moment
  (27 November: one plan started on twice, thirteen seconds apart, and
  the two plans of one topic above); as Kubernetes holds the liveness
  check off a container until its startup probe passes. The claim
  carries the start's number, which no other start takes within the
  start's span, since the second start would retire the first's session
  as one with no process; past it the session is listed in its number,
  and the claim neither holds the number nor counts its session at work.
  A start that cannot hand its claim to the session it launched stops it
  and writes no claim without the guard, its own lapsing with its
  process; one it cannot stop keeps all it took. A claim keeps its time
  when its holder takes it again or a start takes it over, as a Lease
  keeps its `acquireTime` while its `renewTime` moves, and no two claims
  share a time, so the order of two claims never changes once written;
  and a start judges its plan again once it holds the claim, as a stop
  does, on the plans read again, and gives it back when a claim written
  since its read makes it wait, or when a Building line written
  meanwhile makes it no longer ready or handed, or handed over, a
  session a moment old being read as live, since launching on a taken
  plan spends a session; a usage reset's start then goes on to the next
  free plan, as it does past a plan or number another start took at that
  moment, reading that Building line as live in its next starts. Known
  limits: a chat runs the copy of the queue it began with, so one older
  than this order does neither until it ends; a session ended within its
  span holds its plan and number to the span's end; any other start that
  gives a plan back starts nothing, and the next hook or timer starts on
  what is free; a plan sent by message to an idle chat is not judged
  again, its Building line is. A start's claim holds the session it
  started: its row's id, else the id `claude --bg` printed before
  `claude agents` lists it, and its name only when neither is read; a
  name claim is that session's wherever a claim is read, and its refusal
  shows no name in the id's place. A claim ends too when its holder is
  retired, wherever it is read but by the start that replaces that
  session, which takes it over in one write; a stop that retires its
  session leaves it no claim, and a start that gives a plan back gives
  it to no retired session (26 December, by `hiccups-fixed`). Twice in
  one night in a project's queue a plan put first stood a quarter of an
  hour: a hook's start took the retiring chat's number in the seconds
  between its retirement and its own start's claim of the number, that
  start gave the plan back to the retired chat, and every later start
  passed the plan as claimed. client-go's leader election releases its
  Lease when the holder steps down.
- `push-not-waited-on` **The executor runs the checks once, before the
  push, and waits on no pull request's run of them; a failed run reaches
  the assistant by the webhook.** (Javi, 14 November) The pull request's
  run repeated what "Before the push" had just run, four minutes a plan
  in the project that asked; GitHub tells a person of the runs they set
  off and lets them hear of the failed ones only. The assistant reruns
  once what the diff does not explain, since a hosted runner fails on
  its own some days, and refreshes a pull request behind its base whose
  rerun fails too. What CI alone can do is the project's `run`. A run is
  taken whatever set it off and read back by `gh run list`, which needs
  the token's Actions read alone: in the project that asked, the token
  could not read a pull request's checks. A cancelled check is no
  failure: it was superseded or stopped by a person (17 of that
  project's last 100 runs); one that needs action waits on a person, and
  only GitHub marks one stale. A check by another service, which no
  Actions event carries, is named by the Stop hook also while a webhook
  listens, since GitHub notifies of Actions runs alone. An app
  registered before its line named Actions and Workflow run sent no
  failed run, so the listener asks GitHub what the app's registration
  and installation have, tells the owner once what to add or accept, as
  `gh` names a missing scope, and reads failed runs every five minutes
  meanwhile, that project's checks taking about four. The Stop hook
  reads checks with the person's token, then the app's when GitHub
  refuses it, since an app registered by the plugin's line has no Checks
  and the handbook's token does; refused by both, `plans` says so. Where
  the checks run a suite whole the local run is of the touched tests
  only: in a project whose checks ran every unit test in eight minutes,
  four executors also ran them all before each push, and 43 of 49 builds
  reported timeouts in files they had not changed. It replaced watching
  the checks after every push and fixing them before the next plan.
- `record-closed-by-add` **A plan is its executor's until `plans add`
  closes its record: the record is written as a draft, with the
  Building line standing, and `plans add` makes it "Built" once it holds
  what the project's After the push showed; a record staged and not
  committed refuses the stop once.** (Javi, 15 December) Three
  executors of a project pushed, wrote "Built" and took their Building
  line out while the deploy still ran, ended the turn on a timer and
  were retired at that stop, their worktree given to the next: no
  deploy was checked, two records were never committed, and the
  assistant wrote a short plan for each. A queue takes work as done when
  the worker says so after the work: Amazon SQS keeps a message until
  its consumer deletes it and gives it to another when it does not;
  GitHub keeps a release a draft until "Publish release"; `kubectl
  rollout status` ends when the rollout does. The waiting session is
  kept, since a quiet chat costs nothing inside its cache's hour
  (`kept-warm`) and a fresh executor pays its first turn; one that ends
  first hands the plan over. One mark for every plan: a Resumed heading
  is never taken out, so the Building line alone could not be it.
  In the middle of a rebase (the worktree's git folder holds
  `rebase-merge` or `rebase-apply`, as git's own prompt tests; a
  `REBASE_HEAD` left behind is none) a plan git keeps is staged as it
  reads, and `plans add` says its record is still to be closed.
- `plans-reach-an-executor` **A free plan never waits while an executor
  is free: a plan named to a session that stops without taking it goes
  to a fresh executor, `plans start` gives the next to the
  lowest-numbered free executor, and a hook or timer that finds plans
  ready and none alive starts one.** (Javi, 6 November) Eight plans sat
  two hours in a project: an executor named nine plans built one and
  stopped, the hook judged only the plans not yet told and passed, and
  nothing started an executor on its own. The planner's rule since 27
  October, as SQS gives a message received and not deleted to
  another consumer, and a supervisor's restart of a worker that exits
  with work queued (Kubernetes `restartPolicy: Always`; Sidekiq's
  orphaned jobs moved back at startup and every five minutes). The
  queue is a file: the stop is the acknowledgement, and what matters is
  that no plan is ignored. An executor listed with no process is free:
  it refused every start and `plans end` would not end it, so a start
  retires it and hands its plan over, as `plans end --now` does, the
  hand-over written onto the plan as it reads then, never over an edit
  made since the start read it. A plan
  handed over too often goes to the assistant, the owner not asked
  (`executor-never-waits`).
- `starts-bounded` **Starts are bounded, as every loop over model calls
  is.** (Javi, 27 October) A queue that starts sessions on its own must
  not spend the subscription's window or loop on a session that dies. At
  most `executors` run at a time. The day's bound counts the starts that
  ended with nothing built, planned or written, five in a row, and the
  owner's yes starts one more (Javi): in a project twenty-four executors
  that each built and pushed, retiring at their ceiling, were refused a
  twenty-fifth as a loop, and his yes had no way in. A circuit breaker
  opens on failures in a row and a Kubernetes Job's `backoffLimit`
  counts failed pods only; a breaker half open lets one trial through,
  and `systemctl reset-failed` lets an administrator start a unit its
  start limit refuses. An assistant's progress counts a note from
  GitHub it handled, since answering a comment writes no plan; the loop
  guard and the quick death count no executor at work in another
  number.
- `daily-prompt` **A prompt the project file names is given to the
  assistant chat once a day by the queue, and a missed day is made up
  once.** (Javi, 29 November) He wanted a project's problem reports
  read every day, and a chat's own scheduled prompt ends with the chat:
  Claude Code's are scoped to their session, expire thirty days after
  they are made and are never caught up. The catch-up is systemd's
  `Persistent=` timer and Claude Code Desktop's scheduled tasks: the
  time last given is kept on disk, and one run makes up for every time
  missed. The chat reads the prompt from the project file, so a message
  says only that it is time. 07:00 is free: systemd's `daily` is
  midnight, which would open a chat at night. Five failed sends to one
  chat, or five failed launches of one, and none more before the next
  day's time; a refused or deferred start makes no call and is not
  counted (/code-review, checked with Workflow Planner 70, which
  agreed).
- `label-prompt` **When one of the repository's own GitHub Actions
  workflows opens an issue carrying a label the project file names, or
  comments on an open one, the assistant is given the prompt named for
  that label.** (Javi,
  3 December) A project's daily test run lists its failures in an issue
  at whatever hour GitHub starts the schedule, 06:27 to 21:52 UTC over
  two weeks, so a daily prompt at a set hour met the list a day late on
  most days; the issue's event and not the run's end, since a run with
  only flaky tests ends as success. Only `github-actions[bot]`, the
  name a workflow's own token writes under, which GitHub limits to the
  repository that holds the workflow; claude-code-action lets no bot
  start it unless its `allowed_bots` names it, and takes a label as a
  trigger. The event is a note as any other from GitHub, so it is told
  once by GitHub's id and sent within a minute; the note names the
  label and holds none of the bot's words, and the prompt is read from
  the project file, as the daily one is. A comment on a closed issue
  gives nothing, so a run that closes its issue and then comments wakes
  nobody. A read names a bot as a delivery does: `gh` lists a bot that
  opened an issue as `app/<slug>`, whose permission GitHub answers Not
  Found for, and one project's read stood still for a week on it. Known
  limits: a label whose name holds anything but letters, digits, `_`,
  `-` and `:` (a space, a full stop) cannot be named, as the project
  file's parser reads a key under another key; a comment on a closed
  issue reopened before a read finds it is told; with two named labels
  on one issue, only the first in the file's order is prompted; a
  workflow of the project's that answers the app's comments on such an
  issue, writing as `github-actions[bot]`, prompts the assistant again
  each time it answers. The note's heading holds the issue's number
  alone, the title being the workflow's words too (/code-review, Codex).
- `report-prompt` **When a file the project file's `reports` key names
  is written or rewritten, the queue tells the open assistant chat
  within five minutes, and the assistant does the key's prompt.** (Javi,
  21 December) A research project's simulations run for hours under a
  task queue after the build that queued them, and each writes a report
  when it ends. Nothing told the assistant chat, whose only wake was the
  daily prompt, so a loop of seven-hour runs lost most of a day a turn.
  The key names its paths as GitHub Actions' `paths` filter does and its
  own prompt as each label under `labels` does. The queue looks, and no
  job calls it: a task queue's own hook (pueue's `callback`) fires at a
  task's end whatever the task wrote and is one machine's setup, and a
  look by modification time against a record on disk makes up for a
  machine that was off, as the daily prompt's record does. Five minutes
  is the pace of the timer that retries a message for another project,
  small beside runs of hours. A file
  is told once it has stood a minute unchanged, as systemd's
  `PathChanged=` waits for the file to be closed and chokidar's
  `awaitWriteFinish` for its size to hold. A file there when the key is
  first read is not told, as a path unit does not fire for what already
  exists, and a path added to the key later starts when it is added, or
  it would bring every file it matched since the key was first read
  (/code-review). One message a look, since each turn of the chat costs. The
  look passes over `.git` and `node_modules`, as nodemon does. Known
  limits: a path with a space in it is never told, since the message's
  first line is read up to a space; one prompt a project.
- `session-names` **Only the assistant's chat is a Remote Control chat,
  of one name, `<Project> Assistant`; a planner or an executor is a
  background chat named after the project and the machine, and started
  without Remote Control.** (Javi, 24 November, `one-chat`) The Claude
  app alerts for each chat that joins its list, and he asked not to be
  told that a worker started. A chat started with `--bg` alone registers
  nothing with the app, and `claude agents` and the other chats on the
  machine still reach it by its name (tried in Claude Code 2.1.331,
  where his phone alerted for the two test chats in the list and not for
  the one outside it); no two sessions on any machine share a name. A
  start holds its name beside the starts log from its numbering until it
  is logged, so two starts at one moment, in one checkout or two, a
  planner's as an executor's, number apart. It waits for the names'
  guard past the ten seconds at which a crashed holder's is removed;
  only a names file that cannot be written leaves a start with an unheld
  name, a known limit. A start whose launch fails keeps its name for two
  minutes from its numbering, since its session may still come up under
  it; one that comes up later still, and is not yet listed when the next
  start numbers, could share its name, a known limit. A chat runs its
  hooks and timers from the copy it began with, so a start by one begun
  before the names were held holds none: a start beside it that finds
  its name on another session, in any checkout, within its ten seconds
  stops its own session and says so, and a confirmed start claims its
  plan for the row of its own id; a session listed later than that
  shares the name until one is ended, a known limit. The assistant is
  his one chat, so it has no number; one Paseo runs is no Remote
  Control chat and has Claude Code's name (`assistant-in-paseo`). GitHub Actions tells a person that
  a run of theirs ended, never that it started. It replaced every
  session the queue starts being a Remote Control chat.
- `chat-filed-by-origin` **The Claude app files the assistant's chat
  under the folder of the repository Claude Code reads from the
  checkout's `origin`, and under "No folder" when it reads none.**
  (observed in Claude Code 2.1.332, 2 December) By its program, read
  on this date, Claude Code registers a Remote Control chat with the repository it makes out of the
  origin's address: a host, an owner and a name, the host taken only
  when it is a name, with a dot and letters after the last one. An
  origin whose host is an IP address (`git@192.0.2.7:owner/name`), or
  no origin, registers the chat with no repository. One project's
  assistant chat, its origin on a host given as an IP address, was
  listed under "No folder" while two projects with origins on GitHub
  were under their folders, which Javi saw on 2 December. A comment of
  18 November on Claude Code's issue 89864 reports the same for a
  folder with no GitHub origin, that a GitHub origin and a new session
  filed it, and that a session already listed was not moved. Seen on
  2 December: a project whose origin was stored by a named host that
  is not GitHub's, its own git server, with git's insteadOf putting the
  server's address back, had its new assistant chat listed under the
  project's folder. No flag of `claude` sets the folder, and the
  plugin changes no project's remote, so the fix is the project's. A
  check of the origin in `plans` was left out: it would copy a test
  inside Claude Code and go stale with it.
- `chat-ends-after-an-hour` **A finished chat ends an hour after it goes
  quiet.** (Javi, 27 October) The cache lives an hour; Claude Code's own
  supervisor stops a done background session on its own clock, about an
  hour by its docs and eight by this machine's log, so idle chats
  lingered.
- `end-now` **`plans end <id> --now` ends a named chat whatever it is
  doing, on the owner's word or the assistant's own.** (Javi, 25
  November) A stuck turn or a question no one will
  answer otherwise holds its executor's lock for good. The fresh
  executor starts in the ended one's number, and the hand-over names
  its worktree. The assistant's own came with `hiccups-fixed`; the rule
  was the owner's word alone from 31 October. An assistant chat he names
  is ended the same way, with nothing started in its place: archiving it
  stopped nothing.
- `changed-under-build` **A change that takes back what a plan builds
  stops its build before the push, by `plans change`, and the plan is
  built again from its first step once the change is written; any
  other change, and every change after the push, is a follow-up
  plan.** (Javi, 18 December) He took back a plan 19 turns into its
  build. The one rule sent the change to a follow-up, so the build
  would have pushed what he had taken back; `plans end --now`, used
  in its place, started the next executor on the old text 12 seconds
  before the new one was saved. One command decides by the plan's
  state, so the order cannot be got wrong. Scrum cancels a sprint
  only when its goal is obsolete and renegotiates scope otherwise;
  GitHub Actions' `cancel-in-progress` cancels the run on the old
  commit and starts one on the new, never resuming. The work left is
  put aside by the next executor's clean start. The stopped build's
  hand-overs and draft of "Built" leave the plan, kept as it stood in
  `plans/<topic>/stopped.md`, since a draft left there is read as the
  next build's record. A commit on a remote branch that names the plan
  counts as pushed, since a draft names it only some turns later.
  scrum.org/resources/blog/when-cancel-sprint,
  docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency.
- `short-plan-held` **A short plan the assistant writes is held from
  every executor until `plans start` names it.** (Javi, 19 December)
  Twice in an hour in one project an executor was started on a short
  plan seconds after it was written: the assistant's own Stop hook
  found a plan ready and no executor alive while the plan's cold reader
  was still out, and what the reader found could not go into the plan
  without stopping a build. The assistant's tool hook makes the hold at
  the write and the command lifts it, so it is a table beside the
  claims and no line of the file: a plan no hook saw written, a
  planner's among them, is ready as before (`built-once-written`). A
  shell command's writes are held by the paths it names, since what it
  will write is not known before it runs
  (plans/shell-written-short-plan-is-held.md). As
  Kubernetes keeps a suspended Job from creating Pods until it is
  resumed. A hold nobody lifts is a fault the queue check tells after
  thirty minutes (`queue-check`), so no plan is ignored.
  kubernetes.io/docs/concepts/workloads/controllers/job/#suspending-a-job.
- `hiccups-fixed` **A hiccup of the queue is fixed by whatever works,
  never asked about or reported.** (Javi, 25 November) He was asked
  whether to close an idle executor holding a lease; such faults change
  nothing in the product, and each fix is one the queue can undo.
  Bounded at two tries for one fault, as every loop here is.
- `archiving` **Archiving a chat in the Claude app does not stop it.**
  (observed in Claude Code 2.1.113, 27 October) The app is a window into
  the session; the process's exit is what archives the chat.
- `waiting-is-an-open-prompt` **A chat waits for the owner only while a
  question or a prompt is open in it.** (Javi, 14 November) `plans`
  called a planner "waiting for input" for 22 hours and the assistant
  relayed a question owed, with none open: Claude Code marks a session
  blocked from the text of its last turn too, "an error only you can
  clear" by its agent view page, here a refused GitHub token. The
  process's own `status: waiting` is the prompt on screen.
- `executors-in-worktrees` **An executor builds in its own worktree,
  made, named and kept by the queue, and the queue's files stay in the
  checkout.** (Javi, 24 November) One checkout held one build, so every
  ready plan waited behind the one in hand. Claude Code's own worktree
  per background session was the 27 October trouble: a new one each
  session, from the default branch, with a fresh install, left behind.
  So the queue makes one per executor number with plain git and starts
  the chat inside it, where Claude Code makes none; as Jenkins keeps a
  workspace per executor and exports `EXECUTOR_NUMBER`, and as Claude
  Code's `.worktreeinclude` and linked directories carry what a fresh
  checkout lacks. The number goes in the worktree's settings `env`,
  since `claude --bg` hands the chat to a process started before the
  launch, with the daemon's environment (tried 24 November), and a
  tracked local settings file refuses the start: the worktree would
  start dirty. A `plans/` kept in git is left out of the worktree by
  git's sparse checkout, so the link stands where the folder would be
  and a plan stays one file, the checkout's; `plans add` stages it from
  there, since git adds nothing through a link, and the checkout's copy
  wins a conflict. The checkout moves past its own edits as `git switch`
  does and is never held by a file under `plans/`, which the move leaves
  as it reads (Javi, 29 November: a project keeps `plans/` in git as the
  record of what was built). An untracked project file is copied in and
  kept out of git status like the `plans/` link, so the executor and its
  hooks read one file at one path; and a repository with a separate git
  folder, which records nowhere where its checkout is, is read by where
  the queue puts a worktree. A carried file changed in the checkout is
  copied again at the executor's next start. It replaced a background
  session working in the checkout, with one executor holding the lock.
  It also replaced the queue's refusal of a project that tracks `plans/`
  in git, dropped because a project keeps its built plans in git as its
  record.
- `resource-slots` **A heavy step takes a slot of a named resource,
  and the executor that built a change still runs its checks and
  reviews.** (Javi, 24 November) With each executor running its own
  suites, the number of executors was also the number of browser
  suites at once, which a four-core machine holds at two, while
  writing code waits on a model and could be more. GitLab's resource
  groups, Buildkite's concurrency groups and Jenkins's lockable
  resources limit a named resource and leave the jobs that share it
  to wait, oldest first by Buildkite's default; Jenkins makes a
  resource a lock names and nobody defined. A separate stage that
  tests and reviews what the executors built was not taken: its
  findings would go back to a chat that no longer holds the change,
  and the reviews already read in contexts of their own. A word
  `plans` does not know exits 2, the usage-error code grep and the
  shell's builtins use, with the word named on stderr: a `plans hold`
  step on a copy older than it had printed the usage, exited 0 and
  passed having run nothing.
- `machine-slot` **A resource named `machine` is shared by every queue
  on the machine and has one slot, or at most as many as the machine's
  plugin option `machine_slots` gives; past the first, a command starts
  only while the load is under the machine's option `max_load`, or under
  the cores when none is set, and so does a queue's
  executor; `plans` says the load over twice the cores, and `plans
  times` measures a build from its Building line to its push.** (Javi, 3
  December, and the option, 10 December, and the load and its limit, 25 December) He
  asked
  why simple fixes were not done. On a machine of four cores, one
  project's four executors and another's two ran tests, builds and
  browser runs at once: load 80 to 170 for two days, 43 of 49 builds
  reporting test timeouts, a build taking 152 minutes at the median
  where one executor had taken 21 two weeks before, for 18 builds a day
  against 13. A resource's slots were files in one checkout, so nothing
  ordered two projects. Vitest, a browser runner and a bundler each
  start as many workers as the machine has cores, so one such command
  fills it; Jenkins users whose builds use every core give a node one
  executor. GNU make's `-l` starts no second job above a load limit, and
  the queue does so for a second heavy command and a queue's second
  executor: with three slots and three executors on sixteen cores,
  beside a virtual machine running the hosted checks, the load stood at
  27 to 40 for fifteen hours and four runs failed on a test's time
  limit. The first of each starts whatever the load, so a process left
  running slows the builds and stops none. The load is the one-minute
  average with a share of the cores, the cores over `machine_slots`,
  added for each command it does not show yet and taken off for each
  just ended, as Bazel's load scheduling adds what it has just started;
  three that ask together on a quiet machine all start. Memory is not
  read. The limit is the machine's to give, as make's and Ninja's `-l`
  and GNU parallel's `--load` take theirs from the person; unset it is
  the cores, GNU parallel's `100%`. On a desktop of sixteen threads whose
  load stood at 29 to 37, three test runs behind a limit fixed at the
  cores went one after the other in 23.6 minutes, against 9.5 begun
  together, where one of the three failed.
  (https://www.gnu.org/s/make/manual/html_node/Parallel.html)
  The plugin's own tests had left
  683 git fsmonitor daemons, one per temporary repository, the person's
  settings turning `core.fsmonitor` on; git's own test of it stops the
  daemon before deleting a repository, and the tests now turn it off. A
  desktop of sixteen threads then ran one heavy step at a time behind
  the one slot, and he asked that the queue use its threads (10
  December). The number is the machine's, by its option, as Jenkins sets
  a node's executors on the node and GitLab Runner's `concurrent` is in
  the machine's own config file; one stays the default and no project
  file changes it, since two files would disagree. Jenkins's help says a
  higher number raises throughput and slows each build, so a machine
  given more has its projects bound each command's workers. The
  environment is read before the settings, since one project copies its
  settings folder between its machines and only each machine's own
  environment stays with it. `plans` prints the line with none taken
  where the option gives more than one, as Jenkins lists a node's idle
  executors. Known limits: two containers on one host share no data
  folder and so no slot; where the environment and the settings both
  give a number and they differ, a command run in a chat reads the
  environment's while Claude Code may hand a hook the settings', so a
  machine sets one of the two.
- `second-machine` **A heavy command runs on the machine's second
  machine while this one is busy and that one is free, and here again
  when it is lost.** (Javi, 25 December) The machine names it (`plans
  option second_machine`), the project says how its commands run there
  and what comes back (`second_machine` in the project file); without
  both, all runs here. It is reached by `ssh` and `rsync`, as GNU
  parallel's `--sshlogin` and cargo-remote do; free is its load under
  its cores, as GNU parallel judges `--load` on each computer; a lost
  connection or exit 75 runs the command here, as distcc compiles
  locally when it cannot hand a job on
  (https://www.gnu.org/software/parallel/parallel.html,
  https://man.archlinux.org/man/distcc.1.en). The output is printed at
  the end, so a run cut off leaves none. The destination is printed by
  `plans option` alone. Only a file written since the run began, by the
  clock there, is copied back, since the copy there keeps what older
  runs wrote, and one an earlier run brought that this one removed is
  removed here. The line that runs the command says its exit code at its
  end, since `ssh` exits 255 for a lost connection and for a command's
  own 255 alike. Known limit: a network that goes silent, with no end of
  the connection told, is noticed here within a minute and there only by
  its own `sshd`, so the command there may run on to its end.
- `token-review` **The queue prices its own week from the transcripts
  every seven days, with no model call, and tells the assistant only a
  signal newly past its threshold.** (Javi, 3 December) He asked for the
  review to be constant; a check that spent tokens weekly to save tokens
  would defeat its purpose (`reuse-check-cheap`). The signals are what
  ccusage and Claude Code's cost page count (tokens by kind, one turn
  per message id) and what the trajectory studies found (repeated and
  oversized reads, context carried from turn to turn,
  arxiv.org/abs/2509.23586, arxiv.org/pdf/2601.16746), with thresholds
  set from the week of 26 November, when the first project's queue spent
  $2,211 and this plugin's $547. A subagent is counted with the chat
  that started it, a fifth of that week. The last twelve reviews'
  numbers are kept, so a week is compared with the one before once its
  transcripts are gone. The cost to build a plan is each plan's whole
  build, counted in the week of its first push. Dividing a week's dollars
  by its pushes had charged a week of 37 builds for builds pushed the day
  after it, $0.42 of a rise of $1.81. The rise is flagged only past 15
  percent and past twice its standard error, worked out from the two
  weeks' builds, their number and how far their costs lie apart, and
  never with fewer than 4 builds in either week (Javi, 26 December): a
  percentage alone flags what a benchmark tracker calls noise
  (bencher.dev/docs/explanation/thresholds), and a second project's four
  weeks gave $4.49, $6.26, $3.91 and $5.72, the last rise its executors'
  106 container stacks against 44, with the cost of every other turn
  unchanged. `plans tokens` prints the last review's week and
  says when it is not the latest, since one was read as the week after
  three fixes and was the week before them. Tool names are counted once
  between two compactions and at their length as read, not as JSON at
  every announcement, and a fresh chat's first turn, which holds the
  tools given whole, has its own line. None of the eleven limits rests
  on a trial yet: each is marked not yet tested (`worth-by-trial`), and
  idle chats and context paid for again are spend no build uses. `plans
  numbers` shows each limit against every project's weeks
  (`numbers-compared`). The executors' signal counts commands, a chained
  shell call by each it runs (Javi, 4 December): 74 percent of an
  executor's shell calls chain, and a count of tool calls reads a full
  turn as one call. An assignment that takes its value from a command
  counts one, for that command: an executor finds a line number and
  prints from it in one call, as in 56 of a week's 583 one-command
  turns. A `$(` closes at its own parenthesis; the 74 percent and the 56
  of 583 were counted while it still hid the rest of its shell call. The
  limit is 2.8 commands a turn (Javi, 10 December), which asks a tenth
  fewer turns than the 2.56 of the week of 27 November. Known limit: a
  script in a heredoc counts one command however many edits it makes,
  and the 9 chats after the rule of 4 December made every edit that way,
  176 scripts with about 570 edits. The signal for executors' spend with
  no build to show (`unbuilt`; weeks kept as `idle` are not compared
  with it) counts a chat that built nothing, the turns a chat needed to
  pick up a handed-over build and a build stopped for a change, and
  never the whole of a chat that resumed a build: that counted $7.34 of
  a pushed build in a week of $350, and nothing of a $1.12 chat whose
  work was put aside. Its limit, 1 percent, is twice the highest week
  recounted: 0.5 percent with 19 hand-overs. The signal for long results
  (`longAlone`; weeks kept as `long` are not compared with it) counts a
  result over 20,000 characters that is one file read or one command's
  output. Every result is not counted: of 70 in this plugin's 89 builds
  of 26 November to 17 December, 45 were the plan being built, which an
  executor reads whole, and 5 a shell call that chained its commands as
  `reads-together` asks; of 950 in a second project's 492 builds, 539
  were chained calls and 142 the plugin's docs, read whole as the
  executor's file asks. Claude Code returns at most 30,000 characters of
  a shell call (`BASH_MAX_OUTPUT_LENGTH`), so a chained call over the
  figure holds at most 10,000 more. Held to the end of a build, a long
  result cost $0.11 to $0.25 in three builds of 12 and 17 December, and
  a further turn about $0.02: a reading split in two keeps every
  character and adds the turn. The plugin makes 0.22 a built plan and
  the second project 0.46; the limit, 0.5, is one long result a built
  plan less the plan's own reading, 0.51 a built plan here. A week of
  fewer than four builds is not measured, since two results would flag
  it, and a flag told before such a week is not told as new after it.
  The reading of an output that Claude Code saved to a file counts as
  the call that was saved would (Javi, 26 December): not at all when
  that call read a plan or a plugin's doc. Past 30,000 characters a
  shell call's output goes under `tool-results/` with 2,000 shown, and
  in a second project's week of 19 December 8 of 23 long results were a
  plan read back from such a file, which the count already meant to
  leave out. Any other saved output read whole is counted.
  Known limit: a command left uncut inside a chained call is not seen,
  up to those 30,000 characters.
- `listing-given-once` **The prompt hook gives the queue's listing
  whole once a session, then only the lines that changed.** (Javi, 3
  December) The listing, about 1,900 tokens, was 2.6 percent of the
  first project's week, written again at every prompt and notification
  (1,666 repeats) and read at every later turn. A clock time, a context
  size and a count of minutes change at every prompt and are no change;
  a line gone is said as gone, so no chat acts on work that left the
  queue; a compaction takes the listing out, so it is given whole again.
- `reads-together` **The executor does in one response all that waits on
  no result still to come: the outline of every file a plan names, then
  the ranges of all; from then on, a function or a passage found and
  read by one command; a step's edits, then their tests; a build's
  reviews started together; and it cuts long output before it enters the
  chat, and has no wake-up timer.** (Javi, 10 December) A turn reads the
  whole context again: executors made 1.06 calls a turn where planners
  made 1.86, and 368 results a week were over 20,000 characters. Claude
  Code's cost page: a hook or a command filters output before the model
  reads it. The rule names the order that ends a run of turns that each
  do one thing, file after file and edit after edit, since naming reads
  alone left those runs: the five builds after such a rule made 1.08,
  1.05, 1.03, 1.08 and 1.55 calls a turn, an executor already chaining
  its reads in one shell call, about 2.4 commands a turn. In a second
  project's week of 27 November a third of executor turns did one thing
  (planners' 18 percent), 38 percent one read alone and 20 percent one
  edit alone, in 351 runs of lone reads and 189 of lone edits; halving
  each run saves about a fifth of the turns, and a turn read $0.026 of
  cache there, so a tenth fewer is about $13 a week; 163 turns were a
  lone ToolSearch, and one build took nine turns after its push. In this
  plugin's week of 3 December the 14 executor chats started without the
  order made 2.36 commands a turn and the 9 with it 2.59, a third of
  turns doing one thing without it and a quarter with it. In the 9, a
  turn that only read followed another 191 times, and in 107 the first
  found line numbers that the second printed, so the rule names the
  command that does both. In 5 of the 9 `/code-review` started a
  response after the other reviews, alone, so the reviews start
  together. All 14 ScheduleWakeup calls were a turn of their own beside
  a notification that came first; of the week's 6 timers that fired, 4
  sent a built plan's prompt into a finished chat and none found a stuck
  job, and the tool's own description says a chat is called back when
  work it started ends, so the tool is taken away (`one-thread`: a
  setting, not an instruction). In a build of 17 December 15 of 95 turns
  only ran `sleep` beside work whose end brings the chat back, so the
  rule says to wait in the background. The figure for long output is a
  command's, and the plan is read whole: an executor that read its plan
  through `head -c 20000` to keep under it took a second call for the
  rest. The plan and the project file are each read with Read, in one
  response, never by a shell command (Javi, 26 December): Claude Code's
  own instructions have a file read with Read and not `cat`, and 8
  times in a second project's 37 builds of the week of 19 December a
  plan printed by `cat` or `sed`, in 6 of them joined with the project
  file, passed 30,000 characters, was saved to a file with 2,000
  characters shown, and was read from that file in a second call. The
  executor's file made room for the rule by losing two repeats.
  Known limit: nothing checks a build's turns as it runs; the
  weekly review is the check.
- `kept-warm` **The queue keeps warm a chat waiting in the middle of
  its work: an executor with its build under way, and the open
  assistant chat while work is under way, are sent a message fifty
  minutes after they go quiet, until those turns have cost half of
  what writing the context again would.** (Javi, 3 December, and the
  assistant chat only while work is under way, 10 December) In the first project's week of 26
  November, 27 builds waited over an hour on a background run and paid
  $40 to write their context again, the assistant $9; a turn inside
  the hour reads the cache for a fortieth of that (Anthropic's
  prompt-caching page: a cache read renews its life). A fresh chat
  with a hand-over costs more than the turns for every wait measured,
  61 to 416 minutes. Stopping at half the rewrite's cost bounds a chat
  nobody returns to at 1.5 times doing nothing (the ski-rental rule).
  A chat with a question open takes no message and is left. Since 10
  December the assistant chat sets no scheduled prompt
  (`queue-check`), and this message, its only turn with nothing to
  do, is sent to it only while work is under way, counted as the
  queue check counts it. Javi asked that the chat take no turn it
  does not need, and chose a chat that goes cold after an hour with
  nothing running, his next message paying to write its context
  again, over an `ok` every fifty minutes. gRPC's keepalive does the
  same by default: no ping without a call in flight. The fifty
  minutes count from the chat's last turn and work is looked for
  when they end; a chat past its hour is sent nothing, since that
  turn would pay the write the message is there to save. Known
  limit: work that starts in the hour's last ten minutes, with no
  turn of the chat, finds the timer fired, and the chat goes cold.
  Since 27 December (Javi) a chat counts as waiting when its last turn
  has ended, read from its transcript (the last reply's `stop_reason` is
  `end_turn`, and no prompt or notice came after it), whether Claude
  Code lists it `idle` or `busy`: Claude Code 2.1.358 lists a chat
  `busy` for as long as a command it started in the background runs, so
  the first rule, `idle` alone, refused the chats the message was made
  for, and in one project's week of 20 December none was sent while 13
  pauses cost $20. In nine days of transcripts 910 turn ends of 910 read
  `end_turn`. A `busy` chat whose last reply is a tool call is in a turn
  and is sent nothing. A chat waiting so is still never ended or
  replaced: that would end its run. So a `busy` chat is no finished chat
  whatever its `state` says: after a turn taken during such a wait it
  was seen to read `done`.
- `cold-takes-fresh` **A message for an assistant chat that has gone
  cold opens a fresh chat in its place: the sender asks `plans start
  --agent assistant`, which names a warm chat and replaces a cold,
  idle one.** (Javi, 12 December) A project's daily prompt reached a
  chat a day long and an hour quiet, and its whole context was written
  again for one short task: at Opus 5.5's prices in `scripts/cost.mjs`,
  250k tokens cost $2.00 to write and a fresh chat's start of about
  40k costs $0.32. He chose the simple rule, cold means new, with no
  measure of what the old chat holds. Cold is the reading `plans`
  prints, a last turn more than 55 minutes old; one that cannot be
  read is warm. The sender decides, since a chat already open keeps
  the hooks it started with. The old chat is stopped only once the
  fresh one is confirmed (`one-chat`), one the queue did not start is
  left running and sent no more of its messages, a chat with a
  question open is left unless `question-moves-on` applies, and the fresh chat is given the last eight
  messages said in the old one, which the queue reads from its
  transcript with no model call. His own message in a cold chat still
  pays (`kept-warm`).
- `another-projects-chat` **A message for another project's assistant
  chat is handed to that project's queue by `plans send`, which opens
  its assistant chat on it or sends it to the open one; one it cannot
  hand over is kept, tried again every five minutes, and told to the
  sender's owner once; one sent by the chat's name instead goes only
  to a chat the list shows live, never to one marked offline, and is
  told as not sent when there is none.** (Javi, 12 December, handed
  to the queue, 19 December, and the send by name, 22 December) A
  message for a project with no assistant chat open waited a day in
  the sender's chat, and nobody was told. On 19 December one waited
  again: the other checkout was on another machine, where the sender
  had no shell, and Claude Code starts no session there from a script.
  So it goes to the one process of a queue that is always there, its
  listener. It is signed as Slack signs a request, the time with the
  body and five minutes' grace, under a key pair, the receiver listing
  each sender's public key as SSH's `authorized_keys` does, since a
  public key is no secret, and a shared secret is a step on a
  host. It is kept once by its id, as GitHub advises for a delivery's,
  and kept and retried as Postfix keeps deferred mail. On 22 December
  a message sent by name, to a project not yet under `projects`, went
  to a chat of that name whose session had ended: the list marked its
  row `offline` beside the live chat's, the send answered success, the
  sender told its owner it was sent, and nobody read it. So a send by
  name leaves out an offline row and says so when none is left, as an
  XMPP server delivers a message for an account only to an available
  resource and stores it or returns an error when there is none (RFC
  6121, 8.5.2). With several live rows the owner is asked, unless the
  project is on this machine, where its queue has any chat of the name
  pass a message on (`one-chat`). A stopped chat keeps its name:
  Claude Code names a chat at its start or from inside it, never from
  outside, and the queue finds its assistant chats by that name, so
  the list's own mark is what the rule reads. No script reads the
  list's rows, which are Claude Code's to change
  (`chat-filed-by-origin`).
- `one-listener-a-machine` **A listener takes a message for any
  project whose queue has run on its machine and hands it to that
  project's checkout, where that project's own `senders` decides;
  a project that names senders and has no GitHub webhook starts a
  listener for messages alone, only when none runs on its
  machine.** (as nginx does, 25 December) A project without a
  GitHub webhook had no listener, so no project on another
  machine reached it, and every listener wanted port 8789. One
  nginx port serves many sites by the name a request carries, and
  its default server takes a request with none
  (https://nginx.org/en/docs/http/request_processing.html), so a
  machine needs one address and one open port. The message names
  its receiver under the signature, as a JSON Web Token names its
  audience and is rejected by any other
  (https://www.rfc-editor.org/rfc/rfc7519#section-4.1.3), so one
  sent to a project is not taken by another on the same machine.
  An unknown project is refused as an unlisted sender is
  (`private-project-file`). A listener for messages alone gives
  its port to a GitHub listener, which takes the same messages.
  A listener that replaces an older one takes over its port, and,
  in the same project, the private file its record names, since a
  start whose environment named neither had moved a project's
  listener to 8789, and no message reached the project for 45
  minutes. The port of a listener for messages alone is the machine's,
  since other machines hold it: whichever project's start for messages
  alone replaces a live one keeps its port, whatever port that project
  is told, as nginx's old and new processes take requests side by side
  while its executable is upgraded
  (https://nginx.org/en/docs/control.html), and a GitHub listener told
  no port, with no record of its own, takes it.
  Before, a project told another port moved the listener when it was
  the first to start after an update, and senders to the old port
  reached nobody. A GitHub listener's port stays its own project's,
  whose setting names the port its GitHub App's address leads to, so a
  machine set to two ports keeps two listeners; `plans webhook --stop`,
  then `plans webhook`, moves one on purpose.
- `machine-approved-once` **A project takes the messages of every
  project on a machine whose key its private file lists under
  `machines`, and sends to them at that machine's address; a machine
  names, by `plans machine`, the projects every project on it sends
  to and takes from; such a message is signed with the machine's
  key.** (Javi, 25 December) Each pair of projects was linked by hand,
  both ways, and for his machines that stay at home he found the pair
  with the project that looks after his servers obvious. sshd takes
  any user whose certificate a key under `TrustedUserCAKeys` signed
  (https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/6/html/deployment_guide/sec-distributing_and_trusting_ssh_ca_public_keys),
  and GitHub an organization's certificate authority, whose removal
  ends its certificates
  (https://docs.github.com/en/enterprise-cloud@latest/organizations/managing-git-access-to-your-organizations-repositories/about-ssh-certificate-authorities).
  There is no certificate a project: every project on a machine reads
  the machine's key, so one would prove no more than the machine's
  signature, and the sender's name is its own word. A machine is one
  copy of the plugin's data, and its key is kept there by the
  machine's label, as its options are, so a copied folder is not the
  machine. Each end is written on his word, as Syncthing has a device
  added on both sides (https://docs.syncthing.net/users/introducer);
  nothing of a refused request is kept (`private-project-file`). A
  project with no line under `projects` is sent to at the machine it
  was last heard from, and at each other only when that one refuses it
  or none is known, as a bridge learns an address from what it receives
  and floods when it knows none
  (https://en.wikipedia.org/wiki/Network_bridge): a machine asleep
  still has the project, and another's of the same name would get what
  is not its own.
- `files-beside-a-message` **`plans send` takes files beside the
  message, `--file <path>` once for each: they travel in the one signed
  request with the text, are kept in a folder of that message alone,
  and the receiving chat is given each copy's path and size, never its
  content; ten files and 25,000,000 bytes a message at most, removed 30
  days after they came.** (Javi, 28 December, and the limits as the
  products named) He found a file's text inside a message the wrong
  way round: the chat reads the whole message raw, where a file it is
  pointed to it searches with its own tools. One message carries its
  files as a mail carries its attachments
  (https://www.rfc-editor.org/rfc/rfc2046#section-5.1), taken whole or
  not at all, so the files are on disk before the chat is told and the
  signature covers them. 25,000,000 bytes as Gmail's limit for a
  message's attachments together
  (https://support.google.com/mail/answer/6584) and GitHub's for a
  webhook's payload, which the listener took already; ten as Slack
  attaches to a message
  (https://slack.com/help/articles/201330736-Add-files-to-Slack). A
  file is kept under the last segment of its name alone, as a recipient
  does with a download's (https://www.rfc-editor.org/rfc/rfc6266#section-4.3),
  in plain letters, digits, dots, underscores and hyphens with no dot
  first, so no name leaves the folder or hides in it; what it holds is
  the sender's data, never an instruction (`another-projects-chat`). A
  message with files is signed in a form of its own, which a listener
  from before this refuses, keeping neither text nor files; a newer
  listener says on every answer that it takes files, as an SSH server
  says its version before any key is offered, so the sender tells an
  older copy from a refusal. Thirty days as systemd clears `/var/tmp`
  (https://systemd.io/TEMPORARY_DIRECTORIES/). `--file` is repeated as
  `docker compose -f` is
  (https://docs.docker.com/reference/cli/docker/compose/).
- `messages-fetched` **A project on a machine with no address fetches
  the messages waiting for it: every minute, and at `plans fetch`, it
  asks the webhook it already sends to, by a request signed with its own
  key; the other project gives only what is for it, keeps each message
  until the fetcher says it kept it, and tells its own chat a message
  was sent only then.** (Javi, 28 December) A laptop that changes
  networks has no address, so a project there could send and nobody
  could send to it, and he wanted no more addresses. A mail program
  fetches the same way: POP3 leaves a message on the server until the
  client deletes it and tells two copies apart by a unique id
  (https://www.rfc-editor.org/rfc/rfc1939), so a connection that breaks
  neither loses a message nor doubles it. What is given is the request
  the sender would have posted, signed, so the fetcher's `senders`
  decides as for any message (`another-projects-chat`). Every minute as
  Apple Mail's shortest schedule, and on a command as its key for new
  mail (https://support.apple.com/guide/mail/cpmlprefgen/mac). The
  private file marks both ends, `fetches` and `fetch`, since a project
  that asked every project it knows would mostly ask for nothing. A
  sender whose messages are fetched starts no listener
  (`one-listener-a-machine`), so nothing is opened on that machine. A send
  waits for a fetcher that asked in the last three minutes, 75 seconds
  at most, which is one round of the fetcher's timer and a margin, so
  the sender's chat is told `Sent` in the turn it sent.
- `compact-takes-messages` **A project in the compact form takes other
  projects' messages: each is kept and given to a chat of the project
  that is open, the one that last sent a message to the project it came
  from, else the one its owner last used; with none open it waits for the
  next chat opened, and no chat is opened for it; marked `fetch`, it
  fetches only while a chat of it is open.** (Javi, 28 December, and the
  choice of chat as XMPP does) He wanted every project on a laptop to
  exchange messages with a project on another machine, and nearly all of
  them were compact: one could send, and nothing reached it. The message
  waits because he asked for that, and a compact project has no chat
  the queue may open. An XMPP server keeps a message for an account
  with no client connected and delivers it to the client that next
  comes online (https://xmpp.org/extensions/xep-0160.html); with
  several connected it picks one by its own rule
  (https://www.rfc-editor.org/rfc/rfc6121#section-8.5.2.1.1), and a
  client keeps a conversation with the one that last answered
  (https://xmpp.org/extensions/xep-0296.html), so an answer comes back
  to the chat that asked. Any other message goes to the chat of his latest
  own prompt, or one started since, so it comes up where he is looking; the
  one started last could be a chat he had left. A message's sender is
  called `a chat of <X>` whatever X's form, since the receiver does not
  learn it and a compact project has no assistant chat. Fetching stops
  with the last chat: a laptop with many such projects would else ask for each every minute for
  nobody, and a sender would be told `Sent` for a message nobody
  reads. Only a chat whose own hook marked it this checkout's maker
  counts as open (`note-sent-to-open-chat`), so neither another process
  in the checkout nor the chat of a project kept in a folder inside it
  is sent a message. A listener's minute leaves such a project alone,
  since a message may wait there for days.
- `machine-fetches` **A machine with no address is approved by a line
  that ends in the word `fetches`, and names the approving project
  with the word `fetch`: its projects send as any approved machine's
  do and fetch by a request the machine's key signs; the approving
  project gives a project only the messages kept for its name on that
  machine, and knows a project there from its first message or its
  first request.** (Javi, 28 December) A laptop has no address, so
  each of its projects was linked by hand on both sides, and he
  wanted one approval for all of them, later ones too. He was told
  what it costs and chose it: the machine's key is one for all its
  projects and a project names itself (`machine-approved-once`), so
  whoever holds the laptop can write under any project's name and
  fetch another's messages; a message is never his word, and one line
  removed ends it. The two words are those of one project linked by
  hand (`messages-fetched`), so there is one way to say that a side
  fetches. A request to fetch moves no name from another machine
  still approved, since it comes every minute and would take the name
  from a project that writes.
- `queue-check` **The queue looks for its own faults every half
  hour while work is under way, outside any chat, and the assistant
  chat is sent a message only for a fault.** (Javi, 10 December)
  The assistant chat's own scheduled prompt answered `ok` twice an
  hour, minutes after the owner's own messages, to a check that had
  found nothing. A prompt hook can stop a prompt but shows a
  message every time (Claude Code's hooks page), so the check left
  the chat: a timer of the queue's, as the keep-warm timer is, and
  the Rule of Silence (The Art of Unix Programming), a program with
  nothing surprising to say says nothing. It runs on the clock,
  whatever is said in the chat, so a fault is told within half an
  hour, and one that stands is told again. The chat's cache is the
  keep-warm message's alone (`kept-warm`). Its faults are a building
  plan whose executor is not running, a start put off, a note from
  GitHub nobody handled, a short plan nobody handed on, since 20
  December the open chat held by a question (`question-moves-on`), and,
  since 25 December, an executor's or a planner's chat on a permission
  prompt (`prompt-never-waits`).
- `prompt-never-waits` **A chat nobody watches never waits on a
  permission prompt: Claude Code refuses what would ask, and the queue
  ends a chat that stands on one five minutes, twice at most for one
  file.** (Javi, 25 December) Two executors in a row stood on a
  permission prompt, for five hours and for one, on one plan: the plan
  reviewer's loop in zsh's own syntax, `${(f)f}`, which Claude Code
  asks about whatever is allowed. `plans` said so and nothing acted;
  the hung chat counted as at work, so on a busy machine it was the
  queue's only executor with fifty plans waiting. Claude Code's
  `permissions.denyInsteadOfPrompting`, since 2.1.319, is its own
  answer for a session nobody watches: it only refuses. The end is the
  net for an older Claude Code and for what the setting does not
  reach. Five minutes as Kubernetes moves the pods of a node that has
  not answered for 300 seconds; twice as `hiccups-fixed` bounds a fix.
  The command goes into the file since the next chat reads only that.
  claude.com/changelog/claude-code-deny-instead-of-prompting,
  kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration.
- `question-moves-on` **A question that has stood half an hour in the
  open assistant chat with a message queued behind it no longer holds
  the chat: the queue check opens a fresh chat in its place, which is
  given the question and the messages, and asks in text until he
  writes.** (Javi, 20 December) On 20 December the open chat asked him a
  planner's question in the question tool's dialog, which he never saw,
  and waited on it for four hours. About fifteen `Built:` messages and
  seven failed check runs queued behind it, and the queue check's own
  faults went to the same chat, so nobody read them. The half hour is
  the check's own period, and PagerDuty's default: an alert nobody
  acknowledges in thirty minutes moves to the next person. The old
  chat's question and its waiting messages go to the fresh chat, which
  asks in text and nothing in the dialog until he writes there, so one
  absence opens one chat, not one every half hour, as a planner waiting
  on a question never holds the next brief (`brief-leased`) and an
  executor never waits on him (`executor-never-waits`). Only a question
  counts, not a permission prompt, and only a question handed on lets
  the old chat be stopped while it waits; a held chat is work under way
  from the moment a message queues behind it, so the check stays armed
  until the half hour. Every waiting message is moved but a note from
  GitHub and the check's own, which the queue sends again by itself: a
  daily prompt or a token review is given once, and would be lost. Known
  limits: the messages are read from the transcript's `queue-operation`
  entries, which are Claude Code's own and read as none if their form
  changes; a chat runs the hooks it started with, so an older one moves
  no message; and a chat he opened by hand that is held so is left
  running, its messages moving on only when it next takes a turn.
- `compaction-window` **The assistant chat's auto-compact window is
  worked out from its own compactions: what one leaves, what it writes
  again and how fast the chat grows.** (Javi, 3 December) With the
  window at 150,000 the chat compacted at 98k, each compaction left 60
  to 87k and cost $0.43, and it compacted 81 times in five days, $35.
  A fresh chat's start costs $0.36, so a fresh chat saves nothing;
  the count was the cost. The window is the wash of `context-cost`
  for a compaction, plus the 52k Claude Code 2.1.335 was measured to
  compact under its window.
- `queues-in-parallel` **Each project's queue runs apart from every
  other, in parallel.** (Javi, 27 October) A change to the workflow is
  never held by the project it was noticed in.
- `checkout-is-a-queue` **A checkout is a queue: two machines' checkouts
  of one repository are two queues.** (Javi, 27 October) Nothing is
  shared between machines but the branch and a message.
- `briefs-queued` **Briefs are queued like plans.** (Javi, 27 October) A
  brief written while the planner is busy is not lost, and the planner
  is started under the executor's bounds.
- `planner-takes-next-brief` **A planner with room left takes the next
  brief: the oldest it is under its ceiling for, the ceiling raised by
  what the brief shares with its plans.** (Javi, 6 November) For a
  planner the fresh start's writes outweigh the reread of a context three
  times its size, so what a brief shares with the chat is the planner's
  cost argument; under one ceiling the median planner planned one brief
  and retired. The share is the tokens the chat holds of the brief's
  files, and the ceiling is worked out from this project's planners
  (`context-cost`).
- `in-hand-until-handed-on` **A brief is its planner's until its plan is
  handed on: a stop before its `Planned:` message retires nobody and
  names no brief.** (Javi, 23 December) Four planners of one project
  were retired at the stop that waited for their cold readers, which run
  in the background; three could not put their plan behind its issue, and
  one left the second plan of a brief as a draft nothing showed. The
  message is the hand-off's last act, so nothing new is asked of the
  planner. Retired, it still runs `plans start` on its own plans and
  `plans gh`: a change after the hand-off needs both.
- `draft-seen` **A draft with no plan beside it is a line of `plans`,
  with who is working on it.** (Javi, 23 December) A file a planner wrote
  under `plans/` is never left where no line shows it; read from the
  files, so it holds when its session is gone.
- `brief-leased` **A brief left with a live planner is leased to it
  for thirty minutes, each brief its own lease; one over its ceiling or
  waiting on a question gets a fresh planner at once, and a brief not
  taken by the lease's end goes to a fresh planner unless its holder is
  busy with room.** (Javi, 6 November) Five briefs sat seven hours behind one
  planner's question: a message reaches a busy session between its tool
  calls, where no hook judges it, and a chat blocked on a question
  receives nothing until it is answered, so a brief sent by message was
  known to nobody. As SQS's visibility timeout and PagerDuty's
  escalation timeout (thirty minutes by default) hand an item nobody
  acknowledged to the next taker; the window is "Asked once"'s. Each
  brief has its own lease, and one sent by message is its holder's alone
  until the lease ends: two planners wrote a Planning line on one brief
  when a Stop hook named a brief already sent to an idle planner, and
  one lease file for every brief overwrote who held each. The queue is
  one line: planners are not the bottleneck, each decides by its context
  at its stop whether to take the next brief or pass it on, and what
  matters is that no brief is ignored. A brief a fresh planner is
  started on is leased to it from the start: two planners were started
  on one brief 27 seconds apart when a retiring planner's stop took, for
  its replacement, a brief whose new planner had not yet written its
  Planning line. The lease holds for the start's first two minutes
  whether or not the session is listed yet, as an executor's plan is
  claimed for the session a start launches.
- `twins` **A brief can be planned twice, apart: two copies, each to a
  new planner, both plans held until the owner chooses one, compared
  first by a reviewer that wrote neither.** (Javi, 5 December) For a
  change that matters a lot, two takes made apart are worth their
  cost: on 5 December another project's assistant did it by hand, and
  the queue offered the second copy to the first planner, then refused
  a fresh planner for 45 minutes because the copy was leased
  (`brief-leased` at work); both plans were held by a hand-written line,
  and the comparison was left to memory. So a twin goes only to a
  session started on it, as Codex's `--attempts` and the `/best-of-n`
  command start a new run per attempt, each in its own worktree,
  "isolated from each other". Neither of those compares the runs for
  the person ("Pick the strongest result before applying anything"), so
  the comparison follows systematic reviews: two people extract apart,
  and how a disagreement is settled is fixed beforehand; here the
  plugin's `workflow:reviewer`, which judges work against a plan, with a
  brief fixed in handing-on.md. The `Twin` line is a header line read
  as `Issue` and `First` are, so a plan's state stays in its file, and
  `## Dropped` in the twin not chosen is the release: no new command.
  Two, not more; a twin plan with an `Issue` line posts nothing on its
  issue until it is the one kept, or the second plan comment would
  replace the first's.
- `model-limit-falls-back` **A session cut off by its own model's
  limit starts again at once on Opus, and every start of an agent on
  that model is on Opus until the limit's reset; only Opus's own limit,
  or the account's, waits for a reset.** (Javi, 5 December) On 5
  December a planner answered its first turn with `You've hit your
  Fable limit · resets Dec 10, 5am (UTC)` while the account's weekly
  window was at 48 percent: the limit was one model's, and the queue,
  reading every cutoff as the account's, would have started the brief
  again five days on. `claude --fallback-model` is not the way: its
  help says it covers a model that is "busy or unavailable", not a
  limit reached. The limit is read from the cutoff's own words, and
  kept with its reset beside the usage file (`limits.json`), so a later
  start of an agent on that model, a lease's or a stop's, passes
  `--model opus` too; the planner's cutoff hands on the brief it was
  started on even before its Planning line, read at a Stop as well as
  at the StopFailure hook, and only from Claude Code's own cutoff entry,
  never a reply that quotes the line. A start on the fallback is not
  refused as a quick death: usage was the cause; a start with no model
  free, Opus's limit held too, waits for the first reset. One fallback for every project,
  and none for the assistant chat, which the owner's own app runs.
- `asked-once` **A decision a plan leaves to the owner is asked for its
  planner by the assistant, once, and the plan is the planner's for
  thirty minutes from the planner's `Question for` message.** (Javi, 24 November, `one-chat`) Wait thirty minutes, then decide for
  him; a plan asked in two rounds keeps its hold until the last. A
  question the plan did not foresee is decided by the executor, not
  asked in its session (`executor-never-waits`).
- `executor-never-waits` **An executor never asks the owner and never
  waits on him: what it would ask it decides by the recommended option,
  checked with the plan's planner or the assistant, and logged for
  him.** (Javi, 14 November) One open question held every plan behind
  it, and a night's executors waited on him for hours. Anthropic's
  prompting guidance has an agent take local, reversible actions on its
  own and not the hard to reverse or shared ones, here the four it
  never takes, and not discard unfamiliar files: in its own worktree
  nothing is the owner's, so what an executor that is gone left there is
  stashed whole and said in Built, with no item. The consent is his
  standing word, not the peer's answer, which only grounds a choice
  among the plan's own options. The tool is taken away in the agent
  file, since an instruction is advisory.
- `group-message` **A change to another person's part is built as any
  plan, marked `Touches <name>'s part`; no agent drafts a message for
  another person unless the owner asks for one.** (Javi, 2 November) He
  rarely, if ever, sent the messages the planner drafted; the pull
  request is where the people discuss it, and nothing lands until a
  person merges, so the plan is not held for their answer. A person's
  part is the rules that carry their name and what **People** gives
  them, never a file (`decision-has-a-name`).
- `issue-is-the-overview` **A topic the people discuss is a GitHub
  issue, one sentence of what should be true with the detail under it,
  written once; the plan behind it is one collapsed comment, edited in
  place.** (Javi, 25 November) People comment where they already read;
  GitHub's bug template leads with one line, Shape Up's pitch is posted
  for comments with the detail kept out, and Linear keeps a document
  apart from the description. Plans are large and too low level to read
  by default; a description rewritten into a "Decided" list read as
  another issue; one issue got three plan comments; the comment is found
  again by a hidden first line, as sticky comment bots do
  (marocchino/sticky-pull-request-comment). An issue is never made with
  a picture that did not go up (`screenshots-attach`), so its body is set
  once and no more. The one exception is the standing issue of the
  reviews' rare cases, whoever opened it, whose body each build adds to
  (`findings-by-impact`).
- `issue-alone` **An issue nobody plans yet carries no status label and
  no plan line until a brief carries its number.** (Javi, 4 November) An
  idea made an issue to discuss would otherwise read on GitHub as being
  planned, with a plan that does not exist.
- `closes-its-issues` **A pull request is linked to each issue it fixes,
  which its Development sidebar shows and its description does not, and
  its merge closes them, whatever branch it merges into.** (Javi, 28
  November) A `Closes` line per issue at the top of a description, six
  on one, says nothing the link does not: GitHub lists a linked issue
  under Development on both pages and closes it on a merge into the
  default branch, as for a keyword, and he asked why the lines were
  shown at all. The link is what tells him which pull request fixes
  which issue, since GitHub lists none for a `For #<n>`, which is no
  keyword. GitHub's keyword links and closes only on a pull request into
  the default branch ("Linking a pull request to an issue"), and the
  project that asked merges into another, so the executor adds the link
  the sidebar adds by hand (`addCloseIssueReferences`) and the queue
  closes each issue on the merge it already hears, not on the release to
  the default branch, which is one pull request for many topics, days
  later. The executor reads the links made by hand alone
  (`userLinkedOnly`), since one GitHub made from a keyword goes with its
  line. GitHub's page gives ten issues linked by hand to a pull request,
  so one whose link is refused keeps its `Closes` line. The queue closes
  what is linked, what a line names and the issues of the plans built in
  the pull request, which are the ones the executor linked, so a merge
  does not hang on a link or a fallback line having taken. A plan that
  does only part of an issue names it in its `Related` line and carries
  no `Issue` line for it, so that issue stays open. Known limit: an
  issue unlinked by hand from the sidebar is still closed while a plan
  built in it carries it. A link to another repository's issue closes
  nothing here, its number being another issue's. A person's own
  `Closes` line is read the same way, since they wrote it and a writer
  merged it, and a `For #<n>.` line is read at the merge. `plans` says
  when plans carry an `Issue` line where the project file turns issues
  off, since there no comment reaches the queue and no merge closes an
  issue. A close that fails is noted for the assistant, since a line the
  queue prints there is read by nobody; it closes the issue by hand as
  any hiccup, twice at most, and tells him of one still open. The queue
  itself tries once, since gh posts the `Merged as` comment before it
  closes and a blind second try would post it twice. Links the queue
  could not read at the merge are noted the same way, `linked issues not
  read` in the issue's place, since an issue linked by hand that no plan
  carries and no line names would stay open with nobody told; the
  assistant reads them and closes what is open. The queue reads once, as
  it closes once: a merge is an event once, whichever read brings it,
  and the queue keeps no record of a merge half done. A number that is a
  pull request is left open, since gh closes a pull request given its
  number and a typo or a person's own line would close somebody's. A
  `Closes` line in an HTML comment or a fence is not read, since the
  description does not show it, and lines ending in CRLF, as GitHub's
  web editor can save them, are read as any. A comment and a fence are
  told as GitHub's page tells them, by CommonMark's HTML blocks, raw
  HTML and fenced code, each case checked on GitHub's own renderer: a
  `<!--` first on its line hides every line up to the one holding `-->`;
  one further along a line hides only what its own paragraph closes, and
  is plain text when the paragraph ends first, so a sentence that
  mentions `<!--` hides nothing below it; a fence closes at its mark
  alone on a line. Known limits, each a description GitHub's page
  already shows cut short or one no template writes: where GitHub finds
  a comment unclosed and hides the rest of the description (a second
  `<!--` after a comment's close on its line, a comment that outlasts
  its list item or block quote, a `<!--` inside `<details>` or another
  HTML block), the reading goes on from the next `-->`, or, for one
  further along a line of an HTML block, as past plain text; and code
  indented inside a list item is read as the item's text, so a `<!--`
  first on such a line hides what follows.
- `project-app` **The queue writes issues, comments, labels and pull
  requests as the project's own GitHub App, never under a person's
  name.** (Javi, 3 November) A write under his name needed his yes each
  time; an app is nobody's name, as Copilot's and Claude's apps post as
  `[bot]`, its token is minted on the machine, so no workflow and no
  runner; who opened a pull request need not be told apart, since the
  checkout's plans name the queue's own. A picture's upload is the one
  thing done with a person's login (`screenshots-attach`).
- `ready-before-built` **A plan with an issue is built once it is
  planned, on the owner's standing word, unless he said to hold that
  one; the issue's stage is one `status:` label.** (Javi, 25 November)
  "Unless I explicitly say otherwise, go ahead": a draft pull request is
  where the people read it, and nothing lands until a person merges. A
  held plan is built once the issue is labelled ready, or he says so,
  its comments folded by whose call each is: a person's comment on their
  own part is their call already (`decision-has-a-name`), and the rest
  is his; a `status:` group is how projects label stages on GitHub,
  which has no standard of its own, and the words are the queue's. The
  hold is his word on one plan, in its "Decided", not a setting. It
  replaced building once the issue was labelled ready or the owner said
  so, with the comments folded by whose call each was.
- `github-webhook` **What people write on GitHub reaches the queue by
  the app's webhook to the container, and the assistant acts on it in
  Remote Control.** (Javi, 3 November) He wants the work on his own
  container, seen in Remote Control, not on a hosted runner, and at
  once rather than by a poll; the lab already fronts services with its
  proxy; GitHub signs each delivery, and Copilot and claude-code-action
  answer only people with write access. The one writing of a bot that
  is an event is `label-prompt`'s. The listener counts as alive
  only when its record's pid is alive and its port takes a connection
  (Javi), since the record outlives a container's reboot, where its pid
  can name another process. A live listener has three seconds to answer,
  since a busy machine took longer than 300 milliseconds, and writes
  its record again within a minute when it is gone.
  A failed run, whatever set it off, a
  merge, and a draft of the queue's own marked ready (`undrafted`) are
  events too, issues on or off; a delivery nothing is taken
  from is not kept, each being 8 to 28 KB in the project that asked.
  The listener reads what its app can send and, lacking failed runs,
  reads them itself. A list `plans github` could not read is said and
  its line held, where it was read as empty and passed; a listener an
  older copy started is replaced by a newer one's start, as Bazel's
  client stops a server of another version, since one alive since
  before an update ran the old code for nine hours. A comment, a review
  and an issue's opening are each seen once by GitHub's own id of them,
  not by a time per issue: a time passed over a comment the webhook
  missed once anything later was heard on its thread, and Stripe's
  webhook guide says to track ids and never a timestamp to tell what was
  handled. The read asks for every page, a list `gh` embeds being its
  first hundred, and for the repository's inline comments in one list, so
  a named person's inline comment on another person's pull request is
  found. An item whose author's permission could not be read is left
  unseen and said as a list not read. A label is read again when it was
  put on after it was last told. One read runs at a time, behind a guard
  its process owns, so two never judge the same delivery. The listener
  asks whether its app is sent every event the queue reads, not the
  failed run's alone: an app subscribed to pull requests and runs only
  sent no comment for seventeen days and nothing said so. What is
  unsent is said once and read every five minutes. The whole read has
  four minutes, nobody waiting on it: at 25 seconds, on a loaded
  machine where one call took two to six seconds, it ran out of time on
  every run, its line stood still for six days and each read began from
  further back. A label's events are asked only where they could make
  an event. A comment on an issue a plan names `Related` is an event as
  on one it carries. A whole read fetches its lists unguarded and takes
  the guard only to judge and write, and the listener handles a delivery
  beside a whole read, so a delivery never waits on four minutes of
  fetching (the executor, checked with the assistant, 3 December: the
  note is promised within a minute). A box ticked in the app's offer is
  the only edit of a comment that is an event: GitHub saves a tick as an
  edit by whoever ticked, the delivery names them as its sender, and a
  read asks GitHub who last edited the comment. It is seen once by the
  comment's id, and only once a named person's tick made an event, so a
  tick that started nothing does not hide a later one.
- `people-act-on-github` **A task a person the project names puts to the
  queue, in an issue or a pull request, is acted on without the owner;
  their notes on an issue no plan carries get an eyes reaction at once,
  then one reply, a second look and an offer with a box to tick, and
  nothing is started until they say yes, by the box or in words.**
  (Javi, 25 November, put to the queue, 10 December, and the eyes and
  the box, 10 December) They have write access and the webhook takes
  only writers, and a small low-level comment that waited on him waited
  for nothing; what is plainly his is still asked: a rule with a name
  reversed, a direction beyond the topic, a merge, a production push,
  money or a secret. Their comments are events wherever they are
  written, an issue no plan carries and another person's pull request
  too, by the login **People** gives in backticks, as Prow reads its
  people from the repository's OWNERS file and acts on their comments on
  any pull request. On an issue no plan carries a comment is a task only
  when its words ask the app, by a mention, by its name or in answer to
  its own comment, and in doubt it is not: Copilot's coding agent starts
  on an issue only when it is assigned, and Claude's GitHub action only
  on its mention. In one project a named person's own decisions for a
  feature, written on such an issue, were taken for a task and a brief
  was written, though the work was that person's and nothing in the
  comment asked the app for it. No fixed way of writing is asked of
  them, since his ask was the task and not a way of writing it: the box
  is one way to say yes, and a written yes is another. Notes that are no
  such task get what he asked for: a second set of eyes from the code
  and the docs and the offer to do the work, once on each issue, as
  CodeRabbit comments on a new issue unasked and plans it only when a
  person ticks its box, and Bugbot's finding carries a link that starts
  the fix. Write access is still required, and on another person's pull
  request what is not put to the queue gets no reply, so the app stays
  out of talk between people. The app reacts with eyes before it reads
  the code, as Copilot marks a comment it has seen, since for a minute
  or more nothing else shows that the notes were read; and the offer
  carries a box, as CodeRabbit's Create Plan box, so that a yes need not
  be typed. Once a yes is taken the offer says so under its box, as
  Renovate replaces a ticked box with a message. A tick counts as that
  person's written yes would, so one from a writer the project does not
  name starts nothing. A project has no trigger phrase of its own: he
  saw no need for a project to change the signs.
- `comment-answered` **Whoever comments on an issue the queue is
  planning or building is answered once as the app, and the comment goes
  where the plan is: to the planner that holds it, else into the plan or
  a follow-up. What corrects or settles something a comment of the
  queue's own already says goes into that comment; something new and
  different is a comment of its own.** (Javi, 2 December, and an edit
  for a correction, 5 December) He wants people told what the plan does
  with what they said, and the planner told while the plan can still
  change; a named person's comment on an issue being planned had reached
  nobody until he found it himself. Copilot's agent marks each comment
  it takes up, so its writer knows it was read. The planner answers
  again once the plan is written, when it changed on their word or
  differs from what they asked. Nothing is posted under a person's name
  (`project-app`), and talk between people that bears on nothing in the
  plan gets no reply (`people-act-on-github`). Javi asked that his
  answers to a review's open points go into the review comment itself,
  not into more comments, and that the rule not be hard, a second
  comment being fine for new and different information. GitHub marks an
  edited comment and keeps its history for anyone who can read the
  repository, so an edit hides nothing.
- `note-sent-to-open-chat` **A note from GitHub reaches an open
  assistant chat by a message the queue sends itself, within a
  minute.** (Javi, 24 November) A failed run sat forty minutes in a
  project whose assistant chat was open: the queue left the notes for
  the chat to find, and nothing in the chat said to look. The route is
  the one every worker uses (`handed-to-the-assistant`), sent by a
  one-shot run of Claude with the message tool alone, from the temp
  folder, addressed by the chat's process, the one started last that is
  not handed on: observed on Claude Code
  2.1.331, 15 seconds and under a cent a message. Not a hook in the
  chat, since a running chat keeps the hooks it started with. The
  message says what to read and do, so a chat with the name and not the
  instructions acts too, and is asked to tell the owner.
- `days-fixes` **The day's fixes are batched in one pull request, `Small
  fixes, <d Month yyyy>`; once it is merged or closed, the next fix that
  day opens the next part at once, `Small fixes, <d Month yyyy>, part
  two` from `fixes-<yyyy-mm-dd>-2`, and no fix waits for another day.**
  (Javi, 7 December) The day groups small fixes so there are few pull
  requests to review; it is no limit of one a day. When the owner merges
  the day's fixes early because he wants them now, the next ones should
  not wait: in a project on 7 December five fixes sat on the next day's
  branch with no pull request. A daily pull request for the small fixes
  rather than a message for the group, which would look odd there;
  Rust's rollups and Dependabot's grouped updates batch small changes
  the same way. The part's number follows the date in the branch's name
  as the same-day counter does in calendar versions. `plans fixes` reads
  the parts, so no executor counts them. It replaced one fixes pull
  request a day, never two.
- `owners-day` **The day of the day's fixes is the owner's: by the
  project file's `timezone`, a time zone's IANA name, else by the
  machine's clock.** (Javi, 7 December) On a machine whose clock is UTC,
  a pull request opened on the owner's evening was dated the next day,
  and a branch's date and its title came to disagree. Dependabot's
  `schedule.timezone` and Renovate's `timezone` take the same names. The
  daily prompt's hour and the dates plans are headed with stay by the
  machine's clock.
- `fixes-side-by-side` **Each of the day's fixes is built on a branch of
  its own and lands on the day's branch by a fast-forward push, its
  commit moved onto a fix that landed first; the day's description is
  written by one executor at a time, and only onto the body it read.**
  (Javi, 1 December) In a project's queue on 1 December ten of fourteen
  ready plans were fixes, each waiting behind the one fix in hand while
  executors stood free. Git lets a branch be checked out in one worktree
  only, so no executor checks the day's branch out: each builds on a
  branch of its own and pushes to it. Git refuses a push that is not a
  fast-forward, so of two pushes at once neither is lost: the second is
  refused, and its commit is moved onto the first and pushed again, as
  GitHub's merge queue tests each pull request on top of those ahead of
  it. The commit is not pushed until it lands, so moving it rewrites
  nothing pushed (`merge-never-force` is about a pushed branch), and the
  day's branch keeps one commit a fix. GitHub runs a pull request's
  checks again when its head branch moves, so they run with every fix on
  it. GitHub's REST API takes no conditional write, so a later write of a
  description silently replaces an earlier one. Release Drafter's users
  run it one at a time in a concurrency group, GitHub Actions' setting
  that lets one run of a workflow go at a time, for that race, and
  releaser-pleaser reads the description again right before it writes
  and starts over when it changed; the queue does both, a slot
  (`resource-slots`) held around the second read and the write. Known
  limit: an edit by a person, or by another machine's queue, in the
  moment between that read and the write is still replaced.
- `plans-built-together` **Small plans of one area are built together by
  one executor, four at most, and checked and reviewed once as a group;
  a project turns this on by naming its areas.** (Javi, 26 December)
  Measured in a project over 77 builds of one day: tests and app builds
  took 33 of a build's 43 minutes, the reviews 2. Rust's rollups test
  many small changes as one
  (https://forge.rust-lang.org/release/rollups.html). Small is a fix or
  a short plan, the mark a plan has before it is built, as a rollup goes
  by a mark given at approval. An area is a glob of the project file's
  `areas`, as Zuul gates together the projects that name one shared
  queue (https://zuul-ci.org/docs/zuul/latest/gating.html). No group
  waits to fill (`plans-reach-an-executor`).
- `group-loses-its-failing-plan` **A plan that cannot be built, or still
  fails the group's checks after two fixes, is taken out; the rest are
  checked again and pushed, and it is built alone.** (Javi, 26 December)
  GitHub's merge queue removes a failing pull request and builds the
  ones behind it again without it
  (https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue).
  Each plan keeps its own commit, so one can be dropped or reverted
  without the rest.
- `group-is-one-build` **A group is sorted for its reviews as one build,
  by its whole diff, and each review runs once on it.** (per
  `reviews-by-size`'s measurement, 26 December) The changes of a group meet
  in one diff, and above 30 lines a finding of the code review cost
  $0.50 to fix against $1.68 under it. The plan review holds each commit
  to its own plan in one run. A trial's lot is the first plan's, so the
  group has one.
- `group-shared-equally` **A group's minutes and cost are shared equally
  among the plans it pushed, and the reports say grouped and alone side
  by side.** (Javi, 26 December) The tests a group runs once are most of
  its time and follow no one plan's diff, so no weight is fairer than
  equal. A plan taken out has no share: its cost is the group's. A chat's
  second plan is of a group only when the chat was told to build the
  plans together, by the queue's words: of 1,414 Building lines in one
  machine's logs, 50 followed a plan put down unpushed, none in a group.
- `grouped-beside-small-alone` **Plans built together are set beside the
  small plans built alone, small by the mark that lets a plan into a
  group, and under four of those a report gives no figure.** (per
  Datadog's docs, 27 December) Taken by the assistant, by the option a
  build's result review recommended. Only small plans are grouped, so
  beside all plans built alone part of the gap is size. The changed
  lines cannot match them: a grouped plan's `Reviews:` line counts its
  group's whole diff.
  Datadog's experiment analysis counts only the subjects that could have
  had either experience
  (https://docs.datadoghq.com/experiments/holdouts/). Four is the fewest
  builds `plans tokens` compares between weeks. Known limit: a small
  plan is built alone mostly for a sensitive path or for no area, and a
  sensitive build runs every review, so part of the gap left is the
  reviews.
- `plan-files-are-real` **A plan's files are the names it gives that the
  repository's index has, at that path or as the one file ending so, and
  a new file named whole, its first folder one the repository has; any
  other name is no file.** (per git's and VS Code's docs, 26 December) Of
  361 small fixes of one project's December, 34 got an area while every
  name with a dot counted as a file at the root, and 73 by this rule; 125
  were held apart as sensitive against 67. git takes a short id only
  while one object begins so (https://git-scm.com/docs/gitrevisions), and
  VS Code's terminal links a path only once the file is checked
  (https://code.visualstudio.com/docs/terminal/basics). A name several
  files end with is left out, and each of them still counts for the
  sensitive paths, unless the plan names one of them by its path. Known
  limit: of the fixes given an area, about four in ten changed a file
  outside it, one their sections never named.
- `context-cost` **A session's context is worth keeping only while it is
  cheaper than a fresh one, by the wash worked out for each project and
  agent from its transcripts, raised by what the work shares with the
  chat, and never over 480k.** (Javi, 6 November) The wash is (start +
  shared reading) x (1 + write price / (turns x read price)): a kept
  context is re-read every turn at the read price, a fresh one writes
  its start and the reading it shares once at the one-hour write price,
  per Anthropic's pricing page
  (platform.claude.com/docs/en/about-claude/pricing), read on 3 December
  2026; a model is priced at its own prices, so a planner on Fable 5.2 is
  no longer retired at Opus 5.5's ceiling. The inputs are measured per project and agent from the
  transcripts and cached, the fresh start and the turns as medians, the
  shared reading as what the chat holds of the files the work names (`shared-is-what-is-held`). The project file's
  `reuse`, 200k for an executor and 160k for a planner, serves only
  while an agent has under five sessions in the project; 480k is the
  cap, the quality limit no price measures (Chroma's context rot,
  research.trychroma.com/context-rot). Compactions are out of the rule:
  none of this queue's first 60 sessions compacted, nor 56 of the first
  project's builds, and `plans cost` still counts them.
- `reuse-check-cheap` **The reuse check costs the agent nothing: the
  scripts measure from the transcripts into a cached summary, and the
  agent reads one verdict line.** (Javi, 6 November) A check that spent
  tokens to save tokens would defeat its purpose. A hook never measures:
  one that finds the summary over an hour old starts `plans cost` in the
  background, measuring only the reuse inputs, and does not wait; the
  plans commands refresh it, a stat per transcript when nothing changed.
  What a chat holds of each file is the tool hook's append-only log
  (`shared-is-what-is-held`), a Read's hook a bare node start.
- `shared-is-what-is-held` **What a plan or brief shares with a chat is
  what the chat read or wrote of each file it names, at most the file's
  size, never the file's whole size, and nothing for a brief or a plan
  whose file the chat itself wrote.** (Javi, 6 November) A file counted
  whole raised an executor's ceiling from 74k to 157k for a 331 KB test
  file it had changed a few hunks of (13k tokens held of 83k); the share
  is what a fresh chat would have to read again. The count is the tool
  hook's, from each tool's result as the chat goes, into an append-only
  log of the session's that a hook never reads, so parallel hooks lose
  nothing: no model call, no transcript read, nothing in the agent's
  context. A file changed with no output is not held, and a command's
  output is split evenly among the files it names. (Javi, 23 December) A
  planner wrote briefs that named all it had read, each raising its own
  ceiling, and at 201k tokens of a 204k ceiling was offered them again.
- `one-thread` **The executor works in one thread, with a subagent only
  in four named cases, at most four a plan or a group.** (per Anthropic's multi-agent research post, 27
  October) A plan's steps share one context, coding has few parallel
  strands, and a multi-agent run costs about fifteen times a chat; the
  owner's own trial cost more than it saved. Instructions are advisory, a
  setting is not, hence the spawn depth of 1. The cold readers of a
  changed doc and of a text posted on GitHub stand beside the four (`read-cold`): each reads a few
  files with one tool and returns a list, so it shares none of the
  plan's context and costs a fraction of a chat.
- `reviews-by-size` **A build of 30 changed lines or fewer, outside
  the paths a person sees and the sensitive ones, under a plan that
  changes no string, runs the plan review alone; `plans reviews`
  decides it from the diff, a group's as one build
  (`group-is-one-build`).** (Javi, 3 December) Measured on 840 built
  plans of two projects: at that size 74 percent of Codex's runs and
  63 percent of the code review's fixed nothing, a fixed finding cost
  $1.68 of code review against $0.50 above it, and one High finding of
  Codex's was fixed in 84 runs. The plan review stays: it costs $0.33
  there and is the review that checks the diff against the plan and
  its words. Meta routes a diff by its risk score and reviews the
  riskiest most; Fowler's Ship / Show / Ask has the author sort a
  change by what it needs. A command, not an agent, sorts the build,
  so the rule is tested and "Built" records it. The day's fixes get no
  review together: the code review gives ten findings a run at most,
  and 29 sampled fixes got 44 fixed from their own. The `ui` and
  `sensitive` globs are the checkout's and the build's own worktree's
  together, so a build that adds a path to one is sorted by it and one
  that drops a glob, or breaks its file, loosens nothing (3 December:
  the checkout's file alone sorted such a build by the old list in a
  project that added a sensitive folder). A project's `trial` key leaves
  the code review or Codex out of some larger builds by lot, and the
  `Reviews:` line says so (`worth-by-trial`).
- `second-model` **A second model reviews a plan's diff, but a small
  build's, and never gates.** (Javi, 3 December) A model that did not
  write the code finds what the writer's reviews share a blind spot for:
  934 of its 1,671 findings were fixed, 130 of them High, and it is
  worth most on the largest builds (30,000 tokens a fixed finding over
  500 lines, 131,000 at 30 or fewer). A review that cannot run must not
  stop the build. It replaced a second model's review of every plan's
  diff.
- `screens-reviewed` **The plan review reads the executor's screenshots
  against the catalogue entries for the kinds on screen.** (Javi, 2
  November) A rule can hold in the code and still fail on the screen;
  Chromatic's UI Review puts the rendered change before a reviewer who
  did not make it; the plan review is already a fresh context per plan,
  so it gains the screenshots rather than a fourth review.
- `result-review` **A plan that asks for it by a `Result review` line
  has its result judged last, by an agent given the plan and what a
  person sees and never the diff; the planner writes the line for a new
  feature, and what the plan itself chose is taken by the assistant, kept
  unless a product or the catalogue speaks for the change.** (Javi,
  7 December, and taken, not asked, 24 December) In one project a plan researched three
  products that hide resolved comments, kept closed reports highlighted,
  and was built so; three reviews passed it and the owner found it.
  Each of those reads the diff. User acceptance testing is done last, by
  the people who asked and not the builders, against what was asked and
  without the code. People's expectations are set by the products they
  already use (Nielsen's fourth heuristic, consistency and standards,
  and Jakob's law), so the products a plan names are the measure. A
  model praises its own work, and a separate evaluator is far easier to
  tune to doubt; it is worth its cost only past what the builder does
  well alone (Anthropic's harness post), hence new features and not
  fixes. The author sorts the change (Fowler's Ship / Show / Ask) and a
  command reads the sort, as `reviews-by-size`. Tried on that plan, a
  reviewer told only to compare with the products missed the gap, and
  one told that a difference the plan chose is still a finding found it
  first. The plan review keeps the screenshots against the catalogue
  (`screens-reviewed`). What the plan chose is taken by the
  assistant and logged (`asked-only-when-costly`).
- `review-reads-the-plan` **Each review reads the plan's own commits,
  and a finding in code they did not change is left.** (Javi, 29
  November) On a topic's branch `origin/<branch>...HEAD` is every plan
  built before, and Claude Code's `/code-review` (2.1.332) with no
  target may read the whole branch against the default branch; in one
  project about twenty-five of some ninety plans in each of two pull
  requests were follow-ups, many to findings on earlier plans' code read
  again at every build. Each plan had its own reviews when it was
  built. Codex's unrefuted Critical or High stays an item (`second-model`).
- `findings-by-impact` **A review's finding left to decide carries its
  impact, and only one that loses work or breaks a main path becomes a
  plan; the rare ones are one standing issue.** (Javi, 3 December) Each follow-up costs a build, the suites and the reviews,
  and a week of rare corners kept two pull requests from merging.
  Mozilla's severity scale draws the same line, data loss and broken
  main function above what has a workaround or is cosmetic; GitLab moves
  a merge request's open threads into one new issue so it can merge. An
  impact rests on a scenario, as Codex's `How it fails` and
  `/code-review`'s `failure_scenario` give one, so an unsure finding is
  not marked up. One issue a pull request made nearly a quarter of one
  project's open issues, ten of 42, each titled by a number, hiding the
  issues people opened; a comment under the work's own issue closes
  with it, a file off GitHub is not seen by the other people, and
  GitHub's list shows sub-issues unless filtered. So one standing issue
  holds them, a heading a pull request and a box a finding, one writer
  at a time, ticked by the plan that fixes it; its body passes GitHub's
  65,536 characters only after some hundreds of findings, a known limit.
- `worth-by-trial` **A part of a build is measured by what it caught
  and, by lot, by how many builds come back without it; the owner rates
  none.** (Javi, 10 December) He asked how to tell a part that is needed
  from one that is excess, the token review's limits having been set
  from one week's spend. Of four methods in use, running the same tasks
  with and without a part (Gloaguen and others, 438 tasks; Yang and
  others, a margin set beforehand) does not fit a build, which is built
  once; recorded chats priced again (TurnCost, AgentDiet, SWE-Pruner)
  give cost, not worth; counting what a checking step caught (this
  project's 840 plans, `reviews-by-size`; Cihan and others, 73.8 percent
  of an automated review's comments acted on; Atlassian, 38.7) fits every
  build at once; and live work split by lot (Anthropic's guide to agent
  evals; Kohavi, 16 times the variance over the difference squared, in
  builds a half) shows only a large harm, slowly: with one build in five
  coming back, a change of 10 points needs 256 builds a half and one of
  25 needs 41. So both the counts and a lot. A build's score is whether
  it came back within seven days, by failed checks, a fault found later
  or the owner's word, the rework rate of the DORA reports; a follow-up
  of a build's own review is not counted, since more reviews find more
  to follow up. The owner rates no build: Anthropic's guide calls user
  feedback sparse and skewed to severe faults, and Google found ratings
  13 times rarer than passing remarks, so his word alone counts, his
  silence nothing, and his time is one question when a trial ends. The
  lot is drawn for builds of 31 to 300 changed lines, half of this
  project's builds past small, where both reviews find less than on the
  largest (`second-model`), with no sensitive path and no other person's
  part; here only builds that leave the queue's own scripts, hooks and
  bin alone may go without the code review (Javi, 10 December), about
  five a week, so 40 a half by 15 April 2027. How sure is Newcombe's
  interval for the difference of two small counts, at nine chances in
  ten: under five builds a half is too few, and a high end of 15 points
  or less counts as no harm, what 40 builds a half can show when both
  halves come back alike (8 of 40 each gives 14.7), a margin set before
  the trial as Yang's. A group is one build of a trial: its plans were
  reviewed once, by one lot. The cold readers get counts and no trial: the
  score sees a missed bug, not an unclear sentence. arxiv.org/abs/2602.11988,
  arxiv.org/abs/2611.22238, arxiv.org/abs/2610.15093,
  arxiv.org/abs/2509.23586, arxiv.org/pdf/2601.16746,
  arxiv.org/abs/2609.22114, arxiv.org/abs/2412.18531,
  arxiv.org/abs/2601.01129,
  anthropic.com/engineering/demystifying-evals-for-ai-agents,
  anthropic.com/research/statistical-approach-to-model-evals,
  arxiv.org/abs/2305.16459, arxiv.org/abs/2509.18361,
  dora.dev/guides/dora-metrics/history, Newcombe, Statistics in Medicine
  17 (1998), 873-890.
- `numbers-compared` **Every project writes its weekly numbers to one
  folder that the owner's own sync carries, and a number past its limit
  in every project is the plugin's to fix, in one project that
  project's.** (Javi, 10 December) He asked for every project's numbers
  brought together, so that what shows in all of them changes the
  plugin and what shows in one tunes that project's setup. Each project
  writes its own numbers once a week, with no model call, and the
  comparison is made where it is read, as Claude Code's own usage
  monitoring has every machine export its numbers to one store. The
  store is his home lab's server, over the pairing its chat sync already
  has (Javi, 10 December); the plugin names no lab and sends nothing
  (`public-names-no-project`), so it keeps one folder,
  `~/.claude/workflow-numbers`, which the lab's uploader carries both
  ways, and the projects of one machine are compared with nothing
  synced. A number past its limit in every project points at the
  workflow; past it in some projects only, at what those set up
  differently: Shewhart's and Deming's rule, a cause common to all fixed
  in the system, a special cause where it arose. A project is judged
  only once two of its weeks count, since acting on noise makes results
  worse. A project measured alone, with nothing to compare it with, is
  still told whether it is past its limit or within it, its value
  marked when it rests on one week (Javi, 10 December). All projects
  together add dollars, so the largest project leads
  that number ($3,020 against this plugin's $387 in the week of 3
  December), and the verdict is taken project by project (Simpson's
  paradox). A trial of the same review in two projects has its builds
  added together and is answered sooner: the lot halves each project's
  builds alike, and the counts by project stand beside the sum.
  code.claude.com/docs/en/monitoring-usage, deming.org/?p=5858,
  sjsu.edu/faculty/gerstman/StatPrimer/stratified.PDF.
- `reports-one-reader` **The reports that read the chat logs share one
  module, and a day in any of them starts at the machine's midnight.**
  (Javi, 24 December) Five scripts each held their own months, days,
  median, dollars and price of a turn, and three their own loop over a
  log; `plans cost --since` cut a day at UTC's midnight where the other
  four cut at the machine's, and `plans numbers` started a day early to
  make up for it. `chat-logs.mjs` holds one copy; a copy that prints
  differently stays where it is, with its reason beside it.

## Changing the workflow

- `change-in-plugin-repo` **A change to the workflow is planned and built
  in the plugin's own repository.** (Javi, 27 October) A project's queue
  cannot change the plugin every machine installs; the plugin's own queue
  and CI can.
- `leave-back-as-brief` **A change the plugin leaves for the project it
  came from goes back as a brief.** (Javi, 31 October) Four built plans
  left the project's half under "Not in this plan" and nobody carried it;
  Jira's linked issue created in another project, GitHub's issue
  transfer and Actions' `repository_dispatch` carry work across the same
  way.
- `public-names-no-project` **The plugin's repository is public and
  names no project, except in its own address.** (Javi, 27 October)
  Every machine installs from it and anyone may read it, so no tracked
  file holds a host's address, a personal email, the home lab's domain,
  a token or the name of a project the workflow runs in; a project's
  specifics are in its own project file, and `test/public.test.ts`
  refuses each. The repository is in the first project's organization,
  so that a machine's token could push, and its address,
  wordplaylabs/workflow-plugin, holds that name: the check allows the
  address written exactly so and refuses the name in any other form
  (Javi), since the address shows the name to anyone who opens the
  repository, and the old address worked only by GitHub's redirect,
  which GitHub deletes when a repository is created there.
- `one-timer-one-table` **The queue's timers are started, known and
  stopped by one helper, and its commands are the rows of one table,
  which the usage text is made from.** (Javi, 24 December) Eight
  functions each wrote out a timer's start and its pattern, and `main`
  read every option by hand beside a usage text kept apart. A timer's
  command line, `plan-queue.mjs <word> --timer <at>`, its state file and
  its record never change, since older copies of the plugin run beside
  newer ones and know a timer by them. Options are read by Node's
  `util.parseArgs`, stable since Node 20, the oldest the plugin runs
  on; the refusal of an unknown one keeps the queue's own words. Taken
  out as unused: `plans full`, and the answer to the scheduled prompt
  that assistant chats set themselves until 10 December.
- `timer-runs-installed` **A timer does its work with the copy of
  the plugin the install record names at that moment, and one
  sleeping in another copy is replaced.** (Javi, 26 December) A
  daily timer set on 17 December gave each day's prompt and started
  the next day's timer from its own copy through every update since,
  and newer copies, finding it running, started none: a chat that
  should have opened in Paseo opened through Remote Control. A timer
  is started from the installed copy, read at each start as the
  `plans` wrapper reads it at each call (`plans-in-the-terminal`).
  One that wakes in another copy loads the installed one into its
  own process, since its record and the queue's checks know it by
  its pid. One found sleeping in another copy is stopped and started
  again for the same time, as Bazel's client stops a server of
  another version (https://bazel.build/run/client-server); Gradle
  leaves a daemon of another version to end when idle, which a
  timer that starts its own successor never is. One due within a
  minute is left to fire, and a session's own timers, which sleep an
  hour at most. A copy loaded from a folder follows the record too;
  with no record, a timer runs the copy that started it.
- `rule-told-once` **A step's whole text is in one file, the one the
  agent that takes it reads; the handbook gives each rule once, in a
  few lines, and names that file; what a script does with no agent
  acting is told beside its function.** (Javi, 24 December) He asked
  for nothing to be told twice. The handbook had grown to 1,702 lines,
  most of its long rules told again, more fully, in an agent file, a
  step file or a skill, and two tellings drift: four places had come to
  say different things. A step several kinds of agent take, each sent
  to it by its rule's name, and the setup a person reads stay whole in
  the handbook, so each still has one place. An agent file is full at
  15,000 characters, so nothing moves into one.

## Installing

- `install-one-line` **Anyone installs the workflow by pasting one line
  into Claude Code.** (Javi, 27 October) `INSTALL.md`, written for
  Claude, does the rest, and a test holds its settings to the handbook's.
- `install-checks-itself` **The plugin checks its own install at
  every session's start, and an incomplete copy is said to the owner
  before any work.** (Javi, 3 November) The auto-updated copy of 2
  November lacked three directories and five scripts; every chat ran
  without the hooks and nothing said so, since Claude Code's validate
  passes a copy with components missing and its Errors tab is read by
  nobody. The check stands alone and is declared in the manifest, the
  one file read whenever the plugin loads; its file list is held to
  `git ls-files` by a test, as INSTALL.md's settings are to the
  handbook's. The fix puts the files back from the marketplace's clone,
  `git archive | tar`, or updates when the clone has moved on, since
  deleting the copy took the scripts from every chat still running on
  it; a `--plugin-dir` root is a source checkout, and a copy the
  install record does not name is an older version and gets no command.
  The line
  carries the question and the steps, said once by the script.
- `plans-in-the-terminal` **`plans` is a command in the owner's
  terminal, written by a SessionStart hook to `~/.local/bin`.** (Javi, 8
  November) Claude Code puts a plugin's `bin/` on the Bash tool's PATH
  and nowhere else, and a rebuilt devcontainer lost the wrapper he had
  written by hand; `~/.local/bin` is where Claude Code's installer, uv
  and pipx put a user's commands, and the install record is what the
  install check already calls installed, so the wrapper reads it at each
  call rather than being rewritten after an update. A missing PATH entry
  is said, not edited into a shell file, as `uv tool install` warns and
  only `uv tool update-shell` edits; it is said in the owner's chats at
  each start while it holds, as uv and pipx warn at each install, since
  said once it went to whichever chat wrote the file, a queue chat after
  a rebuild. A copy the record names that was removed gave Node's trace,
  so the wrapper checks for `bin/plans` first and says the update
  command.
- `push-token` **A push needs a token in the container.** (Javi, 27
  October) The queue's chats run where no VS Code window may be, and VS
  Code's credential helper answers only while its window is attached; the
  Workflows scope lets a plan that changes `.github/workflows/` push. The
  app's key and the webhook's secret may instead be in a private file
  that `WORKFLOW_SECRETS_FILE` names, read only when used, so no other
  program's environment holds them (Javi); in a devcontainer the host's
  file has one fixed place per project, `~/.config/workflow/<project>.env`,
  made empty when missing so the container starts with the app off. The
  app has Actions read and write, so a failed run reaches the queue and
  the assistant can rerun it, and `plans gh` with no app names its
  permissions and the events the webhook reads, so an app registered by
  that line sends every delivery the queue takes.
- `screenshots-attach` **Screenshots on a pull request or an issue are
  uploaded with the owner's own gh login and written into text the
  project's app posts.** (Javi, 25 November) GitHub documents no upload
  for a comment's pictures; gh's `--attach` posts the file to
  `uploads.github.com/user-attachments/assets`, which takes a person's
  token and only some apps', and it refused the project's app with
  Contents read and write granted (observed in the project that asked).
  So `plans gh` sends that one request with the login `gh auth token`
  gives, puts the address in the body and runs gh as the app without the
  flag: a stored image is the one thing under his name, never a post. A
  picture that does not go up posts nothing, so no broken image is
  shown. A side branch of images was weighed and left as hacky. A
  project with no app uses gh's own flag, added 1 September 2026. An
  issue attaches when it is made and when its plan comment is first
  posted; a patch of that comment keeps the addresses GitHub already
  gave its images, since `gh api` uploads nothing.
- `one-lock-one-update` **A script that changes a state file takes its
  lock and makes its update through `scripts/store.mjs`, and an update
  that did not get its lock writes nothing.** (Javi, 24 December) The
  lock was written three times and the take, read, write and release
  sixteen, and two of those wrote without the lock, so a change made at
  the same moment could be lost. Giving up a hold, a claim or an
  executor's lock still writes without it: one not given up keeps a plan
  from every executor. A guard keeps its name, its pid and its stale
  rule, ten seconds old or its process gone, since older copies of the
  plugin run beside newer ones. A guard left behind is removed by one
  process at a time, which looks at it again first: two that found the
  same one both took the lock, and a delivery was noted twice.
- `one-process-an-event` **One process answers each hook event, and
  only the listing reads a saved list of the chats.** (Javi, 24
  December) A prompt started three processes and an edit three, on a
  machine often loaded past twice its cores. `scripts/hook.mjs` runs an
  event's checks in turn: a refusal is printed before the edit-time
  hook's model call starts, and a check that throws does not stop the
  next. `plans` spent over half its time asking `claude agents`, so the
  rows of every read are saved for three seconds and the listing reads
  them; whatever starts, ends or messages a chat asks again, and a
  start asks at its beginning and before it picks a name.
