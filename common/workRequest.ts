// What the user writes into the Overview's request box (#4361).
import { isRecord } from "./isRecord.js";
import type { BundledSkillName } from "./bundledSkills.js";

export const MAX_REQUEST_CHARS = 8000;

/** Splits the request into issues and queues them. */
export const REQUEST_SKILL: BundledSkillName = "mulmoterminal-request";

/** The request as it is worked on, or null when there is nothing to work on, or too much. */
export function readRequestText(value: unknown): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  return text !== "" && text.length <= MAX_REQUEST_CHARS ? text : null;
}

/** What the server says became of a request. `waiting`: its session is there, but was not ready to be given the text, and is not
 *  given it any more. `unsure`: it was typed, and the agent has not said that it took it. */
const ANSWERS = ["sent", "refused", "waiting", "unsure"] as const;
export type RequestAnswer = (typeof ANSWERS)[number];

export const readRequestAnswer = (body: unknown): RequestAnswer | null => (isRecord(body) ? (ANSWERS.find((known) => known === body.answer) ?? null) : null);
