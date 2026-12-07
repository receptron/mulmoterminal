<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { Clip } from "./edit";
import { EDIT_VIDEO_MESSAGES } from "./i18n";
import type { RenderStatus } from "./renderStatus";
import RenderedPath from "./RenderedPath.vue";
import { useCopied } from "./useCopied";
import { usePublishText } from "./usePublishText";

// The publish text of the card's render: a button that has Claude Code write it, a way to stop it, and the text to
// copy once written. The button is offered only for a finished render of the card's edit whose captions are done,
// which leaves the transcript the text is written from.
const props = defineProps<{
  videoPath: string | null;
  clips: readonly Clip[];
  render: RenderStatus | null;
  /** The render is of an edit the card no longer has. */
  renderStale: boolean;
}>();

const { status, writing, stale, start, cancel } = usePublishText(
  () => props.videoPath,
  () => props.clips,
);
const canWrite = computed(() => props.render?.state === "done" && props.render.captions.state === "done" && !props.renderStale);

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });
const { copied, copy } = useCopied();

const message = computed((): string | null => {
  const current = status.value;
  switch (current?.state) {
    case "writing":
      return t("editVideo.publish.writing");
    case "cancelled":
      return t("editVideo.publish.cancelled");
    case "unavailable":
      return t("editVideo.publish.unavailable", { commands: current.missing.join(", ") });
    case "failed":
      return t("editVideo.publish.failed", { error: current.error });
    case "blocked":
      return t(`editVideo.publish.blocked.${current.reason}`);
    default:
      return null;
  }
});
const done = computed(() => (status.value?.state === "done" ? status.value : null));
const shown = computed(() => canWrite.value || message.value !== null || done.value !== null);
</script>

<template>
  <section v-if="shown" class="flex flex-col gap-2 border-b border-[var(--ek-border)] px-3 py-2" data-testid="edit-video-publish">
    <h3 class="ek-heading">{{ t("editVideo.publish.heading") }}</h3>
    <div class="flex items-center gap-2">
      <button v-if="canWrite && !writing" type="button" class="ek-btn shrink-0" data-testid="edit-video-publish-start" @click="start">
        {{ done ? t("editVideo.publish.again") : t("editVideo.publish.start") }}
      </button>
      <p v-if="message" class="ek-note min-w-0 flex-1 break-words" :class="{ 'ek-error': status?.state === 'failed' }" data-testid="edit-video-publish-message">
        {{ message }}
      </p>
      <button v-if="writing" type="button" class="ek-tool shrink-0" data-testid="edit-video-publish-cancel" @click="cancel">
        {{ t("editVideo.render.cancel") }}
      </button>
    </div>
    <template v-if="done">
      <RenderedPath :label="t('editVideo.publish.done')" :path="done.textPath" testid="edit-video-publish" />
      <p v-if="stale" class="ek-note" data-testid="edit-video-publish-stale">{{ t("editVideo.publish.stale") }}</p>
      <textarea class="ek-input h-48 w-full resize-y font-mono text-xs" readonly :value="done.text" data-testid="edit-video-publish-text" />
      <button type="button" class="ek-tool self-start" data-testid="edit-video-publish-copy" @click="copy(done.text)">
        <span class="material-symbols-outlined" aria-hidden="true">{{ copied ? "check" : "content_copy" }}</span><span>{{
          copied ? t("editVideo.render.copied") : t("editVideo.publish.copy")
        }}</span>
      </button>
    </template>
  </section>
</template>
