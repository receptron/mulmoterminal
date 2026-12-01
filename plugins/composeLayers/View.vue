<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { ToolResult, ToolResultComplete } from "gui-chat-protocol";
import { agentComposition, handBackText, isCompositionData, shownComposition } from "./compositionData";
import type { Composition } from "./composition";
import type { TurnedBox } from "./boxEditing";
import { changeLayer, duplicateLayer, moveLayer, removeLayer, selectionAfterMove } from "./layerEditing";
import type { LoadedImage } from "./render";
import { canvasToner, exportComposition, exportFileName, fitsExport, loadLayerImages, paintComposition, type ExportFormat } from "./canvasExport";
import { imageSource } from "./tone";
import LayerHandles from "./LayerHandles.vue";
import LayerPanel from "./LayerPanel.vue";
import LayerProperties from "./LayerProperties.vue";
import { COMPOSE_MESSAGES } from "./i18n";

const props = defineProps<{
  selectedResult: ToolResultComplete;
  sendTextMessage: (text: string) => boolean;
}>();
const emit = defineEmits<{ updateResult: [update: Partial<ToolResult>] }>();

const { t } = useI18n({ messages: COMPOSE_MESSAGES });

// The preview is drawn small enough to stay quick on a large document; the export draws at full size.
const PREVIEW_MAX_EDGE_PX = 1600;
const DOUBLE = 2;
// Squares behind a transparent canvas, so what will be see-through in a PNG reads as such.
const CHECKERBOARD = { backgroundImage: "repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%)", backgroundSize: "16px 16px" };

const data = computed(() => (isCompositionData(props.selectedResult.data) ? props.selectedResult.data : null));
const composition = ref<Composition | null>(data.value ? shownComposition(data.value, props.selectedResult.viewState) : null);
const selected = ref<number | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const images = shallowRef<ReadonlyMap<string, LoadedImage>>(new Map());
const failed = ref<string[]>([]);
const status = ref<"loading" | "ready">("loading");
const double = ref(false);
const saving = ref(false);
const sent = ref(false);

// The card cannot add a photo, so the agent's document names every photo the edited one can.
onMounted(async () => {
  if (!data.value) return;
  const loaded = await loadLayerImages(agentComposition(data.value));
  images.value = loaded.images;
  failed.value = loaded.failed;
  status.value = "ready";
});

// Toned copies for the preview are made at most the preview's size, so a tone slider stays live; one source per load keeps its cache.
const previewSource = computed(() => imageSource(images.value, canvasToner(PREVIEW_MAX_EDGE_PX)));
const previewScale = computed(() => (composition.value ? Math.min(1, PREVIEW_MAX_EDGE_PX / Math.max(composition.value.width, composition.value.height)) : 1));
const pendingFrame = ref<number | null>(null);

function schedulePaint() {
  if (pendingFrame.value !== null) return;
  pendingFrame.value = requestAnimationFrame(() => {
    pendingFrame.value = null;
    if (canvas.value && composition.value && status.value === "ready")
      paintComposition(canvas.value, composition.value, previewSource.value, previewScale.value);
  });
}

watch([composition, images, canvas, status], schedulePaint);

/** A change on its way (a drag, a field being typed in): redrawn, not yet kept. */
function edit(next: Composition) {
  composition.value = next;
  sent.value = false;
}

function persist() {
  if (!composition.value) return;
  emit("updateResult", { viewState: { ...props.selectedResult.viewState, composition: composition.value } });
}

/** A change made in one step (a button, a choice): redrawn and kept. */
function apply(next: Composition) {
  edit(next);
  persist();
}

function changeSelected(changes: Record<string, unknown>) {
  if (composition.value && selected.value !== null) edit(changeLayer(composition.value, selected.value, changes));
}

const setBox = (box: TurnedBox) => changeSelected({ ...box });

function move(from: number, to: number) {
  if (!composition.value) return;
  selected.value = selectionAfterMove(selected.value, from, to);
  apply(moveLayer(composition.value, from, to));
}

function toggle(index: number, field: "visible" | "locked") {
  const layer = composition.value?.layers[index];
  if (composition.value && layer) apply(changeLayer(composition.value, index, field === "visible" ? { visible: !layer.visible } : { locked: !layer.locked }));
}

