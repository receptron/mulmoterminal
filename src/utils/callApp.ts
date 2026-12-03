// Calls an app for a session through `/api/apps/call` (#3741) — the route `mulmoterminal app` uses,
// so the session's restriction and the refused tools hold, and the card reaches the cell's Canvas
// the way an agent's does. The Apps list and the file tree's "Open in <app>" (#3838) both go here.
import { isRecord } from "../../common/isRecord";
import { isUnknownArray } from "../../common/isUnknownArray";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout } from "./fetchWithTimeout";

// An app can take a while to draw (a generated image); the route answers when it has.
const CALL_TIMEOUT_MS = 120_000;

export const routeErrorOf = (body: Record<string, unknown>, status: number): string => (typeof body.error === "string" ? body.error : `HTTP ${status}`);

const textOf = (body: Record<string, unknown>): string =>
  (isUnknownArray(body.content) ? body.content : []).flatMap((part) => (isRecord(part) && typeof part.text === "string" ? [part.text] : [])).join("\n");

/** Resolves once the app has answered; rejects with the route's reason, or the app's own when it reports an error. */
export async function callApp(sessionId: string, appName: string, args: Record<string, unknown>): Promise<void> {
  const res = await fetchWithTimeout(
    "/api/apps/call",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, toolName: appName, arguments: args }),
    },
    CALL_TIMEOUT_MS,
  );
  const body = await jsonBody(res);
  if (!res.ok) throw new Error(routeErrorOf(body, res.status));
  if (body.isError === true) throw new Error(textOf(body) || appName);
}
