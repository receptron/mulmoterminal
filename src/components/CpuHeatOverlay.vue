<script setup lang="ts">
// playfulEffects: a picture drawn behind a terminal, heating up with what the server reports and
// playing its finale once when it cools. Drawn OVER the body with a blend that follows the theme
// (`screen` on dark, `multiply` on light), so the text stays readable and the picture reads as if
// it were behind it — without asking xterm for a transparent canvas.
import { computed, onUnmounted, ref, useId, watch } from "vue";
import HeatStage from "./cpuHeat/HeatStage.vue";
import HeatMedia from "./cpuHeat/HeatMedia.vue";
import { HEAT_PALETTE } from "./cpuHeat/heatPalette";
import { useAppearance } from "../composables/useAppearance";
import type { StageLevel } from "./cpuHeat/stageLevel";
import { hashOf, type HeatLevel } from "../../common/playfulEffects";
import { heatPickFor } from "../../common/playfulMedia";
import { playfulEffects } from "../composables/playfulEffects";
import { playfulMedia } from "../composables/playfulMedia";

const props = defineProps<{ sessionId: string | null; heatLevel: HeatLevel; heatFinales: number }>();

// Long enough for every picture's finale to finish; they all end within about 1.5 seconds.
const FINALE_SHOW_MS = 2500;

// Someone who asked the OS for less motion gets the pictures standing still.
const prefersReducedMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const animate = !prefersReducedMotion;

const finaleShowing = ref(false);
let finaleTimer: ReturnType<typeof setTimeout> | null = null;
watch(
  () => props.heatFinales,
  (count, previous) => {
    // Someone who asked for less motion is spared the finale; it is nothing BUT motion.
    if (count <= previous || !animate) return;
    if (finaleTimer !== null) clearTimeout(finaleTimer);
    finaleShowing.value = true;
    finaleTimer = setTimeout(() => {
      finaleShowing.value = false;
      finaleTimer = null;
    }, FINALE_SHOW_MS);
  },
);

const pick = computed(() => (props.sessionId === null ? null : heatPickFor(props.sessionId, playfulEffects.value, playfulMedia.value, !animate)));
// A second hash, so which variant a picture shows does not follow from which picture was drawn.
const variantSeed = computed(() => (props.sessionId === null ? 0 : hashOf(`${props.sessionId}#variant`)));
const level = computed<StageLevel>(() => (finaleShowing.value ? 5 : props.heatLevel));
// A file of the user's with no finale of its own simply goes when the session calms down.
const shown = computed(() => pick.value !== null && level.value > 0 && !(level.value === 5 && pick.value.type === "media" && pick.value.item.finale === null));
// A built-in picture is redrawn per level, which restarts its SVG animations; a file of the user's
// keeps playing across levels and is only swapped for its finale.
const stageKey = computed(() => {
  if (pick.value === null) return "none";
  if (pick.value.type === "builtIn") return `${pick.value.pattern}-${level.value}`;
  return level.value === 5 ? `${pick.value.item.media.url}-finale` : pick.value.item.media.url;
});

const appearance = useAppearance();
onUnmounted(() => {
  if (finaleTimer !== null) clearTimeout(finaleTimer);
});
const palette = computed(() => HEAT_PALETTE[appearance.value]);
// Per instance: several hot cells on one page must not resolve each other's gradient.
const vignetteId = `cpu-heat-vignette-${useId()}`;
</script>

<template>
  <div
    v-if="pick !== null && shown"
    :key="stageKey"
    :class="palette.blend"
    class="pointer-events-none absolute inset-x-0 bottom-0 z-10 overflow-hidden"
    aria-hidden="true"
    data-testid="cpu-heat"
    :data-heat-level="level"
  >
    <!-- Critical: the whole body washes red and throbs. -->
    <svg v-if="level === 4" class="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 100">
      <defs>
        <radialGradient :id="vignetteId" cx="50%" cy="50%" r="75%">
          <stop offset="40%" :stop-color="palette.vignetteBase" />
          <stop offset="100%" stop-color="#ff1a1a" />
        </radialGradient>
      </defs>
      <rect width="100" height="100" :fill="`url(#${vignetteId})`" opacity="0.55">
        <animate v-if="animate" attributeName="opacity" values="0.15;0.6;0.15" dur="0.7s" repeatCount="indefinite" />
      </rect>
    </svg>
    <div class="absolute inset-0 flex items-center justify-center">
      <HeatStage
        v-if="pick.type === 'builtIn'"
        class="h-[92%] w-auto max-w-[92%]"
        :pattern="pick.pattern"
        :seed="variantSeed"
        :level="level"
        :palette="palette"
        :animate="animate"
      />
      <HeatMedia v-else :item="pick.item" :level="level" :animate="animate" />
    </div>
  </div>
</template>
