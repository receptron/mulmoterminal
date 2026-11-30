// The Canvas's "ask for one of these" hint: the tools a session has, grouped by the group the SERVER
// serves each under. The page's own table (common/toolGroups.ts) knows only the tools this app ships;
// a plugin installed into the workspace ledger is known to the server alone, which says so per tool.
import { TOOL_GROUPS, groupOfTool, isToolGroup, toolsInGroup, type ToolGroup } from "../../common/toolGroups";
import { isRecord } from "../../common/isRecord";

export interface AvailableTool {
  name: string;
  group: ToolGroup | null;
}

// A server older than the `group` field sends none, and then the shipped table is the only answer.
function groupOf(tool: Record<string, unknown>, name: string): ToolGroup | null {
  if (!("group" in tool)) return groupOfTool(name);
  return isToolGroup(tool.group) ? tool.group : null;
}

/** The tools of an `/api/tools` answer; an entry without a name is dropped. */
export function availableToolsFrom(tools: readonly unknown[]): AvailableTool[] {
  return tools.flatMap((tool) => (isRecord(tool) && typeof tool.toolName === "string" ? [{ name: tool.toolName, group: groupOf(tool, tool.toolName) }] : []));
}

export interface ToolSection {
  group: ToolGroup;
  names: string[];
}

/** One section per group that has something, in TOOL_GROUPS order. A group's shipped tools keep the
 *  order the table chose; tools the table does not know (installed ones) follow in the server's order.
 *  With no answer yet (`null`), every group's shipped tools — the hint the panel showed before it
 *  could ask. */
export function toolSections(available: readonly AvailableTool[] | null): ToolSection[] {
  return TOOL_GROUPS.map((group) => {
    const shipped = toolsInGroup(group);
    if (available === null) return { group, names: shipped };
    const served = available.filter((tool) => tool.group === group).map((tool) => tool.name);
    return { group, names: [...shipped.filter((name) => served.includes(name)), ...served.filter((name) => !shipped.includes(name))] };
  }).filter((section) => section.names.length > 0);
}
