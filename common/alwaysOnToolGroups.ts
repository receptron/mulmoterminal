// The GUI tool groups a project cell gets without a per-folder switch (#3858).
//
// In `common/` because both sides decide from it: the server hands these groups at spawn, and the
// launcher form marks their rows as always on.
//
// Only `render`: common/toolGroups.ts orders the groups by damage, and render is the lowest and almost
// entirely in AUTO_ALLOWED_TOOLS. `media` makes a paid call (generateImage) and stays a switch.
import { TOOL_GROUPS, type ToolGroup } from "./toolGroups.js";
import { type SessionAgent } from "./sessionAgent.js";
import { isLaunchAgent } from "./launchAgent.js";
import { customAgentFor, type AgentPick, type CustomAgent } from "./customAgents.js";

export const ALWAYS_ON_TOOL_GROUPS: readonly ToolGroup[] = ["render"];

// Tools a group does NOT serve when the cell has it only because it is always on. presentBrep runs the
// agent's JavaScript in this server's process with no sandbox (see its entry in toolGroups.ts), which a
// folder accepts by switching render on; a folder that never did has not accepted it.
export const ALWAYS_ON_WITHHELD_TOOLS: readonly string[] = ["presentBrep"];

// The query parameter that marks a group url as always-on only. It can only narrow what the url serves.
export const ALWAYS_ON_URL_PARAM = "alwaysOn";

// Copilot could take them the same way (a per-spawn config) and was left out by the owner's
// decision to start with these two; the file-reading agents (agy, grok, muse, cursor) have no
// per-spawn config to be handed anything through.
const ALWAYS_ON_AGENTS: readonly SessionAgent[] = ["claude", "codex"];

export const alwaysOnToolGroups = (agent: SessionAgent): readonly ToolGroup[] => (ALWAYS_ON_AGENTS.includes(agent) ? ALWAYS_ON_TOOL_GROUPS : []);

/** The same for an Agent Picker option: a custom agent answers as the CLI it declares. */
export const pickAlwaysOnToolGroups = (pick: AgentPick, customAgents: readonly CustomAgent[]): readonly ToolGroup[] => {
  const custom = customAgentFor(pick, customAgents);
  if (custom) return alwaysOnToolGroups(custom.agent);
  return isLaunchAgent(pick) ? alwaysOnToolGroups(pick) : [];
};

export interface HandedGroupsInput {
  agent: SessionAgent;
  /** What the directory registered in Claude Code's config. */
  registered: readonly ToolGroup[];
  /** True for an agent that loads that registration itself (claude on the default login). */
  readsRegistrationItself: boolean;
}

export interface HandedGroups {
  groups: ToolGroup[];
  /** The handed groups the directory did not register: served without ALWAYS_ON_WITHHELD_TOOLS. */
  alwaysOnOnly: ToolGroup[];
}

export const NO_HANDED_GROUPS: HandedGroups = { groups: [], alwaysOnOnly: [] };

/**
 * The groups a project cell is handed at spawn. An agent that reads the registration itself is
 * handed only the always-on groups it lacks, so one server id is never configured twice; any other
 * is handed what was registered plus the always-on groups. In TOOL_GROUPS order either way.
 */
export function groupsHandedAtSpawn({ agent, registered, readsRegistrationItself }: HandedGroupsInput): HandedGroups {
  const alwaysOn = alwaysOnToolGroups(agent);
  const alwaysOnOnly = TOOL_GROUPS.filter((group) => alwaysOn.includes(group) && !registered.includes(group));
  if (readsRegistrationItself) return { groups: alwaysOnOnly, alwaysOnOnly };
  return { groups: TOOL_GROUPS.filter((group) => registered.includes(group) || alwaysOn.includes(group)), alwaysOnOnly };
}

/** The tools a group url leaves out, by whether it carries the always-on marker. */
export const withheldToolsFor = (alwaysOnOnly: boolean): readonly string[] => (alwaysOnOnly ? ALWAYS_ON_WITHHELD_TOOLS : []);
