<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { PathObject, Point } from "./objects";
import { closesAt } from "./pathEditing";
import { DRAW_MESSAGES } from "./i18n";

// The pen: a press adds a point, a drag before release pulls out its curve, and a press on the first point
// closes the path. What each gesture does to the document is the card's; this layer only reports where.
const props = defineProps<{
  /** The path being drawn, once there is one. */
  path: PathObject | null;
  width: number;
  height: number;
}>();
const emit = defineEmits<{ add: [at: Point]; pull: [pointer: Point]; close: []; finish: []; commit: []; cancel: [] }>();

const { t } = useI18n({ messages: DRAW_MESSAGES });

// How near the first point a press closes the path, in screen pixels.
const CLOSE_TOLERANCE_PX = 8;

const container = ref<HTMLDivElement | null>(null);
const pressing = ref<number | null>(null);

function drawingPoint(event: PointerEvent): { point: Point; unitsPerPixel: number } | null {
  const box = container.value?.getBoundingClientRect();
  if (!box || box.width === 0 || box.height === 0) return null;
  return {
    point: { x: ((event.clientX - box.left) / box.width) * props.width, y: ((event.clientY - box.top) / box.height) * props.height },
    unitsPerPixel: props.width / box.width,
  };
}

function press(event: PointerEvent) {
  const where = drawingPoint(event);
  if (!where || pressing.value !== null || !(event.currentTarget instanceof Element)) return;
  if (props.path && closesAt(props.path, where.point, CLOSE_TOLERANCE_PX * where.unitsPerPixel)) {
    emit("close");
    return;
  }
  event.currentTarget.setPointerCapture(event.pointerId);
  pressing.value = event.pointerId;
  emit("add", where.point);
}

function move(event: PointerEvent) {
  const where = drawingPoint(event);
  if (pressing.value !== event.pointerId || !where) return;
  emit("pull", where.point);
}

function release(event: PointerEvent) {
  if (pressing.value !== event.pointerId) return;
  pressing.value = null;
  emit("commit");
}

// Focused as soon as the pen is chosen, so Enter or Escape ends it without a click on the drawing first.
onMounted(() => container.value?.focus());

/** The browser took the gesture away: the press is undone, as a cancelled drag is everywhere else on the card. */
function cancel(event: PointerEvent) {
  if (pressing.value !== event.pointerId) return;
  pressing.value = null;
  emit("cancel");
}

onBeforeUnmount(() => {
  if (pressing.value === null) return;
  pressing.value = null;
  emit("commit");
});

function key(event: KeyboardEvent) {
  if (event.key !== "Enter" && event.key !== "Escape") return;
  event.preventDefault();
  emit("finish");
}
</script>

<template>
  <div
    ref="container"
    class="absolute inset-0 cursor-crosshair touch-none outline-none"
    data-testid="draw-pen"
    tabindex="0"
    role="application"
    :aria-label="t('drawVector.pen.area')"
    @pointerdown="press"
    @pointermove="move"
    @pointerup="release"
    @lostpointercapture="release"
    @pointercancel="cancel"
    @keydown="key"
  />
</template>
