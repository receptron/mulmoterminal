<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { dragCrop, type CropHandle, type CropRect } from "./crop";

const props = defineProps<{
  rect: CropRect;
  lock: { ratio: number; frameWidth: number; frameHeight: number } | null;
  label: string;
}>();
const emit = defineEmits<{ update: [rect: CropRect]; commit: [] }>();

const container = ref<HTMLDivElement | null>(null);
const drag = ref<{ pointerId: number; handle: CropHandle; startX: number; startY: number; startRect: CropRect } | null>(null);

const PERCENT = 100;
const KEY_STEP = 0.01;
const CORNERS: readonly CropHandle[] = ["nw", "ne", "sw", "se"];
// Inside the box: a crop touching the frame's edge (the whole frame, a full-width ratio) would clip a
// handle that stuck out, and a press on its hidden half would move the crop instead of resizing it.
const CORNER_PLACEMENT: Record<string, string> = {
  nw: "left-0 top-0 cursor-nwse-resize",
  ne: "right-0 top-0 cursor-nesw-resize",
  sw: "bottom-0 left-0 cursor-nesw-resize",
  se: "bottom-0 right-0 cursor-nwse-resize",
};

const boxStyle = computed(() => ({
  left: `${props.rect.x * PERCENT}%`,
  top: `${props.rect.y * PERCENT}%`,
  width: `${props.rect.width * PERCENT}%`,
  height: `${props.rect.height * PERCENT}%`,
}));

// A corner's moves bubble to the box's listeners, so the corners only start a drag; stopping the
// pointerdown keeps the box from starting a move under it.
// One drag at a time, owned by the pointer that started it: a second finger would otherwise replace its origin.
function start(handle: CropHandle, event: PointerEvent) {
  if (!(event.currentTarget instanceof Element)) return;
  event.stopPropagation();
  if (drag.value) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  drag.value = { pointerId: event.pointerId, handle, startX: event.clientX, startY: event.clientY, startRect: { ...props.rect } };
}

const owns = (event: PointerEvent): boolean => drag.value !== null && drag.value.pointerId === event.pointerId;

function move(event: PointerEvent) {
  const box = container.value?.getBoundingClientRect();
  if (!drag.value || !owns(event) || !box || box.width === 0 || box.height === 0) return;
  const dx = (event.clientX - drag.value.startX) / box.width;
  const dy = (event.clientY - drag.value.startY) / box.height;
  emit("update", dragCrop(drag.value.startRect, drag.value.handle, dx, dy, props.lock));
}

function end(event: PointerEvent) {
  if (!drag.value || !owns(event)) return;
  drag.value = null;
  emit("commit");
}

// The card can remove the box mid-drag (Crop toggled off, the original shown); what the user has dragged so far is kept.
onBeforeUnmount(() => {
  if (!drag.value) return;
  drag.value = null;
  emit("commit");
});

/** The browser took the gesture away: put the crop back where the drag started, and keep that — something during the
 *  drag (an arrow key, a turn) may already have kept a point along the way. */
function cancel(event: PointerEvent) {
  if (!drag.value || !owns(event)) return;
  const { startRect } = drag.value;
  drag.value = null;
  emit("update", startRect);
  emit("commit");
}

const KEY_DIRECTIONS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

// Arrow keys move the crop; with Shift they move its bottom-right corner, which resizes it.
function key(event: KeyboardEvent) {
  const direction = KEY_DIRECTIONS[event.key];
  if (!direction) return;
  event.preventDefault();
  emit("update", dragCrop(props.rect, event.shiftKey ? "se" : "move", direction[0] * KEY_STEP, direction[1] * KEY_STEP, props.lock));
  emit("commit");
}
</script>

<template>
  <div ref="container" class="absolute inset-0 overflow-hidden" data-testid="retouch-crop-overlay">
    <div
      class="absolute cursor-move touch-none border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.5)] outline-none focus-visible:border-blue-400"
      :style="boxStyle"
      tabindex="0"
      role="group"
      :aria-label="label"
      data-testid="retouch-crop-box"
      @pointerdown="start('move', $event)"
      @pointermove="move"
      @pointerup="end"
      @lostpointercapture="end"
      @pointercancel="cancel"
      @keydown="key"
    >
      <div
        v-for="corner in CORNERS"
        :key="corner"
        :data-testid="`retouch-crop-${corner}`"
        :class="['absolute h-4 w-4 border border-gray-700 bg-white', CORNER_PLACEMENT[corner]]"
        aria-hidden="true"
        @pointerdown="start(corner, $event)"
      />
    </div>
  </div>
</template>
