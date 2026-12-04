// The GUI tool groups a PROJECT cell is handed at spawn, for the two agents that take them per spawn.
//
// claude on the default login finds its directory's groups in Claude Code's own `.claude.json`,
// where the launcher's switches are written with `claude mcp add -s local`, so it is handed only the
// always-on groups that registration lacks (#3858). claude on a second login (#2215) reads its
// account's file, where those commands never ran: rather than keep a copy of every switch in every
// account's file, it is handed the directory's groups directly (see directoryGroupsMcpConfigJson),
// plus the always-on ones. codex reads no such file at all and has always been handed the
// directory's groups as `-c` overrides; it gets the always-on ones the same way.
import { TOOL_GROUPS, type ToolGroup } from "../../../../common/toolGroups.js";
import { groupsHandedAtSpawn, NO_HANDED_GROUPS, type HandedGroups } from "../../../../common/alwaysOnToolGroups.js";

export type { HandedGroups };
import { registeredGuiMcpGroups } from "../../../infra/process/gui-mcp-registration.js";
import { boundAccount } from "../../accounts/account-sessions.js";
import { devTerminalCwdsHydrated, sessionCwd } from "../../registry.js";

const registeredIn = (cwd: string): Promise<ToolGroup[]> => registeredGuiMcpGroups(cwd, TOOL_GROUPS).catch((): ToolGroup[] => []);

/** For a claude session about to SPAWN in a project cell, else none: a full-GUI cell carries every
 *  tool already, and a live reattach keeps what its running process was started with. The
 *  directory is the session's own (a reconnect after a restart often arrives with no `?cwd=`). */
export async function claudeCellMcpGroups(sessionId: string, cwd: string, attachGuiMcp: boolean, live: boolean): Promise<HandedGroups> {
  if (attachGuiMcp || live) return NO_HANDED_GROUPS;
  await devTerminalCwdsHydrated;
  const registered = await registeredIn(sessionCwd(sessionId) ?? cwd);
  return groupsHandedAtSpawn({ agent: "claude", registered, readsRegistrationItself: !boundAccount("claude", sessionId) });
}

/** For a codex session about to spawn in a project cell, read from the directory the caller
 *  resolved for it; none for a full-GUI cell or a live reattach, as above. */
export async function codexCellMcpGroups(groupsCwd: string, attachGuiMcp: boolean, live: boolean): Promise<HandedGroups> {
  if (attachGuiMcp || live) return NO_HANDED_GROUPS;
  return groupsHandedAtSpawn({ agent: "codex", registered: await registeredIn(groupsCwd), readsRegistrationItself: false });
}
