// The Canvas's Apps list (#3741): the apps an `/api/tools` answer offers to be opened by hand, in
// TOOL_GROUPS order, each with the first sentence of its description.
import { appCallRefusal } from "../../common/appCallRefusal";
import { isRecord } from "../../common/isRecord";
import { opensFilesFrom, type OpensFiles } from "../../common/opensFiles";
import { TOOL_GROUPS, isToolGroup, type ToolGroup } from "../../common/toolGroups";

export interface AppEntry {
  name: string;
  group: ToolGroup;
  summary: string;
  /** The files the app says it opens (#3838); absent when it declares none, or none worth reading. */
  opensFiles?: OpensFiles;
}

const firstSentence = (text: string): string => text.split(/(?<=\.)\s/)[0] ?? "";

function entryOf(tool: unknown): AppEntry[] {
  if (!isRecord(tool) || typeof tool.toolName !== "string" || !isToolGroup(tool.group)) return [];
  // The server refuses the rest; listing them would offer a button that only ever fails.
  if (appCallRefusal(tool.toolName, tool.group) !== null) return [];
  const opensFiles = opensFilesFrom(tool.opensFiles);
  return [
    {
      name: tool.toolName,
      group: tool.group,
      summary: typeof tool.description === "string" ? firstSentence(tool.description) : "",
      ...(opensFiles ? { opensFiles } : {}),
    },
  ];
}

/** Grouped by TOOL_GROUPS order; within a group, the server's order. */
export function appEntriesFrom(tools: readonly unknown[]): AppEntry[] {
  const entries = tools.flatMap(entryOf);
  return TOOL_GROUPS.flatMap((group) => entries.filter((entry) => entry.group === group));
}
