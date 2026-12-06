<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { Clip } from "./edit";
import { formatTime, outputTimeOfSpan } from "./timeline";
import type { TranscriptLine } from "./transcript";
import { EDIT_VIDEO_MESSAGES } from "./i18n";

// What is said in the video, a line at a time in the source's time, beside the edit that plays it. Each line plays
// from where the edit has it, can be cut from the edit or put back, and its text can be fixed. With no transcript, a
// way to start the automatic edit; and in either case a way to cut again.
const props = defineProps<{
  lines: readonly TranscriptLine[] | undefined;
  clips: readonly Clip[];
  sourceTime: number;
  ready: boolean;
  /** A job is running: starting another is refused, and so is a fix, since the job writes the same transcript. */
  busy: boolean;
  /** Whether a line's text can be fixed: only the transcript beside the video takes a fix. */
  fixable: boolean;
  fixError: string | null;
}>();
const emit = defineEmits<{
  play: [outputTime: number];
  transcribe: [];
  autoCut: [];
  cutLine: [line: TranscriptLine];
  restoreLine: [line: TranscriptLine];
  fixLine: [line: TranscriptLine, text: string];
}>();

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });

/** Each line with where the edit plays it, or null when every clip cuts it. */
const rows = computed(() => (props.lines ?? []).map((line) => ({ line, playsAt: outputTimeOfSpan(props.clips, line.start, line.end) })));
const current = computed(() => (props.lines ?? []).findIndex((line) => line.start <= props.sourceTime && props.sourceTime < line.end));

const editing = ref<number | null>(null);
const draft = ref("");
const input = ref<HTMLInputElement[]>([]);

async function beginFix(index: number, line: TranscriptLine) {
  editing.value = index;
  draft.value = line.text;
  await nextTick();
  input.value[0]?.focus();
}

function saveFix(line: TranscriptLine) {
  const text = draft.value.trim();
  if (props.busy) return;
  editing.value = null;
  if (text !== "" && text !== line.text) emit("fixLine", line, text);
}
</script>

<template>
  <section class="flex flex-col gap-1" data-testid="edit-video-transcript">
    <div class="flex items-center gap-2">
      <h3 class="ek-heading flex-1">{{ t("editVideo.transcript.title") }}</h3>
      <button
        type="button"
        data-testid="edit-video-auto-cut"
        class="ek-tool"
        :title="t('editVideo.transcript.autoCut')"
        :disabled="busy"
        @click="emit('autoCut')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">auto_fix_high</span><span class="ek-sr">{{ t("editVideo.transcript.autoCut") }}</span>
      </button>
    </div>
    <ol v-if="lines && lines.length > 0" class="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
      <li v-for="(row, index) in rows" :key="index" class="group flex items-start gap-1">
        <form v-if="editing === index" class="flex w-full gap-1" @submit.prevent="saveFix(row.line)">
          <input
            ref="input"
            v-model="draft"
            data-testid="edit-video-transcript-input"
            class="min-w-0 flex-1 rounded-md border border-[var(--ek-border)] bg-transparent px-2 py-1"
            :aria-label="t('editVideo.transcript.editLine')"
            @keydown.escape.prevent="editing = null"
          />
          <button type="submit" class="ek-btn" data-testid="edit-video-transcript-save" :disabled="busy">{{ t("editVideo.transcript.save") }}</button>
          <button type="button" class="ek-btn" @click="editing = null">{{ t("editVideo.transcript.cancel") }}</button>
        </form>
        <template v-else>
          <button
            type="button"
            data-testid="edit-video-transcript-line"
            class="flex min-w-0 flex-1 gap-2 rounded-md border px-2 py-1 text-left text-[var(--ek-text-2)] hover:bg-[var(--ek-bg-hover)] disabled:cursor-default"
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
          <button
            v-if="row.playsAt === null"
            type="button"
            class="ek-tool"
            data-testid="edit-video-transcript-restore"
            :title="t('editVideo.transcript.restoreLine')"
            @click="emit('restoreLine', row.line)"
          >
            <span class="material-symbols-outlined" aria-hidden="true">undo</span><span class="ek-sr">{{ t("editVideo.transcript.restoreLine") }}</span>
          </button>
          <button
            v-else
            type="button"
            class="ek-tool"
            data-testid="edit-video-transcript-cut"
            :title="t('editVideo.transcript.cutLine')"
            @click="emit('cutLine', row.line)"
          >
            <span class="material-symbols-outlined" aria-hidden="true">content_cut</span><span class="ek-sr">{{ t("editVideo.transcript.cutLine") }}</span>
          </button>
          <button
            v-if="fixable"
            type="button"
            class="ek-tool"
            data-testid="edit-video-transcript-fix"
            :title="t('editVideo.transcript.editLine')"
            :disabled="busy"
            @click="beginFix(index, row.line)"
          >
            <span class="material-symbols-outlined" aria-hidden="true">edit</span><span class="ek-sr">{{ t("editVideo.transcript.editLine") }}</span>
          </button>
        </template>
      </li>
    </ol>
    <div v-else class="flex flex-col items-start gap-1">
      <p class="ek-note">{{ t("editVideo.transcript.none") }}</p>
      <button type="button" data-testid="edit-video-transcribe" class="ek-btn" :disabled="busy" @click="emit('transcribe')">
        {{ t("editVideo.transcript.transcribe") }}
      </button>
    </div>
    <p v-if="fixError" class="ek-note" role="alert">{{ t("editVideo.transcript.fixFailed", { error: fixError }) }}</p>
  </section>
</template>
