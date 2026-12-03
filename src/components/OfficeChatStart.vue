<script setup lang="ts">
// The top of an office conversation about a document: what the conversation before it left off
// with (composables/officeChatStart.ts). Draws nothing for a conversation about no document.
import { useI18n } from "vue-i18n";
import MarkdownProse from "./MarkdownProse.vue";
import { useOfficeChatStart } from "../composables/officeChatStart";

const props = defineProps<{
  sessionId: string | null;
  /** When the conversation's first turn began, ms since the epoch; null when nothing has been said. */
  startedAt: number | null;
}>();

const { t, locale } = useI18n();
const starts = useOfficeChatStart(
  () => props.sessionId,
  () => props.startedAt,
);
const dayOf = (ms: number): string => new Intl.DateTimeFormat(locale.value, { month: "long", day: "numeric" }).format(ms);
</script>

<template>
  <section
    v-for="start in starts"
    :key="start.id"
    data-testid="office-chat-start"
    class="rounded-lg border border-border bg-panel px-3 py-2"
    :aria-label="t('office.startHeading', { title: start.title, date: dayOf(start.note.at) })"
  >
    <p class="m-0 flex items-center gap-1 text-[12px] font-medium text-fg">
      <span class="material-symbols-outlined text-[16px] text-dim" aria-hidden="true">history</span>
      <span class="min-w-0 flex-1">{{ t("office.startHeading", { title: start.title, date: dayOf(start.note.at) }) }}</span>
    </p>
    <MarkdownProse :markdown="start.note.text" class="mt-1 text-[13px] leading-[1.6]" />
    <p class="m-0 mt-1 text-[11px] text-dim">{{ t("office.startHint") }}</p>
  </section>
</template>
