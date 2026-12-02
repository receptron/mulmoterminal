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
import { keyedTurns } from "./chatTurnKeys";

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

const keysOf = (turns: readonly TranscriptTurn[]): string[] => keyedTurns(turns).map(({ key }) => key);

/** The turns of `shown` the page `next` no longer carries, or null when the two pages share no turn
 *  — which is a different conversation (`/clear`, another session's page) or a jump too far to join. */
function leftBehind(shown: readonly TranscriptTurn[], carried: ReadonlySet<string>): TranscriptTurn[] | null {
  if (shown.length === 0) return [];
  const firstCarried = keysOf(shown).findIndex((key) => carried.has(key));
  return firstCarried === -1 ? null : shown.slice(0, firstCarried);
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
  const nextKeys = keysOf(next);
  const carried = new Set(nextKeys);
  const left = leftBehind(shown, carried);
  if (left === null) return following(older);
  const before = [...earlier.held, ...left];
  const keys = keysOf(before);
  const held = before.filter((_, index) => !carried.has(keys[index] ?? ""));
  // The page gained turns at its front: the one that was first on it no longer is.
  const firstShown = keysOf(shown)[0];
  const widened = firstShown !== undefined && carried.has(firstShown) && nextKeys[0] !== firstShown;
  if (!widened && left.length === 0 && held.length === earlier.held.length) return earlier;
  // Nothing left above the page: the walk's cursor now points inside it, and the page's own is the
  // one that asks for what is above. Said as a return to following so that a page still on its way
  // for the walk's cursor is dropped too (chatEarlierTurns.ts) — it would bring turns the page has.
  if (held.length === 0 || (atBottom && held.length > HELD_TURNS_MAX)) return following(older);
  return { ...earlier, held };
}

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
