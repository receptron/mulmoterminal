<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { EDIT_VIDEO_MESSAGES } from "./i18n";

// A file a render wrote: what it is, its path (losing the start of a long folder, not the name), and a copy button.
const props = defineProps<{
  label: string;
  path: string;
  testid: string;
}>();

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });

const COPIED_NOTICE_MS = 1500;
const copied = ref(false);

async function copyPath() {
  try {
    await navigator.clipboard.writeText(props.path);
    copied.value = true;
    setTimeout(() => (copied.value = false), COPIED_NOTICE_MS);
  } catch (error) {
    console.error(`[editVideo] could not copy ${props.path}`, error);
  }
}
</script>

<template>
  <div class="flex min-w-0 items-center gap-2" :title="path">
    <span class="ek-note shrink-0">{{ label }}</span>
    <!-- Right-to-left only so a long folder loses its START to the ellipsis; the bdi keeps the path itself left-to-right. -->
    <span class="ek-value min-w-0 flex-1 truncate" dir="rtl" :data-testid="`${testid}-path`"
      ><bdi dir="ltr">{{ path }}</bdi></span
    >
    <button
      type="button"
      class="ek-tool shrink-0"
      :data-testid="`${testid}-copy`"
      :title="copied ? t('editVideo.render.copied') : t('editVideo.render.copy')"
      @click="copyPath"
    >
      <span class="material-symbols-outlined" aria-hidden="true">{{ copied ? "check" : "content_copy" }}</span><span class="ek-sr">{{
        copied ? t("editVideo.render.copied") : t("editVideo.render.copy")
      }}</span>
    </button>
  </div>
</template>
