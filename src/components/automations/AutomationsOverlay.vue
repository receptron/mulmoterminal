<script setup lang="ts">
// The scheduler's tasks and how their runs went (#4014). Opened from the feature menu.
import { useI18n } from "vue-i18n";
import FullScreenOverlay from "../FullScreenOverlay.vue";
import AutomationsPane from "./AutomationsPane.vue";
import { useAutomationsView } from "../../composables/useAutomationsView";
import { useEscapeToClose } from "../../composables/useEscapeToClose";

const { t } = useI18n();
const { isOpen, close } = useAutomationsView();
useEscapeToClose(isOpen, close);
</script>

<template>
  <FullScreenOverlay :open="isOpen" :region-label="t('automationsView.region')" :close-label="t('automationsView.close')" @close="close">
    <template #header>
      <span class="font-sans text-[14px] font-[650] text-fg">{{ t("automationsView.title") }}</span>
    </template>
    <AutomationsPane />
  </FullScreenOverlay>
</template>
