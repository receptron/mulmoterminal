// The chat's echo of what was just sent, until the transcript has it.
//
// A prompt sent while a turn runs is NOT written to Claude's transcript as a `user` record: it
// arrives as `queue-operation` / `attachment` records the view does not render (#1748,
// server/session/transcript/prompt-history.ts), and is absorbed into the running turn. So "the
// transcript changed" is no sign the message is in it, and an echo dropped then vanished a moment
// after it was sent. An echo is retired by the row it stands for appearing, or by the turn ending,
// after which nothing else will bring that row in.
import type { TranscriptTurn } from "../../common/transcriptView";
import type { AttentionStatus } from "./attentionStatus";

/** One sent message, shown until the transcript has it. */
export interface PendingEcho {
  text: string;
  /** How many user rows already read this way when it was sent, counting the echoes ahead of it
   *  with the same text — so a message sent twice is not retired by the first one's row, nor by
   *  the same words said earlier in the conversation. */
  seenBefore: number;
}

const sameText = (a: string, b: string): boolean => a.trim() === b.trim();

/** How many user rows in `turns` say `text`. */
export const userRowsSaying = (turns: readonly TranscriptTurn[], text: string): number =>
  turns.reduce((count, turn) => count + turn.rows.filter((row) => row.kind === "user" && sameText(row.text, text)).length, 0);

/** The echoes once `text` has been sent, as `turns` stood at that moment. */
export function withSent(echoes: readonly PendingEcho[], text: string, turns: readonly TranscriptTurn[]): PendingEcho[] {
  const ahead = echoes.filter((echo) => sameText(echo.text, text)).length;
  return [...echoes, { text, seenBefore: userRowsSaying(turns, text) + ahead }];
}

/** The echoes whose row the transcript does not hold yet. */
export const stillPending = (echoes: readonly PendingEcho[], turns: readonly TranscriptTurn[]): PendingEcho[] =>
  echoes.filter((echo) => userRowsSaying(turns, echo.text) <= echo.seenBefore);

const SETTLED: ReadonlySet<AttentionStatus> = new Set(["done", "idle"]);

/** A turn ended: the session moved from running or waiting to settled. A message absorbed into that
 *  turn will never get a row of its own, and one held for the next turn opens it with a row of its
 *  own, so no echo outlives this. A status that only moves between settled states is not an end. */
export const turnEnded = (before: AttentionStatus, now: AttentionStatus): boolean => SETTLED.has(now) && !SETTLED.has(before);
