// The GUI tool groups a project cell gets without a per-folder switch (#3858).
//
// In `common/` because both sides decide from it: the server hands these groups at spawn, and the
// launcher form shows their rows as fixed on instead of offering a switch that does nothing.
//
// Only `render`: common/toolGroups.ts orders the groups by damage, and render writes nothing but the
// artifact it drew and is almost entirely in AUTO_ALLOWED_TOOLS. `media` makes a paid call
// (generateImage) and stays a switch.
import { TOOL_GROUPS, type ToolGroup } from "./toolGroups.js";
import { type SessionAgent } from "./sessionAgent.js";
import { isLaunchAgent } from "./launchAgent.js";
import { customAgentFor, type AgentPick, type CustomAgent } from "./customAgents.js";

export const ALWAYS_ON_TOOL_GROUPS: readonly ToolGroup[] = ["render"];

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

/**
 * The groups a project cell is handed at spawn. An agent that reads the registration itself is
 * handed only the always-on groups it lacks, so one server id is never configured twice; any other
 * is handed what was registered plus the always-on groups. In TOOL_GROUPS order either way.
 */
export function groupsHandedAtSpawn({ agent, registered, readsRegistrationItself }: HandedGroupsInput): ToolGroup[] {
  const alwaysOn = alwaysOnToolGroups(agent);
  if (readsRegistrationItself) return TOOL_GROUPS.filter((group) => alwaysOn.includes(group) && !registered.includes(group));
  return TOOL_GROUPS.filter((group) => registered.includes(group) || alwaysOn.includes(group));
}
