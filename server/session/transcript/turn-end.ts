// Whether a Claude transcript says that its last turn is over (#4230): asked when the hook that would have said so was
// sent while no server listened. Pure.
import { isRecord } from "../../../common/isRecord.js";
import { interruptionText } from "./interruption-record.js";

export interface TurnEnd {
  atMs: number;
  /** Agents it left running in the background. Shells are not counted by Claude Code here. */
  backgroundAgents: number;
}

// Written after the turn's Stop hooks: the first when they have run, the second always but for a setting that hides it.
const ENDS_TURN: ReadonlySet<unknown> = new Set(["stop_hook_summary", "turn_duration"]);

const isTurnEnd = (record: Record<string, unknown>): boolean =>
  (record.type === "system" && ENDS_TURN.has(record.subtype)) || interruptionText(record) !== null;

const isConversation = (record: Record<string, unknown>): boolean => (record.type === "user" || record.type === "assistant") && isRecord(record.message);

const countOf = (value: unknown): number => (typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0);

/** The end of the last turn, or null when the last thing said was said in a turn still open, or nothing says. */
export function lastTurnEnd(records: readonly Record<string, unknown>[]): TurnEnd | null {
  const last = records.findLast((record) => record.isSidechain !== true && (isTurnEnd(record) || isConversation(record)));
  if (last === undefined || !isTurnEnd(last)) return null;
  const atMs = typeof last.timestamp === "string" ? Date.parse(last.timestamp) : NaN;
  return Number.isNaN(atMs) ? null : { atMs, backgroundAgents: countOf(last.pendingBackgroundAgentCount) };
}
