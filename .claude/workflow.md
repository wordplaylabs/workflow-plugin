---
name: Workflow
branch: test
run: checks.yml
catalogue: plugins/workflow/docs/decisions.md
executors: 2
ui:
  - "plugins/workflow/**"
  - "INSTALL.md"
  - "README.md"
  - ".claude-plugin/**"
sensitive:
  - "plugins/workflow/scripts/**"
  - "plugins/workflow/hooks/**"
  - "plugins/workflow/bin/**"
trial: code-review until 2027-04-15
---

# The workflow plugin's part

## Before a build

`npm ci` when `package-lock.json` differs from the last install.

## While working

The cases of what the change touches, by name, after each change to a
script: `npx vitest run test/hooks.test.ts -t "<the case's name>"` (or
`test/plugin.test.ts`), the whole `npm test` only once, before the push;
`claude plugin validate plugins/workflow` after a
change to an agent file, the manifest or the hooks;
`node plugins/workflow/bin/plans check` after a change to
`docs/decisions.md`.

A doc an agent or a newcomer reads, once the plan's changes to it are
written and before a test pins its sentences, is read cold by the
`cold-read` skill: `plugins/workflow/agents/*.md`,
`plugins/workflow/skills/**/*.md`, `plugins/workflow/docs/*.md` but
`decisions.md`, `README.md` and `INSTALL.md`. A file written or
rewritten whole is read whole, any other by the passages added or
reworded; text moved word for word is not read. `README.md` and
`INSTALL.md` are docs a user of the plugin reads; the rest are the
plugin's own. The context is none, for every file: in the plugin's own docs a flag on
a word the handbook explains is refused, as the skill says of the
workflow's own words. Its line goes in "Built".

## Before the push

`npm run format`, `plans hold machine -- npm test`, `npm run validate`.
No screenshots: nothing here is a screen.

## After the push

`checks.yml` on `test` runs the same and, green, fast-forwards `main`,
which every machine installs from; a red run holds `main` where it was.

A memory note is written only for what the next chat needs and no file
here, commit message or plan's "Built" records: a fact about this
machine, a limit left on the owner's word, a trap in the tests. Most
builds write none. `MEMORY.md`, the index in the memory folder, is
loaded by every chat and read again at every turn, so it stays under
3,000 characters and lists such standing notes alone. The line of a
note about one build goes in `built.md` beside it, which no chat
loads, and a line that no longer holds moves there too.

## Reading

The scripts are read whole with Read, they are the product, but
`plan-queue.mjs` by the functions a plan names and their callers, found
by grep.
