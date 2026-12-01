<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import { objectAt, placedCorners } from "./bounds";
import { normalizeRotation } from "../composeLayers/layers";
import type { Point, VectorObject } from "./objects";
import { CORNER_HANDLES, dragTransform, SNAP_DEGREES, type CornerHandle, type Transform, type TransformHandle } from "./transformEditing";
import { DRAW_MESSAGES } from "./i18n";

const props = defineProps<{
  /** The top-level objects, bottom first. */
  objects: readonly VectorObject[];
  selected: number | null;
  /** Every selected top-level object, outlined; the handles are only for `selected`. */
  outlined?: readonly number[];
  /** The view box's size: the handles work in the drawing's units, whatever size it is shown at. */
  width: number;
  height: number;
}>();
const emit = defineEmits<{ select: [index: number | null, additive: boolean]; update: [transform: Transform]; commit: [] }>();

const { t } = useI18n({ messages: DRAW_MESSAGES });

const PERCENT = 100;
const KEY_STEP = 1;
const KEY_STEP_LARGE = 10;
const KEY_DIRECTIONS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const ROTATE_HANDLE_OFFSET_PX = 24;
// How near a thin object a press still picks it, in screen pixels.
const PICK_TOLERANCE_PX = 6;

const container = ref<HTMLDivElement | null>(null);
const drag = ref<{ pointerId: number; handle: TransformHandle; from: Point; object: VectorObject } | null>(null);

const object = computed(() => (props.selected === null ? undefined : props.objects[props.selected]));
const editable = computed(() => object.value !== undefined && !object.value.locked);
const corners = computed(() => {
  const points = object.value ? placedCorners(object.value) : [];
  return points.length === CORNER_HANDLES.length ? CORNER_HANDLES.map((corner, index) => ({ corner, point: points[index] ?? { x: 0, y: 0 } })) : [];
});
const outline = computed(() => corners.value.map(({ point }) => `${point.x},${point.y}`).join(" "));
// The other selected objects' outlines: only their boxes, since the handles act on one object at a time.
const otherOutlines = computed(() =>
  (props.outlined ?? [])
    .filter((index) => index !== props.selected)
    .flatMap((index) => {
      const other = props.objects[index];
      const points = other ? placedCorners(other) : [];
      return points.length > 0 ? [{ index, points: points.map((point) => `${point.x},${point.y}`).join(" ") }] : [];
    }),
);
const centre = computed(() =>
  corners.value.length === 0
    ? null
    : {
        x: corners.value.reduce((sum, { point }) => sum + point.x, 0) / corners.value.length,
        y: corners.value.reduce((sum, { point }) => sum + point.y, 0) / corners.value.length,
      },
);

const at = (point: Point) => ({ left: `${(point.x / props.width) * PERCENT}%`, top: `${(point.y / props.height) * PERCENT}%` });
const rotateHandleStyle = computed(() => {
  const [nw, ne] = corners.value;
  if (!nw || !ne || !object.value) return {};
  return {
    ...at({ x: (nw.point.x + ne.point.x) / 2, y: (nw.point.y + ne.point.y) / 2 }),
    transform: `translate(-50%, -50%) rotate(${object.value.rotation}deg) translateY(-${ROTATE_HANDLE_OFFSET_PX}px)`,
  };
});

/** Where the pointer is on the drawing, in its own units, and how many units a screen pixel is. */
function drawingPoint(event: PointerEvent): { point: Point; unitsPerPixel: number } | null {
  const box = container.value?.getBoundingClientRect();
  if (!box || box.width === 0 || box.height === 0) return null;
  return {
    point: { x: ((event.clientX - box.left) / box.width) * props.width, y: ((event.clientY - box.top) / box.height) * props.height },
    unitsPerPixel: props.width / box.width,
  };
}

// One drag at a time, owned by the pointer that started it.
function startDrag(handle: TransformHandle, event: PointerEvent, from: Point, target: VectorObject) {
  if (!(event.currentTarget instanceof Element) || drag.value) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  drag.value = { pointerId: event.pointerId, handle, from, object: target };
}

/** A handle's press: it must not also reach the surface under it, which would pick an object there. */
function grab(handle: TransformHandle, event: PointerEvent) {
  event.stopPropagation();
  const where = drawingPoint(event);
  if (where && object.value && editable.value) startDrag(handle, event, where.point, object.value);
}

/** A press on the drawing picks the object under it and starts moving it; a press on nothing clears the selection.
 *  With Shift it adds the object to the selection, or takes it out, and moves nothing. */
function press(event: PointerEvent) {
  const where = drawingPoint(event);
  if (!where || drag.value) return;
  const index = objectAt(props.objects, where.point, PICK_TOLERANCE_PX * where.unitsPerPixel);
  if (event.shiftKey) {
    if (index !== null) emit("select", index, true);
    return;
  }
  emit("select", index, false);
  const picked = index === null ? undefined : props.objects[index];
  if (picked) startDrag("move", event, where.point, picked);
}

