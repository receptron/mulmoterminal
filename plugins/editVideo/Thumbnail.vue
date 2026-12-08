<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { Clip } from "./edit";
import { EDIT_VIDEO_MESSAGES } from "./i18n";
import { thumbnailClient } from "./outputJobClients";
import type { RenderStatus } from "./renderStatus";
import RenderedPath from "./RenderedPath.vue";
import { outputJobMessage } from "./outputJobMessage";
import { useOutputJob } from "./useOutputJob";
import { grantedVideoUrl } from "./videoSource";

// The thumbnail of the card's render: a button that has Claude Code write its catch line and mulmorecast burn it into
// a frame, a way to stop it, and the picture once made. Offered when a render of the card's edit finished with its
// captions, which leaves the transcript the catch line is written from.
const props = defineProps<{
  videoPath: string | null;
  clips: readonly Clip[];
  render: RenderStatus | null;
  /** The render is of an edit the card no longer has. */
  renderStale: boolean;
}>();

const { status, working, stale, start, cancel } = useOutputJob(
  thumbnailClient,
  () => props.videoPath,
  () => props.clips,
);
const canMake = computed(() => props.render?.state === "done" && props.render.captions.state === "done" && !props.renderStale);

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });

const message = computed((): string | null => {
  const said = outputJobMessage(status.value);
  return said === null ? null : t(`editVideo.thumbnail.${said.key}`, said.params ?? {});
});
const done = computed(() => (status.value?.state === "done" ? status.value : null));
const shown = computed(() => canMake.value || message.value !== null || done.value !== null);

// A fresh grant for each finished thumbnail, so a remade picture at the same path is not served from the cache.
const imageUrl = ref<string | null>(null);
watch(done, async (made) => {
  imageUrl.value = null;
  if (made === null) return;
  try {
    const url = await grantedVideoUrl(made.thumbnailPath);
    if (done.value === made) imageUrl.value = url;
  } catch (error) {
    console.error("[editVideo] could not show the thumbnail", error);
  }
});
</script>

<template>
  <section v-if="shown" class="flex flex-col gap-2 border-b border-[var(--ek-border)] px-3 py-2" data-testid="edit-video-thumbnail">
    <h3 class="ek-heading">{{ t("editVideo.thumbnail.heading") }}</h3>
    <div class="flex items-center gap-2">
      <button v-if="canMake && !working" type="button" class="ek-btn shrink-0" data-testid="edit-video-thumbnail-start" @click="start">
        {{ done ? t("editVideo.thumbnail.again") : t("editVideo.thumbnail.start") }}
      </button>
      <p
        v-if="message"
        class="ek-note min-w-0 flex-1 break-words"
        :class="{ 'ek-error': status?.state === 'failed' }"
        data-testid="edit-video-thumbnail-message"
      >
        {{ message }}
      </p>
      <button v-if="working" type="button" class="ek-tool shrink-0" data-testid="edit-video-thumbnail-cancel" @click="cancel">
        {{ t("editVideo.render.cancel") }}
      </button>
    </div>
    <template v-if="done">
      <RenderedPath :label="t('editVideo.thumbnail.done')" :path="done.thumbnailPath" testid="edit-video-thumbnail" />
      <p v-if="stale" class="ek-note" data-testid="edit-video-thumbnail-stale">{{ t("editVideo.thumbnail.stale") }}</p>
      <p class="ek-note" data-testid="edit-video-thumbnail-catch">{{ t("editVideo.thumbnail.catchLine", { line: done.catchLine }) }}</p>
      <img
        v-if="imageUrl"
        :src="imageUrl"
        :alt="t('editVideo.thumbnail.image', { line: done.catchLine })"
        class="w-full max-w-md self-start rounded border border-[var(--ek-border)]"
        data-testid="edit-video-thumbnail-image"
      />
    </template>
  </section>
</template>
