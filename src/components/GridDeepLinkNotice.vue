<script setup lang="ts">
// A `/terminals?host=&session=` link named a cell this grid does not hold (#4123). Nothing was opened.
// At the top: the bar offering back the last layout sits at the bottom, and it is up exactly when a link misses.
import { useI18n } from "vue-i18n";
import { gridDeepLinkMissed } from "../composables/useGridDeepLink";

const { t } = useI18n();
</script>

<template>
  <div
    v-if="gridDeepLinkMissed"
    role="status"
    aria-live="polite"
    data-testid="grid-deep-link-notice"
    class="pointer-events-none fixed top-[calc(var(--screen-top)+0.5rem)] left-1/2 z-[70] max-w-[420px] -translate-x-1/2 rounded-lg border border-border bg-panel px-3 py-2 font-sans text-[12px] text-fg shadow-xl"
  >
    {{ t("gridDeepLink.notInGrid") }}
  </div>
</template>
