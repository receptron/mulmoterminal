<script setup lang="ts">
// A session that says it is running but has reported nothing for a while (#4387). A hint, not an
// alarm: no colour of its own and no motion, since a long build is quiet too.
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { QUIET_AFTER_MINUTES } from "../../common/quietFrame";

const { t } = useI18n();
const words = computed(() => t("status.quiet", { minutes: QUIET_AFTER_MINUTES }));
</script>

<template>
  <span data-testid="quiet-mark" class="inline-flex flex-none items-center text-[14px] opacity-80" role="img" :aria-label="words" :data-tip="words"
    ><span class="material-symbols-outlined" aria-hidden="true">hourglass_empty</span></span
  >
</template>
