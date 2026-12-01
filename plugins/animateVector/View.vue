<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { ToolResult, ToolResultComplete } from "gui-chat-protocol";
import { toSvg, formatNumber } from "../drawVector/svg";
import { exportFileName, svgDataUrl } from "../drawVector/vectorExport";
import { download } from "../retouchPhoto/download";
import { agentAnimation, handBackText, isAnimationData, shownAnimation } from "./animationData";
import type { Animation, Easing } from "./animation";
import { addKeyframe, canAddKeyframe, moveKeyframe, removeKeyframe, setEasing, type KeyframeRef } from "./keyframeEditing";
import { allObjects } from "../drawVector/drawing";
import Timeline from "./Timeline.vue";
import KeyframeControls from "./KeyframeControls.vue";
import { frameAt } from "./interpolate";
import { toAnimatedSvg } from "./animatedSvg";
import { recordWebm, VideoExportUnsupported } from "./webmRecorder";
import { ANIMATE_MESSAGES } from "./i18n";

const props = defineProps<{
  selectedResult: ToolResultComplete;
  sendTextMessage: (text: string) => boolean;
}>();
const emit = defineEmits<{ updateResult: [update: Partial<ToolResult>] }>();

const { t } = useI18n({ messages: ANIMATE_MESSAGES });

// Squares behind a transparent drawing, so what will be see-through reads as such.
const CHECKERBOARD = { backgroundImage: "repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%)", backgroundSize: "16px 16px" };
const MS_PER_S = 1000;
const PERCENT = 100;
const TIME_STEP_S = 0.01;

const data = computed(() => (isAnimationData(props.selectedResult.data) ? props.selectedResult.data : null));
const animation = ref<Animation | null>(data.value ? shownAnimation(data.value, props.selectedResult.viewState) : null);
const selectedName = ref<string | null>(null);
const selectedKey = ref<KeyframeRef | null>(null);
const sent = ref(false);
const time = ref(0);
const playing = ref(true);
const loop = ref(animation.value?.loop ?? true);
const frameRequest = ref<number | null>(null);
// When the play head was last at zero in the clock's terms, so a frame's time does not drift with frame rate.
const startedAt = ref(0);

// What the card shows is the frame at the play head, drawn by the same interpolation the animated SVG samples.
const imageUrl = computed(() => (animation.value ? svgDataUrl(toSvg(frameAt(animation.value, time.value))) : ""));

function tick(now: number) {
  const current = animation.value;
  if (!current || !playing.value) return;
  const elapsed = (now - startedAt.value) / MS_PER_S;
  if (elapsed >= current.duration && !loop.value) {
    time.value = current.duration;
    playing.value = false;
    frameRequest.value = null;
    return;
  }
  time.value = elapsed % current.duration;
  frameRequest.value = requestAnimationFrame(tick);
}

function play() {
  if (!animation.value) return;
  // From the end, play starts over; otherwise it carries on from the play head.
  if (time.value >= animation.value.duration) time.value = 0;
  startedAt.value = performance.now() - time.value * MS_PER_S;
  playing.value = true;
  frameRequest.value = requestAnimationFrame(tick);
}

function pause() {
  playing.value = false;
  if (frameRequest.value !== null) cancelAnimationFrame(frameRequest.value);
  frameRequest.value = null;
}

/** The time slider: it stops playback and shows the frame it points at. */
function seek(event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return;
  pause();
  time.value = Number(event.target.value);
}

/** One row per object, in the drawing's order, with the keyframes its track has (none yet for an unanimated one). */
const rows = computed(() =>
  animation.value
    ? allObjects(animation.value.objects).map((object) => ({
        name: object.name,
        keyframes: animation.value?.tracks.find((track) => track.name === object.name)?.keyframes ?? [],
      }))
    : [],
);
const selectedKeyframe = computed(() =>
  selectedKey.value ? (rows.value.find((row) => row.name === selectedKey.value?.name)?.keyframes[selectedKey.value.index] ?? null) : null,
);

function persist() {
  if (animation.value) emit("updateResult", { viewState: { ...props.selectedResult.viewState, animation: animation.value } });
}

