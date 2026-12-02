// "Open the Apps list" from a shortcut or the command palette (#3741). The grid opens the cell's
// Canvas first and then asks here; the Canvas may be mounted by that very step, so the request is a
// count it compares with the last one it handled rather than an event it could miss.
import { readonly, ref } from "vue";

const requested = ref(0);
let handled = 0;

export const canvasAppsRequests = readonly(requested);

export function requestCanvasApps(): void {
  requested.value += 1;
}

/** True once per request: the Canvas that sees it first opens the list. */
export function takeCanvasAppsRequest(): boolean {
  if (requested.value <= handled) return false;
  handled = requested.value;
  return true;
}
