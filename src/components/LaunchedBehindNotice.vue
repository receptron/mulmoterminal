<script setup lang="ts">
// A terminal was launched behind the screen in front, which stayed for what was entered in it (#4320).
import { watch } from "vue";
import { useI18n } from "vue-i18n";
import { dropLaunchedBehind, launchedBehind } from "../composables/launchedBehind";
import { router } from "../router";

const { t } = useI18n();
watch(() => router.currentRoute.value.fullPath, dropLaunchedBehind);
</script>

<template>
  <!-- The region stays in the page: a screen reader announces only a change inside one it already knows. The next launch is a new
       element, or it would change nothing. -->
  <div role="status" aria-live="polite" data-testid="launched-behind-notice">
    <div
      v-if="launchedBehind !== null"
      :key="launchedBehind"
      class="pointer-events-none fixed top-[calc(var(--screen-top)+0.5rem)] left-1/2 z-[100] max-w-[420px] -translate-x-1/2 rounded-lg border border-border bg-panel px-3 py-2 font-sans text-[12px] text-fg shadow-xl"
    >
      {{ t("launchedBehind.opened") }}
    </div>
  </div>
</template>
