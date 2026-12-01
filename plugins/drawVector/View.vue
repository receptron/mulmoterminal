<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { ToolResult, ToolResultComplete } from "gui-chat-protocol";
import { agentDrawing, handBackText, isDrawingData, shownDrawing } from "./drawingData";
import type { Drawing } from "./drawing";
import { toSvg } from "./svg";
import { changeObject, type Transform } from "./transformEditing";
import { MAX_EXPORT_WIDTH_PX, pngSize, saveSvg, savePng, svgDataUrl } from "./vectorExport";
import TransformHandles from "./TransformHandles.vue";
import { DRAW_MESSAGES } from "./i18n";

const props = defineProps<{
  selectedResult: ToolResultComplete;
  sendTextMessage: (text: string) => boolean;
}>();
const emit = defineEmits<{ updateResult: [update: Partial<ToolResult>] }>();

const { t } = useI18n({ messages: DRAW_MESSAGES });

// Squares behind a transparent drawing, so what will be see-through reads as such.
const CHECKERBOARD = { backgroundImage: "repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%)", backgroundSize: "16px 16px" };

const data = computed(() => (isDrawingData(props.selectedResult.data) ? props.selectedResult.data : null));
const drawing = ref<Drawing | null>(data.value ? shownDrawing(data.value, props.selectedResult.viewState) : null);
const selected = ref<number | null>(null);
const sent = ref(false);
const saving = ref(false);
const pngWidth = ref(data.value ? Math.round(drawing.value?.width ?? 0) : 0);

// What the card shows is the SVG the export saves, as an image: the same bytes, and nothing in it can run in the page.
const imageUrl = computed(() => (drawing.value ? svgDataUrl(toSvg(drawing.value)) : ""));
const exportedSize = computed(() => (drawing.value ? pngSize(drawing.value, pngWidth.value) : null));

function persist() {
  if (!drawing.value) return;
  emit("updateResult", { viewState: { ...props.selectedResult.viewState, drawing: drawing.value } });
}

/** A drag on its way: redrawn, kept on commit. */
function setTransform(transform: Transform) {
  if (!drawing.value || selected.value === null) return;
  drawing.value = changeObject(drawing.value, selected.value, transform);
  sent.value = false;
}

function resetToAgent() {
  if (!data.value) return;
  selected.value = null;
  drawing.value = agentDrawing(data.value);
  sent.value = false;
  persist();
}

function sendToAgent() {
  if (drawing.value) sent.value = props.sendTextMessage(handBackText(drawing.value));
}

async function save(format: "svg" | "png") {
  if (!drawing.value) return;
  saving.value = true;
  try {
    if (format === "svg") saveSvg(drawing.value);
    else await savePng(drawing.value, pngWidth.value);
  } catch (error) {
    console.error("[drawVector] could not export", error);
  } finally {
    saving.value = false;
  }
}

function setPngWidth(event: Event) {
  if (event.target instanceof HTMLInputElement && event.target.value.trim() !== "") pngWidth.value = Number(event.target.value);
}

const selectedObject = computed(() => (selected.value === null ? undefined : drawing.value?.objects[selected.value]));
</script>

<template>
  <div v-if="data && drawing" class="flex flex-col gap-3 bg-white p-3 text-sm text-gray-900">
    <div v-if="drawing.title" class="font-semibold">{{ drawing.title }}</div>
    <div v-if="data.note" class="text-gray-700">{{ data.note }}</div>
    <div class="flex min-h-40 items-center justify-center rounded bg-gray-100 p-2">
      <div class="relative max-w-full">
        <img
          :src="imageUrl"
          data-testid="draw-preview"
          :alt="t('drawVector.preview', { width: drawing.width, height: drawing.height })"
          class="block max-h-[60vh] max-w-full select-none object-contain shadow"
          :style="CHECKERBOARD"
          draggable="false"
        />
        <TransformHandles
          :objects="drawing.objects"
          :selected="selected"
          :width="drawing.width"
          :height="drawing.height"
          @select="selected = $event"
          @update="setTransform"
          @commit="persist"
        />
      </div>
    </div>
    <p class="text-gray-500" data-testid="draw-hint">
      {{ selectedObject?.locked ? t("drawVector.locked", { name: selectedObject.name }) : (selectedObject?.name ?? t("drawVector.hint")) }}
    </p>
    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        data-testid="draw-send"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
        @click="sendToAgent"
      >
        <span class="material-symbols-outlined" aria-hidden="true">send</span>{{ sent ? t("drawVector.sent") : t("drawVector.send") }}
      </button>
      <button
        type="button"
        data-testid="draw-reset"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
        @click="resetToAgent"
      >
        <span class="material-symbols-outlined" aria-hidden="true">restart_alt</span>{{ t("drawVector.reset") }}
      </button>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        data-testid="draw-save-svg"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="saving"
        @click="save('svg')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ t("drawVector.saveSvg") }}
      </button>
      <label for="draw-png-width" class="text-gray-700">{{ t("drawVector.pngWidth") }}</label>
      <input
        id="draw-png-width"
        type="number"
        min="1"
        :max="MAX_EXPORT_WIDTH_PX"
        class="w-24 rounded border border-gray-300 px-2 py-1"
        :value="pngWidth"
        @input="setPngWidth"
      />
      <button
        type="button"
        data-testid="draw-save-png"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:opacity-50"
        :disabled="saving"
        :title="exportedSize ? `${exportedSize.width} x ${exportedSize.height}` : undefined"
        @click="save('png')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ saving ? t("drawVector.saving") : t("drawVector.savePng") }}
      </button>
    </div>
  </div>
</template>
