<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { HOVER_TIP_ID, useHoverTipAnchor } from "../composables/useHoverTip";
import { modelBadge, type BadgeAgent } from "./modelBadge";
import { badgeTip } from "./tipContent";
import { CELL_HEADER_INK_DIM } from "./cellChromeClasses";
import { useContextChipDisplay } from "../composables/useContextChipDisplay";

// Which model is running + how full its context is, e.g. `Opus · ctx 35%` or `Opus · ctx 650k left`. Nothing renders until
// the transcript has told us the model; the text and the tip's wording are decided in ./modelBadge.
const props = defineProps<{
  agent: BadgeAgent;
  model: string | null;
  contextTokens: number;
  /** The window the agent stated, when it stated one — codex does, Claude does not. `undefined`
   *  is admitted rather than made optional: it arrives off the wire object, where the field is
   *  simply absent for every other agent. */
  contextWindow: number | null | undefined;
}>();

const { t } = useI18n();
const { contextDisplay, toggleContextDisplay } = useContextChipDisplay();

const badge = computed(() => (props.model ? modelBadge(props.agent, props.model, props.contextTokens, props.contextWindow, contextDisplay.value) : null));
const toggleHint = computed(() => t(contextDisplay.value === "percent" ? "tips.cell.contextShowRemaining" : "tips.cell.contextShowPercent"));

// The badge shortens the model to `Opus`; the tip is where the full name and the token counts live.
const { described, show: showTip, hide: hideTip } = useHoverTipAnchor(() => [...badgeTip(badge.value?.title ?? ""), { head: toggleHint.value }]);

// A mouse click has already closed the tip (HoverTip.vue closes on pointerdown); a keyboard press has
// not, so an open tip is redrawn or it would go on offering the reading now on screen.
function toggleReading(event: Event) {
  const tipWasOpen = described.value;
  toggleContextDisplay();
  if (tipWasOpen) showTip(event);
}
</script>

<template>
  <!-- A button so a click switches the reading instead of zooming the cell (cellHeaderZoom.ts). -->
  <button
    v-if="badge"
    type="button"
    data-testid="model-badge"
    class="flex-none cursor-pointer whitespace-nowrap border-0 bg-transparent p-0 font-mono text-[10px] tracking-[0.02em]"
    :class="CELL_HEADER_INK_DIM"
    :aria-describedby="described ? HOVER_TIP_ID : undefined"
    @click.stop="toggleReading"
    @pointerenter="showTip"
    @pointerleave="hideTip"
    @focusin="showTip"
    @focusout="hideTip"
  >
    {{ badge.text }}
  </button>
</template>
