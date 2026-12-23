// What the config keeps of the lists Settings adds to. The server cuts longer text and drops an entry
// past the count, so Settings holds the same limits before it sends rather than losing what was typed.
export const LAUNCHERS_MAX = 20;
export const LAUNCHER_LABEL_MAX = 40;
export const LAUNCHER_COMMAND_MAX = 500;

// The label is short because it has to fit a phone chip.
export const QUICK_COMMANDS_MAX = 20;
export const QUICK_COMMAND_LABEL_MAX = 24;
export const QUICK_COMMAND_TEXT_MAX = 500;

export const MCP_SERVERS_MAX = 20;
export const GITLAB_HOSTS_MAX = 20;
