// A muse session, folded into the same turns the phone and the Conversation pane read for the other
// agents (#3375).
//
// THE RECORD SHAPE is the one the last-turn reader measured (muse-last-turn.ts, muse 1.4.25): a
// `session.jsonl` of events, where what a turn says is a `runtime.session` record of kind "run":
//
//   started                         prompt "…"                        opens a turn
//   assistant_message_committed     text "…"                          prose (preambles included)
//   assistant_tool_calls_committed  tool_calls [{name, args}]          one call row per call
//   tool_result_batch_committed     results [{tool_call_index, text}]  one tool row per result
//   terminal                        terminal "completed" | "cancelled"
//
// Everything else in the log is muse's own bookkeeping — task scheduling, model configuration,
// usage, reasoning traces — and most of a turn's records are that. So unlike grok's reader, an event
// this reader does not know renders NOTHING rather than an `unknown` row: here the unknown is the
// common case, and showing it would bury the conversation.
import { isRecord } from "../../../common/isRecord.js";
import { readString } from "../../../common/readString.js";
import { museRunEvent } from "../../agents/muse/muse-last-turn.js";
import { type TranscriptScan, foldTurnRecord, toolCallRow, toolResultRow, unknownRow } from "./transcript-view.js";
import type { TranscriptRow } from "../../../common/transcriptView.js";

const MICROSECONDS_PER_MS = 1000;

/** When a record was written: muse records microseconds since the epoch. */
export function museRecordedAt(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const date = new Date(value / MICROSECONDS_PER_MS);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const callRow = (call: unknown): TranscriptRow => (isRecord(call) ? toolCallRow(readString(call.name), readString(call.args).trim()) : unknownRow(call));

function resultRows(result: unknown): TranscriptRow[] {
  if (!isRecord(result)) return [unknownRow(result)];
  const output = readString(result.text).trim();
  return output === "" ? [] : [toolResultRow(output)];
}

/** A list's rows; nothing for a missing list, and one `unknown` row for any other value. */
const listRows = (value: unknown, rowsOf: (item: unknown) => TranscriptRow[]): TranscriptRow[] => {
  if (value === undefined) return [];
  return Array.isArray(value) ? value.flatMap(rowsOf) : [unknownRow(value)];
};

/** One turn event, rendered. */
export function renderMuseEvent(event: Record<string, unknown>): TranscriptRow[] {
  if (event.kind === "assistant_message_committed") {
    const text = readString(event.text).trim();
    return text === "" ? [] : [{ kind: "assistant", text }];
  }
  if (event.kind === "assistant_tool_calls_committed") return listRows(event.tool_calls, (call) => [callRow(call)]);
  if (event.kind === "tool_result_batch_committed") return listRows(event.results, resultRows);
  return [];
}

/** The prompt a `started` event opens a turn with, or null. */
export function museTurnPrompt(event: Record<string, unknown>): string | null {
  return event.kind === "started" ? readString(event.prompt).trim() || null : null;
}

/** The fold for one scan. Stateless: muse writes each prompt once, in its run's `started`. */
export function createMuseFold(scan: TranscriptScan): (record: Record<string, unknown>) => void {
  return (record) => {
    const runEvent = museRunEvent(record);
    if (runEvent === null) return;
    const prompt = museTurnPrompt(runEvent.event);
    foldTurnRecord(scan, {
      prompt,
      at: prompt === null ? null : museRecordedAt(record.recorded_at),
      // A `started` event renders nothing itself; foldTurnRecord makes the prompt the turn's first row.
      rows: renderMuseEvent(runEvent.event),
    });
  };
}
