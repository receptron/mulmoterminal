<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { ToolResult, ToolResultComplete } from "gui-chat-protocol";
import { ADJUSTMENT_SPECS, NEUTRAL_ADJUSTMENTS, type AdjustmentName, type Adjustments } from "./adjustments";
import { GEOMETRY_SPECS, NEUTRAL_GEOMETRY, onScreen, turnedOnScreen, type Geometry, type GeometryName } from "./geometry";
import { handBackText, isRetouchData, retouchedFileName, shownAdjustments, shownGeometry } from "./retouchData";
import { loadGrantedImage, paintPreview, previewPixels, saveFullResolution } from "./canvasRender";
import { RETOUCH_MESSAGES } from "./i18n";

const props = defineProps<{
  selectedResult: ToolResultComplete;
  sendTextMessage: (text: string) => boolean;
}>();
const emit = defineEmits<{ updateResult: [update: Partial<ToolResult>] }>();

const { t } = useI18n({ messages: RETOUCH_MESSAGES });

const data = computed(() => (isRetouchData(props.selectedResult.data) ? props.selectedResult.data : null));
const adjustments = ref<Adjustments>(data.value ? shownAdjustments(data.value, props.selectedResult.viewState) : { ...NEUTRAL_ADJUSTMENTS });
const geometry = ref<Geometry>(data.value ? shownGeometry(data.value, props.selectedResult.viewState) : { ...NEUTRAL_GEOMETRY });
// The level grid shows while the straighten slider has focus, the way phone editors show one while you turn the frame.
const straightening = ref(false);

const canvas = ref<HTMLCanvasElement | null>(null);
const image = shallowRef<HTMLImageElement | null>(null);
const original = shallowRef<ImageData | null>(null);
const status = ref<"loading" | "ready" | "failed">("loading");
const showOriginal = ref(false);
const saving = ref(false);
const sent = ref(false);

onMounted(async () => {
  if (!data.value) return;
  try {
    image.value = await loadGrantedImage(data.value.imagePath);
    original.value = previewPixels(image.value);
    status.value = "ready";
  } catch (error) {
    console.error("[retouchPhoto]", error);
    status.value = "failed";
  }
});

const pendingFrame = ref<number | null>(null);

function schedulePaint() {
  if (pendingFrame.value !== null) return;
  pendingFrame.value = requestAnimationFrame(() => {
    pendingFrame.value = null;
    if (canvas.value && original.value) paintPreview(canvas.value, original.value, adjustments.value, geometry.value, showOriginal.value);
  });
}

watch([adjustments, geometry, showOriginal, original, canvas], schedulePaint, { deep: true });

function setAdjustment(name: AdjustmentName, event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return;
  adjustments.value = { ...adjustments.value, [name]: Number(event.target.value) };
  sent.value = false;
}

function setGeometry(name: GeometryName, event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return;
  geometry.value = { ...geometry.value, [name]: onScreen(geometry.value, Number(event.target.value)) };
  sent.value = false;
}

/** A button's geometry edit, kept at once: unlike a slider there is no later `change` to persist on. */
function editGeometry(next: Partial<Geometry>) {
  geometry.value = { ...geometry.value, ...next };
  sent.value = false;
  persist();
}

const turn = (direction: 1 | -1) => editGeometry({ rotate: turnedOnScreen(geometry.value, direction) });

function persist() {
  emit("updateResult", { viewState: { ...props.selectedResult.viewState, adjustments: { ...adjustments.value }, geometry: { ...geometry.value } } });
}

function resetToAgent() {
  if (!data.value) return;
  adjustments.value = { ...data.value.adjustments };
  geometry.value = shownGeometry(data.value, undefined);
  sent.value = false;
  persist();
}

function sendToAgent() {
  if (!data.value) return;
  sent.value = props.sendTextMessage(handBackText(data.value.imagePath, adjustments.value, geometry.value));
}

async function save() {
  if (!data.value || !image.value) return;
  saving.value = true;
  try {
    await saveFullResolution(image.value, adjustments.value, geometry.value, retouchedFileName(data.value.imagePath));
  } catch (error) {
    console.error(`[retouchPhoto] could not save ${data.value.imagePath}`, error);
  } finally {
    saving.value = false;
  }
}

const formatValue = (name: AdjustmentName): string => {
  const value = adjustments.value[name];
  return name === "exposure" ? value.toFixed(2) : String(value);
};

const shownDegrees = (name: GeometryName): number => onScreen(geometry.value, geometry.value[name]);
const formatDegrees = (name: GeometryName): string => `${shownDegrees(name).toFixed(1)}°`;
const GRID_CELLS = 9;
</script>

