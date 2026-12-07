<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { CaptionsOutcome, RenderStatus } from "./renderStatus";
import { EDIT_VIDEO_MESSAGES } from "./i18n";
import RenderedPath from "./RenderedPath.vue";

// Where the card's render is: running (with a way to stop it), the files it wrote, or why it stopped. Nothing before one.
const props = defineProps<{
  status: RenderStatus | null;
  stale: boolean;
}>();
const emit = defineEmits<{ cancel: [] }>();

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });

const message = computed((): string | null => {
  const status = props.status;
  switch (status?.state) {
    case "rendering":
      return status.step === "captions" ? t("editVideo.render.captioning") : t("editVideo.render.rendering");
    case "cancelled":
      return t("editVideo.render.cancelled");
    case "unavailable":
      return t("editVideo.render.unavailable", { commands: status.missing.join(", ") });
    case "failed":
      return t("editVideo.render.failed", { error: status.error });
    default:
      return null;
  }
});
const done = computed(() => (props.status?.state === "done" ? props.status : null));

/** Why a written video has no captions; null when it has them. */
function captionsNote(captions: CaptionsOutcome): string | null {
  switch (captions.state) {
    case "noTranscript":
      return t("editVideo.render.captions.noTranscript");
    case "retimed":
      return t("editVideo.render.captions.retimed");
    case "unavailable":
      return t("editVideo.render.captions.unavailable", { commands: captions.missing.join(", ") });
    case "failed":
      return t("editVideo.render.captions.failed", { error: captions.error });
    case "cancelled":
      return t("editVideo.render.captions.cancelled");
    default:
      return null;
  }
}
</script>

<template>
  <div v-if="message || done" class="flex flex-col gap-1 border-b border-[var(--ek-border)] px-3 py-2" data-testid="edit-video-render">
    <div v-if="message" class="flex items-center gap-2">
      <p class="ek-note min-w-0 flex-1 break-words" :class="{ 'ek-error': status?.state === 'failed' }" data-testid="edit-video-render-message">
        {{ message }}
      </p>
      <button v-if="status?.state === 'rendering'" type="button" class="ek-tool shrink-0" data-testid="edit-video-render-cancel" @click="emit('cancel')">
        {{ t("editVideo.render.cancel") }}
      </button>
    </div>
    <template v-if="done">
      <RenderedPath :label="t('editVideo.render.done')" :path="done.outputPath" testid="edit-video-render" />
      <RenderedPath
        v-if="done.captions.state === 'done'"
        :label="t('editVideo.render.captions.done')"
        :path="done.captions.videoPath"
        testid="edit-video-render-captions"
      />
      <p v-else class="ek-note break-words" :class="{ 'ek-error': done.captions.state === 'failed' }" data-testid="edit-video-render-captions-note">
        {{ captionsNote(done.captions) }}
      </p>
      <p v-if="stale" class="ek-note" data-testid="edit-video-render-stale">{{ t("editVideo.render.stale") }}</p>
    </template>
  </div>
</template>
