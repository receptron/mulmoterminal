<script setup lang="ts">
// Where the host cut a row's text (`TranscriptRow.clipped`): what follows it is missing, not empty.
import { useI18n } from "vue-i18n";

const { t } = useI18n();
</script>

<template>
  <p data-testid="cut-here" class="m-0 text-[11px] text-dim">{{ t("transcriptPane.cutHere") }}</p>
</template>
