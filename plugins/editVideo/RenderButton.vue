<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { Renderable } from "./renderable";
import { EDIT_VIDEO_MESSAGES } from "./i18n";

// Renders the edit on the server. Off, with the reason as its title, when this edit cannot be rendered here.
const props = defineProps<{
  renderable: Renderable;
  ready: boolean;
  rendering: boolean;
}>();
const emit = defineEmits<{ start: [] }>();

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });

const title = computed(() => {
  if (!props.renderable.ok) return t(`editVideo.render.notRenderable.${props.renderable.reason}`);
  return props.ready ? t("editVideo.render.start") : t("editVideo.render.notReady");
});
</script>

<template>
  <button
    type="button"
    data-testid="edit-video-render-start"
    class="ek-tool"
    :disabled="!renderable.ok || !ready || rendering"
    :title="title"
    @click="emit('start')"
  >
    <span class="material-symbols-outlined" aria-hidden="true">movie</span><span class="ek-sr">{{ title }}</span>
  </button>
</template>
