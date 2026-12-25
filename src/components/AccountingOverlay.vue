<script setup lang="ts">
// Full-screen accounting view — the no-router replacement for MulmoClaude's
// /accounting standalone page. Opened from the first button on the Collections screen's top
// row via useAccountingView. Renders <AccountingView/> inside a PluginFrame shadow root (same
// package styles + material-icons alias as the chat-canvas card), but with NO
// selectedResult: the View self-fetches its books on mount and auto-selects one (or
// shows the first-run "New book" form on an empty workspace). The host seams
// (apiCall / subscribe / locale) are wired once in composables/accountingUi.ts.
import { AccountingView } from "@mulmoclaude/accounting-plugin/vue";
import accountingCss from "@mulmoclaude/accounting-plugin/style.css?inline";
import { ref, useTemplateRef, watch } from "vue";
import PluginFrame from "./PluginFrame.vue";
import { useAccountingView } from "../composables/useAccountingView";
import { enteredIn } from "../composables/leavingScreen";
import { useEscapeToClose } from "../composables/useEscapeToClose";
import { useI18n } from "vue-i18n";

const { t } = useI18n();

const { isOpen, close } = useAccountingView();

useEscapeToClose(isOpen, close);

// Only hidden once something was entered, so that it is still there on coming back. Otherwise made anew, with today's dates.
const screen = useTemplateRef("screen");
const isKept = ref(false);
watch(isOpen, () => {
  isKept.value = screen.value !== null && enteredIn(screen.value);
});
</script>

<template>
  <div
    v-if="isOpen || isKept"
    v-show="isOpen"
    ref="screen"
    class="fixed inset-x-0 top-(--screen-top) bottom-0 z-50 bg-deep"
    role="region"
    :aria-label="t('tips.overlays.accounting')"
  >
    <PluginFrame :css="accountingCss" height="100%">
      <AccountingView />
    </PluginFrame>
  </div>
</template>
