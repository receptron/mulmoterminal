// What the user writes into the Overview's request box (#4361).
import type { BundledSkillName } from "./bundledSkills.js";

export const MAX_REQUEST_CHARS = 8000;

/** Splits the request into issues and queues them. */
export const REQUEST_SKILL: BundledSkillName = "mulmoterminal-request";

/** The request as it is worked on, or null when there is nothing to work on, or too much. */
export function readRequestText(value: unknown): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  return text !== "" && text.length <= MAX_REQUEST_CHARS ? text : null;
}
