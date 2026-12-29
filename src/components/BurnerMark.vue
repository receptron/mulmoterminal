<script setup lang="ts">
// The burner a working session shows in place of its status dot: its roster row, its dot in the folded
// roster and its cell's header (#4387).
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import BurnerEnma from "./BurnerEnma.vue";
import { burnerLabel, showsAgentCount, showsEnma, type Burner, type BurnerLevel } from "./burner";
import { playfulEffects } from "../composables/playfulEffects";

const props = defineProps<{
  burner: Burner;
  // A session the user set aside must not move, however hard it works (cellParked.ts).
  still?: boolean;
  // Said instead of the burner's own words, by a header with more to say.
  label?: string;
  // The flame alone, for a place too narrow for the number whose own tip says it all.
  decorative?: boolean;
}>();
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
const enma = computed(() => showsEnma(props.burner, playfulEffects.value));
// He takes the middle flame's place.
const flames = computed(() => FLAMES.filter((flame) => flame.side || !enma.value));
const flameHeight = (side: boolean): number => HEIGHT[level.value][side ? "side" : "middle"];
const words = computed(() => props.label ?? burnerLabel(props.burner, t));
const said = computed(() => (props.decorative ? { "aria-hidden": true } : { role: "img", "aria-label": words.value, "data-tip": words.value }));
const showsCount = computed(() => !props.decorative && showsAgentCount(props.burner));
const sways = computed(() => level.value === "burn" && !props.still);
</script>

<template>
  <span data-testid="cockpit-burner" :data-level="level" :class="[CHIP, COLOR[level]]" v-bind="said">
    <svg viewBox="0 0 20 16" class="h-4 w-5" aria-hidden="true">
      <g v-for="flame in flames" :key="flame.x" :transform="`translate(${flame.x} 13.5) scale(1 ${flameHeight(flame.side)})`">
        <g :class="sways ? [SWAY, flame.delay] : ''">
          <path :d="FLAME" fill="currentColor" />
          <path :d="FLAME" fill="#fff" fill-opacity="0.65" transform="scale(0.5)" />
        </g>
      </g>
      <BurnerEnma v-if="enma" />
      <path d="M1 15h18" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
    </svg>
    <span v-if="showsCount" data-testid="cockpit-agents" class="pr-0.5 text-[11px] font-bold tabular-nums" aria-hidden="true">{{ burner.agents }}</span>
  </span>
</template>