function duplicate(index: number) {
  if (!composition.value) return;
  apply(duplicateLayer(composition.value, index));
  selected.value = index + 1;
}

function remove(index: number) {
  if (!composition.value) return;
  apply(removeLayer(composition.value, index));
  selected.value = null;
}

function resetToAgent() {
  if (!data.value) return;
  selected.value = null;
  apply(agentComposition(data.value));
}

function sendToAgent() {
  if (composition.value) sent.value = props.sendTextMessage(handBackText(composition.value));
}

const selectedLayer = computed(() => (selected.value === null ? undefined : composition.value?.layers[selected.value]));
const doubleFits = computed(() => composition.value !== null && fitsExport(composition.value, DOUBLE));

async function save(format: ExportFormat) {
  if (!composition.value) return;
  const scale = double.value && doubleFits.value ? DOUBLE : 1;
  saving.value = true;
  try {
    await exportComposition(composition.value, images.value, scale, format, exportFileName(composition.value, scale, format));
  } catch (error) {
    console.error("[composeLayers] could not export", error);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div v-if="data && composition" class="flex flex-col gap-3 bg-white p-3 text-sm text-gray-900">
    <div v-if="composition.title" class="font-semibold">{{ composition.title }}</div>
    <div v-if="data.note" class="text-gray-700">{{ data.note }}</div>
    <div class="flex min-h-40 items-center justify-center rounded bg-gray-100 p-2">
      <p v-if="status === 'loading'" class="text-gray-500">{{ t("composeLayers.loading") }}</p>
      <div v-show="status === 'ready'" class="relative max-w-full">
        <canvas
          ref="canvas"
          data-testid="compose-preview"
          role="img"
          :aria-label="t('composeLayers.preview', { width: composition.width, height: composition.height })"
          class="block max-h-[60vh] max-w-full object-contain shadow"
          :style="CHECKERBOARD"
        />
        <LayerHandles
          v-if="status === 'ready'"
          :layers="composition.layers"
          :selected="selected"
          :width="composition.width"
          :height="composition.height"
          @select="selected = $event"
          @update="setBox"
          @commit="persist"
        />
      </div>
    </div>
    <p v-for="path in failed" :key="path" class="text-red-700" data-testid="compose-image-failed">{{ t("composeLayers.imageFailed", { path }) }}</p>
    <!-- Stacked: the card sits in a pane whose width the window breakpoints do not see. -->
    <div class="flex flex-col gap-4">
      <LayerPanel
        :layers="composition.layers"
        :selected="selected"
        :disabled="status !== 'ready'"
        @select="selected = $event"
        @move="move"
        @toggle="toggle"
        @duplicate="duplicate"
        @remove="remove"
      />
      <LayerProperties v-if="selectedLayer" :key="selected ?? -1" :layer="selectedLayer" @change="changeSelected" @commit="persist" />
      <p v-else class="text-gray-500" data-testid="compose-select-hint">{{ t("composeLayers.layers.hint") }}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
        data-testid="compose-send"
        @click="sendToAgent"
      >
        <span class="material-symbols-outlined" aria-hidden="true">send</span>{{ sent ? t("composeLayers.sent") : t("composeLayers.send") }}
      </button>
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
        data-testid="compose-reset"
        @click="resetToAgent"
      >
        <span class="material-symbols-outlined" aria-hidden="true">restart_alt</span>{{ t("composeLayers.reset") }}
      </button>
      <label class="inline-flex items-center gap-1" :title="doubleFits ? undefined : t('composeLayers.tooLargeForDouble')">
        <input v-model="double" type="checkbox" data-testid="compose-double" :disabled="!doubleFits" />{{ t("composeLayers.doubleSize") }}
      </label>
      <button
        type="button"
        data-testid="compose-save-png"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="status !== 'ready' || saving"
        @click="save('png')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ saving ? t("composeLayers.saving") : t("composeLayers.savePng") }}
      </button>
      <button
        type="button"
        data-testid="compose-save-jpeg"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="status !== 'ready' || saving"
        @click="save('jpeg')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ saving ? t("composeLayers.saving") : t("composeLayers.saveJpeg") }}
      </button>
    </div>
  </div>
</template>
