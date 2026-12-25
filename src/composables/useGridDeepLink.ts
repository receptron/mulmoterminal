// Acts on a `/terminals?host=&session=` link while the grid is mounted (#4123): goes to the cell it
// names, or says it is not in this grid. The rules are in gridDeepLink.ts.
import { nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from "vue";
import type { RouteLocationNormalizedLoaded } from "vue-router";
import { router } from "../router";
import {
  deepLinkTarget,
  followLayoutOf,
  followLinkedCell,
  gridDeepLinkOf,
  queryWithoutDeepLink,
  startFollowing,
  type FollowedCell,
  type GridDeepLink,
} from "../components/gridDeepLink";
import type { Cell, GridState } from "../components/gridTabs";
import { cellClosing } from "./useCellCloseNotice";

const NOTICE_MS = 6000;

/** True while the "not in your grid" note is on screen. */
export const gridDeepLinkMissed = ref(false);

function useMissedNotice(): (shown: boolean) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const set = (shown: boolean): void => {
    if (timer) clearTimeout(timer);
    timer = shown ? setTimeout(() => set(false), NOTICE_MS) : null;
    gridDeepLinkMissed.value = shown;
  };
  onBeforeUnmount(() => set(false));
  return set;
}

// Anything the user does is input: a press, a key, a scroll, a click with no press (assistive activation), a file
// dropped in from the desktop, a paste from a menu, text typed by any means. A terminal taking the keyboard as it
// attaches is none of these, which is the line between the user acting and the grid loading.
// Heard on window in capture: the grid's shortcuts stop a key there, which hides it from the document.
// A file dragged in from the desktop brings no press: its entry is the input, before the tile under it can move.
const INPUT_EVENTS = ["pointerdown", "keydown", "wheel", "click", "dragenter", "drop", "paste", "input"] as const;

// The page following turned, for the patch that turned it: the reorder that caused it is a sort's, and the
// grid's sort-focus guard must see it as one, or the tiles it brings on screen take the user's keyboard.
function usePageTurns() {
  let turned = false;
  const record = (): void => {
    turned = true;
    void nextTick(() => (turned = false));
  };
  return { record, turnedByLink: (): boolean => turned };
}

const focusedFrame = (): HTMLIFrameElement | null => (document.activeElement instanceof HTMLIFrameElement ? document.activeElement : null);

// A preview's input is not heard here, so its taking the keyboard stands for it.
function untilFrameUsed(): () => boolean {
  const before = focusedFrame();
  return () => focusedFrame() === null || focusedFrame() === before;
}

export interface LinkedCells {
  /** A link is being followed, to this session of the server's own if any: it goes before whatever else would bring a cell to
   *  the front. */
  followed: (session: string | null) => void;
  /** Gives a session the server started its cell, if it has none, unless the link is no longer `wanted`. One it started anew is
   *  shown in the cell it has. */
  place: (session: string | null, wanted: () => boolean) => Promise<void>;
}

const serverSessionOf = (link: GridDeepLink): string | null => (link.valid && link.host === null ? link.session : null);

/** `order` is the on-screen order as uids, the full list; `jumpToTerminal` is the grid's own move to a cell.
 *  Returns whether a page change was following's own, for the grid's sort-focus guard. */
export function useGridDeepLink(
  state: Ref<GridState>,
  order: () => readonly number[],
  jumpToTerminal: (uid: number) => void,
  links: LinkedCells = { followed: () => undefined, place: async () => undefined },
) {
  // A cell the server has closed stays in the grid until it would be shown, then goes before it renders: not a match.
  const ordered = (): Cell[] => order().flatMap((uid) => state.value.cells.filter((cell) => cell.uid === uid && !cellClosing(uid)));
  const showMissed = useMissedNotice();
  let follow: FollowedCell | null = null;
  const pageTurns = usePageTurns();
  // Counts what makes a jump still waiting for its answer unwanted: another link, a screen over the grid, and
  // anything the user does, since the jump takes the keyboard.
  let moves = 0;
  const stopFollowing = (): void => {
    follow = null;
    moves += 1;
  };
  onMounted(() => INPUT_EVENTS.forEach((type) => window.addEventListener(type, stopFollowing, true)));
  onBeforeUnmount(() => {
    stopFollowing();
    INPUT_EVENTS.forEach((type) => window.removeEventListener(type, stopFollowing, true));
  });
  const goTo = (uid: number): void => {
    jumpToTerminal(uid);
    follow = startFollowing(uid, state.value);
  };
  const goToLinked = (link: GridDeepLink): boolean => {
    const uid = deepLinkTarget(link, ordered());
    if (uid !== null) goTo(uid);
    return uid !== null;
  };
  // At once when the cell is here, else once the linked session has been given one.
  const follows = async (link: GridDeepLink): Promise<void> => {
    links.followed(serverSessionOf(link));
    if (goToLinked(link)) return showMissed(false);
    const [at, noFrameUsed] = [moves, untilFrameUsed()];
    const wanted = (): boolean => at === moves && noFrameUsed();
    await links.place(serverSessionOf(link), wanted);
    if (wanted()) showMissed(!goToLinked(link));
  };
  const onRoute = (route: RouteLocationNormalizedLoaded): void => {
    if (route.name !== "terminals") {
      // Another screen is over the grid, and the view beneath one does not change while it is open.
      stopFollowing();
      return showMissed(false);
    }
    const link = gridDeepLinkOf(route.query);
    if (link === null) return;
    stopFollowing();
    // Replaced, not pushed: the link is one-shot, and Back must not land on it to jump again.
    void router.replace({ name: "terminals", query: queryWithoutDeepLink(route.query), hash: route.hash });
    void follows(link);
  };
  // Post-flush: leaving the office restores the grid's own view in a pre-flush watcher, which would undo the jump.
  watch(() => router.currentRoute.value, onRoute, { immediate: true, flush: "post" });
  watch([() => order().join(), () => state.value.page, () => state.value.expanded, () => followLayoutOf(state.value)], () => {
    if (follow === null) return;
    // A preview's input stays in its own window and none of it reaches the listeners above, so a frame on
    // screen could be in use: following ends rather than turn the page out from under it.
    if (document.querySelector("iframe") !== null) return stopFollowing();
    const step = followLinkedCell(follow, state.value, order());
    follow = step.follow;
    if (step.state === state.value) return;
    pageTurns.record();
    state.value = step.state;
  });
  return { pageTurnedByLink: pageTurns.turnedByLink };
}
