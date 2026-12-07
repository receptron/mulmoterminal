// What to do about one remote host's phone link, from its GET /api/remote-host/status answer (#3897). Pure.
//
// Mirrors the browser's own self-heal: a connected link is left alone, and so is one the remote is
// re-subscribing by itself, since replaying the session then tears down a link that is healing. An
// answer that is not a status at all is not a reason to send the session anywhere.
import { isRecord } from "../../../common/isRecord.js";

export type PhoneLinkStep = "reconnect" | "already" | "reconnecting" | "unreadable";

export function phoneLinkStep(statusAnswer: unknown): PhoneLinkStep {
  if (!isRecord(statusAnswer) || !isRecord(statusAnswer.status) || typeof statusAnswer.status.connected !== "boolean") return "unreadable";
  if (statusAnswer.status.connected) return "already";
  return isRecord(statusAnswer.health) && statusAnswer.health.state === "reconnecting" ? "reconnecting" : "reconnect";
}
