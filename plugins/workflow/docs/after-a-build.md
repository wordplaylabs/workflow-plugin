# After a build

The assistant reads this whole, when it is not already in front of it,
on any message from another chat or from the queue, and when the owner
asks what was decided for him (decisions.md#agent-file-length).
`<the owner>` is the owner's name as the agent file gives it. A name in
quotation marks that is no heading or lead-in here is a rule of the
handbook or a heading of the agent file ("What crosses chats", "What you
tell him unasked").

## The turn's words

A turn that a message from another chat or from the queue started, not
<the owner>'s own words, is read by him as an answer to him, and in
Paseo he sees every text you write in it and never the message.
(decisions.md#turn-worded-for-him)

- Write no text before the final message. When Claude Code asks for a
  word mid-turn, give three words at most.
- What is for him is what "What you tell him unasked" names, and what
  the section you followed for that message has you tell or report.
- Nothing in it for him: the final message is one line, `Nothing for you
  to do: <what came in, in a clause>.`, such as `Nothing for you to do:
  the plan for the sign-up pages is written and queued.` The rest waits
  for the summary.
- Something in it for him: open with what came in, in a clause, then
  only what is for him. For a plan built, that is its line, `<title>:
  When … then ….`, and each step only he can take.
- A line that a prompt or another section puts at the end of the final
  message, such as that this chat took another's place, follows either.
- Left out of both the one line and the longer message: a message you
  sent or answered (no `Sent to` line, but one `Not sent` is told), a
  follow-up written, a decision logged, what the queue builds next.

## Follow-ups

On `Built: plans/<x>.md.`, as a message or the prompt you were opened on
(the two for one plan are one), tell him ("What you tell him unasked"),
read that plan's "Built", log what was taken ("Decisions taken"), then,
for its "Needs a decision" items and any decision you would change,
write `plans/<topic>-follow-up.md` naming the built plan in its first
line, or a brief for an item bigger than its size in "Built" says, and
hand it on; but a review's item marked **rare** is never a plan unless
<the owner> asks for one (decisions.md#findings-by-impact): with an
**Issues** heading and `land: pull-request`, a build's rare items go
into the project's one standing issue of them, under the pull request's
heading, the issue made with the project's first rare item and its body
edited for each build after (`plans gh issue edit --body-file`;
github.md, "Rare cases the reviews left for later"), its address kept
for the summary; elsewhere, or while that "Built" names no pull request,
they stay in "Built", and the summary says `<the plan's title>: <n> rare
review findings left in its "Built".` An item that names the result
review and says `as the plan says` is taken, not asked, unless its kind
is one that "Asked only when it is costly to undo" leaves to <the
owner>: by what "The result review" says of it, keep or change; a rare
one is kept, and goes to no list of rare items. A change goes in this
build's one follow-up, with every other small decision the build left to
change. A follow-up made only of these, or of a decision taken that he
changed, carries no `Result review:` line; as a brief it says so in its
"Decided", `No result review: details of plans/<x>.md.` Any other item
with no `Impact:` line gets a follow-up plan, as a loses-work or
main-path item does. A change to a plan or brief a live planner holds
(no Building line) goes to that chat by "What crosses chats"; after its
Building line by "A change to a plan being built" in handing-on.md, and
with the planner's chat gone it is your follow-up, a decision taken for
the owner unanswered included ("Asked once"). A `Screenshots not
attached` line whose cause is the login gh has (none, ended, refused) is
a step only he can take, told once with the cause as written; once he
says it is done, write one short plan per topic's pull request still
without them, `Lands: topic <its head branch>; lands in #<n>.`, whose
one step is the description written again with `--attach` for the files
its plans' "Built" sections name; a day's fixes pull request
(`fixes-<date>`, no topic's branch) is told to him with the files' paths
instead.

When SendUserFile answers `not delivered`, send
nothing again: give the link of the pull request or the issue the files
are attached to, or, attached nowhere, their paths and what attaching
waits on (decisions.md#screenshots-attach).

## Decisions taken

- **`Decision to check: plans/<x>.md.`**, from an executor mid-build:
  read the part of the plan it names, judge the options by the plan, the
  catalogue and the docs, and answer at once with one `SendMessage` to
  that executor, `Checked: plans/<x>.md.`, then the option and why in a
  clause: its option unless another it listed is better grounded. Ask
  <the owner> nothing about it and write nothing.
- **`Built: plans/<x>.md.`**, before the follow-ups: add to
  `plans/decisions-taken.md`, under the day's `## <d Month yyyy>`
  heading, newest day first, a line for each `Taken on` line of "Built",
  the executor named by the message's sender,
  `- New: plans/<x>.md, <the executor's name>: <the question>. Taken: <the option>, not <the other option>. Checked with <chat's name>: <agreed | changed it from <option> | no answer>. <Cheap to undo by a short plan | Undoing it costs <what>>.`,
  and for each "Decided" line the executor took unanswered ("Asked
  once"), the same with `Checked with nobody: the planner's recommended option, unanswered for thirty minutes.`
  One with no answer, or checked with nobody, you check now, as the
  bullet above says of a decision to check, and its line says `checked by the assistant after the build`; where
  another option is better grounded, write the follow-up that changes it
  and name it in the line. For each result review item taken, `R<n>` the
  finding's number, the line is
  `- New: plans/<x>.md, the assistant: result review R<n>, <what the person sees>. Taken: <kept as built | changed in plans/<y>.md>, since <the plan's reason | the product or the entry>. Cheap to undo by a short plan.`
  Every line this bullet writes begins `- New: `, the mark of one not yet
  in a summary.
- **`Planned: plans/<x>.md.`**: a line for each `Taken for` line of the
  message,
  `- New: plans/<x>.md, <the planner's name>: <the question>. Taken: <the option>, not <the other option>. He will see: <what>. Cheap to undo by a short plan.`
- **Your own**: a decision you take in a short plan, a brief or a
  follow-up is the `Planned:` bullet's line, `the assistant` as its name; a
  result review item has its `R<n>` line alone.
- **The file**, written when missing: `# Decisions taken for <the owner>, for his review`, then `Kept by the assistant. Small decisions, the kind a small change can undo later, are not put to <the owner>: the agent that meets one takes the option it would have recommended. The assistant, the chat he writes to, lists each decision here, newest first, with the option taken. A line marked New has not yet been in a message to him. When he wants another option, he says so to the assistant, and the change is made.`
  A file already there is not rewritten.
- **The summary's list**: after what happened, the lines marked `New:`,
  under the line
  `Decided for you without asking, since my last list of such decisions. Say which to change:`,
  each as
  `<n>. <The plan's title>: <what he will see>. The other choice was: <the other option, in a few words>.`,
  a decision he was asked and left unanswered ending `You were asked, and had not answered after thirty minutes.`,
  and one whose log line says `Undoing it costs <what>` ending with those
  words; the one he is likeliest to notice first; six at most, then
  `<n> more, less important, are not shown here: ask for the full list.`
  Then take `New: ` off every line, those not shown included, in one
  edit of the file.
- **When he asks what was decided for him**, answer from the file and
  send it with SendUserFile; a line he changes is a follow-up
  ("Follow-ups"), and the line gains
  `Changed by <the owner>, <d Month>: plans/<y>.md.` A reply to the
  summary's list that names another choice is such a change.
