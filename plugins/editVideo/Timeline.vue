<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { Clip } from "./edit";
import type { ClipEdge } from "./clipEditing";
import { clipLength, formatTime, locate } from "./timeline";
import { EDIT_VIDEO_MESSAGES } from "./i18n";
import { clipColumns, scaledPeaks, waveformShape, type Waveform } from "./waveform";

// A bar per clip in play order, as wide as it lasts in the edit, with a handle at each end and the play head over
// them. Times go out in seconds of the source; what they do to the edit is the card's.
const props = defineProps<{
  clips: readonly Clip[];
  time: number;
  selected: number | null;
  /** The audio under each bar, when the server has it. */
  waveform?: Waveform | null;
}>();
const emit = defineEmits<{
  select: [index: number];
  dragStart: [];
  trim: [index: number, edge: ClipEdge, sourceTime: number];
  commit: [];
  cancel: [];
  move: [from: number, to: number];
}>();

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });

const PERCENT = 100;
const KEY_STEP_S = 0.1;
const KEY_STEP_LARGE_S = 1;
const ARROWS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };

const root = ref<HTMLElement | null>(null);
// One drag at a time, owned by its pointer. The scale is the bar's when the drag began: the bar changes width as it goes.
const gesture = ref<{ pointerId: number; index: number; edge: ClipEdge; startX: number; startTime: number; sourcePerPx: number } | null>(null);

const scaled = computed(() => (props.waveform ? scaledPeaks(props.waveform) : null));
const waves = computed(() => {
  const peaks = scaled.value;
  const peaksPerSecond = props.waveform?.peaksPerSecond ?? 0;
  return props.clips.map((clip) => (peaks ? waveformShape(clipColumns(peaks, peaksPerSecond, clip)) : null));
});

const barStyle = (clip: Clip) => ({ flexGrow: clipLength(clip), flexBasis: "0" });

// The play head sits in the bar of the clip it is in, at its place in that clip, so it lines up whatever width the bars have.
const playhead = computed(() => {
  const position = locate(props.clips, props.time);
  const clip = props.clips[position.index];
  return clip ? { index: position.index, left: `${((position.sourceTime - clip.start) / (clip.end - clip.start)) * PERCENT}%` } : null;
});

/** Takes the drag of one edge for this pointer; nothing while another pointer holds one. */
function grab(index: number, edge: ClipEdge, event: PointerEvent) {
  const clip = props.clips[index];
  const bar = event.currentTarget instanceof Element ? event.currentTarget.parentElement : null;
  const width = bar?.getBoundingClientRect().width ?? 0;
  if (!clip || !bar || width === 0 || gesture.value || !(event.currentTarget instanceof Element)) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  const sourcePerPx = (clip.end - clip.start) / width;
  gesture.value = { pointerId: event.pointerId, index, edge, startX: event.clientX, startTime: clip[edge], sourcePerPx };
  emit("select", index);
  emit("dragStart");
}

const owns = (event: PointerEvent): boolean => gesture.value !== null && gesture.value.pointerId === event.pointerId;

function drag(event: PointerEvent) {
  const held = gesture.value;
  if (!held || !owns(event)) return;
  emit("trim", held.index, held.edge, held.startTime + (event.clientX - held.startX) * held.sourcePerPx);
}

/** The drag ends and is kept. Also on a capture lost without a pointerup (the handle left the page, say), or no later
 *  drag could start; after a pointerup the lost capture that follows finds nothing to end. */
function release(event: PointerEvent) {
  if (!owns(event)) return;
  gesture.value = null;
  emit("commit");
}

/** The browser took the drag away: the clip is put back as it was, as a cancelled drag is everywhere else on the card. */
function cancel(event: PointerEvent) {
  if (!owns(event)) return;
  gesture.value = null;
  emit("cancel");
}

onBeforeUnmount(() => {
  if (gesture.value) emit("commit");
  gesture.value = null;
});

/** Arrow keys on a focused handle move that edge: a tenth of a second, a second with Shift. */
function trimKey(index: number, edge: ClipEdge, event: KeyboardEvent) {
  const direction = ARROWS[event.key];
  const clip = props.clips[index];
  if (direction === undefined || !clip) return;
  event.preventDefault();
  emit("select", index);
  emit("trim", index, edge, clip[edge] + direction * (event.shiftKey ? KEY_STEP_LARGE_S : KEY_STEP_S));
  emit("commit");
}

/** Arrow keys on a focused bar move the clip a place earlier or later, and focus goes with it so the next key moves it again. */
async function moveKey(index: number, event: KeyboardEvent) {
  const direction = ARROWS[event.key];
  if (direction === undefined) return;
  event.preventDefault();
  const to = index + direction;
  if (to < 0 || to >= props.clips.length) return;
  emit("move", index, to);
  await nextTick();
  root.value?.querySelector<HTMLElement>(`[data-testid="edit-video-bar-${to}"]`)?.focus();
}
</script>

<template>
  <section ref="root" class="flex flex-col gap-1" data-testid="edit-video-timeline">
    <h3 class="ek-heading">{{ t("editVideo.timeline.title") }}</h3>
    <div class="flex h-10 w-full touch-none select-none gap-px" @pointermove="drag" @pointerup="release" @pointercancel="cancel">
      <div v-for="(clip, index) in clips" :key="index" class="relative h-full min-w-6" :style="barStyle(clip)">
        <button
          type="button"
          :data-testid="`edit-video-bar-${index}`"
          class="absolute inset-0 truncate rounded border px-3 text-xs tabular-nums text-[var(--ek-text-2)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ek-accent)]"
          :class="
            index === selected
              ? 'border-[var(--ek-accent)] bg-[var(--ek-bg-selected)] text-[var(--ek-text)]'
              : 'border-[var(--ek-border)] bg-[var(--ek-bg-deep)] hover:bg-[var(--ek-bg-hover)]'
          "
          :aria-pressed="index === selected"
          :aria-label="t('editVideo.timeline.clip', { number: index + 1, start: formatTime(clip.start), end: formatTime(clip.end) })"
          @click="emit('select', index)"
          @keydown="moveKey(index, $event)"
        >
          {{ index + 1 }}
        </button>
        <svg
          v-if="waves[index]"
          class="pointer-events-none absolute inset-x-0 inset-y-1 h-[calc(100%-0.5rem)] w-full text-[var(--ek-text)] opacity-35"
          :viewBox="waves[index]?.viewBox"
          preserveAspectRatio="none"
          aria-hidden="true"
          :data-testid="`edit-video-wave-${index}`"
        >
          <path :d="waves[index]?.d" fill="currentColor" />
        </svg>
        <button
          v-for="edge in ['start', 'end'] as const"
          :key="edge"
          type="button"
          :data-testid="`edit-video-trim-${edge}-${index}`"
          class="absolute inset-y-0 w-2 cursor-ew-resize touch-none rounded bg-[color-mix(in_srgb,var(--ek-accent)_70%,transparent)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ek-accent)]"
          :class="edge === 'start' ? 'left-0' : 'right-0'"
          :aria-label="t(`editVideo.timeline.${edge}`, { number: index + 1, time: formatTime(clip[edge]) })"
          @pointerdown="grab(index, edge, $event)"
          @lostpointercapture="release"
          @keydown="trimKey(index, edge, $event)"
        />
        <div
          v-if="playhead?.index === index"
          class="pointer-events-none absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-red-500"
          :style="{ left: playhead.left }"
          data-testid="edit-video-playhead"
        />
      </div>
    </div>
  </section>
</template>
