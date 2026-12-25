<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { HEADER_BUTTON_CLASS } from "./headerButtonClasses";
import TerminalHistoryDialog from "./TerminalHistoryDialog.vue";
import { readTerminalHistory } from "./terminalHistory";

// tmux keeps a shell's scrollback, so a drag in the terminal reaches only the lines on screen (#782).
/** `running` offers the button. Output already open stays open when the shell ends, since it cannot be read again. */
const props = defineProps<{ sessionId: string; running: boolean; readBrowserBuffer: () => string }>();
const { t } = useI18n();

const reading = ref(false);
const shown = ref<{ text: string | null } | null>(null);

async function open(): Promise<void> {
  if (reading.value) return;
  reading.value = true;
  const session = props.sessionId;
  const text = await readTerminalHistory(session, props.readBrowserBuffer);
  reading.value = false;
  if (props.sessionId === session) shown.value = { text };
}
</script>

<template>
  <button
    v-if="running"
    type="button"
    data-testid="terminal-history-open"
    :class="HEADER_BUTTON_CLASS"
    :data-tip="t('terminalHistory.open')"
    :aria-label="t('terminalHistory.open')"
    :aria-busy="reading"
    @click="open"
  >
    <span class="material-symbols-outlined text-[18px]" aria-hidden="true">subject</span>
  </button>
  <TerminalHistoryDialog v-if="shown" :text="shown.text" @close="shown = null" />
</template>
