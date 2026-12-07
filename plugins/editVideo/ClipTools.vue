<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { EDIT_VIDEO_MESSAGES } from "./i18n";

// The toolbar's tools for the selected clip and the play head: split, move earlier or later, delete.
defineProps<{
  canSplit: boolean;
  canEarlier: boolean;
  canLater: boolean;
  canDelete: boolean;
}>();
const emit = defineEmits<{ split: []; earlier: []; later: []; delete: [] }>();

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });
</script>

<template>
  <button type="button" data-testid="edit-video-split" class="ek-tool" :disabled="!canSplit" :title="t('editVideo.timeline.split')" @click="emit('split')">
    <span class="material-symbols-outlined" aria-hidden="true">content_cut</span><span class="ek-sr">{{ t("editVideo.timeline.split") }}</span>
  </button>
  <button
    type="button"
    data-testid="edit-video-move-earlier"
    class="ek-tool"
    :disabled="!canEarlier"
    :title="t('editVideo.timeline.earlier')"
    @click="emit('earlier')"
  >
    <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span><span class="ek-sr">{{ t("editVideo.timeline.earlier") }}</span>
  </button>
  <button type="button" data-testid="edit-video-move-later" class="ek-tool" :disabled="!canLater" :title="t('editVideo.timeline.later')" @click="emit('later')">
    <span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span><span class="ek-sr">{{ t("editVideo.timeline.later") }}</span>
  </button>
  <button type="button" data-testid="edit-video-delete" class="ek-tool" :disabled="!canDelete" :title="t('editVideo.timeline.delete')" @click="emit('delete')">
    <span class="material-symbols-outlined" aria-hidden="true">delete</span><span class="ek-sr">{{ t("editVideo.timeline.delete") }}</span>
  </button>
</template>
