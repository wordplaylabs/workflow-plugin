# Building a group

The executor reads this whole, before its first edit, when a prompt, a
message or the Stop hook names several plans to build together: a group,
small plans of one area of the project
(decisions.md#plans-built-together). Each plan keeps its own commit and
its own record; the checks, the suites and each review run once, on all
of them. Where this file is silent, build as for one plan, by your agent
file and, beside this one, `push.md` and `landing.md`. Their words
(`<start>`, the day's tip, "Built") mean the same here. "A fix" is a
plan with the line `Lands: fix.`; a commit that corrects a plan's commit
is a correction.

## The start

Read every plan, with the docs its "Read with" line names. Then, before
the first edit, write the Building line in all of them in one response.

The group has one local branch:

- With `land: pull-request` every plan of a group is a fix. The branch
  is `fixes-<name>`, taken from the day's tip as "A fix" in `landing.md`
  says.
- Otherwise it is `group-<name>`, from `origin/<branch>`.

`<name>` is the file name, without `.md`, of the plan named first.
`<start>` is the commit the branch is taken at.

## One plan at a time

Build the plans in the order they were named. For each: its steps, the
tests **While working** names, then its one commit, its files staged by
path and its message with its own `Plan:` line, as `push.md` step 4
says. The next plan is built on top of that commit.

A plan that cannot be built, because a step still fails after two
attempts or because the plan cannot be followed, is taken out: `git
reset --hard` to the commit before its work, then `git clean -fd --
<path>` for each new file it left. Write the section of "A plan taken
out" into the plan's file, and begin the next plan.

## The reviews

They run once, when every plan has its commit, on `<start>...HEAD`:

    plans reviews <start> plans/a.md plans/b.md

Name every plan still in the group, in order; "the first plan" below is
the first of these. The group counts as one build
(decisions.md#group-is-one-build). Run each review the printed line names
once, as `push.md` step 2 says, with these differences:

- `codex`: given the first plan's title, it writes `codex-review.md`
  into the first plan's folder.
- `plan`: one `workflow:reviewer`, given every plan's path beside its
  commit and told to hold each commit to its own plan alone.
- `code-review`: `/code-review medium <start>...HEAD`.
- `result`: one run, given the plans that carry a `Result review:`
  line, with their screenshots, and no other plan.

A correction for a finding is a commit of its own: `git commit --fixup
<sha>`, `<sha>` the commit of the plan the finding concerns.

## The checks and suites

Run them once, after the reviews, on the head of the branch, as
`push.md` step 3 says. A failure the group causes belongs to one plan:

1. It is the plan whose commit changed the failing test or the code the
   test runs through: `git log --format=%h --name-only <start>..HEAD`.
2. When that shows none or several, run the failing test alone at each
   commit in order (`git switch --detach <sha>`, then `git switch` back
   to the branch). The first commit it fails at is that plan's.

Correct it with a `--fixup` commit to that plan's commit, and run the
failing tests again. When a plan's tests still fail after two such
corrections, take the plan out:

1. Fold the corrections into their plans' commits, with the first command of
   "The push" below, and read the commits' new ids (`git log
   --format='%h %s' <start>..HEAD`).
2. Note the id of the plan's commit and of every later one, then keep
   the plan's work: `git branch taken-out-<its file name without .md>
   <its commit>`.
3. Drop it: `git rebase --onto <its commit>^ <its commit>`.
4. A later commit the rebase stops on needs the one dropped: `git rebase
   --skip`, and its plan is taken out too, its branch made from that
   commit as it was before the rebase (the id noted in 2).
5. Write the section below into each plan taken out.

Then run the checks and suites again on what is left, a new failure
handled the same way; the reviews are not run again. With no plan left,
nothing is pushed.

## A plan taken out

Take out the plan's Building line and any `## Resumed` heading that names
your session, and write this section below the
plan's header paragraph and the one-line paragraphs after it (`Lands:`,
`Result review:`), above its first other `## ` section:

```
## Taken out of a group, <date>

Built with <the group's other plans>, which went on without it.
What failed: <the step, or the test's name with the lines of its output>.
Its work: branch `taken-out-<file name>` in worktree `executor-<n>`.
```

The last line is `Its work: none.` when no such branch was made. The plan
is ready again, and the queue gives it to an executor alone
(decisions.md#group-loses-its-failing-plan), who may start from that
branch's commit and leaves the section standing.

## The push

1. Fold the corrections, so each plan has one commit again: `git rebase
   --autosquash <start>`, or, with git older than 2.44,
   `GIT_SEQUENCE_EDITOR=true git rebase -i --autosquash <start>`. Leave
   out `push.md`'s `git reset --soft`, which would make them one commit.
2. Push all the commits at once, as `push.md` step 4 or, for fixes, "The
   landing" in `landing.md` says. That landing's `git rebase --onto <the
   day's tip> <start>` moves every commit of the group.
3. For fixes, the day's description is written once, with a line for
   each fix.

## After

"After" in `push.md` takes the same few responses for a group as for one
plan: each response does its step for every plan.

- Each plan has its own draft of "Built". It opens with the landing line,
  naming the plan's own commit, then `Built in a group with plans/b.md
  and plans/c.md.`, the plans pushed with it. It holds the group's suite
  counts, the `Reviews:` line as printed, and the findings and decisions
  that concern this plan. A finding that concerns no one plan goes in
  the first plan's.
- `plans add` is run once for each plan, and the records may share one
  commit.
- The `Built:` message is sent once for each plan. The first plan's
  names each plan taken out, and says why.
- At most four subagents start for the whole group, the reviews
  included and the cold readers not counted.

## Cut off

When you hand over (the agent file's "Going on"), every plan with a
commit, and the one in hand, gets a `## Handing over` section, all
naming the one branch, the one worktree and the group's other plans.
Take the Building line out of a plan not begun: it is free again.

The executor that resumes the group is given all its plans in one prompt
and writes the `## Resumed` heading in each. First, also when only one
plan of the group is left, it clears the branch and the worktree of the
plans it was not given:

- A commit whose `Plan:` line names such a plan, and that no remote
  branch holds (`git branch -r --contains <its commit>` prints nothing),
  is kept as `taken-out-<its file name>` and dropped, as in "The checks
  and suites". One a remote branch holds is landed, and stays.
- Uncommitted work belongs to the first plan of the group, in order,
  with no commit. When it was not given that plan, it stashes the work, as
  the agent file's "Before the first edit" does.

A plan with no commit is built from its first step.
