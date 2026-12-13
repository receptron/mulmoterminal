// Navigation seam for the full-screen Automations overlay (#4014) — same shape as useUsageView.
import { computed, type ComputedRef } from "vue";
import { router } from "../router";
import { overlayOriginState, overlayReturnPath } from "./overlayOrigin";

export function automationsViewOpen(): void {
  void router.push({ name: "automations", state: overlayOriginState() });
}

export function automationsViewClose(): void {
  void router.push(overlayReturnPath());
}

export function useAutomationsView(): { isOpen: ComputedRef<boolean>; close: () => void } {
  return {
    isOpen: computed(() => router.currentRoute.value.name === "automations"),
    close: automationsViewClose,
  };
}