const owns = (event: PointerEvent): boolean => drag.value !== null && drag.value.pointerId === event.pointerId;

function move(event: PointerEvent) {
  const where = drawingPoint(event);
  if (!drag.value || !owns(event) || !where) return;
  emit("update", dragTransform(drag.value.object, drag.value.handle, drag.value.from, where.point, event.shiftKey));
}

function end(event: PointerEvent) {
  if (!owns(event)) return;
  drag.value = null;
  emit("commit");
}

/** The browser took the gesture away: the object goes back to where the drag started, and that is kept. */
function cancel(event: PointerEvent) {
  if (!drag.value || !owns(event)) return;
  const { object: start } = drag.value;
  drag.value = null;
  emit("update", { x: start.x, y: start.y, rotation: start.rotation, scaleX: start.scaleX, scaleY: start.scaleY });
  emit("commit");
}

// The card can remove the handles mid-drag; what was dragged so far is kept.
onBeforeUnmount(() => {
  if (!drag.value) return;
  drag.value = null;
  emit("commit");
});

/** Arrow keys on the centre move the object, on a corner scale it from there, a unit at a time (ten with Shift). */
function keyMove(handle: "move" | CornerHandle, from: Point, event: KeyboardEvent) {
  const direction = KEY_DIRECTIONS[event.key];
  if (!direction || !object.value || !editable.value) return;
  event.preventDefault();
  const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
  emit("update", dragTransform(object.value, handle, from, { x: from.x + direction[0] * step, y: from.y + direction[1] * step }, false));
  emit("commit");
}

/** Arrow keys on the rotate handle turn the object: right or up clockwise, by a degree or with Shift by a snap step. */
function keyTurn(event: KeyboardEvent) {
  const direction = KEY_DIRECTIONS[event.key];
  if (!direction || !object.value || !editable.value) return;
  event.preventDefault();
  const clockwise = direction[0] - direction[1];
  const { x, y, scaleX, scaleY, rotation } = object.value;
  emit("update", { x, y, scaleX, scaleY, rotation: normalizeRotation(rotation + clockwise * (event.shiftKey ? SNAP_DEGREES : 1)) });
  emit("commit");
}

const name = computed(() => object.value?.name ?? "");
</script>

<template>
  <div
    ref="container"
    class="absolute inset-0 touch-none"
    data-testid="draw-handles"
    @pointerdown="press"
    @pointermove="move"
    @pointerup="end"
    @lostpointercapture="end"
    @pointercancel="cancel"
  >
    <svg
      v-if="otherOutlines.length > 0"
      class="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      :viewBox="`0 0 ${width} ${height}`"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polygon
        v-for="other in otherOutlines"
        :key="other.index"
        :points="other.points"
        fill="none"
        class="stroke-blue-400"
        stroke-width="1"
        vector-effect="non-scaling-stroke"
        :data-testid="`draw-outline-${other.index}`"
      />
    </svg>
    <svg
      v-if="corners.length > 0"
      class="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      :viewBox="`0 0 ${width} ${height}`"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polygon
        :points="outline"
        fill="none"
        class="stroke-blue-500"
        stroke-width="1.5"
        vector-effect="non-scaling-stroke"
        :stroke-dasharray="editable ? undefined : '4 3'"
        data-testid="draw-outline"
      />
    </svg>
    <template v-if="editable && centre">
      <div
        data-testid="draw-handle-move"
        class="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 cursor-move rounded-full border-2 border-white bg-blue-500/80 outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
        :style="at(centre)"
        tabindex="0"
        role="button"
        :aria-label="t('drawVector.handles.move', { name })"
        @pointerdown="grab('move', $event)"
        @keydown="keyMove('move', centre, $event)"
      />
      <div
        v-for="{ corner, point } in corners"
        :key="corner"
        :data-testid="`draw-handle-${corner}`"
        class="absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 cursor-pointer border-2 border-blue-500 bg-white outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
        :style="at(point)"
        tabindex="0"
        role="button"
        :aria-label="t('drawVector.handles.scale', { name })"
        @pointerdown="grab(corner, $event)"
        @keydown="keyMove(corner, point, $event)"
      />
      <div
        data-testid="draw-handle-rotate"
        class="absolute h-3.5 w-3.5 cursor-grab rounded-full border-2 border-blue-500 bg-white outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
        :style="rotateHandleStyle"
        tabindex="0"
        role="button"
        :aria-label="t('drawVector.handles.rotate', { name })"
        @pointerdown="grab('rotate', $event)"
        @keydown="keyTurn"
      />
    </template>
  </div>
</template>
