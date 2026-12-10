// Before each test file, in its worker: no WORKFLOW_* variable from the chat that
// runs the tests (an executor's carries WORKFLOW_EXECUTOR), the run's folder from
// test/global-setup.ts kept for the next file of a reused worker, and that folder as
// TMPDIR, which os.tmpdir() reads at each call and the spawned hooks inherit, with the
// plugin's data folder, the plans command's folder and the transcripts' in it, so no
// test reads the machine's usage.json or sessions, or writes to its home folder. A test
// file's own WORKFLOW_* settings come after this and stay. Git's fsmonitor is turned off
// above every settings file (GIT_CONFIG_COUNT), so a repository a test makes, and deletes,
// leaves no daemon behind when the person's settings turn it on
// (plans/resources-and-time-to-done.md); a test that sets GIT_CONFIG_COUNT itself carries
// this pair among its own.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.WORKFLOW_TESTS_TMPDIR;
for (const key of Object.keys(process.env)) {
  if (key.startsWith("WORKFLOW_") && key !== "WORKFLOW_TESTS_TMPDIR") delete process.env[key];
}
// No line of plans follows the machine's load: the load line's own test gives one.
process.env.WORKFLOW_LOAD = "0";
// No test's executors follow this machine's `executors` option, which the home
// folder's settings may give: the option, read before the settings, caps nothing
// at 99 (plans/executors-per-machine.md); the cap's own tests give theirs.
process.env.CLAUDE_PLUGIN_OPTION_EXECUTORS = "99";
// No test's heavy steps follow this machine's `machine_slots` option either: one
// slot, as a machine that sets none has (plans/machine-slots-per-machine.md); the
// slots' own tests give theirs.
process.env.CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS = "1";
process.env.GIT_CONFIG_COUNT = "1";
process.env.GIT_CONFIG_KEY_0 = "core.fsmonitor";
process.env.GIT_CONFIG_VALUE_0 = "false";
if (dir) {
  process.env.TMPDIR = dir;
  for (const [key, name] of [
    ["WORKFLOW_DATA", "data"],
    ["WORKFLOW_BIN", "bin"],
    ["WORKFLOW_PROJECTS", "projects"],
    // No test writes the numbers of this machine's projects (plans/workflow-tuned-from-all-projects.md).
    ["WORKFLOW_NUMBERS", "numbers"],
  ]) {
    process.env[key] = join(dir, name);
    mkdirSync(process.env[key], { recursive: true });
  }
}
