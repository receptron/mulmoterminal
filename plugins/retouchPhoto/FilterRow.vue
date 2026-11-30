<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { Adjustments } from "./adjustments";
import { FULL_FRAME } from "./crop";
import { FILTER_NAMES, FULL_INTENSITY, type Filter, type FilterName } from "./filters";
import type { Geometry } from "./geometry";
import { paintPreview } from "./canvasRender";
import { RETOUCH_MESSAGES } from "./i18n";

const props = defineProps<{
  thumbnail: ImageData | null;
  adjustments: Adjustments;
  geometry: Geometry;
  filter: Filter | null;
  disabled: boolean;
}>();
const emit = defineEmits<{ update: [filter: Filter | null]; commit: [] }>();

const { t } = useI18n({ messages: RETOUCH_MESSAGES });

const CHOICES: readonly (FilterName | null)[] = [null, ...FILTER_NAMES];
const keyOf = (name: FilterName | null): string => name ?? "none";

const thumbnails = new Map<string, HTMLCanvasElement>();
function keepThumbnail(name: FilterName | null, element: unknown) {
  if (element instanceof HTMLCanvasElement) thumbnails.set(keyOf(name), element);
  else thumbnails.delete(keyOf(name));
}

const pendingFrame = ref<number | null>(null);

// Each thumbnail is the photo as it is now, with that look at full strength — the row is a preview of the choice.
function paintThumbnails() {
  pendingFrame.value = null;
  const pixels = props.thumbnail;
  if (!pixels) return;
  const frame = { ...props.geometry, crop: FULL_FRAME };
  CHOICES.forEach((name) => {
    const element = thumbnails.get(keyOf(name));
    if (element)
      paintPreview(element, pixels, { adjustments: props.adjustments, filter: name ? { name, intensity: FULL_INTENSITY } : null, masks: [] }, frame, false);
  });
}

function schedule() {
  if (pendingFrame.value === null) pendingFrame.value = requestAnimationFrame(paintThumbnails);
}

watch(() => [props.thumbnail, props.adjustments, props.geometry], schedule, { deep: true, immediate: true });
onBeforeUnmount(() => {
  if (pendingFrame.value !== null) cancelAnimationFrame(pendingFrame.value);
});

// A newly chosen look starts at full strength: keeping the last one's could show a look at 0, which looks like nothing.
function choose(name: FilterName | null) {
  if (name === (props.filter?.name ?? null)) return;
  emit("update", name ? { name, intensity: FULL_INTENSITY } : null);
  emit("commit");
}

function setIntensity(event: Event) {
  if (!props.filter || !(event.target instanceof HTMLInputElement)) return;
  emit("update", { ...props.filter, intensity: Number(event.target.value) });
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500" data-testid="retouch-group-filters">{{ t("retouchPhoto.filters.title") }}</h3>
    <div class="flex gap-2 overflow-x-auto pb-1" role="group" :aria-label="t('retouchPhoto.filters.title')">
      <button
        v-for="name in CHOICES"
        :key="keyOf(name)"
        type="button"
        :data-testid="`retouch-filter-${keyOf(name)}`"
        class="flex shrink-0 flex-col items-center gap-1 rounded border border-transparent p-1 text-xs text-gray-700 hover:bg-gray-100 disabled:opacity-50 aria-pressed:border-gray-500 aria-pressed:bg-gray-100"
        :aria-pressed="(filter?.name ?? null) === name"
        :disabled="disabled"
        @click="choose(name)"
      >
        <canvas :ref="(element) => keepThumbnail(name, element)" class="h-14 w-14 rounded object-cover" aria-hidden="true" />
        <span>{{ t(`retouchPhoto.filters.names.${keyOf(name)}`) }}</span>
      </button>
    </div>
    <div v-if="filter" class="grid grid-cols-[8rem_1fr_3rem] items-center gap-x-3">
      <label for="retouch-filter-intensity" class="text-gray-700">{{ t("retouchPhoto.filters.intensity") }}</label>
      <input
        id="retouch-filter-intensity"
        type="range"
        min="0"
        :max="FULL_INTENSITY"
        step="1"
        :value="filter.intensity"
        :disabled="disabled"
        class="w-full"
        @input="setIntensity"
        @change="emit('commit')"
      />
      <span class="text-right tabular-nums text-gray-600">{{ filter.intensity }}</span>
    </div>
  </div>
</template>
