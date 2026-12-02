// The part of a conversation ABOVE the chat's newest page.
//
// The chat follows: every read replaces the newest page, which the host cuts to a line budget by
// dropping whole turns from the front (transcript-view.ts). Scrolling up asks for the page before
// it, as the conversation pane does — but that pane is a snapshot, and here the newest page keeps
// moving under what was fetched. Two things follow, and both are decided in this file so they can be
// tested without a component:
//
//   - once a reader has walked back, a turn the newest page drops is KEPT, above that page. Dropping
//     it would leave a hole between what was fetched and what is followed;
//   - until then nothing is kept, and the cursor simply follows the newest page's own. A chat left
//     open all day holds one page, as it did before.
import type { TranscriptTurn, TranscriptView } from "../../common/transcriptView";
import { turnIdOf } from "./chatTurnKeys";

export interface EarlierTurns {
  /** The turns above the newest page, oldest first: the pages fetched, then the turns that page has
   *  dropped since. */
  held: readonly TranscriptTurn[];
  /** Asks for the page above everything held (or above the newest page, when nothing is). Null at
   *  the head of what can be read. */
  cursor: string | null;
  /** An older page has been asked for. From then the cursor is the walk's own and no longer follows
   *  the newest page: that page's cursor moves forward as turns are dropped, and adopting it would
   *  skip them. */
  walked: boolean;
  /** The status other than `ok` that ended the walk, or null. */
  endedBy: TranscriptView["status"] | null;
  /** The walk ended because a read failed, which is not the head of the conversation. */
  failed: boolean;
}

/** Nothing held, following the newest page's cursor. */
export const following = (cursor: string | null): EarlierTurns => ({ held: [], cursor, walked: false, endedBy: null, failed: false });

/** How many held turns a reader AT THE BOTTOM is left with before they are let go. Someone reading
 *  the newest message is not reading what is hundreds of turns above it, and each is a rendered
 *  block; scrolling up fetches them again. Never applied to a reader who is up there. */
export const HELD_TURNS_MAX = 200;

/** `later` is the turn `earlier` was, read again. Rows are only ever added to a turn, and the one
 *  being written may have grown, so the rows `earlier` had are looked for at the head of `later`.
 *
 *  A turn that reports when it began is named by that (chatTurnKeys.ts) and nothing more is asked.
 *  One that does not — cursor and grok report no time — is named by its prompt alone, which
 *  "continue" said twice shares; there what followed the prompt is compared too. Two such turns
 *  with the same prompt AND the same rows cannot be told apart by anything on the wire. */
function sameTurn(earlier: TranscriptTurn, later: TranscriptTurn): boolean {
  if (turnIdOf(earlier) !== turnIdOf(later)) return false;
  if (earlier.at !== null) return true;
  return earlier.rows.every((row, index) => {
    const other = later.rows[index];
    if (other === undefined || other.kind !== row.kind) return false;
    return index === earlier.rows.length - 1 ? other.text.startsWith(row.text) : other.text === row.text;
  });
}

/** `shown` and `next` are the same turns for as far as both go, and that is at least one turn.
 *  Compared in ORDER: a turn found somewhere on the other page is not evidence of anything on an
 *  agent that reports no time. */
function sameRun(shown: readonly TranscriptTurn[], next: readonly TranscriptTurn[]): boolean {
  const length = Math.min(shown.length, next.length);
  return (
    length > 0 &&
    shown.slice(0, length).every((turn, index) => {
      const other = next[index];
      return other !== undefined && sameTurn(turn, other);
    })
  );
}

/** How the newest page moved from `shown` to `next`: the count of turns it dropped from its front
 *  (zero when it only grew at its end), the count it GAINED there as a negative number, or null when
 *  the two do not join — a different conversation (`/clear`, another session's page) or a jump too
 *  far to follow. The smallest move that fits is taken. */
function pageMove(shown: readonly TranscriptTurn[], next: readonly TranscriptTurn[]): number | null {
  if (shown.length === 0) return 0;
  const dropped = shown.findIndex((_, from) => sameRun(shown.slice(from), next));
  if (dropped !== -1) return dropped;
  const gained = next.findIndex((_, from) => from > 0 && sameRun(shown, next.slice(from)));
  return gained === -1 ? null : -gained;
}

