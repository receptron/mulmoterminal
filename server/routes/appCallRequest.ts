// The body `POST /api/apps/call` accepts (#3741): which session's Canvas, which app, and its arguments.
import { isRecord } from "../../common/isRecord.js";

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
