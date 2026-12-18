<script setup lang="ts">
// A `/terminals?host=&session=` link named a cell this grid does not hold (#4123). Nothing was opened.
// At the top: the bar offering back the last layout sits at the bottom, and it can be up when a link misses (an empty grid with a layout to restore).
import { onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { gridDeepLinkMissed } from "../composables/useGridDeepLink";

const { t } = useI18n();
// A screen reader announces a change inside a live region it already knows, so the region is always in the
// page and the message goes in by a later update — even when the link missed before this mounted.
const shown = ref(false);
onMounted(() => watch(gridDeepLinkMissed, (missed) => (shown.value = missed), { immediate: true }));
</script>

<template>
  <div role="status" aria-live="polite" data-testid="grid-deep-link-notice">
    <div
      v-if="shown"
      class="pointer-events-none fixed top-[calc(var(--screen-top)+0.5rem)] left-1/2 z-[70] max-w-[420px] -translate-x-1/2 rounded-lg border border-border bg-panel px-3 py-2 font-sans text-[12px] text-fg shadow-xl"
    >
      {{ t("gridDeepLink.notInGrid") }}
    </div>
  </div>
</template>
