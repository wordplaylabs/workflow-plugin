// Each variable test/setup.ts sets. `bareEnv` (test/hooks/helpers.ts) passes
// these on to a script started with an environment of its own, which would
// else reach this machine's real folders and settings.
export const SETUP_VARIABLES = [
  "PATH",
  "TMPDIR",
  "WORKFLOW_LOAD",
  "WORKFLOW_LIVE_KEEP",
  "CLAUDE_PLUGIN_OPTION_EXECUTORS",
  "CLAUDE_PLUGIN_OPTION_MACHINE_SLOTS",
  "CLAUDE_PLUGIN_OPTION_MAX_LOAD",
  "WORKFLOW_SSH",
  "GIT_CONFIG_COUNT",
  "GIT_CONFIG_KEY_0",
  "GIT_CONFIG_VALUE_0",
  "GIT_CONFIG_KEY_1",
  "GIT_CONFIG_VALUE_1",
  "WORKFLOW_DATA",
  "WORKFLOW_BIN",
  "WORKFLOW_PROJECTS",
  "WORKFLOW_NUMBERS",
  "CLAUDE_PROJECT_DIR",
  "WORKFLOW_SOCKS",
];