/** A change on its way (a drag): redrawn, kept on commit. `keep` also keeps it. */
function edit(next: Animation, keep = false) {
  animation.value = next;
  sent.value = false;
  if (keep) persist();
}

function seekTo(at: number) {
  pause();
  time.value = at;
}

function selectKey(ref: KeyframeRef) {
  selectedKey.value = ref;
  selectedName.value = ref.name;
}

// The animation and selection when a keyframe drag began, so a drag the browser cancels can be undone.
const beforeDrag = ref<{ animation: Animation; selected: KeyframeRef | null } | null>(null);

function dragStart() {
  if (animation.value) beforeDrag.value = { animation: animation.value, selected: selectedKey.value };
}

function dragCommit() {
  beforeDrag.value = null;
  persist();
}

function dragCancel() {
  if (!beforeDrag.value) return;
  selectedKey.value = beforeDrag.value.selected;
  edit(beforeDrag.value.animation, true);
  beforeDrag.value = null;
}

function selectRow(name: string) {
  selectedName.value = name;
  selectedKey.value = null;
}

/** The selected keyframe moved to `at`; `keep` for a single step (a typed time, an arrow key handled by its commit). */
function moveTo(at: number, keep = false) {
  if (!animation.value || !selectedKey.value) return;
  const moved = moveKeyframe(animation.value, selectedKey.value, at);
  selectedKey.value = moved.ref;
  edit(moved.animation, keep);
}

function add() {
  if (!animation.value || !selectedName.value) return;
  const added = addKeyframe(animation.value, selectedName.value, time.value);
  if (added.ref) selectedKey.value = added.ref;
  edit(added.animation, true);
}

function changeEasing(easing: Easing) {
  if (animation.value && selectedKey.value) edit(setEasing(animation.value, selectedKey.value, easing), true);
}

function remove() {
  if (!animation.value || !selectedKey.value) return;
  edit(removeKeyframe(animation.value, selectedKey.value), true);
  selectedKey.value = null;
}

function resetToAgent() {
  if (!data.value) return;
  selectedKey.value = null;
  selectedName.value = null;
  edit(agentAnimation(data.value), true);
}

function sendToAgent() {
  if (animation.value) sent.value = props.sendTextMessage(handBackText(animation.value));
}

// The share of the video recorded so far (0..1) while it records; null otherwise.
const recordingShare = ref<number | null>(null);
const videoProblem = ref<"unsupported" | "failed" | null>(null);
// Aborted when the card goes away mid-recording, which stops the recorder and makes no download.
const recordingControl = ref<AbortController | null>(null);

async function saveVideo() {
  if (!animation.value || recordingShare.value !== null) return;
  const control = new AbortController();
  const recorded = animation.value;
  recordingControl.value = control;
  recordingShare.value = 0;
  videoProblem.value = null;
  try {
    const video = await recordWebm(recorded, { signal: control.signal, onProgress: (done, total) => (recordingShare.value = done / total) });
    // The card may have gone away while the recorder was finishing: no download for a card that is not there.
    if (!control.signal.aborted) download(video, exportFileName(recorded, "webm"));
  } catch (error) {
    if (!control.signal.aborted) videoProblem.value = error instanceof VideoExportUnsupported ? "unsupported" : "failed";
  } finally {
    recordingShare.value = null;
    recordingControl.value = null;
  }
}

onMounted(() => {
  if (animation.value) play();
});
onBeforeUnmount(() => {
  pause();
  recordingControl.value?.abort();
});

// Named as drawVector names its files, so the two tools' downloads sit side by side the same way.
function saveAnimated() {
  if (animation.value)
    download(new Blob([toAnimatedSvg({ ...animation.value, loop: loop.value })], { type: "image/svg+xml" }), exportFileName(animation.value, "svg"));
}

function saveFrame() {
  if (!animation.value) return;
  const name = exportFileName(animation.value, "svg").replace(/\.svg$/, `-${formatNumber(time.value)}s.svg`);
  download(new Blob([toSvg(frameAt(animation.value, time.value))], { type: "image/svg+xml" }), name);
}
</script>

