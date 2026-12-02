// Which turn is which, across two reads of the newest page.
//
// A turn's POSITION is not its identity: the host's line budget evicts whole turns from the front
// (transcript-view.ts), so the turn at index 0 of one read is a different turn in the next, and
// anything remembered by index — a tool block the reader opened — moves onto a neighbour. The wire
// carries no record id, so a turn is named by what does not change between reads: when it began
// (`at`, the boundary record's own timestamp) and the head of the prompt that opened it. The head
// only, because the byte cap may clip a huge newest turn's text, and the clip lands at its end.
import type { TranscriptTurn } from "../../common/transcriptView";

/** How much of a turn's first row names it. Past this, two prompts that began at the same instant
 *  are taken as the same turn. */
export const TURN_ID_TEXT_CHARS = 120;

/** What names a turn wherever it is read: when it began and the head of its prompt. Two turns can
 *  share one only on an agent that reports no `at` and was sent the same prompt twice. */
export const turnIdOf = (turn: TranscriptTurn): string => JSON.stringify([turn.at, (turn.rows[0]?.text ?? "").slice(0, TURN_ID_TEXT_CHARS)]);

export interface KeyedTurn {
  key: string;
  turn: TranscriptTurn;
}

/** Each turn with a key unique within `turns`.
 *
 *  Two turns can share a base id only on an agent that reports no `at` (grok, cursor) and was sent
 *  the same prompt twice; the repeats are told apart by their order. That order is counted from the
 *  front, so evicting the older of such a pair renames the newer — accepted, as the one case where
 *  nothing on the wire can tell the two apart. */
export function keyedTurns(turns: readonly TranscriptTurn[]): KeyedTurn[] {
  const seen = new Map<string, number>();
  return turns.map((turn) => {
    const base = turnIdOf(turn);
    const repeat = seen.get(base) ?? 0;
    seen.set(base, repeat + 1);
    return { key: JSON.stringify([base, repeat]), turn };
  });
}

/** A block's key: its turn's identity and its place in that turn. Rows are only ever appended to a
 *  turn, so a block's place in it does not move. */
export const blockKey = (turnKey: string, blockIndex: number): string => JSON.stringify([turnKey, blockIndex]);

/** When a turn began, ms since the epoch; null for no turn, or one whose agent reports no time. */
export function startedAtOf(turn: TranscriptTurn | undefined): number | null {
  const began = Date.parse(turn?.at ?? "");
  return Number.isFinite(began) ? began : null;
}
