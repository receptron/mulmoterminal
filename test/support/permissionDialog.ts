// Claude Code's permission dialog for a shell command, as captured.
export const BASH_DIALOG = [
  "⏺ Creating an empty file named made_by_claude.txt",
  "  ⎿  $ touch made_by_claude.txt",
  "────────────────────────────────────────",
  " Bash command",
  " Create an empty file named made_by_claude.txt",
  "╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌",
  " touch made_by_claude.txt",
  "╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. Yes, and always allow access to /private/tmp/claude-501/s/883993100090/scratchpad/permrepro from this",
  "      project",
  "   3. Yes, and switch to auto mode · auto mode handles these prompts for you",
  "   4. No",
  "",
  " tab to amend · ctrl+x r to report unwanted prompt · esc to cancel",
].join("\n");
