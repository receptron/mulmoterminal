// Whether another screen is in front of the grid, which goes on running under it.
import { computed, ref } from "vue";
import type { RouteLocationRaw } from "vue-router";
import { router } from "../router";
import { gridShownAtChoice, isGridScreen } from "./officeMode";

const goingToGrid = ref(0);

/** By the address alone. Before the first navigation nothing is in front. */
export const screenInFront = computed(() => {
  const { name } = router.currentRoute.value;
  return name !== undefined && !isGridScreen(name);
});

/** Someone picked a cell to go to, as opposed to closing the screen in front. */
export const isGoingToGrid = (): boolean => goingToGrid.value > 0;

/** False already while the grid is on its way back (`goToGrid`). */
export const gridCovered = computed(() => goingToGrid.value === 0 && screenInFront.value);

/** Brings the grid to the front for a cell someone picked or opened. The terminal there takes the keyboard before the
 *  route has changed, so the cover is lifted at once. */
export async function goToGrid(to: RouteLocationRaw): Promise<void> {
  goingToGrid.value += 1;
  try {
    await router.push(to);
  } catch (err) {
    console.warn("[grid] could not go to the grid:", err);
  } finally {
    goingToGrid.value -= 1;
  }
}

/** The same for a cell just placed or picked, from whatever screen: the grid comes up at that cell. */
export function showGridAtChoice(): void {
  if (router.currentRoute.value.name === "terminals") return;
  gridShownAtChoice();
  void goToGrid("/terminals");
}
