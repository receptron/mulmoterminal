// The chat's scroller: it stays on the newest message for a reader who is there, and brings the
// turns above the newest page for one who scrolls up (chatEarlierTurns.ts).
import { nextTick, onBeforeUnmount, onMounted, type Ref } from "vue";
import { isNearBottom } from "../components/chatScroll";
import { useEarlierTurns, type ChatSessionRef } from "./chatEarlierTurns";

export function useChatScroller(scroller: Ref<HTMLElement | null>, session: ChatSessionRef) {
  const earlier = useEarlierTurns(scroller, session);
  const nearBottom = (): boolean => isNearBottom(scroller.value);
  async function toBottom(): Promise<void> {
    await nextTick();
    const el = scroller.value;
    if (el) el.scrollTop = el.scrollHeight;
  }

  /** The reader was at the newest message when they last scrolled. The scroller is resized under
   *  them — the question pane takes up to half the view, a notice above the box a line — and a
   *  resize keeps `scrollTop`, so the bottom of what they were reading goes behind it. Kept from the
   *  last scroll rather than measured on the resize, because by then the measurement is the one
   *  after it. */
  let followingBottom = true;
  let resizeWatch: ResizeObserver | null = null;
  onMounted(() => {
    const el = scroller.value;
    if (!el || typeof ResizeObserver === "undefined") return;
    resizeWatch = new ResizeObserver(() => {
      if (followingBottom) el.scrollTop = el.scrollHeight;
    });
    resizeWatch.observe(el);
  });
  onBeforeUnmount(() => resizeWatch?.disconnect());

  return {
    held: earlier.held,
    headKey: earlier.headKey,
    atStart: earlier.atStart,
    loadingEarlier: earlier.loading,
    newest: earlier.newest,
    fill: earlier.fill,
    nearBottom,
    onScroll(): void {
      followingBottom = nearBottom();
      // What is let go was above the reader, so the bottom they are at has moved up with it.
      if (followingBottom && earlier.releaseAtBottom()) void toBottom();
      else earlier.onScroll();
    },
    /** The view is about another session from here. */
    reset(): void {
      followingBottom = true;
      earlier.reset();
    },
    toBottom,
  };
}
