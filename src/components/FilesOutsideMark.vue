<script setup lang="ts">
import { useI18n } from "vue-i18n";

defineProps<{ path: string | null }>();
const { t } = useI18n();
</script>

<template>
  <span
    class="material-symbols-outlined text-dim"
    role="img"
    :aria-label="t('tips.panes.outsideFile', { path })"
    :data-tip="t('tips.panes.outsideFile', { path })"
    data-testid="files-outside-mark"
    >arrow_outward</span
  >
</template>
