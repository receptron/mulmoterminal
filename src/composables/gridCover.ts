// Whether another screen is in front of the grid, which goes on running under it.
import { computed, ref } from "vue";
import type { RouteLocationRaw } from "vue-router";
import { router } from "../router";
import { isGridScreen } from "./officeMode";

const goingToGrid = ref(0);

/** False from the moment the grid is on its way back (`goToGrid`). Before the first navigation nothing is in front. */
export const gridCovered = computed(() => {
  const { name } = router.currentRoute.value;
  return goingToGrid.value === 0 && name !== undefined && !isGridScreen(name);
});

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
