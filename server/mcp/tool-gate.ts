// Which tools a session may see, and what happens when it calls one.
//
// The rule that matters here is a security boundary, not a convenience. A hidden
// translation worker is fed UNTRUSTED sentence content — collection entries, custom-view
// strings — and its tools are auto-allowed, so it never stops at a permission prompt. A
// string that talks the model into calling `manageCollection` must therefore find nothing
// to call: the worker is offered submitTranslation ALONE, and any other name is refused
// even though it was never advertised. Two layers, because the first one is only a list and
// a model can name a tool it was not shown.
//
// The GROUP gate below is the same two-layer shape for a different reason. A group URL
// (`/api/mcp/render/:id`) exists so a directory can switch a SUBSET of the GUI tools on
// through Claude Code's own per-folder MCP config; a session that reached us through it must
// not be able to call outside its group by naming a tool it was never offered — same
// assumption, same second layer.
//
// Split out of broker.ts because both rules previously lived inside MCP request handlers,
// reachable only by standing up a server and speaking JSON-RPC to it — so neither had a
// test (#611 A1).
import type { ToolGroup } from "../../common/toolGroups.js";
import { servedToolGroup } from "../infra/tools/servedToolGroup.js";

// The shape the broker registers, structurally rather than by import, so this file stays
// free of the plugin registry (and of everything the registry loads).
export interface PluginToolDefinition {
  name: string;
  description?: string;
  prompt?: string;
  parameters?: unknown;
}

export interface OfferedTool {
  name: string;
  description: string;
  inputSchema: unknown;
}

export const SUBMIT_TRANSLATION_TOOL_NAME = "submitTranslation";

// An empty object schema, for a definition that declares no parameters — MCP requires the
// field, and omitting it makes some clients drop the tool.
const NO_PARAMETERS = { type: "object", properties: {} };

// A definition's `prompt` is host-injected usage guidance that is not part of the schema the
// model receives, so it is folded into the description or the model never sees it.
export const describeTool = (def: PluginToolDefinition): string => [def.description, def.prompt].filter(Boolean).join("\n\n");

// `group` null means the all-tools surface (the single view's URL, unchanged). A group filters
// the offer down to the tools classified into it — and an UNCLASSIFIED tool is in no group, so
// it never reaches a group URL (see common/toolGroups.ts for why that direction is deliberate).
//
// `carriesAllTools` is the THIRD gate, and the only one that can empty a group entirely. A session
// handed the all-tools url can already call every one of these under `mcp__mt__*`; serving them
// again under `mcp__mulmoterminal-<group>__*` gives the model two names for one action and a coin
// flip over which to use. Until #1338 nothing had to decide this, because `--strict-mcp-config` shut
// the directory's own config out — at the cost of the user's connectors along with it. Removing that
// flag is what makes the overlap reachable, so the resolution moves here, where BOTH urls are ours.
//
// Standing down is not the same as not existing: the group server still connects and still reports
// itself, with no tools. A 404 would surface in the client as "server failed to connect", which is a
// worse account of the situation than "connected, nothing here".
//
// `restrictedTo` is the FOURTH, and it is the session's rather than the url's: the groups a
// spawnBackgroundChat caller limited the session to (#3033), or null when it was never limited. It
// filters every url the session reaches, the all-tools one included, and it drops every ungrouped
// tool — a group list cannot name them, so a restricted session never has them.
//
// `withheld` is the FIFTH, and it is the url's: the tools a group url leaves out when the session has
// that group only because it is always on (common/alwaysOnToolGroups.ts), marked on the url itself.
// The offer is cut by withoutWithheld before it reaches offeredTools; the call by routeToolCall.
export const withoutWithheld = <T extends { name: string }>(plugins: readonly T[], withheld: readonly string[]): T[] =>
  plugins.filter((def) => !withheld.includes(def.name));

export function offeredTools(
  isTranslationWorker: boolean,
  plugins: readonly PluginToolDefinition[],
  workerTool: OfferedTool,
  group: ToolGroup | null = null,
  carriesAllTools = false,
  restrictedTo: readonly ToolGroup[] | null = null,
): OfferedTool[] {
  if (isTranslationWorker) return [workerTool];
  if (group !== null && carriesAllTools) return [];
  const offered = plugins.filter((def) => withinGroup(def.name, group) && withinRestriction(def.name, restrictedTo));
  return offered.map((def) => ({ name: def.name, description: describeTool(def), inputSchema: def.parameters ?? NO_PARAMETERS }));
}

const withinGroup = (toolName: string, group: ToolGroup | null): boolean => group === null || servedToolGroup(toolName) === group;

function withinRestriction(toolName: string, restrictedTo: readonly ToolGroup[] | null): boolean {
  if (restrictedTo === null) return true;
  const group = servedToolGroup(toolName);
  return group !== null && restrictedTo.includes(group);
}

/** The groups a url proves a session has, cut down to its restriction: a restricted session that
 *  reaches a url it was not limited to has not gained that group, and the Canvas gate reads this. */
export const groupsWithin = (groups: readonly ToolGroup[], restrictedTo: readonly ToolGroup[] | null): ToolGroup[] =>
  restrictedTo === null ? [...groups] : groups.filter((group) => restrictedTo.includes(group));

export type ToolRoute =
  | { kind: "submit-translation" }
  | { kind: "refused"; message: string }
  // Hand off to the plugin dispatch route.
  | { kind: "dispatch" };

export function routeToolCall(
  name: string,
  isTranslationWorker: boolean,
  group: ToolGroup | null = null,
  carriesAllTools = false,
  restrictedTo: readonly ToolGroup[] | null = null,
  withheld: readonly string[] = [],
): ToolRoute {
  const isWorkerTool = name === SUBMIT_TRANSLATION_TOOL_NAME;
  if (isTranslationWorker) {
    if (isWorkerTool) return { kind: "submit-translation" };
    return { kind: "refused", message: `Tool "${name}" is not available; call submitTranslation with the translations.` };
  }
  // The hand-off is the worker's, and an ordinary session is never offered it. Naming it
  // anyway is refused rather than dispatched: what stops it today is that the session has no
  // translation pending, which is a 404 from another module rather than a decision made here
  // — and the layer above already assumes a model can name a tool it was never shown.
  if (isWorkerTool) return { kind: "refused", message: `Tool "${name}" is not available.` };
  // Second layer of the session's restriction, ahead of the url's own gates: whichever url it
  // arrived on, a tool outside the restriction is not this session's to call.
  if (!withinRestriction(name, restrictedTo)) return { kind: "refused", message: `Tool "${name}" is not available to this session.` };
  // Second layer of the stood-down group. Named before the group filter below so the message can
  // say where the tool actually IS — refusing it as "not in this group" would be true and useless,
  // since the session can call it right now under the all-tools server.
  if (group !== null && carriesAllTools) {
    return { kind: "refused", message: `Tool "${name}" is served on this session's all-tools MCP server, not on the "${group}" group.` };
  }
  // Second layer of the group gate. Refused, not dispatched: the dispatch route would happily
  // run any registered plugin, so "we never offered it" is not a control.
  if (!withinGroup(name, group)) {
    return { kind: "refused", message: `Tool "${name}" is not available on the "${group}" tool group.` };
  }
  if (withheld.includes(name)) {
    return { kind: "refused", message: `Tool "${name}" is not available here: switch the "${group}" tool group on for this folder to use it.` };
  }
  return { kind: "dispatch" };
}
