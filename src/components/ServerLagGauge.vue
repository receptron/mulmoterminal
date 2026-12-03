<script setup lang="ts">
// How late the server answered in the last minute (#3801), shown only when a person would feel it:
// typing and pasting queue behind a stalled server, and this tells that apart from a slow agent.
// Drawn on every platform — on Windows, which keeps no load average, it is the one reading.
import { computed, onMounted, onUnmounted } from "vue";
import { useI18n } from "vue-i18n";
import { useMachineLoad } from "../composables/useMachineLoad";
import { lagReadout, type LagTone } from "../../common/serverLag";

const { t } = useI18n();
const { lag, start, stop } = useMachineLoad();
onMounted(start);
onUnmounted(stop);

const view = computed(() => lagReadout(lag.value));
const TONE_CLASS: Record<LagTone, string> = { amber: "text-amber", err: "text-err-text" };
</script>

<template>
  <span
    v-if="view"
    class="ml-1.5 inline-flex flex-none items-center border-l border-border pl-2.5 font-mono text-[12px] leading-none"
    :class="TONE_CLASS[view.tone]"
    role="img"
    :aria-label="t('tips.toolbar.serverLag', { seconds: view.seconds })"
    :data-tip="t('tips.toolbar.serverLag', { seconds: view.seconds })"
    data-testid="server-lag"
    >lag {{ view.seconds }}s</span
  >
</template>
