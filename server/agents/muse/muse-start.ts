// Which process began a muse session. muse writes it near the top of the session's own log:
//   { payload: { kind: "route_facts", record: { pid, tmux_pane, … } }, recorded_at: <microseconds> }
// A resume adds another such record further down, so only the first one says who began it.
import { isRecord } from "../../../common/isRecord.js";
import { parseJsonRecord, readTranscriptHead } from "../transcript-head.js";

export interface MuseStart {
  pid: number;
  recordedAtMs: number;
}

const HEAD_BYTES = 64 * 1024;
const US_PER_MS = 1000;

export function museStartIn(head: string): MuseStart | null {
  const payloadOf = (event: Record<string, unknown> | null) => (isRecord(event?.payload) ? event.payload : null);
  const first = head
    .split("\n")
    .map(parseJsonRecord)
    .find((event) => payloadOf(event)?.kind === "route_facts");
  const facts = payloadOf(first ?? null)?.record;
  if (!isRecord(facts) || typeof facts.pid !== "number" || typeof first?.recorded_at !== "number" || !Number.isFinite(first.recorded_at)) return null;
  return { pid: facts.pid, recordedAtMs: first.recorded_at / US_PER_MS };
}

/** Null when the log names no process (a muse that does not write it, or not yet), undefined when it cannot be read. */
export async function readMuseStart(log: string): Promise<MuseStart | null | undefined> {
  const read = await readTranscriptHead(log, HEAD_BYTES);
  return read === null ? undefined : museStartIn(read.head);
}
