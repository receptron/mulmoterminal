// The product's name for the place on screen: MulmoOffice in the office, MulmoTerminal in the grid.
// A full-screen view keeps the name of the place it was opened over, which is where closing it
// lands (officeMode.ts). Product names, so not translated.
import { computed, watchEffect } from "vue";
import { officeMode } from "./officeMode";

export const TERMINAL_NAME = "MulmoTerminal";
export const OFFICE_NAME = "MulmoOffice";

export const placeName = computed(() => (officeMode.value ? OFFICE_NAME : TERMINAL_NAME));

/** Keep the browser tab's title in step. The grid keeps the title the page came with. */
export function usePlaceTitle(): void {
  const own = document.title;
  watchEffect(() => {
    document.title = officeMode.value ? OFFICE_NAME : own;
  });
}
