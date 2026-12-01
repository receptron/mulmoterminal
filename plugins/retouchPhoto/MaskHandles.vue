<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import { dragMaskHandle, maskHandles, type HandlePoint, type MaskHandle } from "./maskEditing";
import type { MaskShape } from "./masks";
import { RETOUCH_MESSAGES } from "./i18n";

const props = defineProps<{
  shape: MaskShape;
  /** Width / height of the frame the handles sit on, in pixels. */
  aspect: number;
  name: string;
}>();
const emit = defineEmits<{ update: [shape: MaskShape]; commit: [] }>();

const { t } = useI18n({ messages: RETOUCH_MESSAGES });

const container = ref<HTMLDivElement | null>(null);
const drag = ref<{ pointerId: number; from: HandlePoint; startX: number; startY: number; startShape: MaskShape } | null>(null);

const PERCENT = 100;
const KEY_STEP = 0.01;
const KEY_DIRECTIONS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const handles = computed(() => maskHandles(props.shape, props.aspect));

// A handle whose point lies past the frame (a radius reaching beyond it) is drawn at the edge, so it can still be grabbed.
const placement = (point: HandlePoint) => ({
  left: `${Math.min(1, Math.max(0, point.x)) * PERCENT}%`,
  top: `${Math.min(1, Math.max(0, point.y)) * PERCENT}%`,
});

// A line from the centre or the start to each other handle, so it is clear which shape they belong to.
const lines = computed(() => {
  const [anchor, ...rest] = handles.value;
  return anchor
    ? rest.map((point) => ({ key: point.handle, x1: anchor.x * PERCENT, y1: anchor.y * PERCENT, x2: point.x * PERCENT, y2: point.y * PERCENT }))
    : [];
});

// One drag at a time, owned by the pointer that started it. It moves from the handle's true point, not where it is drawn.
function start(point: HandlePoint, event: PointerEvent) {
  if (!(event.currentTarget instanceof Element) || drag.value) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  drag.value = { pointerId: event.pointerId, from: point, startX: event.clientX, startY: event.clientY, startShape: props.shape };
}

const owns = (event: PointerEvent): boolean => drag.value !== null && drag.value.pointerId === event.pointerId;

function move(event: PointerEvent) {
  const box = container.value?.getBoundingClientRect();
  if (!drag.value || !owns(event) || !box || box.width === 0 || box.height === 0) return;
  const { from, startShape } = drag.value;
  const x = from.x + (event.clientX - drag.value.startX) / box.width;
  const y = from.y + (event.clientY - drag.value.startY) / box.height;
  emit("update", dragMaskHandle(startShape, from.handle, x, y, props.aspect));
}

function end(event: PointerEvent) {
  if (!drag.value || !owns(event)) return;
  drag.value = null;
  emit("commit");
}

// The card can remove the handles mid-drag (another mask selected, the original shown); what was dragged so far is kept.
onBeforeUnmount(() => {
  if (!drag.value) return;
  drag.value = null;
  emit("commit");
});

/** The browser took the gesture away: put the shape back where the drag started, and keep that — an arrow key during
 *  the drag may already have kept a point along the way. */
function cancel(event: PointerEvent) {
  if (!drag.value || !owns(event)) return;
  const { startShape } = drag.value;
  drag.value = null;
  emit("update", startShape);
  emit("commit");
}

function key(point: HandlePoint, event: KeyboardEvent) {
  const direction = KEY_DIRECTIONS[event.key];
  if (!direction) return;
  event.preventDefault();
  emit("update", dragMaskHandle(props.shape, point.handle, point.x + direction[0] * KEY_STEP, point.y + direction[1] * KEY_STEP, props.aspect));
  emit("commit");
}

const handleLabel = (handle: MaskHandle): string => t(`retouchPhoto.masks.handles.${handle}`, { name: props.name });
</script>

<template>
  <div ref="container" class="pointer-events-none absolute inset-0" data-testid="retouch-mask-handles">
    <svg class="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
      <line
        v-for="line in lines"
        :key="line.key"
        :x1="`${line.x1}%`"
        :y1="`${line.y1}%`"
        :x2="`${line.x2}%`"
        :y2="`${line.y2}%`"
        class="stroke-white"
        stroke-width="1.5"
        stroke-dasharray="4 3"
      />
    </svg>
    <div
      v-for="point in handles"
      :key="point.handle"
      :data-testid="`retouch-mask-handle-${point.handle}`"
      class="pointer-events-auto absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none rounded-full border-2 border-white bg-gray-900/70 outline-none focus-visible:border-blue-400"
      :style="placement(point)"
      tabindex="0"
      role="button"
      :aria-label="handleLabel(point.handle)"
      @pointerdown="start(point, $event)"
      @pointermove="move"
      @pointerup="end"
      @lostpointercapture="end"
      @pointercancel="cancel"
      @keydown="key(point, $event)"
    />
  </div>
</template>
