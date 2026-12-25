# The workflow plugin: working notes

This repository is a Claude Code marketplace with two plugins. The
research-writing skills are `plugins/writing` (six skills, no agents or
hooks, which a project turns on). The workflow is `plugins/workflow`:
the assistant, the planner, the executor, the maker, the reviewer, the
result reviewer and the cold reader (`agents/`), the plan queue, the
catalogue's edit-time hook, the project's tool denials and the plain-words check of every
question to Javi (`scripts/`, run by `hooks/hooks.json`), each prompt's
and each tool call's checks in one process (`scripts/hook.mjs`), and the
install check (`scripts/install-check.mjs`, run from the manifest and by
`bin/plans`), where the scripts keep their files and how they read,
write and lock one (`scripts/store.mjs`), the upload of a picture with the owner's login
(`scripts/github-attach.mjs`), the messages between projects
(`scripts/messages.mjs`, `plans send`, `plans machine`), what the queue asks of Paseo
(`scripts/paseo.mjs`), what the reports that read the
chat logs share (`scripts/chat-logs.mjs`), the queue's cost report
(`scripts/cost.mjs`, `plans cost`), the build times
(`scripts/times.mjs`, `plans times`), the weekly token
review (`scripts/tokens.mjs`, `plans tokens`), what each part of a build
is worth (`scripts/worth.mjs`, `plans worth`), the comparison of every project's
numbers (`scripts/pool.mjs`, `plans numbers`), the reviews a build runs
(`scripts/reviews.mjs`, `plans reviews`), the status
line, the `/workflow:change`, `design-research` and `cold-read` skills
and the `plans` command (`bin/plans`). The rules
the agents follow are `plugins/workflow/docs/workflow.md`, and why each
was decided is `plugins/workflow/docs/decisions.md`, the plugin's own
catalogue; read the rules before changing an agent or a script.

**The plugin's own queue builds changes to it.** A change arrives as a
brief or a short plan in `plans/`, through `/workflow:change` from any
project; `.claude/workflow.md` is this repository's project file. `plans/`
is not tracked: a plan is a working file of the queue, and a brief may
quote the project it came from.

**Public, and names no project.** `test/public.test.ts` refuses a host
address, a personal email, the home lab's domain or the name of the
project the workflow was first written in, in every tracked file. The
one exception is the repository's own address,
wordplaylabs/workflow-plugin, written exactly so (Javi, 14 November
2026): the address shows the name to anyone who opens the repository,
and the old address worked only by GitHub's redirect. The name in any
other form is still refused.

**Nothing from a project is in the plugin.** A project's specifics belong
in its `.claude/workflow.md`; an agent file or a script reads them from
there (`scripts/project.mjs`), never names them.

**The scripts import `node:` modules only**: no dependency reaches a
user's machine. `vitest` and `prettier` are for this repository's checks.

**A test checks what a machine relies on.** What a script does; a
command, a file name, a heading or a message's first line that a script
or another file matches; a size limit; a citation that must resolve. No
test repeats a doc's sentence: a doc is checked by its cold reading, and
a test that pins its words only makes it costly to shorten (Javi, 24
December 2026). The hooks' tests are one file for each group in
`test/hooks/`, with `test/hooks/helpers.ts` shared, so they run in
parallel, four files at once; each test file has a temporary folder of
its own.

**`main` moves on green CI from `test`**, and nothing else writes it:
`checks.yml` runs the format check, the tests and `claude plugin
validate`, then fast-forwards `main`, which every machine installs from.

## Commands

```bash
npm test                 # the hooks' tests and the public check
npm run format           # Prettier writes; CI runs format:check
npm run validate         # claude plugin validate, plugin and marketplace
node plugins/workflow/bin/plans   # the queue here
```

Prettier at `printWidth: 100`; `*.md` is hand-wrapped prose, ignored.