/** `held` without the turns at its end that `gained` — the turns a page took on at its front —
 *  carries too. Both end just above the same turn, so they are compared from that end. */
function withoutCarried(held: readonly TranscriptTurn[], gained: readonly TranscriptTurn[]): readonly TranscriptTurn[] {
  const fromEnd = (turns: readonly TranscriptTurn[], back: number) => turns[turns.length - 1 - back];
  let carried = 0;
  while (carried < Math.min(held.length, gained.length)) {
    const mine = fromEnd(held, carried);
    const theirs = fromEnd(gained, carried);
    if (!mine || !theirs || !sameTurn(mine, theirs)) break;
    carried += 1;
  }
  return carried === 0 ? held : held.slice(0, held.length - carried);
}

/** What is held once the newest page `shown` is replaced by `next`, whose own cursor is `older`.
 *
 *  The page's first turn does not only move forward. The host widens its read when the window it
 *  took holds no turn boundary (transcript-view-read.ts), so a page can come back reaching further
 *  UP than the one before it and carry turns that were fetched as an older page. Those are let go
 *  from what is held: the page has them now, and holding them too would draw them twice. */
export function withNewestPage(
  earlier: EarlierTurns,
  shown: readonly TranscriptTurn[],
  next: readonly TranscriptTurn[],
  older: string | null,
  atBottom: boolean,
): EarlierTurns {
  if (!earlier.walked) return following(older);
  const move = pageMove(shown, next);
  if (move === null) return following(older);
  if (move === 0) return earlier;
  const held = move > 0 ? [...earlier.held, ...shown.slice(0, move)] : withoutCarried(earlier.held, next.slice(0, -move));
  // Nothing left above the page: the walk's cursor now points inside it, and the page's own is the
  // one that asks for what is above. Said as a return to following so that a page still on its way
  // for the walk's cursor is dropped too (chatEarlierTurns.ts) — it would bring turns the page has.
  if (held.length === 0 || (atBottom && held.length > HELD_TURNS_MAX)) return following(older);
  return { ...earlier, held };
}

/** Whether a reader who has come back to the bottom is holding more than they are left with. */
export const holdsTooMany = (earlier: EarlierTurns): boolean => earlier.held.length > HELD_TURNS_MAX;

/** An older page is being asked for. */
export const walking = (earlier: EarlierTurns): EarlierTurns => (earlier.walked ? earlier : { ...earlier, walked: true });

/** The page above everything held has arrived. Any status but `ok` ends the walk and is kept, so
 *  the head can say which. */
export function withOlderPage(
  earlier: EarlierTurns,
  page: { status: TranscriptView["status"]; turns: readonly TranscriptTurn[]; older: string | null },
): EarlierTurns {
  const readable = page.status === "ok";
  return { ...earlier, held: [...page.turns, ...earlier.held], cursor: readable ? page.older : null, endedBy: readable ? null : page.status };
}

/** The read for the page above failed: stop asking rather than retry on every scroll. */
export const withOlderFailed = (earlier: EarlierTurns): EarlierTurns => ({ ...earlier, cursor: null, failed: true });

/** Nothing can be above what is on screen: the newest page reaches the head of the conversation,
 *  or a walk back got there. Not so when the walk ended some other way. */
export const reachesStart = (earlier: EarlierTurns): boolean => earlier.cursor === null && !earlier.failed && earlier.endedBy === null;

export type HeadKind = "failed" | "tooLarge" | "cleared" | "start" | "none";

/** What the top of the conversation says, once a walk has ended. Null while there is more to fetch,
 *  and for a conversation nobody walked back in: a short chat does not need its start pointed out. */
export function headOf(earlier: EarlierTurns): HeadKind | null {
  if (!earlier.walked || earlier.cursor !== null) return null;
  if (earlier.failed) return "failed";
  if (earlier.endedBy === null) return "start";
  if (earlier.endedBy === "too-large") return "tooLarge";
  return earlier.endedBy === "cleared" ? "cleared" : "none";
}
