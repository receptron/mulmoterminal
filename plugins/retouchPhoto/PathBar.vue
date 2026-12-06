<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { pathParts } from "./cardDisplay";
import { RETOUCH_MESSAGES } from "./i18n";

const props = defineProps<{ imagePath: string }>();

const { t } = useI18n({ messages: RETOUCH_MESSAGES });

const shownPath = computed(() => pathParts(props.imagePath));
const COPIED_NOTICE_MS = 1500;
const copied = ref(false);

async function copyPath() {
  try {
    await navigator.clipboard.writeText(props.imagePath);
    copied.value = true;
    setTimeout(() => (copied.value = false), COPIED_NOTICE_MS);
  } catch (error) {
    console.error(`[retouchPhoto] could not copy ${props.imagePath}`, error);
  }
}
</script>

<template>
  <div class="rp-pathbar" data-testid="retouch-path" :title="imagePath">
    <span class="material-symbols-outlined rp-path-icon" aria-hidden="true">photo</span>
    <span class="rp-path">
      <!-- Right-to-left only so a long folder loses its START to the ellipsis; the bdi keeps the path itself left-to-right. -->
      <span class="rp-folder"
        ><bdi dir="ltr">{{ shownPath.folder }}</bdi></span
      ><span class="rp-name">{{ shownPath.name }}</span>
    </span>
    <button
      type="button"
      data-testid="retouch-copy-path"
      class="ek-tool rp-copy"
      :title="copied ? t('retouchPhoto.pathCopied') : t('retouchPhoto.copyPath')"
      @click="copyPath"
    >
      <span class="material-symbols-outlined" aria-hidden="true">{{ copied ? "check" : "content_copy" }}</span><span class="ek-sr">{{
        copied ? t("retouchPhoto.pathCopied") : t("retouchPhoto.copyPath")
      }}</span>
    </button>
  </div>
</template>
