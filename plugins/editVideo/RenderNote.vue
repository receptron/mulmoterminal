<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { RenderStatus } from "./renderStatus";
import { EDIT_VIDEO_MESSAGES } from "./i18n";

// Where the card's render is: running (with a way to stop it), the file it wrote, or why it stopped. Nothing before one.
const props = defineProps<{
  status: RenderStatus | null;
  stale: boolean;
}>();
const emit = defineEmits<{ cancel: [] }>();

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });

const COPIED_NOTICE_MS = 1500;
const copied = ref(false);

const message = computed((): string | null => {
  const status = props.status;
  switch (status?.state) {
    case "rendering":
      return t("editVideo.render.rendering");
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
const outputPath = computed(() => (props.status?.state === "done" ? props.status.outputPath : null));

async function copyPath() {
  if (outputPath.value === null) return;
  try {
    await navigator.clipboard.writeText(outputPath.value);
    copied.value = true;
    setTimeout(() => (copied.value = false), COPIED_NOTICE_MS);
  } catch (error) {
    console.error(`[editVideo] could not copy ${outputPath.value}`, error);
  }
}
</script>

<template>
  <div v-if="message || outputPath" class="flex flex-col gap-1 border-b border-[var(--ek-border)] px-3 py-2" data-testid="edit-video-render">
    <div v-if="message" class="flex items-center gap-2">
      <p class="ek-note min-w-0 flex-1 break-words" :class="{ 'ek-error': status?.state === 'failed' }" data-testid="edit-video-render-message">
        {{ message }}
      </p>
      <button v-if="status?.state === 'rendering'" type="button" class="ek-tool shrink-0" data-testid="edit-video-render-cancel" @click="emit('cancel')">
        {{ t("editVideo.render.cancel") }}
      </button>
    </div>
    <div v-if="outputPath" class="flex min-w-0 items-center gap-2" :title="outputPath">
      <span class="ek-note shrink-0">{{ t("editVideo.render.done") }}</span>
      <!-- Right-to-left only so a long folder loses its START to the ellipsis; the bdi keeps the path itself left-to-right. -->
      <span class="ek-value min-w-0 flex-1 truncate" dir="rtl" data-testid="edit-video-render-path"
        ><bdi dir="ltr">{{ outputPath }}</bdi></span
      >
      <button
        type="button"
        class="ek-tool shrink-0"
        data-testid="edit-video-render-copy"
        :title="copied ? t('editVideo.render.copied') : t('editVideo.render.copy')"
        @click="copyPath"
      >
        <span class="material-symbols-outlined" aria-hidden="true">{{ copied ? "check" : "content_copy" }}</span><span class="ek-sr">{{
          copied ? t("editVideo.render.copied") : t("editVideo.render.copy")
        }}</span>
      </button>
    </div>
    <p v-if="outputPath && stale" class="ek-note" data-testid="edit-video-render-stale">{{ t("editVideo.render.stale") }}</p>
  </div>
</template>
