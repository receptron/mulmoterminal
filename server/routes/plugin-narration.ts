// How a route the host answers itself reports a failure it can explain.
//
// As HTTP 200 carrying a `message`, not as a status the client reads as an error: the call is then a
// completed one whose text the agent reads and can act on. A non-2xx is a FAILED call: the GUI MCP
// broker throws it, with the body's `{ error }` as the reason (server/mcp/dispatch-failure.ts), and
// the call history records it as failed. That is what the catch-all for plugins answers when a
// plugin refuses its arguments; it is not a case to turn into a 200.
//
// Each route keeps its own wording, since that sentence is what the agent reads; only the
// rule for reading an upstream router's error is shared, and it lives here because it is the
// part with a decision in it (#548).
import { isRecord } from "../../common/isRecord.js";

// The routers 4xx their domain errors as `{ error }` — prefer that sentence, which names the
// actual problem, over anything this side could invent. The status-only fallback covers a
// body that is missing, not an object, shaped some other way, OR carrying an EMPTY error
// string (which would otherwise narrate as blank — read by the agent as a bare "Done").
export function upstreamFailureMessage(status: number, body: unknown, fallback: string): string {
  const error = isRecord(body) && typeof body.error === "string" ? body.error.trim() : "";
  return error ? error : `${fallback} (HTTP ${status})`;
}
