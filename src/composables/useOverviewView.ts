// Navigation seam for the full-screen Overview overlay (#4225) — same shape as useUsageView.
import { computed, type ComputedRef } from "vue";
import { router } from "../router";
import { overlayOriginState, overlayReturnPath } from "./overlayOrigin";

export function overviewViewOpen(): void {
  void router.push({ name: "overview", state: overlayOriginState() });
}

/** Settles once the screen has changed, or has refused to. */
export async function overviewViewClose(): Promise<void> {
  await router.push(overlayReturnPath());
}

export function useOverviewView(): { isOpen: ComputedRef<boolean>; close: () => Promise<void> } {
  return {
    isOpen: computed(() => router.currentRoute.value.name === "overview"),
    close: overviewViewClose,
  };
}
