<script setup lang="ts">
import { useI18n } from "vue-i18n";
import type { MarkedRange } from "./marks";
import { formatTime } from "./timeline";
import { EDIT_VIDEO_MESSAGES } from "./i18n";

// The in and out marks as buttons, for those who do not use I, O and Delete, and the times they hold.
defineProps<{
  markIn: number | null;
  markOut: number | null;
  marked: MarkedRange | null;
  ready: boolean;
}>();
const emit = defineEmits<{
  mark: [which: "markIn" | "markOut"];
  cut: [];
}>();

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });
</script>

<template>
  <div class="flex flex-wrap items-center gap-2" data-testid="edit-video-marks">
    <button type="button" data-testid="edit-video-mark-in" class="ek-tool" :disabled="!ready" :title="t('editVideo.marks.in')" @click="emit('mark', 'markIn')">
      <span class="material-symbols-outlined" aria-hidden="true">line_start</span><span class="ek-sr">{{ t("editVideo.marks.in") }}</span>
    </button>
    <button
      type="button"
      data-testid="edit-video-mark-out"
      class="ek-tool"
      :disabled="!ready"
      :title="t('editVideo.marks.out')"
      @click="emit('mark', 'markOut')"
    >
      <span class="material-symbols-outlined" aria-hidden="true">line_end</span><span class="ek-sr">{{ t("editVideo.marks.out") }}</span>
    </button>
    <span class="ek-value tabular-nums" data-testid="edit-video-marked">
      {{
        t("editVideo.marks.range", {
          start: markIn === null ? t("editVideo.marks.unset") : formatTime(markIn),
          end: markOut === null ? t("editVideo.marks.unset") : formatTime(markOut),
        })
      }}
    </span>
    <button type="button" data-testid="edit-video-cut-marked" class="ek-tool" :disabled="!marked" :title="t('editVideo.marks.cut')" @click="emit('cut')">
      <span class="material-symbols-outlined" aria-hidden="true">delete_sweep</span><span class="ek-sr">{{ t("editVideo.marks.cut") }}</span>
    </button>
  </div>
</template>
