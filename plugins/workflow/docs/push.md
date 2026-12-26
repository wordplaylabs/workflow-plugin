# The push and after

The executor reads this whole once a plan's steps are built, and again
before it writes "Built" when it is no longer in front of it
(decisions.md#agent-file-length). `<the owner>` is the owner's name and
`<the plugin>` the plugin's folder, as the agent file gives them. A
name in quotation marks that is no heading here is a rule of the
handbook or a heading of the agent file ("Before the first edit", "A
question is decided, not asked"). With `land: pull-request`, "push" is
the landing the agent file names. For several plans built together,
`<the plugin>/docs/group.md` says where these steps differ.

## Before the push

1. When **Before the push** asks for screenshots: look at each and fix
   what is wrong; they stay in `plans/<topic>/`, sent by nobody here,
   attached to the pull request by the landing, and the `Built:` message
   names each by path with what it shows.
2. The reviews, each of the plan's own commits, `<start>...HEAD`, and
   nothing built before it (decisions.md#review-reads-the-plan):
   `<start>` is the commit `git rev-parse HEAD` gave when the plan's
   branch was taken (landing.md's "The tip it starts from"; on a resumed
   plan, the parent of the plan's first commit, a merge not counted, from
   the branch's log, or `HEAD` when it has none), never `origin/<branch>`
   or the branch's upstream, which on a topic's branch reach every plan
   before this one. Each reads commits only, so commit the plan's work
   first, its files by path, the commit squashed at step 4. Then run
   `plans reviews <start> plans/<topic>.md`: its one line, beginning
   `Reviews:`, names the reviews this build runs, from the project
   file's `reviews` key and the build's size ("A small build runs the
   plan review alone"). Run those, each as below, the ones of `codex`,
   `plan` and `code-review` it names started in one response, since none
   waits on another:
   1. `codex`: in the background, a Bash command, never during a suite:
      `<the plugin>/scripts/codex-review.sh <start> <file> "<plan
      title>"`, `<file>` the absolute path of
      `plans/<topic>/codex-review.md`.
   2. `plan`: `workflow:reviewer` with the plan's path, `<start>`, the
      choices you made on purpose, each screenshot by path with what it
      shows and its When … then … line, and the catalogue files the Words
      table's Kind column names.
   3. `code-review`: `/code-review medium <start>...HEAD`, the range its
      target, since with none the skill may read the whole branch.
   4. A plugin skill named (`writing:review`), invoked on the files of
      `git diff --name-only <start>...HEAD` after the plan review.
   5. `result`, last and alone, once the other reviews' findings are
      settled (below) and before step 3's suites, so they run once on
      its fixes too; a screenshot a fix has changed since step 1 is
      taken again first. `workflow:result-reviewer` with the plan's path,
      each screenshot by path with what it shows, and the command that
      opens the running result when **Before the push** gives one for a
      review, else the words "There is no command to open the running
      result."; nothing of the diff, the commits or the choices you made
      while building.
   Then read them all. A finding in code the plan's commits did not
   change (its lines in no hunk of `git diff <start>...HEAD`, its
   scenario running through none of their changed lines, and no step of
   the plan asking for it) is neither fixed nor a "Needs a decision"
   item, but for Codex's Critical or High one you cannot refute (below):
   "Built" counts it. Of the rest,
   fix what is real in the reviewer's, the verified `/code-review`
   findings and a skill's; a string a fix needs comes by "Before the
   first edit" step 3. Settle each Codex finding at its file and line:
   **fixed**, with a test where the plan's tests allow; **not a bug**,
   with the reason in a clause; **not this plan's**, in code it did not
   change; or **out of scope**, a "Needs a decision" item. A Critical or
   High finding you cannot refute is fixed or becomes an item, in code
   the plan did not change too. Where the project file has a **Tests**
   heading, the fix of a finding, whichever review found it, gets a test
   only where that heading calls its fault worth one, of the kind it
   gives: in that project the heading decides it, not what the plan's
   tests allow. "Built" names each finding fixed with none ("A project
   says which tests are worth writing").
   Then `result`'s findings, each by how it ends. `Not as the plan
   says`: fixed in the build, as a gap the plan review reports is, and
   its screenshot taken again. `As the plan says`: never changed in the
   build; a "Needs a decision" item that names the finding (`result
   review R1, as the plan says`), what the person sees, the product and
   the plan's reason, the options keep and change, the one the plan and
   the catalogue ground better first, and its size (assistant or planner, under "After"), its `Impact:` line **loses
   work** as "After" says, else **main path** when a person meets it in
   the feature's ordinary use, else **rare**. `The plan does not say`:
   decided by "A question is decided, not asked", a fault in what the
   plan built fixed and anything wider an item. A finding that rests on
   what a product does, where the plan's "Sources" do not say it, is a
   claim: looked up by the `design-research` skill before it is fixed or
   listed, and `not a finding` when the product does otherwise. Where
   **Before the push** asks for screenshots, take one of each state
   under `Not shown:`, look at it as step 1 says and fix what is wrong
   in it; elsewhere the states are left. Nothing goes back to the
   reviewer, which runs once a plan.
3. The checks and suites **Before the push** names, in its order, once a
   plan. Report counts as they
   came, failures with their output. A failure in a file you did not
   touch and the plan does not name is the owner's when it fails the
   same at `origin/<branch>` (`git switch --detach`, run it, switch
   back): reported in "Built" with its output, not fixed. One your
   change causes is yours to fix. A step the project file writes as
   `plans hold <name> -- <command>` is run as written, in the background
   as a suite is; while it waits or runs, edit no source ("A heavy step
   takes a slot").
4. Commit and push: one commit a plan, squashed by `git reset --soft
   <start>` (step 2's `<start>`: another executor may have pushed
   since, and a squash onto its push would undo it). Its message is
   as the "A commit message" part of `<the plugin>/docs/github-writing.md`
   gives it, that file read whole before the first commit of a
   session: a first line of 70 characters at most, five bullets at
   most, then `Plan: plans/<topic>.md` and the session's attribution.
   Stage the plan's files by path, the
   ones its diff touched, never `git add -A` or `git add .`; before
   committing, read `git status --porcelain`: an untracked file you did
   not write stays untracked. `git push origin HEAD:<branch>` as a
   fast-forward. Refused because `origin/<branch>` moved (git says `fetch
   first` or `non-fast-forward`), list the plan's own files, `git diff
   --name-only --no-renames <start> HEAD`; then `git fetch origin`, list
   what other plans changed, `git diff --name-only --no-renames <start>
   origin/<branch>`, `git rebase origin/<branch>` and push again. A
   conflict the rebase stops on is settled from the two plans: this one,
   and the plan of the commit on `origin/<branch>` that changed the same
   lines, which that commit's message names, as every commit of the
   queue does (on its `Plan:` line, or at its end in an older one); a commit that names no plan is settled from its
   diff. Then `git rebase --continue`. One you cannot settle is left:
   `git rebase --abort`, `Not pushed: <file> conflicts with <sha> (<its
   plan>)` in "Built" and the final message, and the commit stays,
   unpushed, on the local branch the plan was built on. After a rebase
   that brought in another plan's commits, a path in both lists or not,
   run the project's checks again after the rebase, not the suites, and
   fix what fails before the push: two changes to different files can
   still break each other. "Built" then says `Rebased on <branch> <date>:
   <the files settled, or none>; checks run again.`, the files settled
   being those of both lists. Refused for credentials ("could not
   read Username", "Authentication failed", "Permission denied") or with
   `gh` missing: try once more, then write `Not pushed: <cause>` in
   "Built" and the final message with the fix ("Installing"), and leave
   the commit on the branch. Never a token in a URL, a remote or a
   config, never another remote. Without `gh`, a public repository's run
   is read through `curl -s
   https://api.github.com/repos/<owner>/<repo>/actions/runs?branch=<branch>&per_page=1`;
   a private one's is unread, and "Built" says so.
5. Push and go on ("A push is not waited on"): watch no pull request's
   checks, which repeat what you just ran; one that fails comes back as
   a short plan. Only a `run`, the workflow the project file names for
   what the local checks cannot do, is read, after a push straight to
   the branch: note its id (`gh run list --branch <branch> --workflow
   <run> --limit 1`) and read it before your next push and before the
   final message (`gh run watch <id> --exit-status`, a failed job's log by
   `gh api repos/{owner}/{repo}/actions/jobs/<id>/logs`). A failed `run`
   is fixed before anything else is pushed. The project file's **After
   the push** is run in "After", below.
   After the push, `git checkout --detach origin/<branch>`.

## After

What follows the push takes few responses, each doing all that waits
on no result still to come: one that reads what "Built" needs and you
do not have yet (the `run`'s id, `usage.json`, `ListAgents`); one that
writes "Built", the memory note and a `For` section's brief; one that
runs the project file's **After the push** and writes its `After the
push:` line into the draft of "Built"; one that runs `plans add`; one
for the commit that the line `plans add` prints asks for, the `Built:` message, `ReadNotifications` when the
session lists it, and `plans`; and the last, the final message. A step
that waits on a result, a `run` watched to its end, a deploy that
**After the push** reads, or a planner started for a `For` section, is
a response of its own, and what needs its result goes in the response
after it: with a `For` section, `plans add` waits for the planner's
start, whose line "Built" gives. A wait of minutes, such as a deploy,
is one background command that ends when the wait does, and the turn
ends with it running: the plan stays yours while its record is a draft,
and the command's end starts your next turn.

- **"Built"**: the plan's record, a draft until `plans add` closes it;
  "Built" anywhere in these docs means it, draft or closed. Write it
  as a section headed `## Draft of "Built", <date>` after "Decided", the
  Building line left standing, by "An agent's report is short": the landing line (branch and commit, or the landing's
  line), one line for the "Done when" lines that hold with the commands
  and counts, a line per one that does not hold or was checked another
  way, a short table of suite counts with a `Codex` row, the
  `Read cold:` line when the plan's docs were read cold, the
  deviations, a line per decision taken, `Taken on <the owner>'s standing word: <the question, in a clause>. <The option>, checked with <<chat's name>, which <agreed | named it over <yours> | did not answer before the commit> | nobody, no chat being open>. <Cheap to undo by a follow-up | Undoing it costs <what>>.`,
  then "Needs a decision": each item in a few lines, what you found,
  where, why it is not yours, the options, and its size, **assistant** (a
  change said in a few sentences, no named rule reversed, no schema,
  privacy or new word) or **planner** (anything else; when unsure, the larger); an item from a review ends `Impact: <loses work | main path | rare>, <the scenario>.`, the scenario the input or state and what the person loses or cannot do: **loses work** (a person's data or work is lost, corrupted or exposed, however seldom), **main path** (something a person does in the ordinary way breaks), **rare** (anything else: odd timing, a failure elsewhere, an uncommon machine or input, wording, a nit), and a finding whose scenario you cannot state is **rare** (decisions.md#findings-by-impact), else `Needs a decision: nothing.`; then the line `plans reviews` printed, as it printed it; then `Codex review: <n> findings; fixed C1; not a
  bug C2 (<why>); out of scope C3 (Needs a decision); not this plan's
  C4`, or `not run (<the script's reason>)`, or, when that line says the build is small and left Codex out, `Codex review: not run (a small build; the Reviews line in this section says why).`, or, when it says Codex is left out of this build, `Codex review: not run (left out by lot; the Reviews line in this section says why).`; then, for each review the `Reviews:` line names as running, `Plan review: <n> findings; fixed <n>.` and `Code review: <n> findings; fixed <n>; not a bug <n> (<why>); out of scope <n> (Needs a decision).`, or, when that line says the code review is left out of this build, `Code review: not run (left out by lot; the Reviews line in this section says why).`; then, only when the `Reviews:` line names `result`, `Result review: as asked.`, or `Result review: <n> findings; fixed R1; Needs a decision R2 (as the plan says); not a finding R3 (<why>).`, or `Result review: not run (<why>).`; then, when a review reported
  any, `Not this plan's: <n> findings in code it did not change, left.`; then, only where the project file has a **Tests** heading and a finding was fixed with no test, `Fixed with no test: <the finding, Codex's by its number, another review's by the review's name and a few words> (<why, in a clause>); <the next>.`; then, only when the `run` failed on what this plan pushed, `Run failed: <the run's id>; fixed in <sha>.`; then `After the push: <each check the project file's After the push asks, with what it showed>.`, or `After the push: nothing to check.` when it asks none, or `After the push: not pushed.`; then `Usage: <n> percent of the five-hour window`, from `usage.json` in the plugin's data directory, read at the plan's start and here.
- **The record is closed by `plans add`**: for every plan, `plans/`
  kept in git or not, once the draft holds its `After the push:` line,
  run `plans add plans/<topic>.md`, naming after it the files of
  `plans/<topic>/` the record needs, and do what the line it prints
  says. It closes the
  record, renaming the draft heading to `## Built` and taking the
  Building line out, then stages the files; a line beginning `Not
  closed:` says what to fix, then run it again. Staged, they are a commit of their own, `<topic>: Built`, with the
  session's attribution, pushed as in step 4; where the line says
  `plans/` is not kept in git, nothing is committed and this step ends. Git adds nothing through the link, so never `git add` a path
  under `plans/`. A rebase that stops on a file under `plans/` is
  settled with the checkout's copy, which wins: `plans add` that file again, then
  `git rebase --continue`.
- **A `For` section** (`## For <Project>: plans/<topic>.md`) is a brief
  for another queue ("A change the plugin leaves for the project it came
  from goes back as a brief"). After the push, with the checkout its
  plan's `From` line names, write `<path>/plans/<topic>.md`: `#
  <Title>`, then `Brief for the planner, <date>, by <session> from <path>/plans/<x>.md (commit <sha>). The planner's plan replaces this file.`, then its `###` parts as `##`. A file there that names this
  plan's path stands; any other stays, and the brief takes the first
  free `<topic>-<n>.md` from 2. Then `cd <path> && plans start --agent
  planner plans/<the file>`, and send the message it prints, once. One
  line in "Built" per section: `For <Project>: <path>/plans/<topic>.md written; <planner started as <name> | handed to <name> by message |
  leased to <name> | already there, written by hand | not started: <the
  command's line>>.` Without a `From` line, a "Needs a decision" item
  sized assistant. Do this before the final message.
- **Memory**: what the next session needs and the repository does not
  record goes in a memory note, a file of the project's memory folder,
  with a line in that folder's `MEMORY.md`, the index every chat loads:
  each index line under 150 characters. Nothing the commit message or
  the plan's "Built" already says is a note.
- **The assistant is told**, for every plan, with items or without
  ("Handed to the assistant"), one message after the push, or after
  `Not pushed: <cause>` with that line in it, its first line `Built:
  plans/<x>.md.`:

  ```
  Built: plans/<x>.md.
  <The landing line.> <What the project now does, as When … then ….> <What waits on the owner, or nothing.> <Each screenshot or file made for him, by path, with what it shows.>
  ```

  An item a result review left `as the plan says` waits on nobody: the
  assistant takes it, unless its kind is one that "Asked only when it is
  costly to undo" leaves to <the owner>. The
  message goes to the chat that `plans start --agent
  assistant plans/<x>.md` names or opens.
- **The final message** is the record, two lines: what was pushed, and
  how the plan was handed on.
