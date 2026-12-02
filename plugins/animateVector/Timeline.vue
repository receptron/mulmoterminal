<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { Keyframe } from "./animation";
import type { KeyframeRef } from "./keyframeEditing";
import { ANIMATE_MESSAGES } from "./i18n";

// A row per object with its keyframes as marks on a time axis, and a play head. Times go out in seconds; what they do to
// the document is the card's.
const props = defineProps<{
  rows: readonly { name: string; keyframes: readonly Keyframe[] }[];
  duration: number;
  time: number;
  selected: KeyframeRef | null;
  selectedName: string | null;
}>();
const emit = defineEmits<{
  seek: [t: number];
  select: [ref: KeyframeRef];
  selectRow: [name: string];
  dragStart: [];
  move: [t: number];
  commit: [];
  cancel: [];
}>();

const { t } = useI18n({ messages: ANIMATE_MESSAGES });

const PERCENT = 100;
const KEY_STEP_S = 0.1;
const KEY_STEP_LARGE_S = 1;
const ARROWS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };

const axis = ref<HTMLDivElement | null>(null);
const root = ref<HTMLElement | null>(null);
// One gesture at a time, owned by its pointer: scrubbing the play head, or dragging the selected keyframe.
const gesture = ref<{ pointerId: number; kind: "scrub" | "keyframe" } | null>(null);

const at = (time: number) => ({ left: `${(time / props.duration) * PERCENT}%` });

/** Seconds at the pointer, held inside the animation. */
function timeAt(event: PointerEvent): number | null {
  const box = axis.value?.getBoundingClientRect();
  if (!box || box.width === 0) return null;
  return Math.min(props.duration, Math.max(0, ((event.clientX - box.left) / box.width) * props.duration));
}

/** Takes the gesture for this pointer; false while another pointer holds one, which then changes nothing. */
function start(kind: "scrub" | "keyframe", event: PointerEvent): boolean {
  if (!(event.currentTarget instanceof Element) || gesture.value) return false;
  event.currentTarget.setPointerCapture(event.pointerId);
  gesture.value = { pointerId: event.pointerId, kind };
  return true;
}

function scrub(event: PointerEvent) {
  const time = timeAt(event);
  if (time !== null && start("scrub", event)) emit("seek", time);
}

function grab(ref: KeyframeRef, event: PointerEvent) {
  event.stopPropagation();
  if (!start("keyframe", event)) return;
  emit("select", ref);
  emit("dragStart");
}

/** The ruler from the keyboard: arrows move the play head a tenth of a second (a second with Shift), Home and End go
 *  to the start and the end. */
function rulerKey(event: KeyboardEvent) {
  const step = event.shiftKey ? KEY_STEP_LARGE_S : KEY_STEP_S;
  const targets: Record<string, number> = { ArrowLeft: props.time - step, ArrowRight: props.time + step, Home: 0, End: props.duration };
  const target = targets[event.key];
  if (target === undefined) return;
  event.preventDefault();
  emit("seek", Math.min(props.duration, Math.max(0, target)));
}

const owns = (event: PointerEvent): boolean => gesture.value !== null && gesture.value.pointerId === event.pointerId;

function move(event: PointerEvent) {
  const time = timeAt(event);
  if (!owns(event) || time === null) return;
  if (gesture.value?.kind === "scrub") emit("seek", time);
  else emit("move", time);
}

function end(event: PointerEvent) {
  if (!owns(event)) return;
  const kind = gesture.value?.kind;
  gesture.value = null;
  if (kind === "keyframe") emit("commit");
}

/** The browser took the gesture away: a keyframe drag is undone, as a cancelled drag is everywhere else on the card. */
function cancel(event: PointerEvent) {
  if (!owns(event)) return;
  const kind = gesture.value?.kind;
  gesture.value = null;
  if (kind === "keyframe") emit("cancel");
}

