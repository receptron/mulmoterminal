// The last completed exchange of a muse session — what a handoff carries to another cell and what a
// round-table seat contributes (capability matrix row 12).
//
// THE RECORD SHAPE, measured on a live muse 1.4.25 session (a preamble turn, a step-by-step turn
// with commentaries and a shell command, a turn cancelled while the model was thinking).
// `session.jsonl` appends one event per line; everything a turn says is a `runtime.session` record
// whose payload is `{kind: "run", run_id, event}`, and the run id ties a turn's events together:
//
//   started                         prompt "…"                       exactly what the user typed
//   assistant_message_committed     text "I will read…", phase "commentary"
//   assistant_tool_calls_committed  tool_calls [...]                 so the message above was a preamble
//   assistant_message_committed     text "…", no phase               the answer that ends the turn
//   terminal                        terminal "completed" | "cancelled"
//
// A preamble is recognised twice over: muse labels it `commentary`, and tool calls follow it in the
// same run. A cancelled run ends `terminal: "cancelled"` and is not quoted, whatever it had said —
// the reader falls back to the run before, as the other agents' readers do.
import { isRecord } from "../../../common/isRecord.js";
import { readString } from "../../../common/readString.js";
import { EMPTY_TURN, type LastTurn } from "../../session/transcript/last-turn.js";
import { hasToolList } from "../../session/transcript/exchange-fold.js";

type LogRecord = Record<string, unknown>;

interface MuseRun {
  prompt: string | null;
  /** The newest message, while nothing after it in the run says it was a preamble. */
  candidate: string | null;
  outcome: string | null;
}

export interface MuseRunEvent {
  runId: string;
  event: LogRecord;
}

/** The run id and event of a turn's record, or null for every other record in the log — task
 *  bookkeeping included, which reuses the run id and the event kinds. */
export const museRunEvent = (record: LogRecord): MuseRunEvent | null => {
  if (record.payload_type !== "runtime.session" || !isRecord(record.payload)) return null;
  const { kind, run_id: runId, event } = record.payload;
  if (kind !== "run" || !isRecord(event)) return null;
  const id = readString(runId);
  return id ? { runId: id, event } : null;
};

// Absent or "final_answer" is an answer; "commentary" is a preamble, and a phase this reader has not
// seen is not trusted as either.
const ANSWER_PHASES: ReadonlySet<unknown> = new Set([undefined, "final_answer"]);

/** The text of a message that may end the turn, or null. */
export function museAnswerText(event: LogRecord): string | null {
  if (event.kind !== "assistant_message_committed" || !ANSWER_PHASES.has(event.phase)) return null;
  return readString(event.text).trim() || null;
}

/** Tool calls committed after a message make that message a preamble. A missing or empty list is
 *  no calls, as for the other agents (`hasToolList`); any other value is not trusted as none. */
const callsTools = (event: LogRecord): boolean => event.kind === "assistant_tool_calls_committed" && hasToolList(event.tool_calls);

const NEW_RUN: MuseRun = { prompt: null, candidate: null, outcome: null };

function applyEvent(run: MuseRun, event: LogRecord): MuseRun {
  if (event.kind === "started") return { ...run, prompt: readString(event.prompt) || null };
  if (event.kind === "terminal") return { ...run, outcome: readString(event.terminal) || null };
  if (callsTools(event)) return { ...run, candidate: null };
  if (event.kind !== "assistant_message_committed") return run;
  return { ...run, candidate: museAnswerText(event) };
}

/** Each turn in the order it began, folded from its own events however they interleave. */
function foldRuns(records: readonly LogRecord[]): MuseRun[] {
  const runs = new Map<string, MuseRun>();
  records.forEach((record) => {
    const runEvent = museRunEvent(record);
    if (runEvent) runs.set(runEvent.runId, applyEvent(runs.get(runEvent.runId) ?? NEW_RUN, runEvent.event));
  });
  return [...runs.values()];
}

/** The last COMPLETE exchange: a run that ended `completed` with an answer. A run still going, or
 *  one cancelled, falls back to the previous complete one. */
export function museLastTurnFromRecords(records: readonly LogRecord[]): LastTurn {
  const complete = foldRuns(records).filter((run) => run.outcome === "completed" && run.candidate !== null);
  const last = complete.at(-1);
  return last ? { prompt: last.prompt, reply: last.candidate } : EMPTY_TURN;
}
