<script setup lang="ts">
// The close button over a launch form's top-right corner.
import { useI18n } from "vue-i18n";

const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();
</script>

<template>
  <button
    type="button"
    data-testid="cell-launch-cancel"
    class="absolute right-1.5 top-1.5 inline-flex h-[26px] w-7 cursor-pointer items-center justify-center rounded-md border-none bg-transparent text-[16px] leading-none text-secondary hover:bg-[var(--err-hover-bg)] hover:text-err-text"
    :data-tip="t('tips.launch.cancel')"
    :aria-label="t('tips.launch.cancel')"
    @click="emit('close')"
  >
    <span class="material-symbols-outlined" aria-hidden="true">close</span>
  </button>
</template>
