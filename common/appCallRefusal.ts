// Which apps may be called by name, outside the agent's own tool list (#3741): by `mulmoterminal app`
// and by the Canvas's Apps list. The server refuses with it, and the page offers only what it allows.
import { NEVER_AUTO_APPROVED_TOOLS, type ToolGroup } from "./toolGroups.js";

/** Why an app may not be called this way, or null when it may. Only a tool that belongs to a group is
 *  an app: the ungrouped ones start or drive other sessions (spawnBackgroundChat and its kin), which a
 *  cell has no business doing on a command line. And a tool that must keep the agent's per-call
 *  permission prompt (it publishes, or acts in the user's account) is left to that path, which is the
 *  only one that asks. */
export function appCallRefusal(toolName: string, group: ToolGroup | null): string | null {
  if (group === null) return `${toolName} is not an app: it belongs to no tool group, so it is not offered this way`;
  if (NEVER_AUTO_APPROVED_TOOLS.includes(toolName)) {
    return `${toolName} publishes or acts in the user's account, so it is only offered where its permission prompt is: ask the agent to call it as a tool`;
  }
  return null;
}
