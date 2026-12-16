// The grid's state kept in step with the browser's copy: each change is saved, and a layout another
// tab saves is taken in (#4091). Every tab writes its whole layout, so one that missed another's
// write would otherwise put its own stale copy back on its next change.
import { onBeforeUnmount, watch, type Ref } from "vue";
import type { GridState } from "../components/gridTabs";
import { withOtherTabsCells } from "../components/gridLayoutFromOtherTab";
import { onLayoutFromOtherTab, saveGridState } from "./gridLayoutMirror";

export function useStoredGridLayout(state: Ref<GridState>): void {
  // A layout taken from another tab is already stored. Saved again, it would carry this tab's view
  // (the enlarged cell, the page) over the one that tab just saved.
  let takenFromOtherTab = false;
  watch(
    state,
    () => {
      if (takenFromOtherTab) takenFromOtherTab = false;
      else saveGridState(state.value);
    },
    { deep: true },
  );
  const stop = onLayoutFromOtherTab((stored) => {
    const next = withOtherTabsCells(state.value, stored);
    if (next === state.value) return;
    takenFromOtherTab = true;
    state.value = next;
  });
  onBeforeUnmount(stop);
}
