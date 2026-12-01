<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { brushReach, paintStroke, type AlphaMap, type BrushTool } from "./brush.js";
import { brushAlpha, brushShape, type BrushShape } from "./masks.js";
import { RETOUCH_MESSAGES } from "./i18n";

const props = defineProps<{
  shape: BrushShape;
  tool: BrushTool;
  /** Width / height of the frame being painted, in pixels. */
  aspect: number;
  name: string;
}>();
const emit = defineEmits<{ update: [shape: BrushShape]; commit: [] }>();

const { t } = useI18n({ messages: RETOUCH_MESSAGES });

const PERCENT = 100;
const container = ref<HTMLDivElement | null>(null);
const stroke = ref<{ pointerId: number; map: AlphaMap; last: [number, number]; startShape: BrushShape; emitted: string } | null>(null);
const pointer = ref<[number, number] | null>(null);

function pointAt(event: PointerEvent): [number, number] | null {
  const box = container.value?.getBoundingClientRect();
  if (!box || box.width === 0 || box.height === 0) return null;
  return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
}

function paintTo(point: [number, number]) {
  if (!stroke.value) return;
  stroke.value.map = paintStroke(stroke.value.map, stroke.value.last, point, props.tool, props.aspect);
  stroke.value.last = point;
  const shape = brushShape(stroke.value.map);
  stroke.value.emitted = shape.alpha;
  emit("update", shape);
}

// One stroke at a time, owned by the pointer that started it.
function start(event: PointerEvent) {
  const point = pointAt(event);
  const map = brushAlpha(props.shape);
  if (!(event.currentTarget instanceof Element) || stroke.value || !point || !map) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  stroke.value = { pointerId: event.pointerId, map, last: point, startShape: props.shape, emitted: props.shape.alpha };
  paintTo(point);
}

// A change the stroke did not make (Invert pressed by another finger mid-stroke) is what the rest of the stroke paints on,
// and what a cancelled stroke goes back to, so neither ever overwrites it with the map the stroke started from.
watch(
  () => props.shape,
  (shape) => {
    if (!stroke.value || shape.alpha === stroke.value.emitted) return;
    const map = brushAlpha(shape);
    if (!map) return;
    stroke.value.map = map;
    stroke.value.startShape = shape;
  },
);

const owns = (event: PointerEvent): boolean => stroke.value !== null && stroke.value.pointerId === event.pointerId;

function move(event: PointerEvent) {
  const point = pointAt(event);
  pointer.value = point;
  if (point && owns(event)) paintTo(point);
}

function end(event: PointerEvent) {
  if (!owns(event)) return;
  stroke.value = null;
  emit("commit");
}

// The card can remove the layer mid-stroke (another mask chosen, the original shown); what was painted so far is kept.
onBeforeUnmount(() => {
  if (!stroke.value) return;
  stroke.value = null;
  emit("commit");
});

/** The browser took the gesture away: put the painting back as it was before the stroke, and keep that. */
function cancel(event: PointerEvent) {
  if (!stroke.value || !owns(event)) return;
  const { startShape } = stroke.value;
  stroke.value = null;
  emit("update", startShape);
  emit("commit");
}

// The brush's outline under the pointer, as large as the dab it paints: its radius is a share of the frame's long side.
const cursorStyle = computed(() => {
  if (!pointer.value) return null;
  const diameterOfWidth = (2 * brushReach(props.shape, props.tool, props.aspect) * PERCENT) / Math.min(1, props.aspect);
  return {
    left: `${pointer.value[0] * PERCENT}%`,
    top: `${pointer.value[1] * PERCENT}%`,
    width: `${diameterOfWidth}%`,
  };
});
</script>

<template>
  <div
    ref="container"
    class="absolute inset-0 cursor-crosshair touch-none"
    data-testid="retouch-brush-canvas"
    role="img"
    :aria-label="t('retouchPhoto.masks.paintArea', { name })"
    @pointerdown="start"
    @pointermove="move"
    @pointerup="end"
    @lostpointercapture="end"
    @pointercancel="cancel"
    @pointerleave="pointer = null"
  >
    <div
      v-if="cursorStyle"
      data-testid="retouch-brush-cursor"
      class="pointer-events-none absolute aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
      :class="tool.erase ? 'border-dashed border-white' : 'border-white'"
      :style="cursorStyle"
      aria-hidden="true"
    />
  </div>
</template>
