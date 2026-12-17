<script setup lang="ts">
// A bathhouse tub under its painted wall: the water ripples, steams, bubbles and comes to a rolling
// boil as the load climbs, and on the finale boils over in a splash and a cloud of steam.
import { computed, inject, ref } from "vue";
import { HOT } from "./heatPalette";
import type { StageLevel } from "./stageLevel";
import { HEAT_SEED, type HeatFigureProps } from "./heatFigure";
import { sentoMuralFor } from "./sentoMural";
import HeatGlow from "./HeatGlow.vue";
import HeatSentoMural from "./HeatSentoMural.vue";

const props = defineProps<HeatFigureProps>();

const seed = inject(HEAT_SEED, ref(0));
const mural = computed(() => sentoMuralFor(seed.value));

const WATER_BY_LEVEL: Record<StageLevel, string> = { 0: "#5fb3d9", 1: "#5fb3d9", 2: "#7fb7c9", 3: "#d9925a", 4: HOT.lava, 5: HOT.lava };
const STEAM_BY_LEVEL: Record<StageLevel, number> = { 0: 0, 1: 1, 2: 3, 3: 5, 4: 8, 5: 0 };
const BUBBLES_BY_LEVEL: Record<StageLevel, number> = { 0: 0, 1: 0, 2: 0, 3: 4, 4: 9, 5: 0 };
const STEAM_SECONDS_BY_LEVEL: Record<StageLevel, number> = { 0: 2, 1: 2, 2: 1.6, 3: 1.2, 4: 0.8, 5: 1 };
const SURFACE_Y = 136;
const TUB_FLOOR_Y = 178;
const SPREAD = { left: 36, width: 128 } as const;
const BUCKET_YELLOW = "#f2c230";

const spreadX = (index: number, count: number): number => SPREAD.left + ((index + 0.5) * SPREAD.width) / count;
const steam = computed(() => {
  const count = STEAM_BY_LEVEL[props.level];
  return Array.from({ length: count }, (_, index) => ({ x: spreadX(index, count), begin: `${(index * 0.37) % 1.2}s` }));
});
const bubbles = computed(() => {
  const count = BUBBLES_BY_LEVEL[props.level];
  return Array.from({ length: count }, (_, index) => ({ x: spreadX(index, count), r: 2 + (index % 3), begin: `${(index * 0.23) % 0.9}s` }));
});
const steamDur = computed(() => `${STEAM_SECONDS_BY_LEVEL[props.level]}s`);
const SPLASH = [-70, -48, -28, -10, 8, 26, 46, 68].map((dx, index) => ({ dx, peak: -70 - (index % 3) * 22, dur: `${0.9 + (index % 4) * 0.15}s` }));
const CLOUDS = [
  { x: 50, y: 70, r: 40 },
  { x: 100, y: 55, r: 52 },
  { x: 150, y: 70, r: 40 },
  { x: 100, y: 110, r: 46 },
];
</script>

<template>
  <g>
    <HeatSentoMural :mural="mural" />
    <HeatGlow v-if="level < 5" :x="100" :y="170" :r="80" :level="level" :animate="animate" />
    <rect x="20" y="128" width="160" height="58" rx="4" :fill="palette.metal" :stroke="palette.ink" stroke-width="3" />
    <rect x="27" :y="SURFACE_Y" width="146" :height="TUB_FLOOR_Y - SURFACE_Y" :fill="WATER_BY_LEVEL[level]" opacity="0.85" />
    <path :d="`M27 ${SURFACE_Y} Q63 ${SURFACE_Y - 3} 100 ${SURFACE_Y} T173 ${SURFACE_Y}`" fill="none" :stroke="palette.highlight" stroke-width="2">
      <animate
        v-if="animate && level >= 1 && level < 5"
        attributeName="d"
        :values="`M27 ${SURFACE_Y} Q63 ${SURFACE_Y - 3} 100 ${SURFACE_Y} T173 ${SURFACE_Y};M27 ${SURFACE_Y} Q63 ${SURFACE_Y + 3} 100 ${SURFACE_Y} T173 ${SURFACE_Y};M27 ${SURFACE_Y} Q63 ${SURFACE_Y - 3} 100 ${SURFACE_Y} T173 ${SURFACE_Y}`"
        :dur="level === 4 ? '0.3s' : '1.4s'"
        repeatCount="indefinite"
      />
    </path>
    <path d="M150 112 L176 112 L172 128 L154 128 Z" :fill="BUCKET_YELLOW" :stroke="palette.ink" stroke-width="2" />
    <circle
      v-for="bubble in bubbles"
      :key="bubble.x"
      :cx="bubble.x"
      :cy="TUB_FLOOR_Y - 4"
      :r="bubble.r"
      fill="none"
      :stroke="palette.highlight"
      stroke-width="1.5"
    >
      <animate v-if="animate" attributeName="cy" :values="`${TUB_FLOOR_Y - 4};${SURFACE_Y + 2}`" dur="0.9s" :begin="bubble.begin" repeatCount="indefinite" />
    </circle>
    <path
      v-for="wisp in steam"
      :key="wisp.x"
      :d="`M${wisp.x} ${SURFACE_Y - 4} q-6 -10 0 -20 q6 -10 0 -20`"
      fill="none"
      :stroke="palette.smoke"
      stroke-width="4"
      stroke-linecap="round"
      opacity="0"
    >
      <animateTransform
        v-if="animate"
        attributeName="transform"
        type="translate"
        values="0 0;0 -36"
        :dur="steamDur"
        :begin="wisp.begin"
        repeatCount="indefinite"
      />
      <animate v-if="animate" attributeName="opacity" values="0.85;0" :dur="steamDur" :begin="wisp.begin" repeatCount="indefinite" />
    </path>
    <g v-if="level === 5">
      <circle v-for="drop in SPLASH" :key="drop.dx" cx="100" :cy="SURFACE_Y" r="6" :fill="WATER_BY_LEVEL[level]">
        <animateMotion :path="`M0 0 Q${drop.dx / 2} ${drop.peak} ${drop.dx} 50`" :dur="drop.dur" fill="freeze" />
        <animate attributeName="opacity" values="1;1;0" :dur="drop.dur" fill="freeze" />
      </circle>
      <circle v-for="cloud in CLOUDS" :key="`${cloud.x}-${cloud.y}`" :cx="cloud.x" :cy="cloud.y" r="4" :fill="palette.smoke">
        <animate attributeName="r" :values="`4;${cloud.r}`" dur="0.8s" fill="freeze" />
        <animate attributeName="opacity" values="0.9;0" dur="1.5s" fill="freeze" />
      </circle>
    </g>
  </g>
</template>
