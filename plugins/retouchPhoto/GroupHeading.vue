<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { RETOUCH_MESSAGES } from "./i18n";

defineProps<{ name: string; group: string; changed: number }>();

const { t } = useI18n({ messages: RETOUCH_MESSAGES });
</script>

<template>
  <span class="rp-group">
    <span class="rp-group-name">{{ name }}</span>
    <span v-if="changed > 0" class="rp-badge" :data-testid="`retouch-changed-${group}`" :title="t('retouchPhoto.changedInGroup', { count: changed })"
      ><span aria-hidden="true">{{ changed }}</span
      ><span class="ek-sr">{{ t("retouchPhoto.changedInGroup", { count: changed }) }}</span></span
    >
  </span>
</template>
