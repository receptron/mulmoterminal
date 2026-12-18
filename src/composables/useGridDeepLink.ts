// Acts on a `/terminals?host=&session=` link while the grid is mounted (#4123): goes to the cell it
// names, or says it is not in this grid. The rules are in gridDeepLink.ts.
import { onBeforeUnmount, ref, watch, type Ref } from "vue";
import { router } from "../router";
import { deepLinkTarget, gridDeepLinkOf, queryWithoutDeepLink } from "../components/gridDeepLink";
import type { Cell, GridState } from "../components/gridTabs";

const NOTICE_MS = 6000;

/** True while the "not in your grid" note is on screen. */
export const gridDeepLinkMissed = ref(false);

/** `order` is the on-screen order as uids, the full list; `jumpToTerminal` is the grid's own move to a cell. */
export function useGridDeepLink(state: Ref<GridState>, order: () => readonly number[], jumpToTerminal: (uid: number) => void): void {
  const ordered = (): Cell[] => order().flatMap((uid) => state.value.cells.filter((cell) => cell.uid === uid));
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  const showMissed = (): void => {
    if (noticeTimer) clearTimeout(noticeTimer);
    gridDeepLinkMissed.value = true;
    noticeTimer = setTimeout(() => (gridDeepLinkMissed.value = false), NOTICE_MS);
  };
  // The route rather than mount alone: the first navigation resolves after the grid is set up.
  watch(
    () => router.currentRoute.value,
    (route) => {
      if (route.name !== "terminals") return;
      const link = gridDeepLinkOf(route.query);
      if (link === null) return;
      // Replaced, not pushed: the link is one-shot, and Back must not land on it to jump again.
      void router.replace({ name: "terminals", query: queryWithoutDeepLink(route.query), hash: route.hash });
      const uid = deepLinkTarget(link, ordered());
      if (uid === null) showMissed();
      else jumpToTerminal(uid);
    },
    { immediate: true },
  );
  onBeforeUnmount(() => {
    if (noticeTimer) clearTimeout(noticeTimer);
    gridDeepLinkMissed.value = false;
  });
}
