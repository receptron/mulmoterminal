<script setup lang="ts">
// A steam locomotive: it stands puffing at the low levels, then its wheels turn and the smoke comes
// faster and thicker, sparks fly from the stack at the top, and on the finale it blows its whistle
// and steams off the right edge.
import { computed, useId } from "vue";
import { HOT } from "./heatPalette";
import type { StageLevel } from "./stageLevel";
import type { HeatFigureProps } from "./heatFigure";
import HeatGlow from "./HeatGlow.vue";
import HeatSpark from "./HeatSpark.vue";
import HeatBodyGradient from "./HeatBodyGradient.vue";

const props = defineProps<HeatFigureProps>();

const SMOKE_BY_LEVEL: Record<StageLevel, number> = { 0: 0, 1: 1, 2: 2, 3: 4, 4: 6, 5: 0 };
const PUFF_SECONDS_BY_LEVEL: Record<StageLevel, number> = { 0: 2, 1: 2, 2: 1.6, 3: 1.1, 4: 0.6, 5: 1 };
// Seconds per turn of the wheels; 0 is standing still.
const TURN_SECONDS_BY_LEVEL: Record<StageLevel, number> = { 0: 0, 1: 0, 2: 1.2, 3: 0.6, 4: 0.25, 5: 0.25 };
const RAIL_Y = 176;
const SLEEPER_GAP = 20;
const STACK_TOP = { x: 134, y: 76 } as const;
const WHISTLE_TOP = { x: 88, y: 98 } as const;
const DRIVERS = [54, 92, 130].map((x) => ({ x, y: 160, r: 16 }));
const PONY = { x: 164, y: 166, r: 10 } as const;
const CRANK_RADIUS = 8;
const DEPART_DISTANCE = 240;
const DEPART = { begin: "0.6s", dur: "1.4s" } as const;

const bodyId = `heat-train-body-${useId()}`;
const sleepers = Array.from({ length: 12 }, (_, index) => index * SLEEPER_GAP - SLEEPER_GAP);
const turnSeconds = computed(() => TURN_SECONDS_BY_LEVEL[props.level]);
const turning = computed(() => props.animate && turnSeconds.value > 0);
const turnDur = computed(() => `${turnSeconds.value}s`);
const puffDur = computed(() => `${PUFF_SECONDS_BY_LEVEL[props.level]}s`);
const puffs = computed(() =>
  Array.from({ length: SMOKE_BY_LEVEL[props.level] }, (_, index) => ({
    index,
    drift: `${-40 - index * 8} ${-50 - (index % 2) * 14}`,
    begin: `${(index * PUFF_SECONDS_BY_LEVEL[props.level]) / SMOKE_BY_LEVEL[props.level]}s`,
  })),
);
const crankValues = `${CRANK_RADIUS} 0;0 ${CRANK_RADIUS};${-CRANK_RADIUS} 0;0 ${-CRANK_RADIUS};${CRANK_RADIUS} 0`;
const spinValues = (x: number, y: number): string => `0 ${x} ${y};360 ${x} ${y}`;
// Two short blasts and a long one, rising from the whistle.
const WHISTLE = [
  { begin: "0s", r: 18, dy: -40 },
  { begin: "0.25s", r: 18, dy: -40 },
  { begin: "0.5s", r: 34, dy: -70 },
];
</script>

