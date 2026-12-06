<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { AutoEditStatus } from "./autoEditStatus";
import { editLength, formatTime } from "./timeline";
import { EDIT_VIDEO_MESSAGES } from "./i18n";

// Where the automatic edit is: the step running, what stopped it, or what it did. Says nothing before a job.
const props = defineProps<{
  status: AutoEditStatus | null;
  downloading: boolean;
  modelError: string | null;
}>();
const emit = defineEmits<{ download: [] }>();

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });

const message = computed((): string | null => {
  const status = props.status;
  if (status === null || status.state === "none" || status.state === "needsModel") return null;
  switch (status.state) {
    case "queued":
      return t("editVideo.autoEdit.queued");
    case "running":
      return t(`editVideo.autoEdit.${status.step}`);
    case "unavailable":
      return t("editVideo.autoEdit.unavailable", { commands: status.missing.join(", ") });
    case "failed":
      return t("editVideo.autoEdit.failed", { error: status.error });
    case "done":
      return t("editVideo.autoEdit.done", {
        parts: status.result.clips.length,
        length: formatTime(editLength(status.result.clips)),
        duration: formatTime(status.result.sourceDuration_s),
      });
    default:
      return null;
  }
});
const working = computed(() => props.status?.state === "queued" || props.status?.state === "running" || props.downloading);
</script>

<template>
  <div class="flex flex-col items-start gap-1" data-testid="edit-video-auto-edit" :data-state="status?.state ?? 'none'">
    <p v-if="message" class="ek-note flex items-center gap-1" aria-live="polite">
      <span v-if="working" class="material-symbols-outlined animate-spin" aria-hidden="true">progress_activity</span>{{ message }}
    </p>
    <template v-if="status?.state === 'needsModel'">
      <p class="ek-note">{{ t("editVideo.autoEdit.needsModel") }}</p>
      <p v-if="downloading" class="ek-note flex items-center gap-1" aria-live="polite">
        <span class="material-symbols-outlined animate-spin" aria-hidden="true">progress_activity</span>{{ t("editVideo.autoEdit.downloading") }}
      </p>
      <button v-else type="button" class="ek-btn" data-testid="edit-video-download-model" @click="emit('download')">
        {{ t("editVideo.autoEdit.download") }}
      </button>
    </template>
    <p v-if="modelError" class="ek-note" role="alert">{{ t("editVideo.autoEdit.modelFailed", { error: modelError }) }}</p>
  </div>
</template>
