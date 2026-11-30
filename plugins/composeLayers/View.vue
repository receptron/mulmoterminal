<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { ToolResultComplete } from "gui-chat-protocol";
import { isCompositionData } from "./compositionData";
import type { LoadedImage } from "./render";
import { exportComposition, exportFileName, fitsExport, loadLayerImages, paintComposition, type ExportFormat } from "./canvasExport";
import { COMPOSE_MESSAGES } from "./i18n";

const props = defineProps<{ selectedResult: ToolResultComplete }>();

const { t } = useI18n({ messages: COMPOSE_MESSAGES });

// The preview is drawn small enough to stay quick on a large document; the export draws at full size.
const PREVIEW_MAX_EDGE_PX = 1600;
const DOUBLE = 2;
// Squares behind a transparent canvas, so what will be see-through in a PNG reads as such.
const CHECKERBOARD = { backgroundImage: "repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%)", backgroundSize: "16px 16px" };

const composition = computed(() => (isCompositionData(props.selectedResult.data) ? props.selectedResult.data : null));
const canvas = ref<HTMLCanvasElement | null>(null);
const images = shallowRef<ReadonlyMap<string, LoadedImage>>(new Map());
const failed = ref<string[]>([]);
const status = ref<"loading" | "ready">("loading");
const double = ref(false);
const saving = ref(false);

onMounted(async () => {
  if (!composition.value) return;
  const loaded = await loadLayerImages(composition.value);
  images.value = loaded.images;
  failed.value = loaded.failed;
  status.value = "ready";
});

const previewScale = computed(() => (composition.value ? Math.min(1, PREVIEW_MAX_EDGE_PX / Math.max(composition.value.width, composition.value.height)) : 1));

watch([composition, images, canvas, status], () => {
  if (canvas.value && composition.value && status.value === "ready") paintComposition(canvas.value, composition.value, images.value, previewScale.value);
});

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
  <div v-if="composition" class="flex flex-col gap-3 bg-white p-3 text-sm text-gray-900">
    <div v-if="composition.title" class="font-semibold">{{ composition.title }}</div>
    <div v-if="composition.note" class="text-gray-700">{{ composition.note }}</div>
    <div class="flex min-h-40 items-center justify-center rounded bg-gray-100 p-2">
      <p v-if="status === 'loading'" class="text-gray-500">{{ t("composeLayers.loading") }}</p>
      <canvas
        v-show="status === 'ready'"
        ref="canvas"
        data-testid="compose-preview"
        role="img"
        :aria-label="t('composeLayers.preview', { width: composition.width, height: composition.height })"
        class="block max-h-[60vh] max-w-full object-contain shadow"
        :style="CHECKERBOARD"
      />
    </div>
    <p v-for="path in failed" :key="path" class="text-red-700" data-testid="compose-image-failed">{{ t("composeLayers.imageFailed", { path }) }}</p>
    <div class="flex flex-wrap items-center gap-2">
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
