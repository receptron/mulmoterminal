<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { Clip } from "./edit";
import { formatTime, outputTimeOfSpan } from "./timeline";
import type { TranscriptLine } from "./transcript";
import { EDIT_VIDEO_MESSAGES } from "./i18n";

// What is said in the video, a line at a time in the source's time, beside the edit that plays it. With no transcript, a
// way to ask the agent for one; and in either case a way to ask it to cut the video for you.
const props = defineProps<{
  lines: readonly TranscriptLine[] | undefined;
  clips: readonly Clip[];
  sourceTime: number;
  ready: boolean;
  asked: boolean;
}>();
const emit = defineEmits<{ play: [outputTime: number]; transcribe: []; autoCut: [] }>();

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });

/** Each line with where the edit plays it, or null when every clip cuts it. */
const rows = computed(() => (props.lines ?? []).map((line) => ({ line, playsAt: outputTimeOfSpan(props.clips, line.start, line.end) })));
const current = computed(() => (props.lines ?? []).findIndex((line) => line.start <= props.sourceTime && props.sourceTime < line.end));
</script>

<template>
  <section class="flex flex-col gap-1" data-testid="edit-video-transcript">
    <div class="flex items-center gap-2">
      <h3 class="ek-heading flex-1">{{ t("editVideo.transcript.title") }}</h3>
      <button type="button" data-testid="edit-video-auto-cut" class="ek-tool" :title="t('editVideo.transcript.autoCut')" @click="emit('autoCut')">
        <span class="material-symbols-outlined" aria-hidden="true">auto_fix_high</span><span class="ek-sr">{{ t("editVideo.transcript.autoCut") }}</span>
      </button>
    </div>
    <ol v-if="lines && lines.length > 0" class="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
      <li v-for="(row, index) in rows" :key="index">
        <button
          type="button"
          data-testid="edit-video-transcript-line"
          class="flex w-full gap-2 rounded-md border px-2 py-1 text-left text-[var(--ek-text-2)] hover:bg-[var(--ek-bg-hover)] disabled:cursor-default"
          :class="[
            index === current ? 'border-[var(--ek-accent)] bg-[var(--ek-bg-selected)]' : 'border-transparent',
            row.playsAt === null ? 'line-through opacity-45' : '',
          ]"
          :title="row.playsAt === null ? t('editVideo.transcript.cut') : t('editVideo.jumpTo', { time: formatTime(row.playsAt) })"
          :disabled="!ready || row.playsAt === null"
          :data-cut="row.playsAt === null"
          @click="row.playsAt !== null && emit('play', row.playsAt)"
        >
          <span class="w-12 shrink-0 tabular-nums text-[var(--ek-muted)]">{{ formatTime(row.line.start) }}</span>
          <span class="min-w-0 break-words">{{ row.line.text }}</span>
        </button>
      </li>
    </ol>
    <div v-else class="flex flex-col items-start gap-1">
      <p class="ek-note">{{ t("editVideo.transcript.none") }}</p>
      <button type="button" data-testid="edit-video-transcribe" class="ek-btn" @click="emit('transcribe')">
        {{ t("editVideo.transcript.transcribe") }}
      </button>
    </div>
    <p v-if="asked" class="ek-note" data-testid="edit-video-transcript-asked">{{ t("editVideo.transcript.asked") }}</p>
  </section>
</template>