<template>
  <div v-if="data" class="flex flex-col gap-3 bg-white p-3 text-sm text-gray-900">
    <div class="truncate text-xs text-gray-500" :title="data.imagePath">{{ data.imagePath }}</div>
    <div v-if="data.note" class="text-gray-700">{{ data.note }}</div>
    <div class="flex min-h-40 items-center justify-center rounded bg-gray-100">
      <p v-if="status === 'loading'" class="text-gray-500">{{ t("retouchPhoto.loading") }}</p>
      <p v-else-if="status === 'failed'" class="text-red-700">{{ t("retouchPhoto.loadFailed", { path: data.imagePath }) }}</p>
      <div v-show="status === 'ready'" class="relative max-w-full">
        <canvas ref="canvas" class="block max-h-[60vh] max-w-full object-contain" />
        <div
          v-if="straightening && !showOriginal"
          data-testid="retouch-grid"
          class="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3"
          aria-hidden="true"
        >
          <div v-for="cell in GRID_CELLS" :key="cell" class="border border-white/60" />
        </div>
      </div>
    </div>
    <div class="grid grid-cols-[8rem_1fr_3rem] items-center gap-x-3 gap-y-1">
      <template v-for="spec in ADJUSTMENT_SPECS" :key="spec.name">
        <label :for="`retouch-${spec.name}`" class="text-gray-700">{{ t(`retouchPhoto.adjustments.${spec.name}`) }}</label>
        <input
          :id="`retouch-${spec.name}`"
          type="range"
          :min="spec.min"
          :max="spec.max"
          :step="spec.step"
          :value="adjustments[spec.name]"
          :disabled="status !== 'ready'"
          class="w-full"
          @input="setAdjustment(spec.name, $event)"
          @change="persist"
        />
        <span class="text-right tabular-nums text-gray-600">{{ formatValue(spec.name) }}</span>
      </template>
      <template v-for="spec in GEOMETRY_SPECS" :key="spec.name">
        <label :for="`retouch-${spec.name}`" class="text-gray-700">{{ t(`retouchPhoto.geometry.${spec.name}`) }}</label>
        <input
          :id="`retouch-${spec.name}`"
          type="range"
          :min="spec.min"
          :max="spec.max"
          :step="spec.step"
          :value="shownDegrees(spec.name)"
          :disabled="status !== 'ready'"
          class="w-full"
          @input="setGeometry(spec.name, $event)"
          @change="persist"
          @focus="straightening = true"
          @blur="straightening = false"
        />
        <span class="text-right tabular-nums text-gray-600">{{ formatDegrees(spec.name) }}</span>
      </template>
    </div>
    <div class="flex flex-wrap gap-2" role="group" :aria-label="t('retouchPhoto.geometry.orientation')">
      <button
        type="button"
        data-testid="retouch-rotate-left"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="status !== 'ready'"
        @click="turn(-1)"
      >
        <span class="material-symbols-outlined" aria-hidden="true">rotate_left</span>{{ t("retouchPhoto.geometry.rotateLeft") }}
      </button>
      <button
        type="button"
        data-testid="retouch-rotate-right"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="status !== 'ready'"
        @click="turn(1)"
      >
        <span class="material-symbols-outlined" aria-hidden="true">rotate_right</span>{{ t("retouchPhoto.geometry.rotateRight") }}
      </button>
      <button
        type="button"
        data-testid="retouch-flip-horizontal"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50 aria-pressed:bg-gray-200"
        :aria-pressed="geometry.flipHorizontal"
        :disabled="status !== 'ready'"
        @click="editGeometry({ flipHorizontal: !geometry.flipHorizontal })"
      >
        <span class="material-symbols-outlined" aria-hidden="true">flip</span>{{ t("retouchPhoto.geometry.flipHorizontal") }}
      </button>
      <button
        type="button"
        data-testid="retouch-flip-vertical"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50 aria-pressed:bg-gray-200"
        :aria-pressed="geometry.flipVertical"
        :disabled="status !== 'ready'"
        @click="editGeometry({ flipVertical: !geometry.flipVertical })"
      >
        <span class="material-symbols-outlined rotate-90" aria-hidden="true">flip</span>{{ t("retouchPhoto.geometry.flipVertical") }}
      </button>
    </div>
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        data-testid="retouch-compare"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50 aria-pressed:bg-gray-200"
        :aria-pressed="showOriginal"
        :disabled="status !== 'ready'"
        @click="showOriginal = !showOriginal"
      >
        <span class="material-symbols-outlined" aria-hidden="true">compare</span>{{ t("retouchPhoto.before") }}
      </button>
      <button type="button" class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100" @click="resetToAgent">
        <span class="material-symbols-outlined" aria-hidden="true">restart_alt</span>{{ t("retouchPhoto.reset") }}
      </button>
      <button type="button" class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100" @click="sendToAgent">
        <span class="material-symbols-outlined" aria-hidden="true">send</span>{{ sent ? t("retouchPhoto.sent") : t("retouchPhoto.send") }}
      </button>
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="status !== 'ready' || saving"
        @click="save"
      >
        <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ saving ? t("retouchPhoto.saving") : t("retouchPhoto.save") }}
      </button>
    </div>
  </div>
</template>
