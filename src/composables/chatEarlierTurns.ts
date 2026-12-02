// Fetching the turns above the chat's newest page, and keeping the reader where they were.
//
// The rules about WHAT is held are in components/chatEarlier.ts. This is the part that needs a
// scroller and a network: ask for the page above when the reader nears the top, put it there
// without moving the line they are on, and fill a view that opened on a page too short to read.
import { computed, nextTick, ref, shallowRef, type Ref, type ShallowRef } from "vue";
import type { TranscriptTurn } from "../../common/transcriptView";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { jsonBody } from "../jsonBody";
import { readPage, type ChatPage } from "../components/chatPage";
import { transcriptPath } from "../components/remoteCell";
import {
  following,
  headOf,
  holdsTooMany,
  reachesStart,
  walking,
  withNewestPage,
  withOlderFailed,
  withOlderPage,
  type EarlierTurns,
  type HeadKind,
} from "../components/chatEarlier";

/** How close to the top counts as "show me earlier". Asked before the very top, so the turns are
 *  there by the time the reader would have run out. The conversation pane's distance. */
export const LOAD_EARLIER_WITHIN_PX = 240;
/** A view that opens on less than this many screens of conversation fetches upwards until it has
 *  them: the line budget drops from the front, so a newest page can be one short exchange with the
 *  turn that holds the work just above it (TranscriptPane.vue's `fillViewport` has the measurement). */
const FILL_SCREENS = 1.5;
/** The fill's other bound: a session of tiny turns must not walk itself to its head on opening. */
const MAX_FILL_PAGES = 5;

// The conversation pane's own sentences for where a walk back ended, so the two say one thing.
const HEAD_KEY: Record<HeadKind, string> = {
  failed: "transcriptPane.head.failed",
  tooLarge: "transcriptPane.head.tooLarge",
  cleared: "transcriptPane.head.cleared",
  start: "transcriptPane.head.start",
  none: "transcriptPane.head.none",
};

/** Whose conversation it is. Read when a page is asked for, so it is the session on screen then. */
export interface ChatSessionRef {
  readonly sessionId: string | null;
  readonly cwd: string | null;
  readonly host?: string | null | undefined;
}

async function fetchPage(session: ChatSessionRef, cursor: string): Promise<ChatPage> {
  const params = new URLSearchParams({ session: session.sessionId ?? "", before: cursor });
  if (session.cwd) params.set("cwd", session.cwd);
  const res = await fetchWithTimeout(transcriptPath(session.host, "view", params));
  if (!res.ok) throw new Error(String(res.status));
  const page = readPage(await jsonBody(res));
  if (page === null) throw new Error("unreadable page");
  return page;
}

/** Put a page above, and keep the reader on their line: content added above the viewport pushes
 *  everything down, so the height it added is given back to `scrollTop`. */
async function prepend(el: HTMLElement | null, earlier: ShallowRef<EarlierTurns>, page: ChatPage): Promise<void> {
  const before = el?.scrollHeight ?? 0;
  const top = el?.scrollTop ?? 0;
  earlier.value = withOlderPage(earlier.value, page);
  await nextTick();
  if (el) el.scrollTop = top + (el.scrollHeight - before);
}

const headKeyOf = (earlier: EarlierTurns): string | null => {
  const head = headOf(earlier);
  return head === null ? null : HEAD_KEY[head];
};

/** Fetch upwards until there is a screenful to read, the head is reached, or a page brings nothing.
 *  Does nothing where there is no layout to measure, and stops once `current` says the view has
 *  moved on to another conversation. */
async function fillUpwards(scroller: Ref<HTMLElement | null>, loadOlder: () => Promise<boolean>, current: () => boolean): Promise<void> {
  for (let page = 0; page < MAX_FILL_PAGES; page++) {
    const el = scroller.value;
    if (!el || el.clientHeight === 0 || !current()) return;
    if (el.scrollHeight >= el.clientHeight * FILL_SCREENS) return;
    if (!(await loadOlder())) return;
    await nextTick();
  }
}

export function useEarlierTurns(scroller: Ref<HTMLElement | null>, session: ChatSessionRef) {
  const earlier = shallowRef<EarlierTurns>(following(null));
  const loading = ref(false);
  // Bumped whenever what is held stops being about the same conversation, so a page still on its
  // way for the old one is dropped instead of being put above the new one.
  let epoch = 0;
  /** The newest page's own cursor, as of its last read: what a reader let go of goes back to. */
  let pageCursor: string | null = null;
  function letGo(cursor: string | null): void {
    epoch += 1;
    earlier.value = following(cursor);
    loading.value = false;
  }

  /** The newest page `shown` is about to be replaced by `next`, whose own cursor is `older`. */
  function newest(shown: readonly TranscriptTurn[], next: readonly TranscriptTurn[], older: string | null, atBottom: boolean): void {
    pageCursor = older;
    const after = withNewestPage(earlier.value, shown, next, older, atBottom);
    if (earlier.value.walked && !after.walked) letGo(older);
    else earlier.value = after;
  }

  /** Fetch the page above what is held. Resolves with whether it brought any turns. */
  async function loadOlder(): Promise<boolean> {
    const cursor = earlier.value.cursor;
    if (cursor === null || !session.sessionId || loading.value) return false;
    const my = epoch;
    loading.value = true;
    earlier.value = walking(earlier.value);
    try {
      const page = await fetchPage(session, cursor);
      if (my !== epoch) return false;
      await prepend(scroller.value, earlier, page);
      return my === epoch && page.turns.length > 0;
    } catch {
      if (my === epoch) earlier.value = withOlderFailed(earlier.value);
      return false;
    } finally {
      if (my === epoch) loading.value = false;
    }
  }

  function onScroll(): void {
    const el = scroller.value;
    if (el && el.scrollTop <= LOAD_EARLIER_WITHIN_PX) void loadOlder();
  }

  return {
    /** The turns above the newest page, oldest first. */
    held: computed(() => earlier.value.held),
    /** The sentence for the top once the walk has ended, as an i18n key, or null. */
    headKey: computed(() => headKeyOf(earlier.value)),
    /** The first turn on screen is the conversation's first. */
    atStart: computed(() => reachesStart(earlier.value)),
    loading,
    reset(): void {
      pageCursor = null;
      letGo(null);
    },
    /** The reader is back at the bottom: a long tail fetched above is let go, as a newest page that
     *  moves would do — but a conversation at rest has no such page coming. Answers whether it was. */
    releaseAtBottom(): boolean {
      if (!holdsTooMany(earlier.value)) return false;
      letGo(pageCursor);
      return true;
    },
    newest,
    onScroll,
    fill(): Promise<void> {
      const my = epoch;
      return fillUpwards(scroller, loadOlder, () => my === epoch);
    },
  };
}