<template>
  <div v-if="animation" class="flex flex-col gap-3 bg-white p-3 text-sm text-gray-900">
    <div v-if="animation.title" class="font-semibold">{{ animation.title }}</div>
    <div v-if="data?.note" class="text-gray-700">{{ data.note }}</div>
    <div class="flex min-h-40 items-center justify-center rounded bg-gray-100 p-2">
      <img
        :src="imageUrl"
        data-testid="animate-preview"
        :alt="t('animateVector.preview', { time: formatNumber(time) })"
        class="block max-h-[60vh] max-w-full select-none object-contain shadow"
        :style="CHECKERBOARD"
        draggable="false"
      />
    </div>
    <div class="flex items-center gap-2">
      <button
        type="button"
        data-testid="animate-play"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
        :aria-label="playing ? t('animateVector.pause') : t('animateVector.play')"
        @click="playing ? pause() : play()"
      >
        <span class="material-symbols-outlined" aria-hidden="true">{{ playing ? "pause" : "play_arrow" }}</span>
      </button>
      <label class="sr-only" for="animate-time">{{ t("animateVector.time") }}</label>
      <input id="animate-time" type="range" min="0" :max="animation.duration" :step="TIME_STEP_S" :value="time" class="min-w-0 flex-1" @input="seek" />
      <span class="shrink-0 tabular-nums text-gray-600" data-testid="animate-time-label">{{
        t("animateVector.seconds", { time: time.toFixed(2), duration: formatNumber(animation.duration) })
      }}</span>
      <label class="inline-flex shrink-0 items-center gap-1">
        <input v-model="loop" type="checkbox" data-testid="animate-loop" />{{ t("animateVector.loop") }}
      </label>
    </div>
    <Timeline
      :rows="rows"
      :duration="animation.duration"
      :time="time"
      :selected="selectedKey"
      :selected-name="selectedName"
      @seek="seekTo"
      @select="selectKey"
      @select-row="selectRow"
      @drag-start="dragStart"
      @move="moveTo($event)"
      @commit="dragCommit"
      @cancel="dragCancel"
    />
    <KeyframeControls
      v-if="selectedName"
      :name="selectedName"
      :keyframe="selectedKeyframe"
      :time="time"
      :duration="animation.duration"
      :can-add="canAddKeyframe(animation, selectedName, time)"
      @add="add"
      @set-time="moveTo($event, true)"
      @set-easing="changeEasing"
      @remove="remove"
    />
    <p v-else class="text-gray-500" data-testid="animate-hint">{{ t("animateVector.timeline.hint") }}</p>
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        data-testid="animate-send"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
        @click="sendToAgent"
      >
        <span class="material-symbols-outlined" aria-hidden="true">send</span>{{ sent ? t("animateVector.sent") : t("animateVector.send") }}
      </button>
      <button
        type="button"
        data-testid="animate-reset"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
        @click="resetToAgent"
      >
        <span class="material-symbols-outlined" aria-hidden="true">restart_alt</span>{{ t("animateVector.reset") }}
      </button>
    </div>
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        data-testid="animate-save-svg"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
        @click="saveAnimated"
      >
        <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ t("animateVector.saveSvg") }}
      </button>
      <button
        type="button"
        data-testid="animate-save-frame"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100"
        @click="saveFrame"
      >
        <span class="material-symbols-outlined" aria-hidden="true">image</span>{{ t("animateVector.saveFrame") }}
      </button>
      <button
        type="button"
        data-testid="animate-save-video"
        class="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 hover:bg-gray-100 disabled:cursor-wait disabled:opacity-60"
        :disabled="recordingShare !== null"
        @click="saveVideo"
      >
        <span class="material-symbols-outlined" aria-hidden="true">movie</span
        >{{ recordingShare === null ? t("animateVector.saveVideo") : t("animateVector.recordingVideo", { percent: Math.floor(recordingShare * PERCENT) }) }}
      </button>
    </div>
    <p v-if="videoProblem" class="text-red-700" role="alert" data-testid="animate-video-problem">
      {{ videoProblem === "unsupported" ? t("animateVector.videoUnsupported") : t("animateVector.videoFailed") }}
    </p>
  </div>
</template>
