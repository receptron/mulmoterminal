<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { ToolResultComplete } from "gui-chat-protocol";
import { toSvg, formatNumber } from "../drawVector/svg";
import { exportFileName, svgDataUrl } from "../drawVector/vectorExport";
import { download } from "../retouchPhoto/download";
import { isAnimationData } from "./animationData";
import { frameAt } from "./interpolate";
import { toAnimatedSvg } from "./animatedSvg";
import { ANIMATE_MESSAGES } from "./i18n";

const props = defineProps<{ selectedResult: ToolResultComplete }>();

const { t } = useI18n({ messages: ANIMATE_MESSAGES });

// Squares behind a transparent drawing, so what will be see-through reads as such.
const CHECKERBOARD = { backgroundImage: "repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%)", backgroundSize: "16px 16px" };
const MS_PER_S = 1000;
const TIME_STEP_S = 0.01;

const animation = computed(() => (isAnimationData(props.selectedResult.data) ? props.selectedResult.data : null));
const time = ref(0);
const playing = ref(true);
const loop = ref(animation.value?.loop ?? true);
const frameRequest = ref<number | null>(null);
// When the play head was last at zero in the clock's terms, so a frame's time does not drift with frame rate.
const startedAt = ref(0);

// What the card shows is the frame at the play head, drawn by the same interpolation the animated SVG samples.
const imageUrl = computed(() => (animation.value ? svgDataUrl(toSvg(frameAt(animation.value, time.value))) : ""));

function tick(now: number) {
  const current = animation.value;
  if (!current || !playing.value) return;
  const elapsed = (now - startedAt.value) / MS_PER_S;
  if (elapsed >= current.duration && !loop.value) {
    time.value = current.duration;
    playing.value = false;
    frameRequest.value = null;
    return;
  }
  time.value = elapsed % current.duration;
  frameRequest.value = requestAnimationFrame(tick);
}

function play() {
  if (!animation.value) return;
  // From the end, play starts over; otherwise it carries on from the play head.
  if (time.value >= animation.value.duration) time.value = 0;
  startedAt.value = performance.now() - time.value * MS_PER_S;
  playing.value = true;
  frameRequest.value = requestAnimationFrame(tick);
}

function pause() {
  playing.value = false;
  if (frameRequest.value !== null) cancelAnimationFrame(frameRequest.value);
  frameRequest.value = null;
}

/** The time slider: it stops playback and shows the frame it points at. */
function seek(event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return;
  pause();
  time.value = Number(event.target.value);
}

onMounted(() => {
  if (animation.value) play();
});
onBeforeUnmount(pause);

// Named as drawVector names its files, so the two tools' downloads sit side by side the same way.
function saveAnimated() {
  if (animation.value)
    download(new Blob([toAnimatedSvg({ ...animation.value, loop: loop.value })], { type: "image/svg+xml" }), exportFileName(animation.value, "svg"));
}

function saveFrame() {
  if (!animation.value) return;
  const name = exportFileName(animation.value, "svg").replace(/\.svg$/, `-${formatNumber(time.value)}s.svg`);
  download(new Blob([toSvg(frameAt(animation.value, time.value))], { type: "image/svg+xml" }), name);
}
</script>

<template>
  <div v-if="animation" class="flex flex-col gap-3 bg-white p-3 text-sm text-gray-900">
    <div v-if="animation.title" class="font-semibold">{{ animation.title }}</div>
    <div v-if="animation.note" class="text-gray-700">{{ animation.note }}</div>
    <div class="flex min-h-40 items-center justify-center rounded bg-gray-100 p-2">
      <img
        :src="imageUrl"
        data-testid="animate-preview"
        :alt="t('animateVector.preview', { time: formatNumber(time) })"
        class="block max-h-[60vh] max-w-full select-none object-contain shadow"
        :style="CHECKERBOARD"
        draggable="false"
      />
    </div>
    <div class="flex items-center gap-2">
      <button
        type="button"
        data-testid="animate-play"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
        :aria-label="playing ? t('animateVector.pause') : t('animateVector.play')"
        @click="playing ? pause() : play()"
      >
        <span class="material-symbols-outlined" aria-hidden="true">{{ playing ? "pause" : "play_arrow" }}</span>
      </button>
      <label class="sr-only" for="animate-time">{{ t("animateVector.time") }}</label>
      <input id="animate-time" type="range" min="0" :max="animation.duration" :step="TIME_STEP_S" :value="time" class="min-w-0 flex-1" @input="seek" />
      <span class="shrink-0 tabular-nums text-gray-600" data-testid="animate-time-label">{{
        t("animateVector.seconds", { time: time.toFixed(2), duration: formatNumber(animation.duration) })
      }}</span>
      <label class="inline-flex shrink-0 items-center gap-1">
        <input v-model="loop" type="checkbox" data-testid="animate-loop" />{{ t("animateVector.loop") }}
      </label>
    </div>
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        data-testid="animate-save-svg"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
        @click="saveAnimated"
      >
        <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ t("animateVector.saveSvg") }}
      </button>
      <button
        type="button"
        data-testid="animate-save-frame"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
        @click="saveFrame"
      >
        <span class="material-symbols-outlined" aria-hidden="true">image</span>{{ t("animateVector.saveFrame") }}
      </button>
    </div>
  </div>
</template>
