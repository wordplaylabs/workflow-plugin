// Before each test file, in its worker: no WORKFLOW_* variable from the chat that
// runs the tests (an executor's carries WORKFLOW_EXECUTOR), the run's folder from
// test/global-setup.ts kept for the next file of a reused worker, and a folder of the test
// file's own inside it as TMPDIR, which os.tmpdir() reads at each call and the spawned
// hooks inherit, with the plugin's data folder, the plans command's folder and the
// transcripts' in it, so no test reads the machine's usage.json or sessions, or writes to
// its home folder. The folder is each file's since test files run at once and name their
// state files by session ids such as `s1`: in one folder they would overwrite each
// other's. A test file's own WORKFLOW_* settings come after this and stay. Git's fsmonitor
// is turned off above every settings file (GIT_CONFIG_COUNT), so a repository a test makes,
// and deletes, leaves no daemon behind when the person's settings turn it on;
// a test that sets GIT_CONFIG_COUNT itself carries this pair among its own.
// Three more keep a test that gives none of its own off the machine's real
// project, chats and claude: CLAUDE_PROJECT_DIR is a folder in the file's,
// since a script with no project takes its working folder, and from an
// executor's worktree that is the main checkout; WORKFLOW_SOCKS is a folder
// there, not the open chats' sockets; and the first `claude` on PATH is a
// stand-in that prints nothing and exits 1, made once in the run's folder for
// every file. WORKFLOW_ROOT and WORKFLOW_CLAUDE stay unset: each would win over
// the CLAUDE_PROJECT_DIR or the fake `claude` on PATH a test gives.
// A variable set here is named in test/setup-variables.ts too, which a case of
// test/hooks/a-bare-environment.test.ts checks.
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism } from "node:os";
import { delimiter, join } from "node:path";

const dir = process.env.WORKFLOW_TESTS_TMPDIR;
for (const key of Object.keys(process.env)) {
  if (key.startsWith("WORKFLOW_") && key !== "WORKFLOW_TESTS_TMPDIR") delete process.env[key];
}
// No line of plans follows the machine's load: the load line's own test gives one.
process.env.WORKFLOW_LOAD = "0";
// No listing reads the list of chats another run saved (decisions.md#one-process-an-event):
// the saved list's own tests set how long it is kept.
process.env.WORKFLOW_LIVE_KEEP = "0";
// No test's executors follow this machine's `executors` option, which the home
// folder's settings may give: the option, read before the settings, caps nothing
// at 99; the cap's own tests give theirs.
process.env.CLAUDE_PLUGIN_OPTION_EXECUTORS = "99";
// No test's heavy steps follow this machine's `machine_slots` option either: one
// slot, as a machine that sets none has; the slots' own tests give theirs.
process.env.CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS = "1";
// No test's waits follow this machine's `max_load` option either: the limit is the
// cores, as on a machine that sets none; the option's own tests give theirs.
process.env.CLAUDE_PLUGIN_OPTION_MAX_LOAD = String(availableParallelism());
// No test reaches this machine's second machine: `ssh` is a program that fails,
// and the second machine's own tests give a stand-in and its name.
delete process.env.CLAUDE_PLUGIN_OPTION_SECOND_MACHINE;
process.env.WORKFLOW_SSH = "/bin/false";
process.env.GIT_CONFIG_COUNT = "2";
process.env.GIT_CONFIG_KEY_0 = "core.fsmonitor";
process.env.GIT_CONFIG_VALUE_0 = "false";
// Nor does the person's own ignore file, where Claude Code writes
// `.claude/settings.local.json`, tell a test's repository what git ignores.
process.env.GIT_CONFIG_KEY_1 = "core.excludesFile";
process.env.GIT_CONFIG_VALUE_1 = "/dev/null";
if (dir) {
  const own = mkdtempSync(join(dir, "file-"));
  process.env.TMPDIR = own;
  for (const [key, name] of [
    ["WORKFLOW_DATA", "data"],
    ["WORKFLOW_BIN", "bin"],
    ["WORKFLOW_PROJECTS", "projects"],
    // No test writes the numbers of this machine's projects.
    ["WORKFLOW_NUMBERS", "numbers"],
    ["CLAUDE_PROJECT_DIR", "project"],
    ["WORKFLOW_SOCKS", "socks"],
  ]) {
    process.env[key] = join(own, name);
    mkdirSync(process.env[key], { recursive: true });
  }
  // No timer a test starts runs the plugin this machine has installed: the
  // install record is a file that is not there, and a test that wants one
  // writes its own.
  process.env.WORKFLOW_INSTALL_RECORD = join(own, "installed_plugins.json");
  const standIn = join(dir, "stand-in");
  const claude = join(standIn, "claude");
  mkdirSync(standIn, { recursive: true });
  if (!existsSync(claude)) {
    // Renamed into place whole, since another worker may be running it.
    const draft = `${claude}.${process.pid}`;
    writeFileSync(draft, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    renameSync(draft, claude);
  }
  // One that cannot run (a TMPDIR mounted noexec) would be passed over for the real one.
  accessSync(claude, constants.X_OK);
  const path = process.env.PATH || "";
  if (path.split(delimiter)[0] !== standIn) process.env.PATH = `${standIn}${delimiter}${path}`;
}
