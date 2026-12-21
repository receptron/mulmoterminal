// The chat's echo of what was just sent, until the transcript has it.
//
// A prompt sent while a turn runs is NOT written to Claude's transcript as a `user` record: it
// arrives as `queue-operation` / `attachment` records (#1748, server/session/transcript/prompt-history.ts)
// and is absorbed into the running turn. The view renders the human `queued_command` attachment as a
// user row once Claude takes the message in, which can be well after the send, and agents other than
// claude write no such row at all. So "the transcript changed" is no sign the message is in it, and an
// echo dropped then vanished a moment after it was sent. An echo is retired by the row it stands for
// appearing, or by the turn ending.
import type { TranscriptTurn } from "../../common/transcriptView";
import type { AttentionStatus } from "./attentionStatus";

/** One sent message, shown until the transcript has it. */
export interface PendingEcho {
  text: string;
  /** How many user rows already read this way when it was sent, counting the echoes ahead of it
   *  with the same text — so a message sent twice is not retired by the first one's row, nor by
   *  the same words said earlier in the conversation. */
  seenBefore: number;
  /** The newest transcript read that had STARTED when this was sent. A page from that read or an
   *  older one was asked for before the message existed, so it only says what was already there. */
  lastReadBefore: number;
}

const sameText = (a: string, b: string): boolean => a.trim() === b.trim();

/** How many user rows in `turns` say `text`. */
export const userRowsSaying = (turns: readonly TranscriptTurn[], text: string): number =>
  turns.reduce((count, turn) => count + turn.rows.filter((row) => row.kind === "user" && sameText(row.text, text)).length, 0);

const sameTextIn = (echoes: readonly PendingEcho[], text: string): number => echoes.filter((echo) => sameText(echo.text, text)).length;

/** The echoes once `text` has been sent, with `turns` on screen and `lastRead` the newest read started. */
export function withSent(echoes: readonly PendingEcho[], text: string, turns: readonly TranscriptTurn[], lastRead: number): PendingEcho[] {
  return [...echoes, { text, seenBefore: userRowsSaying(turns, text) + sameTextIn(echoes, text), lastReadBefore: lastRead }];
}

/** The echoes a page from read number `read` leaves standing. A page asked for before an echo was
 *  sent cannot retire it: what is on screen at the send can be older than a read still on its way,
 *  so such a page only raises the echo's baseline to what it already held. */
export const stillPending = (echoes: readonly PendingEcho[], turns: readonly TranscriptTurn[], read: number): PendingEcho[] =>
  echoes.flatMap((echo, index) => {
    const said = userRowsSaying(turns, echo.text);
    if (read > echo.lastReadBefore) return said > echo.seenBefore ? [] : [echo];
    const baseline = said + sameTextIn(echoes.slice(0, index), echo.text);
    return [{ ...echo, seenBefore: Math.max(echo.seenBefore, baseline) }];
  });

const SETTLED: ReadonlySet<AttentionStatus> = new Set(["done", "idle"]);

/** A turn ended: the session moved from running or waiting to settled. A message absorbed into that
 *  turn has its row by then if it is ever getting one, and one held for the next turn opens it with a
 *  row of its own, so no echo outlives this. A status that only moves between settled states is not an end. */
export const turnEnded = (before: AttentionStatus, now: AttentionStatus): boolean => SETTLED.has(now) && !SETTLED.has(before);