onBeforeUnmount(() => {
  if (gesture.value?.kind === "keyframe") emit("commit");
  gesture.value = null;
});

/** Arrow keys move a focused keyframe in time: a tenth of a second, a second with Shift. A move past a neighbour
 *  reorders the row, so focus follows the keyframe to where it landed (the selection), or the next key would move the
 *  neighbour now in its old place. */
async function key(ref: KeyframeRef, keyframe: Keyframe, event: KeyboardEvent) {
  const direction = ARROWS[event.key];
  if (direction === undefined) return;
  event.preventDefault();
  emit("select", ref);
  emit("move", keyframe.t + direction * (event.shiftKey ? KEY_STEP_LARGE_S : KEY_STEP_S));
  emit("commit");
  await nextTick();
  const landed = props.selected;
  if (!landed) return;
  // Matched by comparing, not by a selector: an object's name can hold quotes or brackets a selector would choke on.
  const wanted = `animate-key-${landed.name}-${landed.index}`;
  const mark = [...(root.value?.querySelectorAll<HTMLElement>("[data-testid]") ?? [])].find((element) => element.getAttribute("data-testid") === wanted);
  mark?.focus();
}

const isSelected = (name: string, index: number): boolean => props.selected?.name === name && props.selected.index === index;
</script>

<template>
  <section ref="root" class="flex flex-col gap-1" data-testid="animate-timeline">
    <h3 class="ek-heading">{{ t("animateVector.timeline.title") }}</h3>
    <div class="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-2">
      <span />
      <!-- The ruler: press or drag along it to move the play head. -->
      <div
        ref="axis"
        class="relative h-5 cursor-ew-resize touch-none rounded bg-[var(--ek-bg-deep)]"
        data-testid="animate-ruler"
        tabindex="0"
        role="slider"
        :aria-label="t('animateVector.time')"
        :aria-valuemin="0"
        :aria-valuemax="duration"
        :aria-valuenow="Number(time.toFixed(2))"
        @pointerdown="scrub"
        @pointermove="move"
        @pointerup="end"
        @lostpointercapture="end"
        @pointercancel="cancel"
        @keydown="rulerKey"
      >
        <div class="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-red-500" :style="at(time)" data-testid="animate-playhead" />
      </div>
      <template v-for="row in rows" :key="row.name">
        <button
          type="button"
          :data-testid="`animate-row-${row.name}`"
          class="truncate rounded px-1 text-left text-[var(--ek-text-2)]"
          :class="row.name === selectedName ? 'bg-[var(--ek-bg-selected)] font-semibold text-[var(--ek-text)]' : 'hover:bg-[var(--ek-bg-hover)]'"
          :aria-pressed="row.name === selectedName"
          @click="emit('selectRow', row.name)"
        >
          {{ row.name }}
        </button>
        <div class="relative h-6 border-b border-[var(--ek-border)]" @pointermove="move" @pointerup="end" @lostpointercapture="end" @pointercancel="cancel">
          <div class="pointer-events-none absolute inset-y-0 w-px bg-red-300" :style="at(time)" />
          <button
            v-for="(keyframe, index) in row.keyframes"
            :key="index"
            type="button"
            :data-testid="`animate-key-${row.name}-${index}`"
            class="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 touch-none border-2 outline-none focus-visible:ring-2 focus-visible:ring-[var(--ek-accent)]"
            :class="isSelected(row.name, index) ? 'border-[var(--ek-text)] bg-[var(--ek-accent)]' : 'border-[var(--ek-text-2)] bg-[var(--ek-bg-deep)]'"
            :style="at(keyframe.t)"
            :aria-pressed="isSelected(row.name, index)"
            :aria-label="t('animateVector.timeline.keyframe', { name: row.name, time: keyframe.t })"
            @pointerdown="grab({ name: row.name, index }, $event)"
            @keydown="key({ name: row.name, index }, keyframe, $event)"
          />
        </div>
      </template>
    </div>
  </section>
</template>
