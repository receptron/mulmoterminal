<script setup lang="ts">
import { useI18n } from "vue-i18n";

// Shown where the terminal's own scrolling runs out of reach: scrolled up inside a full-screen agent
// that took the wheel (#3650), or at the top of the pane's copy-mode history (#3649). The way further
// back is offered rather than switched to: the conversation pane reads the whole session from its log.
const emit = defineEmits<{ open: [] }>();
const { t } = useI18n();
</script>

<template>
  <button
    type="button"
    data-testid="app-scroll-conversation"
    class="pointer-events-auto flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-panel/95 px-3 py-1 font-sans text-[12px] text-dim shadow-[0_2px_8px_rgba(0,0,0,0.35)] hover:text-fg"
    :aria-label="t('terminal.appScroll.open')"
    @click="emit('open')"
  >
    <span class="material-symbols-outlined text-[15px]" aria-hidden="true">chat</span>
    <span>{{ t("terminal.appScroll.open") }}</span>
  </button>
</template>
