<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { Clip } from "./edit";
import { EDIT_VIDEO_MESSAGES } from "./i18n";
import { thumbnailClient } from "./outputJobClients";
import type { RenderStatus } from "./renderStatus";
import RenderedPath from "./RenderedPath.vue";
import { outputJobMessage } from "./outputJobMessage";
import type { ThumbnailAsked } from "./thumbnailStatus";
import { useOutputJob } from "./useOutputJob";
import { grantedVideoUrl } from "./videoSource";

// The thumbnail of the card's render: a button that has Claude Code write its catch line and mulmorecast burn it into
// a frame, a way to stop it, and the picture once made, with its line to fix and draw again. Offered when a render of
// the card's edit finished with its captions, which leaves the transcript the catch line is written from.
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

/** The card started the run that works now with a fixed line, so it draws that line rather than asking Claude Code. */
const drawingFix = ref(false);
const message = computed((): string | null => {
  if (working.value && drawingFix.value) return t("editVideo.thumbnail.fix.drawing");
  const said = outputJobMessage(status.value);
  return said === null ? null : t(`editVideo.thumbnail.${said.key}`, said.params ?? {});
});
const done = computed(() => (status.value?.state === "done" ? status.value : null));

const startWith = async (asked: ThumbnailAsked): Promise<void> => {
  drawingFix.value = "catchLine" in asked;
  await start(asked);
};
const make = () => startWith(done.value ? { regenerate: true } : {});

// The line as the person types it, set back to what was drawn each time a thumbnail is finished.
const line = ref("");
const fixable = computed(() => done.value !== null && canMake.value && !stale.value && !working.value);
// As mulmorecast takes it: runs of spaces as one, and counted by character, not by UTF-16 unit.
const fixedLine = computed(() => line.value.replaceAll(/\s+/gu, " ").trim());
const lineChanged = computed(() => {
  const made = done.value;
  const length = [...fixedLine.value].length;
  return made !== null && length > 0 && length <= made.maxChars && fixedLine.value !== made.catchLine;
});
const saveLine = async (): Promise<void> => {
  const made = done.value;
  if (made === null || !lineChanged.value) return;
  await startWith({ catchLine: { madeFrom: made.madeFrom, catchLine: fixedLine.value } });
};
const shown = computed(() => canMake.value || message.value !== null || done.value !== null);

// A fresh grant for each finished thumbnail, so a remade picture at the same path is not served from the cache.
const imageUrl = ref<string | null>(null);
watch(done, async (made) => {
  imageUrl.value = null;
  if (made === null) return;
  line.value = made.catchLine;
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
      <button v-if="canMake && !working" type="button" class="ek-btn shrink-0" data-testid="edit-video-thumbnail-start" @click="make">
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
      <div v-if="fixable" class="flex flex-col gap-1" data-testid="edit-video-thumbnail-fix">
        <label class="flex flex-col gap-1">
          <span class="ek-label">{{ t("editVideo.thumbnail.fix.label", { count: [...line].length, max: done.maxChars }) }}</span>
          <input v-model="line" type="text" class="ek-input" data-testid="edit-video-thumbnail-fix-line" />
        </label>
        <div class="flex items-center gap-2">
          <button type="button" class="ek-btn shrink-0" :disabled="!lineChanged" data-testid="edit-video-thumbnail-fix-save" @click="saveLine">
            {{ t("editVideo.thumbnail.fix.save") }}
          </button>
          <p class="ek-note min-w-0 flex-1">{{ t("editVideo.thumbnail.fix.note") }}</p>
        </div>
      </div>
      <p v-else class="ek-note" data-testid="edit-video-thumbnail-catch">{{ t("editVideo.thumbnail.catchLine", { line: done.catchLine }) }}</p>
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