<template>
  <g>
    <defs>
      <HeatBodyGradient :id="bodyId" :stops="palette.bodyStops" />
    </defs>
    <line x1="0" :y1="RAIL_Y" x2="200" :y2="RAIL_Y" :stroke="palette.ink" stroke-width="3" />
    <g>
      <animateTransform
        v-if="turning && level < 5"
        attributeName="transform"
        type="translate"
        :values="`0 0;${-SLEEPER_GAP} 0`"
        :dur="turnDur"
        repeatCount="indefinite"
      />
      <rect v-for="x in sleepers" :key="x" :x="x" :y="RAIL_Y + 2" width="12" height="5" :fill="palette.cap" />
    </g>
    <g>
      <animateTransform
        v-if="level === 5"
        attributeName="transform"
        type="translate"
        :values="`0 0;${DEPART_DISTANCE} 0`"
        :dur="DEPART.dur"
        :begin="DEPART.begin"
        calcMode="spline"
        keySplines="0.7 0 1 1"
        fill="freeze"
      />
      <!-- The stage may overflow and a wide terminal only clips at its own edge, so leaving means fading. -->
      <animate v-if="level === 5" attributeName="opacity" values="1;1;0" keyTimes="0;0.5;1" :dur="DEPART.dur" :begin="DEPART.begin" fill="freeze" />
      <HeatGlow v-if="level < 5" :x="50" :y="150" :r="60" :level="level" :animate="animate" />
      <rect x="22" y="82" width="56" height="8" rx="2" :fill="palette.cap" :stroke="palette.ink" stroke-width="2" />
      <rect x="28" y="88" width="44" height="66" :fill="`url(#${bodyId})`" :stroke="palette.ink" stroke-width="3" />
      <rect x="38" y="98" width="24" height="18" :fill="palette.highlight" opacity="0.6" :stroke="palette.ink" stroke-width="2" />
      <rect x="72" y="110" width="82" height="40" rx="6" :fill="`url(#${bodyId})`" :stroke="palette.ink" stroke-width="3" />
      <circle cx="154" cy="130" r="20" :fill="palette.cap" :stroke="palette.ink" stroke-width="3" />
      <path d="M96 110 Q96 98 106 98 Q116 98 116 110 Z" :fill="palette.cap" :stroke="palette.ink" stroke-width="2" />
      <rect :x="WHISTLE_TOP.x - 2" :y="WHISTLE_TOP.y" width="4" height="12" :fill="palette.metal" :stroke="palette.ink" stroke-width="1" />
      <path d="M128 110 L124 82 L144 82 L140 110 Z" :fill="palette.cap" :stroke="palette.ink" stroke-width="2" />
      <rect x="120" y="76" width="28" height="8" rx="2" :fill="palette.cap" :stroke="palette.ink" stroke-width="2" />
      <circle cx="160" cy="106" r="5" :fill="level >= 2 ? HOT.yellow : palette.metal" :stroke="palette.ink" stroke-width="1.5" />
      <path d="M162 150 L184 172 L160 172 Z" :fill="palette.cap" :stroke="palette.ink" stroke-width="2" />
      <g v-for="wheel in [...DRIVERS, PONY]" :key="wheel.x">
        <circle :cx="wheel.x" :cy="wheel.y" :r="wheel.r" :fill="palette.hole" :stroke="palette.ink" stroke-width="3" />
        <g :stroke="palette.metal" stroke-width="2">
          <animateTransform
            v-if="turning"
            attributeName="transform"
            type="rotate"
            :values="spinValues(wheel.x, wheel.y)"
            :dur="turnDur"
            repeatCount="indefinite"
          />
          <line :x1="wheel.x - wheel.r + 2" :y1="wheel.y" :x2="wheel.x + wheel.r - 2" :y2="wheel.y" />
          <line :x1="wheel.x" :y1="wheel.y - wheel.r + 2" :x2="wheel.x" :y2="wheel.y + wheel.r - 2" />
        </g>
      </g>
      <g>
        <animateTransform v-if="turning" attributeName="transform" type="translate" :values="crankValues" :dur="turnDur" repeatCount="indefinite" />
        <line :x1="DRIVERS[0]?.x" y1="160" :x2="DRIVERS[2]?.x" y2="160" :stroke="palette.metal" stroke-width="4" stroke-linecap="round" />
      </g>
      <circle v-for="puff in puffs" :key="puff.index" :cx="STACK_TOP.x" :cy="STACK_TOP.y" r="8" :fill="palette.smoke" opacity="0">
        <animateTransform
          v-if="animate"
          attributeName="transform"
          type="translate"
          :values="`0 0;${puff.drift}`"
          :dur="puffDur"
          :begin="puff.begin"
          repeatCount="indefinite"
        />
        <animate v-if="animate" attributeName="r" values="7;22" :dur="puffDur" :begin="puff.begin" repeatCount="indefinite" />
        <animate v-if="animate" attributeName="opacity" values="0.85;0" :dur="puffDur" :begin="puff.begin" repeatCount="indefinite" />
      </circle>
      <HeatSpark v-if="level === 4" :x="STACK_TOP.x" :y="STACK_TOP.y" :big="true" :animate="animate" />
      <g v-if="level === 5">
        <circle v-for="blast in WHISTLE" :key="blast.begin" :cx="WHISTLE_TOP.x" :cy="WHISTLE_TOP.y" r="2" :fill="palette.smoke" opacity="0">
          <animate attributeName="r" :values="`2;${blast.r}`" dur="0.5s" :begin="blast.begin" fill="freeze" />
          <animate attributeName="cy" :values="`${WHISTLE_TOP.y};${WHISTLE_TOP.y + blast.dy}`" dur="0.5s" :begin="blast.begin" fill="freeze" />
          <animate attributeName="opacity" values="0.95;0" dur="0.9s" :begin="blast.begin" fill="freeze" />
        </circle>
      </g>
    </g>
  </g>
</template>
