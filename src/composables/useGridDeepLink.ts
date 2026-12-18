// Acts on a `/terminals?host=&session=` link while the grid is mounted (#4123): goes to the cell it
// names, or says it is not in this grid. The rules are in gridDeepLink.ts.
import { onBeforeUnmount, ref, watch, type Ref } from "vue";
import type { RouteLocationNormalizedLoaded } from "vue-router";
import { router } from "../router";
import { deepLinkTarget, followLinkedCell, gridDeepLinkOf, queryWithoutDeepLink, type FollowedCell } from "../components/gridDeepLink";
import { zoomedUid, type Cell, type GridState } from "../components/gridTabs";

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

/** `order` is the on-screen order as uids, the full list; `jumpToTerminal` is the grid's own move to a cell, and
 *  `moves` counts every move to a cell, so a later one (the palette, the board, a focus key) ends the following. */
export function useGridDeepLink(state: Ref<GridState>, order: () => readonly number[], jumpToTerminal: (uid: number) => void, moves: () => number): void {
  const ordered = (): Cell[] => order().flatMap((uid) => state.value.cells.filter((cell) => cell.uid === uid));
  const showMissed = useMissedNotice();
  let follow: FollowedCell | null = null;
  let movesAtJump = 0;
  const goTo = (uid: number): void => {
    jumpToTerminal(uid);
    movesAtJump = moves();
    follow = zoomedUid(state.value) === null ? { uid, page: state.value.page } : null;
  };
  const onRoute = (route: RouteLocationNormalizedLoaded): void => {
    if (route.name !== "terminals") return showMissed(false);
    const link = gridDeepLinkOf(route.query);
    if (link === null) return;
    follow = null;
    // Replaced, not pushed: the link is one-shot, and Back must not land on it to jump again.
    void router.replace({ name: "terminals", query: queryWithoutDeepLink(route.query), hash: route.hash });
    const uid = deepLinkTarget(link, ordered());
    showMissed(uid === null);
    if (uid !== null) goTo(uid);
  };
  // Post-flush: leaving the office restores the grid's own view in a pre-flush watcher, which would undo the jump.
  watch(() => router.currentRoute.value, onRoute, { immediate: true, flush: "post" });
  watch([() => order().join(), () => state.value.page, () => state.value.expanded], () => {
    if (follow === null || moves() !== movesAtJump) {
      follow = null;
      return;
    }
    const step = followLinkedCell(follow, state.value, order());
    follow = step.follow;
    if (step.state !== state.value) state.value = step.state;
  });
}
