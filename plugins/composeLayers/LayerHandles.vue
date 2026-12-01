<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import { CORNERS, cornerPoint, dragBox, layerAt, SNAP_DEGREES, type BoxHandle, type Corner, type Point, type TurnedBox } from "./boxEditing";
import { normalizeRotation, type Layer } from "./layers";
import { COMPOSE_MESSAGES } from "./i18n";

const props = defineProps<{
  layers: readonly Layer[];
  selected: number | null;
  /** The document's size in its own pixels: the handles work in those, whatever size the preview is shown at. */
  width: number;
  height: number;
}>();
const emit = defineEmits<{ select: [index: number | null]; update: [box: TurnedBox]; commit: [] }>();

const { t } = useI18n({ messages: COMPOSE_MESSAGES });

const PERCENT = 100;
const KEY_STEP_PX = 1;
const KEY_STEP_LARGE_PX = 10;
const KEY_DIRECTIONS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
// The rotate handle sits this far outside the top edge on screen, turned with the layer.
const ROTATE_HANDLE_OFFSET_PX = 24;

const container = ref<HTMLDivElement | null>(null);
const drag = ref<{ pointerId: number; handle: BoxHandle; from: Point; start: TurnedBox } | null>(null);

const layer = computed(() => (props.selected === null ? undefined : props.layers[props.selected]));
const editable = computed(() => layer.value !== undefined && !layer.value.locked);
const corners = computed(() => {
  const current = layer.value;
  return current ? CORNERS.map((corner) => ({ corner, point: cornerPoint(current, corner) })) : [];
});
const outline = computed(() => corners.value.map(({ point }) => `${point.x},${point.y}`).join(" "));

const at = (point: Point) => ({ left: `${(point.x / props.width) * PERCENT}%`, top: `${(point.y / props.height) * PERCENT}%` });
const centre = computed(() => (layer.value ? { x: layer.value.x + layer.value.width / 2, y: layer.value.y + layer.value.height / 2 } : null));
const rotateHandleStyle = computed(() => {
  const [nw, ne] = corners.value;
  if (!nw || !ne || !layer.value) return {};
  return {
    ...at({ x: (nw.point.x + ne.point.x) / 2, y: (nw.point.y + ne.point.y) / 2 }),
    transform: `translate(-50%, -50%) rotate(${layer.value.rotation}deg) translateY(-${ROTATE_HANDLE_OFFSET_PX}px)`,
  };
});

/** Where the pointer is on the document, in its own pixels. */
function documentPoint(event: PointerEvent): Point | null {
  const box = container.value?.getBoundingClientRect();
  if (!box || box.width === 0 || box.height === 0) return null;
  return { x: ((event.clientX - box.left) / box.width) * props.width, y: ((event.clientY - box.top) / box.height) * props.height };
}

const boxOf = (each: Layer): TurnedBox => ({ x: each.x, y: each.y, width: each.width, height: each.height, rotation: each.rotation });

// One drag at a time, owned by the pointer that started it.
function startDrag(handle: BoxHandle, event: PointerEvent, from: Point, start: TurnedBox) {
  if (!(event.currentTarget instanceof Element) || drag.value) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  drag.value = { pointerId: event.pointerId, handle, from, start };
}

/** A handle's press: it must not also reach the surface under it, which would pick a layer there. */
function grab(handle: BoxHandle, event: PointerEvent) {
  event.stopPropagation();
  const from = documentPoint(event);
  if (from && layer.value && editable.value) startDrag(handle, event, from, boxOf(layer.value));
}

/** A press on the picture picks the layer under it and starts moving it; a press on nothing clears the selection. */
function press(event: PointerEvent) {
  const from = documentPoint(event);
  if (!from || drag.value) return;
  const index = layerAt(props.layers, from);
  emit("select", index);
  const picked = index === null ? undefined : props.layers[index];
  if (picked) startDrag("move", event, from, boxOf(picked));
}

