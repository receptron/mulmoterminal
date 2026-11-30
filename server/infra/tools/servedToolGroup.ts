// The group a tool this server offers belongs to. `groupOfTool` in common/ knows only the tools this
// repo ships; an installed plugin's tool is known only once the ledger has been read at boot, so it is
// told here and answers `plugins`. Kept free of the registry's imports so the MCP gate can ask it.
import { groupOfTool, type ToolGroup } from "../../../common/toolGroups.js";

let installedToolNames: ReadonlySet<string> = new Set();

export function setInstalledToolNames(names: Iterable<string>): void {
  installedToolNames = new Set(names);
}

export const isInstalledTool = (toolName: string): boolean => installedToolNames.has(toolName);

export function servedToolGroup(toolName: string): ToolGroup | null {
  return groupOfTool(toolName) ?? (installedToolNames.has(toolName) ? "plugins" : null);
}
