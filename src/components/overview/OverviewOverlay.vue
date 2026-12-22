<script setup lang="ts">
// Everything waiting on the user, over every project (#4225). Opened from the toolbar.
import { useI18n } from "vue-i18n";
import FullScreenOverlay from "../FullScreenOverlay.vue";
import OverviewPane from "./OverviewPane.vue";
import { useOverviewView } from "../../composables/useOverviewView";
import { useEscapeToClose } from "../../composables/useEscapeToClose";

const { t } = useI18n();
const { isOpen, close } = useOverviewView();
useEscapeToClose(isOpen, close);
</script>

<template>
  <FullScreenOverlay :open="isOpen" :region-label="t('overview.title')" :close-label="t('overview.close')" @close="close">
    <template #header>
      <span class="font-sans text-[14px] font-[650] text-fg">{{ t("overview.title") }}</span>
    </template>
    <OverviewPane />
  </FullScreenOverlay>
</template>
