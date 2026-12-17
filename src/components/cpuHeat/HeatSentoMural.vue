<script setup lang="ts">
// The painted wall of a bathhouse, after the ukiyo-e prints such a wall usually copies: Hokusai's
// wave, red Fuji, Fuji under lightning and Fuji through a cooper's barrel, and Hiroshige's shower.
import { useId } from "vue";
import type { SentoMural } from "./sentoMural";

defineProps<{ mural: SentoMural }>();

const INK = { indigo: "#1f3b73", prussian: "#2d5b9a", paper: "#efe2c0", foam: "#f7f3e6", fuji: "#b8432f" } as const;
const SCENE = { pine: "#3d5a3a", storm: "#34364a", night: "#2b2f45", lightning: "#d23a2a", wood: "#8a5a2b", field: "#7d9a5a" } as const;
const PANEL = { x: 12, y: 12, width: 176, height: 108 } as const;

const clipId = `heat-sento-mural-${useId()}`;
const skyId = `heat-sento-sky-${useId()}`;

const WAVE_FOAM = [
  { x: 66, y: 30 },
  { x: 80, y: 28 },
  { x: 93, y: 33 },
  { x: 103, y: 42 },
  { x: 108, y: 52 },
];
const CLOUD_ROWS = [26, 36, 46].flatMap((y, row) => [30, 58, 86, 114, 142, 170].map((x) => ({ x: x + row * 9, y })));
const RAIN_STEP = 9;
const RAIN = Array.from({ length: 26 }, (_, index) => PANEL.x + index * RAIN_STEP - 40);
const BRIDGE_PIERS = [40, 70, 100, 130, 160];
</script>

<template>
  <g :data-mural="mural">
    <defs>
      <clipPath :id="clipId">
        <rect :x="PANEL.x" :y="PANEL.y" :width="PANEL.width" :height="PANEL.height" />
      </clipPath>
      <linearGradient :id="skyId" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" :stop-color="mural === 'thunderFuji' || mural === 'eveningShower' ? SCENE.storm : INK.prussian" />
        <stop offset="70%" :stop-color="INK.paper" />
      </linearGradient>
    </defs>
    <g :clip-path="`url(#${clipId})`">
      <rect
        :x="PANEL.x"
        :y="PANEL.y"
        :width="PANEL.width"
        :height="PANEL.height"
        :fill="mural === 'greatWave' || mural === 'barrelFuji' ? INK.paper : `url(#${skyId})`"
      />

      <g v-if="mural === 'greatWave'">
        <path d="M104 120 L134 84 L164 120 Z" :fill="INK.indigo" />
        <path d="M127 92 L134 84 L141 92 L137 94 L131 91 Z" :fill="INK.foam" />
        <path
          d="M12 120 L12 72 Q28 30 70 28 Q102 28 110 54 Q98 42 84 48 Q74 54 82 66 Q70 64 68 74 Q92 92 124 120 Z"
          :fill="INK.prussian"
          :stroke="INK.indigo"
          stroke-width="2"
        />
        <circle v-for="foam in WAVE_FOAM" :key="foam.x" :cx="foam.x" :cy="foam.y" r="4" :fill="INK.foam" />
        <path d="M142 120 Q160 104 178 110 Q168 114 176 120 Z" :fill="INK.prussian" :stroke="INK.indigo" stroke-width="2" />
      </g>

      <g v-else-if="mural === 'redFuji'">
        <ellipse v-for="cloud in CLOUD_ROWS" :key="`${cloud.x}-${cloud.y}`" :cx="cloud.x" :cy="cloud.y" rx="8" ry="2.5" :fill="INK.foam" opacity="0.85" />
        <path d="M12 120 L82 50 Q100 42 118 50 L188 120 Z" :fill="INK.fuji" />
        <path d="M86 50 L82 60 L89 55 L93 64 L99 53 L105 62 L111 53 L117 60 L114 50 Q100 44 86 50 Z" :fill="INK.foam" />
        <path d="M12 120 L42 104 Q100 96 158 104 L188 120 Z" :fill="SCENE.pine" />
      </g>

      <g v-else-if="mural === 'thunderFuji'">
        <path d="M12 120 L82 50 Q100 42 118 50 L188 120 Z" :fill="SCENE.night" />
        <path d="M86 50 L82 60 L89 55 L93 64 L99 53 L105 62 L111 53 L117 60 L114 50 Q100 44 86 50 Z" :fill="INK.foam" />
        <polyline points="154,82 144,96 154,96 140,116" fill="none" :stroke="SCENE.lightning" stroke-width="3" stroke-linejoin="round" />
      </g>

      <g v-else-if="mural === 'barrelFuji'">
        <rect :x="PANEL.x" y="100" :width="PANEL.width" height="20" :fill="SCENE.field" />
        <path d="M80 102 L100 78 L120 102 Z" :fill="INK.indigo" />
        <path d="M95 84 L100 78 L105 84 L102 86 L98 84 Z" :fill="INK.foam" />
        <ellipse cx="100" cy="80" rx="62" ry="44" fill="none" :stroke="SCENE.wood" stroke-width="10" />
        <ellipse cx="100" cy="80" rx="68" ry="49" fill="none" :stroke="INK.indigo" stroke-width="2" />
      </g>

      <g v-else>
        <rect :x="PANEL.x" y="92" :width="PANEL.width" height="28" :fill="INK.prussian" />
        <line v-for="x in BRIDGE_PIERS" :key="x" :x1="x" :y1="80" :x2="x" y2="104" :stroke="SCENE.wood" stroke-width="3" />
        <path d="M12 88 Q100 66 188 88" fill="none" :stroke="SCENE.wood" stroke-width="6" />
        <line v-for="x in RAIN" :key="x" :x1="x" :y1="PANEL.y" :x2="x + 30" y2="120" :stroke="INK.indigo" stroke-width="1" opacity="0.6" />
      </g>
    </g>
    <rect :x="PANEL.x" :y="PANEL.y" :width="PANEL.width" :height="PANEL.height" fill="none" :stroke="INK.indigo" stroke-width="3" />
  </g>
</template>
