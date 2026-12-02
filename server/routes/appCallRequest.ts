// The body `POST /api/apps/call` accepts (#3741): which session's Canvas, which app, and its arguments.
import { isRecord } from "../../common/isRecord.js";
import { NEVER_AUTO_APPROVED_TOOLS, type ToolGroup } from "../../common/toolGroups.js";

export interface AppCall {
  sessionId: string;
  toolName: string;
  args: Record<string, unknown>;
}

export type AppCallParsed = { ok: true; value: AppCall } | { ok: false; error: string };

// A tool name is an identifier in every definition this app offers; anything else names none of them.
const TOOL_NAME = /^[A-Za-z]\w{0,63}$/;

export const isAppName = (name: unknown): name is string => typeof name === "string" && TOOL_NAME.test(name);

export function appCallRequest(body: unknown, isSessionId: (id: string) => boolean): AppCallParsed {
  if (!isRecord(body)) return { ok: false, error: "a JSON object is required" };
  const { sessionId, toolName } = body;
  const args = body.arguments ?? {};
  if (typeof sessionId !== "string" || !isSessionId(sessionId)) return { ok: false, error: "sessionId is not a session id" };
  if (!isAppName(toolName)) return { ok: false, error: "toolName is not a tool name" };
  if (!isRecord(args)) return { ok: false, error: "arguments must be a JSON object" };
  return { ok: true, value: { sessionId, toolName, args } };
}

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
