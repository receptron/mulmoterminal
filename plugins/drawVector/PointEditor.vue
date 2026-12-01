<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { PathObject, Point } from "./objects";
import { moveAnchor, moveHandle, pathGrips, type PathGrip } from "./pathEditing";
import { DRAW_MESSAGES } from "./i18n";

const props = defineProps<{
  path: PathObject;
  /** The anchor chosen for Delete, if any. */
  selectedPoint: number | null;
  width: number;
  height: number;
}>();
const emit = defineEmits<{ update: [path: PathObject]; commit: []; selectPoint: [index: number | null]; remove: [index: number] }>();

const { t } = useI18n({ messages: DRAW_MESSAGES });

const PERCENT = 100;
const KEY_STEP = 1;
const KEY_STEP_LARGE = 10;
const KEY_DIRECTIONS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const container = ref<HTMLDivElement | null>(null);
const drag = ref<{ pointerId: number; grip: PathGrip; start: PathObject } | null>(null);

const grips = computed(() => pathGrips(props.path));
const handleLines = computed(() => grips.value.filter((grip) => grip.kind !== "anchor"));
const at = (point: Point) => ({ left: `${(point.x / props.width) * PERCENT}%`, top: `${(point.y / props.height) * PERCENT}%` });
const gripKey = (grip: PathGrip): string => `${grip.kind}-${grip.index}`;

function drawingPoint(event: PointerEvent): Point | null {
  const box = container.value?.getBoundingClientRect();
  if (!box || box.width === 0 || box.height === 0) return null;
  return { x: ((event.clientX - box.left) / box.width) * props.width, y: ((event.clientY - box.top) / box.height) * props.height };
}

/** The path with `grip` moved to `to`, from the path as it was when the drag began; Alt moves a handle alone. */
function moved(start: PathObject, grip: PathGrip, to: Point, alone: boolean): PathObject {
  return grip.kind === "anchor" ? moveAnchor(start, grip.index, to) : moveHandle(start, grip.index, grip.kind, to, alone);
}

// One drag at a time, owned by the pointer that started it.
function grab(grip: PathGrip, event: PointerEvent) {
  event.stopPropagation();
  if (!(event.currentTarget instanceof Element) || drag.value) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  drag.value = { pointerId: event.pointerId, grip, start: props.path };
  if (grip.kind === "anchor") emit("selectPoint", grip.index);
}

/** A press on no grip clears the chosen point, unless another pointer is mid-drag: that drag owns the editor. */
function pressEmpty() {
  if (drag.value === null) emit("selectPoint", null);
}

const owns = (event: PointerEvent): boolean => drag.value !== null && drag.value.pointerId === event.pointerId;

function move(event: PointerEvent) {
  const to = drawingPoint(event);
  if (!drag.value || !owns(event) || !to) return;
  emit("update", moved(drag.value.start, drag.value.grip, to, event.altKey));
}

function end(event: PointerEvent) {
  if (!owns(event)) return;
  drag.value = null;
  emit("commit");
}

/** The browser took the gesture away: the path goes back to how it was when the drag began, and that is kept. */
function cancel(event: PointerEvent) {
  if (!drag.value || !owns(event)) return;
  const { start } = drag.value;
  drag.value = null;
  emit("update", start);
  emit("commit");
}

onBeforeUnmount(() => {
  if (!drag.value) return;
  drag.value = null;
  emit("commit");
});

/** Arrow keys nudge the focused anchor or handle, a unit at a time (ten with Shift, Alt moving a handle alone);
 *  Delete or Backspace on an anchor removes its point. */
function key(grip: PathGrip, event: KeyboardEvent) {
  if (grip.kind === "anchor" && (event.key === "Delete" || event.key === "Backspace")) {
    event.preventDefault();
    emit("remove", grip.index);
    return;
  }
  const direction = KEY_DIRECTIONS[event.key];
  if (!direction) return;
  event.preventDefault();
  const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
  emit("update", moved(props.path, grip, { x: grip.at.x + direction[0] * step, y: grip.at.y + direction[1] * step }, event.altKey));
  emit("commit");
}

const label = (grip: PathGrip): string => t(`drawVector.points.${grip.kind}`, { name: props.path.name, number: grip.index + 1 });
</script>

<template>
  <div
    ref="container"
    class="absolute inset-0 touch-none"
    data-testid="draw-point-editor"
    @pointerdown="pressEmpty"
    @pointermove="move"
    @pointerup="end"
    @lostpointercapture="end"
    @pointercancel="cancel"
  >
    <svg
      class="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      :viewBox="`0 0 ${width} ${height}`"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <line
        v-for="grip in handleLines"
        :key="gripKey(grip)"
        :x1="grip.anchor?.x"
        :y1="grip.anchor?.y"
        :x2="grip.at.x"
        :y2="grip.at.y"
        class="stroke-blue-500"
        stroke-width="1"
        vector-effect="non-scaling-stroke"
      />
    </svg>
    <div
      v-for="grip in grips"
      :key="gripKey(grip)"
      :data-testid="`draw-grip-${gripKey(grip)}`"
      class="absolute -translate-x-1/2 -translate-y-1/2 cursor-move border-2 outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
      :class="
        grip.kind === 'anchor'
          ? ['h-3 w-3 border-blue-600', grip.index === selectedPoint ? 'bg-blue-600' : 'bg-white']
          : 'h-2.5 w-2.5 rounded-full border-blue-500 bg-white'
      "
      :style="at(grip.at)"
      tabindex="0"
      role="button"
      :aria-label="label(grip)"
      :aria-pressed="grip.kind === 'anchor' ? grip.index === selectedPoint : undefined"
      @pointerdown="grab(grip, $event)"
      @keydown="key(grip, $event)"
    />
  </div>
</template>
