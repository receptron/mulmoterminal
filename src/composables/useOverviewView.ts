// Navigation seam for the full-screen Overview overlay (#4225) — same shape as useUsageView.
import { computed, type ComputedRef } from "vue";
import { router } from "../router";
import { overlayOriginState, overlayReturnPath } from "./overlayOrigin";

export function overviewViewOpen(): void {
  void router.push({ name: "overview", state: overlayOriginState() });
}

export function overviewViewClose(): void {
  void router.push(overlayReturnPath());
}

export function useOverviewView(): { isOpen: ComputedRef<boolean>; close: () => void } {
  return {
    isOpen: computed(() => router.currentRoute.value.name === "overview"),
    close: overviewViewClose,
  };
}
