// What the agent is told when the dispatch route refuses a call. The route answers a refusal with
// `{ error }`, the plugin's own words, and those are what the agent can act on.
import { isRecord } from "../../common/isRecord.js";
import { clipMessage } from "../../common/roomMessage.js";

// A plugin may quote its input in an error; the agent needs the sentence, not the whole of it.
export const MAX_REASON_CHARS = 4000;

export function refusalReason(body: unknown): string | null {
  const reason = isRecord(body) && typeof body.error === "string" ? body.error.trim() : "";
  return reason === "" ? null : clipMessage(reason, MAX_REASON_CHARS);
}

export const dispatchFailure = (url: string, status: number, reason: string | null): string =>
  reason === null ? `${url} responded ${status}` : `${url} responded ${status}: ${reason}`;
