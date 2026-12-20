<script setup lang="ts">
// The examples in an office chat nothing has been said in, and the way in from a file. Shown only
// while the message box is empty: choosing one fills the box, and it must never replace what the
// user typed there.
import { useI18n } from "vue-i18n";
import OfficeGuide from "./OfficeGuide.vue";

defineProps<{
  /** Nothing said and nothing sent in this conversation. */
  empty: boolean;
  draft: string;
}>();
const emit = defineEmits<{ start: [request: string]; choose: [] }>();
const { t } = useI18n();
</script>

<template>
  <template v-if="empty && draft === ''">
    <OfficeGuide place="documents" :empty="true" @start="(request: string) => emit('start', request)" />
    <p data-testid="office-drop-hint" class="m-0 flex flex-wrap items-center gap-1 font-sans text-[12px] text-dim">
      <span>{{ t("officeDrop.orDrop") }}</span>
      <button
        type="button"
        data-testid="office-drop-choose"
        class="flex cursor-pointer items-center gap-1 rounded-full border border-border bg-transparent px-2.5 py-0.5 text-[12px] text-fg hover:bg-hover"
        @click="emit('choose')"
      >
        <span class="material-symbols-outlined text-[15px] leading-none text-dim" aria-hidden="true">upload_file</span>
        <span>{{ t("officeDrop.choose") }}</span>
      </button>
    </p>
  </template>
</template>