const owns = (event: PointerEvent): boolean => drag.value !== null && drag.value.pointerId === event.pointerId;

function move(event: PointerEvent) {
  const to = documentPoint(event);
  if (!drag.value || !owns(event) || !to) return;
  emit("update", dragBox(drag.value.start, drag.value.handle, drag.value.from, to, { constrain: event.shiftKey }));
}

function end(event: PointerEvent) {
  if (!owns(event)) return;
  drag.value = null;
  emit("commit");
}

/** The browser took the gesture away: the layer goes back to where the drag started, and that is kept. */
function cancel(event: PointerEvent) {
  if (!drag.value || !owns(event)) return;
  const { start } = drag.value;
  drag.value = null;
  emit("update", start);
  emit("commit");
}

// The card can remove the handles mid-drag (the layer locked or deleted elsewhere); what was dragged so far is kept.
onBeforeUnmount(() => {
  if (!drag.value) return;
  drag.value = null;
  emit("commit");
});

function keyStep(event: KeyboardEvent): [number, number] | null {
  const direction = KEY_DIRECTIONS[event.key];
  if (!direction) return null;
  event.preventDefault();
  const step = event.shiftKey ? KEY_STEP_LARGE_PX : KEY_STEP_PX;
  return [direction[0] * step, direction[1] * step];
}

/** Arrow keys on the centre move the layer, on a corner resize it from there. */
function keyMove(handle: "move" | Corner, from: Point, event: KeyboardEvent) {
  const step = keyStep(event);
  if (!step || !layer.value || !editable.value) return;
  emit("update", dragBox(boxOf(layer.value), handle, from, { x: from.x + step[0], y: from.y + step[1] }, { constrain: false }));
  emit("commit");
}

/** Arrow keys on the rotate handle turn the layer: right or up clockwise, by a degree or with Shift by a snap step. */
function keyTurn(event: KeyboardEvent) {
  const direction = KEY_DIRECTIONS[event.key];
  if (!direction || !layer.value || !editable.value) return;
  event.preventDefault();
  const clockwise = direction[0] + -direction[1];
  emit("update", { ...boxOf(layer.value), rotation: normalizeRotation(layer.value.rotation + clockwise * (event.shiftKey ? SNAP_DEGREES : 1)) });
  emit("commit");
}

const name = computed(() => layer.value?.name ?? "");
</script>

<template>
  <div
    ref="container"
    class="absolute inset-0 touch-none"
    data-testid="compose-handles"
    @pointerdown="press"
    @pointermove="move"
    @pointerup="end"
    @lostpointercapture="end"
    @pointercancel="cancel"
  >
    <svg
      v-if="layer"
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
        data-testid="compose-outline"
      />
    </svg>
    <template v-if="layer && editable && centre">
      <div
        data-testid="compose-handle-move"
        class="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 cursor-move rounded-full border-2 border-white bg-blue-500/80 outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
        :style="at(centre)"
        tabindex="0"
        role="button"
        :aria-label="t('composeLayers.handles.move', { name })"
        @pointerdown="grab('move', $event)"
        @keydown="keyMove('move', centre, $event)"
      />
      <div
        v-for="{ corner, point } in corners"
        :key="corner"
        :data-testid="`compose-handle-${corner}`"
        class="absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 cursor-pointer border-2 border-blue-500 bg-white outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
        :style="at(point)"
        tabindex="0"
        role="button"
        :aria-label="t('composeLayers.handles.resize', { name })"
        @pointerdown="grab(corner, $event)"
        @keydown="keyMove(corner, point, $event)"
      />
      <div
        data-testid="compose-handle-rotate"
        class="absolute h-3.5 w-3.5 cursor-grab rounded-full border-2 border-blue-500 bg-white outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
        :style="rotateHandleStyle"
        tabindex="0"
        role="button"
        :aria-label="t('composeLayers.handles.rotate', { name })"
        @pointerdown="grab('rotate', $event)"
        @keydown="keyTurn"
      />
    </template>
  </div>
</template>
