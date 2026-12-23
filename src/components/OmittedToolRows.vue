<script setup lang="ts">
// Where the host left tool rows out of a turn too long to send whole (#4249).
import { useI18n } from "vue-i18n";
import type { TranscriptBlock } from "./transcriptBlocks";

defineProps<{ block: TranscriptBlock }>();
const { t } = useI18n();
</script>

<template>
  <p data-testid="tools-omitted" class="m-0 text-[11px] text-dim">{{ t("transcriptPane.toolsOmitted", { count: block.rows[0]?.omitted ?? 0 }) }}</p>
</template>
