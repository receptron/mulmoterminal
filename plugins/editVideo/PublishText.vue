<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { EDIT_VIDEO_MESSAGES } from "./i18n";
import type { PublishTextStatus } from "./publishTextStatus";
import RenderedPath from "./RenderedPath.vue";
import { useCopied } from "./useCopied";

// The publish text of the card's render: a button that has Claude Code write it, a way to stop it, and the text to
// copy once written. The button is offered only for a finished render of the card's edit whose captions are done.
const props = defineProps<{
  status: PublishTextStatus | null;
  stale: boolean;
  /** The card's edit was rendered here with captions, which leaves the transcript the text is written from. */
  canWrite: boolean;
}>();
const emit = defineEmits<{ start: []; cancel: [] }>();

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });
const { copied, copy } = useCopied();

const message = computed((): string | null => {
  const status = props.status;
  switch (status?.state) {
    case "writing":
      return t("editVideo.publish.writing");
    case "cancelled":
      return t("editVideo.publish.cancelled");
    case "unavailable":
      return t("editVideo.publish.unavailable", { commands: status.missing.join(", ") });
    case "failed":
      return t("editVideo.publish.failed", { error: status.error });
    case "blocked":
      return t(`editVideo.publish.blocked.${status.reason}`);
    default:
      return null;
  }
});
const done = computed(() => (props.status?.state === "done" ? props.status : null));
const writing = computed(() => props.status?.state === "writing");
const shown = computed(() => props.canWrite || message.value !== null || done.value !== null);
</script>

<template>
  <section v-if="shown" class="flex flex-col gap-2 border-b border-[var(--ek-border)] px-3 py-2" data-testid="edit-video-publish">
    <h3 class="ek-heading">{{ t("editVideo.publish.heading") }}</h3>
    <div class="flex items-center gap-2">
      <button v-if="canWrite && !writing" type="button" class="ek-btn shrink-0" data-testid="edit-video-publish-start" @click="emit('start')">
        {{ done ? t("editVideo.publish.again") : t("editVideo.publish.start") }}
      </button>
      <p v-if="message" class="ek-note min-w-0 flex-1 break-words" :class="{ 'ek-error': status?.state === 'failed' }" data-testid="edit-video-publish-message">
        {{ message }}
      </p>
      <button v-if="writing" type="button" class="ek-tool shrink-0" data-testid="edit-video-publish-cancel" @click="emit('cancel')">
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
