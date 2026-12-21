// Which of Claude Code's records says a turn was interrupted — decided by what WROTE the record, not by
// what its text looks like. Claude Code writes the marker as a user record holding a list of exactly
// one text block and no `promptSource`. A prompt someone submits carries `promptSource` (and a typed
// one is a plain string, or a list carrying an image), and a message typed mid-turn is a
// `queued_command` attachment. So a submitted "[Request interrupted by user]" is never taken for the
// real thing (#4195).
import { isRecord } from "../../../common/isRecord.js";
import { isSubmitted } from "./turn-boundary.js";

/** The two forms Claude Code writes, whole: prose that only starts with these words is not one. */
const INTERRUPTION_TEXT = /^\[Request interrupted by user( for tool use)?\]$/;

/** The marker `record` carries, trimmed, when Claude Code wrote it as an interruption; null otherwise. */
export function interruptionText(record: Record<string, unknown>): string | null {
  if (record.type !== "user" || isSubmitted(record) || !isRecord(record.message)) return null;
  const content = record.message.content;
  if (!Array.isArray(content) || content.length !== 1) return null;
  const block: unknown = content[0];
  if (!isRecord(block) || block.type !== "text" || typeof block.text !== "string") return null;
  const text = block.text.trim();
  return INTERRUPTION_TEXT.test(text) ? text : null;
}
