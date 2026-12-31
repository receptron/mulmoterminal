// What the agent is told when the dispatch route refuses a call. The route answers a refusal with
// `{ error }`, the plugin's own words, and those are what the agent can act on.
import { isRecord } from "../../common/isRecord.js";
import { clipMessage } from "../../common/roomMessage.js";

// A plugin may quote its input in an error; the agent needs the sentence, not the whole of it. The
// reason is cut before its artifact paths are written out, which lengthens it, and the result again;
// the difference leaves room for the line that says where `artifacts/` is.
export const MAX_REASON_CHARS = 2000;
export const MAX_TOLD_CHARS = 4000;

// clipMessage counts code points and builds an array of them, so it is handed no more than it can
// need: a code point is at most two units, and one more unit shows that something was cut.
const clipReason = (reason: string): string => clipMessage(reason.slice(0, 2 * MAX_REASON_CHARS + 1), MAX_REASON_CHARS);

export function refusalReason(body: unknown): string | null {
  const reason = isRecord(body) && typeof body.error === "string" ? body.error.trim() : "";
  return reason === "" ? null : clipReason(reason);
}

export const dispatchFailure = (url: string, status: number, told: string | null): string =>
  told === null ? `${url} responded ${status}` : `${url} responded ${status}: ${clipMessage(told, MAX_TOLD_CHARS)}`;
