<script setup lang="ts">
// The burner a working roster row shows in place of its status dot (#4387).
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { BURNER_LEVEL_KEY, showsAgentCount, type Burner, type BurnerLevel } from "./burner";

const props = defineProps<{ burner: Burner }>();
const { t } = useI18n();

// Its own dark background in every theme: the bar behind it is the directory's colour, which may be
// the flame's, and a light panel leaves the flame and the number too faint.
const CHIP = "inline-flex h-[18px] flex-none items-center gap-0.5 rounded-[4px] bg-[#111111] px-0.5";
const FLAME = "M0-10C2.4-6.5 3-4.6 3-2.8A3 3 0 0 1-3-2.8C-3-4.6-2.4-6.5 0-10Z";
const FLAMES = [
  { x: 4.5, side: true, delay: "[animation-delay:-0.5s]" },
  { x: 10, side: false, delay: "" },
  { x: 15.5, side: true, delay: "[animation-delay:-0.25s]" },
] as const;
const HEIGHT: Record<BurnerLevel, { middle: number; side: number }> = {
  simmer: { middle: 0.4, side: 0.32 },
  cook: { middle: 0.85, side: 0.65 },
  burn: { middle: 1.25, side: 0.95 },
};
const COLOR: Record<BurnerLevel, string> = { simmer: "text-[#4a9eff]", cook: "text-[#4a9eff]", burn: "text-[#ef4444]" };
// Only the strong flame moves: the roster spends its motion on rows that need the user (rosterAlertClasses.ts).
const SWAY = "origin-bottom animate-burner-flame [transform-box:fill-box] motion-reduce:animate-none";

const level = computed(() => props.burner.level);
const flameHeight = (side: boolean): number => HEIGHT[level.value][side ? "side" : "middle"];
const label = computed(() => {
  const levelText = t(BURNER_LEVEL_KEY[level.value]);
  return showsAgentCount(props.burner) ? t("status.burner.withAgents", { level: levelText, count: props.burner.agents }) : levelText;
});
</script>

<template>
  <span data-testid="cockpit-burner" :data-level="level" :class="[CHIP, COLOR[level]]" role="img" :aria-label="label" :data-tip="label">
    <svg viewBox="0 0 20 16" class="h-4 w-5" aria-hidden="true">
      <g v-for="flame in FLAMES" :key="flame.x" :transform="`translate(${flame.x} 13.5) scale(1 ${flameHeight(flame.side)})`">
        <g :class="level === 'burn' ? [SWAY, flame.delay] : ''">
          <path :d="FLAME" fill="currentColor" />
          <path :d="FLAME" fill="#fff" fill-opacity="0.65" transform="scale(0.5)" />
        </g>
      </g>
      <path d="M1 15h18" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
    </svg>
    <span v-if="showsAgentCount(burner)" data-testid="cockpit-agents" class="pr-0.5 text-[11px] font-bold tabular-nums" aria-hidden="true">{{
      burner.agents
    }}</span>
  </span>
</template>
