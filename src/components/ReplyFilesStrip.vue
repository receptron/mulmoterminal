<script setup lang="ts">
// The files the pane cell's last reply names (#4033), one chip each under the Files pane's header.
// Nothing opens by itself: a chip is a click away, and the click goes where a terminal path's does.
// Shown whenever there is a session, files or not: for an agent that reports no turn end the refresh
// button is the only way to find the first one.
import { onBeforeUnmount, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useReplyFiles } from "../composables/useReplyFiles";
import type { AttentionStatus } from "./attentionStatus";

const props = defineProps<{
  sessionId: string | null;
  agent: string | null;
  status: AttentionStatus | null;
}>();
const emit = defineEmits<{ (e: "open", path: string): void; (e: "shown", session: string | null, files: string[]): void }>();
const { t } = useI18n();

const { files, refresh } = useReplyFiles(
  () => (props.sessionId ? { sessionId: props.sessionId, agent: props.agent } : null),
  () => props.status,
);
// What is on screen, after it renders: the header's mark counts files as seen only from here (#4065).
watch(
  () => [props.sessionId, files.value] as const,
  ([session, shown]) => emit("shown", session, shown),
  { immediate: true, flush: "post" },
);
onBeforeUnmount(() => emit("shown", null, []));
const nameOf = (path: string): string => path.split(/[\\/]/).pop() ?? path;
</script>

<template>
  <div v-if="sessionId" class="flex flex-none items-center gap-1.5 overflow-x-auto border-b border-border bg-panel px-4 py-1.5" data-testid="reply-files-strip">
    <span class="flex-none font-sans text-[11px] text-muted">{{ t("replyFiles.label") }}</span>
    <span v-if="files.length === 0" class="flex-none font-sans text-[11px] text-dim" data-testid="reply-files-none">{{ t("replyFiles.none") }}</span>
    <button
      v-for="file in files"
      :key="file"
      type="button"
      class="max-w-[16rem] flex-none cursor-pointer truncate rounded border border-border bg-transparent px-1.5 py-0.5 font-mono text-[11px] text-secondary hover:bg-hover hover:text-fg"
      :data-tip="file"
      :aria-label="t('replyFiles.open', { path: file })"
      data-testid="reply-file"
      @click="emit('open', file)"
    >
      {{ nameOf(file) }}
    </button>
    <button
      type="button"
      class="ml-auto flex-none cursor-pointer border-none bg-transparent p-0 text-[16px] text-muted hover:text-fg"
      :data-tip="t('replyFiles.refresh')"
      :aria-label="t('replyFiles.refresh')"
      data-testid="reply-files-refresh"
      @click="refresh()"
    >
      <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
    </button>
  </div>
</template>
