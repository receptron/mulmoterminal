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
import { keyedTurns } from "./chatTurnKeys";

/** Where a page ended: its newest turn and how many user rows that turn had. Rows after it are new.
 *  A place rather than a count of matching rows, because the host evicts whole turns from the front
 *  and an older row with the same words can leave the page at the moment the new one arrives (#4194). */
export interface PageMark {
  turnKey: string;
  userRows: number;
}

/** One sent message, shown until the transcript has it. */
export interface PendingEcho {
  text: string;
  /** The end of the page on screen when this was sent; null when nothing had been said. */
  mark: PageMark | null;
  /** Echoes with the same text ahead of this one: their rows come first, so a message sent twice is
   *  not retired by the first one's row. */
  ahead: number;
  /** The newest transcript read that had STARTED when this was sent. A page from that read or an
   *  older one was asked for before the message existed, so it only says what was already there. */
  lastReadBefore: number;
}

const sameText = (a: string, b: string): boolean => a.trim() === b.trim();
const userRows = (turn: TranscriptTurn): string[] => turn.rows.filter((row) => row.kind === "user").map((row) => row.text);

/** The end of `turns`, or null for an empty page. */
export function pageMarkOf(turns: readonly TranscriptTurn[]): PageMark | null {
  const newest = keyedTurns(turns).at(-1);
  return newest ? { turnKey: newest.key, userRows: userRows(newest.turn).length } : null;
}

/** How many user rows in `turns` say `text` after `mark`. A mark whose turn is no longer on the page
 *  was evicted from the front, so every turn left came after it. */
export function userRowsSayingAfter(turns: readonly TranscriptTurn[], mark: PageMark | null, text: string): number {
  const keyed = keyedTurns(turns);
  const at = mark === null ? -1 : keyed.findIndex((each) => each.key === mark.turnKey);
  return keyed.reduce((count, { turn }, index) => {
    if (index < at) return count;
    const fresh = index === at && mark !== null ? userRows(turn).slice(mark.userRows) : userRows(turn);
    return count + fresh.filter((said) => sameText(said, text)).length;
  }, 0);
}

/** The later of `mark` and the end of `turns`. A page asked for before the send can be older than the
 *  screen was, so a mark whose turn that page does not hold stays where it is. */
function laterMark(mark: PageMark | null, turns: readonly TranscriptTurn[]): PageMark | null {
  const end = pageMarkOf(turns);
  if (mark === null || end === null) return end ?? mark;
  const keyed = keyedTurns(turns);
  const at = keyed.findIndex((each) => each.key === mark.turnKey);
  if (at === -1) return mark;
  return at < keyed.length - 1 ? end : { turnKey: mark.turnKey, userRows: Math.max(mark.userRows, end.userRows) };
}

const sameTextIn = (echoes: readonly PendingEcho[], text: string): number => echoes.filter((echo) => sameText(echo.text, text)).length;

/** The echoes once `text` has been sent, with `turns` on screen and `lastRead` the newest read started. */
export function withSent(echoes: readonly PendingEcho[], text: string, turns: readonly TranscriptTurn[], lastRead: number): PendingEcho[] {
  return [...echoes, { text, mark: pageMarkOf(turns), ahead: sameTextIn(echoes, text), lastReadBefore: lastRead }];
}

/** The echoes a page from read number `read` leaves standing. A page asked for before an echo was
 *  sent cannot retire it: it only moves the echo's mark to what that page already held. */
export const stillPending = (echoes: readonly PendingEcho[], turns: readonly TranscriptTurn[], read: number): PendingEcho[] =>
  echoes.flatMap((echo, index) => {
    if (read > echo.lastReadBefore) return userRowsSayingAfter(turns, echo.mark, echo.text) > echo.ahead ? [] : [echo];
    const mark = laterMark(echo.mark, turns);
    return [{ ...echo, mark, ahead: mark === echo.mark ? echo.ahead : sameTextIn(echoes.slice(0, index), echo.text) }];
  });

const SETTLED: ReadonlySet<AttentionStatus> = new Set(["done", "idle"]);

/** A turn ended: the session moved from running or waiting to settled. A message absorbed into that
 *  turn has its row by then if it is ever getting one, and one held for the next turn opens it with a
 *  row of its own, so no echo outlives this. A status that only moves between settled states is not an end. */
export const turnEnded = (before: AttentionStatus, now: AttentionStatus): boolean => SETTLED.has(now) && !SETTLED.has(before);
