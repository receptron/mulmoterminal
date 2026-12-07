<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { EditorViewEmits, EditorViewProps } from "../editorKit/viewProps";
import { agentEdit, handBackText, isVideoEditData, shownEdit } from "./editData";
import { isRecord } from "../../common/isRecord";
import { DEFAULT_SPEED, TEXT_POSITIONS, settledWholeVideo, withWholeVideo, type TextPosition, type VideoEdit } from "./edit";
import { canSplitAt, deleteClip, moveClip, splitAt, trimClip, type ClipEdge } from "./clipEditing";
import Timeline from "./Timeline.vue";
import TextEditor from "./TextEditor.vue";
import TranscriptPanel from "./TranscriptPanel.vue";
import { isFixableTranscript } from "./transcriptBeside";
import AutoEditNote from "./AutoEditNote.vue";
import { keptTranscript, useAutoEdit, type KeptTranscript } from "./useAutoEdit";
import { cutOutputRange, cutSpan, restoreSpan } from "./spanEditing";
import { useTransport } from "./useTransport";
import { useEditLevel } from "./useEditLevel";
import { useWaveform } from "./useWaveform";
import { useRender } from "./useRender";
import RenderNote from "./RenderNote.vue";
import CaptionWords from "./CaptionWords.vue";
import PublishText from "./PublishText.vue";
import { usePublishText } from "./usePublishText";
import RenderButton from "./RenderButton.vue";
import MarkControls from "./MarkControls.vue";
import ClipTools from "./ClipTools.vue";
import type { TranscriptLine } from "./transcript";
import { addText, moveText, removeText, selectionAfterRemove, setTextEnd, setTextPosition, setTextStart, setTextWords } from "./textEditing";
import {
  afterClip,
  clipOffsets,
  editLength,
  formatTime,
  locate,
  nextStep,
  outputTimeAt,
  startsAfterEnd,
  textsAt,
  type PlayPosition,
  type PlayStep,
} from "./timeline";
import { grantedVideoUrl } from "./videoSource";
import { EDIT_VIDEO_MESSAGES } from "./i18n";
import { useEditHistory } from "../editorKit/useEditHistory";
import { rangeFill } from "../editorKit/rangeFill";

const props = defineProps<EditorViewProps>();
const emit = defineEmits<EditorViewEmits>();

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });

const TIME_STEP_S = 0.01;
const EARLIER = -1;
const LATER = 1;
// Where each position's text sits over the picture: clear of the edges, as a subtitle sits clear of the frame.
const POSITION_CLASSES: Record<TextPosition, string> = {
  top: "top-[5%]",
  middle: "top-1/2 -translate-y-1/2",
  bottom: "bottom-[5%]",
};

const data = computed(() => (isVideoEditData(props.selectedResult.data) ? props.selectedResult.data : null));
const edit = ref<VideoEdit | null>(data.value ? shownEdit(data.value, props.selectedResult.viewState) : null);
const clips = computed(() => edit.value?.clips ?? []);
const selectedClip = ref<number | null>(null);
const selectedText = ref<number | null>(null);
const sent = ref(false);
const length = computed(() => editLength(clips.value));
const offsets = computed(() => clipOffsets(clips.value));
const video = ref<HTMLVideoElement | null>(null);
const videoUrl = ref<string | null>(null);
const status = ref<"loading" | "ready" | "failed">("loading");
// The player keeps the clip it is in: with clips that overlap or run backwards, a source time alone does not say which.
const clipIndex = ref(0);
const outputTime = ref(0);
const playing = ref(false);
const frameRequest = ref<number | null>(null);
const { level, toggleLevel } = useEditLevel();
const detailed = computed(() => level.value === "detailed");
const waveform = useWaveform(
  () => edit.value?.videoPath ?? null,
  () => detailed.value && status.value === "ready",
);
const render = useRender(
  () => edit.value?.videoPath ?? null,
  () => clips.value,
  () => edit.value?.texts ?? [],
);
const publishText = usePublishText(
  () => edit.value?.videoPath ?? null,
  () => clips.value,
);
const captioned = computed(() => render.status.value?.state === "done" && render.status.value.captions.state === "done" && !render.stale.value);
const transport = useTransport({
  outputTime,
  isPlaying: () => playing.value,
  play: () => play(),
  applyRate: () => {
    if (video.value) video.value.playbackRate = (clips.value[clipIndex.value]?.speed ?? DEFAULT_SPEED) * transport.forwardRate.value;
  },
  pause: () => pause(),
  jumpTo: (time) => jumpTo(time),
  cut: ({ from, to }) => cutMarked(from, to),
});

const overlay = computed(() => {
  const shown = textsAt(edit.value?.texts ?? [], outputTime.value);
  return TEXT_POSITIONS.map((position) => ({ position, texts: shown.filter((text) => text.position === position) })).filter((group) => group.texts.length > 0);
});

onMounted(async () => {
  if (!edit.value) return;
  try {
    videoUrl.value = await grantedVideoUrl(edit.value.videoPath);
    status.value = "ready";
  } catch (error) {
    console.error("[editVideo] could not load the video", error);
    status.value = "failed";
  }
});

/** Puts the source at a clip's time, at that clip's speed, and the play head where that is in the edit. */
function place(position: PlayPosition) {
  const clip = clips.value[position.index];
  clipIndex.value = position.index;
  outputTime.value = outputTimeAt(clips.value, position);
  if (!video.value) return;
  video.value.currentTime = position.sourceTime;
  video.value.playbackRate = (clip?.speed ?? DEFAULT_SPEED) * transport.forwardRate.value;
}

function stopClock() {
  if (frameRequest.value !== null) cancelAnimationFrame(frameRequest.value);
  frameRequest.value = null;
}

function pause() {
  transport.reset();
  playing.value = false;
  stopClock();
  video.value?.pause();
}

function finish() {
  pause();
  clipIndex.value = Math.max(0, clips.value.length - 1);
  outputTime.value = length.value;
}

function follow(step: PlayStep, sourceTime: number) {
  if (step.kind === "end") finish();
  else if (step.kind === "seek") place(step);
  else outputTime.value = outputTimeAt(clips.value, { index: clipIndex.value, sourceTime });
}

/** Looks at the source: past the clip's end it jumps to the next clip, or stops at the edit's end. */
function step() {
  if (!playing.value || !video.value) return;
  follow(nextStep(clips.value, clipIndex.value, video.value.currentTime), video.value.currentTime);
}

// `timeupdate` comes a few times a second; a frame clock as well keeps a cut from showing what was cut out.
function tick() {
  step();
  frameRequest.value = playing.value ? requestAnimationFrame(tick) : null;
}

async function resume() {
  if (!video.value) return;
  try {
    await video.value.play();
  } catch (error) {
    console.error("[editVideo] could not play", error);
    pause();
  }
}

async function play() {
  if (!video.value) return;
  // From the end, play starts over; otherwise it carries on from the play head.
  place(locate(clips.value, outputTime.value >= length.value ? 0 : outputTime.value));
  playing.value = true;
  stopClock();
  frameRequest.value = requestAnimationFrame(tick);
  await resume();
}

/** The source ran out before the clip's end: the clip is over, however long it said it was. */
async function onEnded() {
  if (!playing.value) return;
  const next = afterClip(clips.value, clipIndex.value);
  follow(next, video.value?.currentTime ?? 0);
  if (next.kind === "seek") await resume();
}

/** The file was granted but the browser cannot play it (a codec it lacks, a damaged file): the card says so, as for a
 *  file it could not load. */
function onMediaError() {
  console.error("[editVideo] the browser could not play the video", video.value?.error);
  pause();
  status.value = "failed";
}

// Asked for the whole video, whose length only the player can read: until it has, one clip stands in for it.
const videoLength_s = ref<number | null>(null);

/** The agent's edit as it plays: a whole video given the length the player read. */
function agentBaseline(): VideoEdit | null {
  if (!data.value) return null;
  const asked = agentEdit(data.value);
  if (!data.value.wholeVideo || videoLength_s.value === null) return asked;
  return withWholeVideo(asked, videoLength_s.value) ?? asked;
}

/** The stand-in clip given the length once it is known, in what is shown, kept, and every undo step: nobody can
 *  choose the stand-in (it runs a day), so it is replaced wherever it is — saved while the video loaded too — and
 *  undo never lands on it. Text added meanwhile stays, and stays undoable; real clips are untouched. */
function settleWholeVideo() {
  const length_s = videoLength_s.value;
  if (!data.value?.wholeVideo || !edit.value || length_s === null) return;
  const settle = (state: VideoEdit): VideoEdit => settledWholeVideo(state, length_s) ?? state;
  const whole = settledWholeVideo(edit.value, length_s);
  if (!whole) return;
  history.rewrite(settle);
  transport.clearMarks();
  edit.value = whole;
  keep();
}

function onLoadedMetadata() {
  const duration_s = video.value?.duration;
  if (duration_s !== undefined && Number.isFinite(duration_s) && duration_s > 0) videoLength_s.value = duration_s;
  settleWholeVideo();
  showStart();
}

const showStart = () => place(locate(clips.value, outputTime.value));
const jumpTo = (time: number) => place(locate(clips.value, time));

/** A row plays from its time, as its label says; while playing it only moves the play head. */
async function playFrom(time: number) {
  jumpTo(time);
  if (!playing.value) await play();
}

function seek(event: Event) {
  if (event.target instanceof HTMLInputElement) jumpTo(Number(event.target.value));
}

onBeforeUnmount(pause);

// What the card keeps, held here as well: two saves in one tick (the clips and the transcript a job brought) would
// otherwise each spread the viewState from before the other.
const savedState = ref<Record<string, unknown>>(isRecord(props.selectedResult.viewState) ? { ...props.selectedResult.viewState } : {});

function save(patch: Record<string, unknown>) {
  savedState.value = { ...savedState.value, ...patch };
  emit("updateResult", { viewState: savedState.value });
}

function keep() {
  if (edit.value) save({ edit: edit.value });
}

// Every change the user keeps, undo and redo included: a job's clips replace the edit only if none came while it ran.
const editSteps = ref(0);

// The edits kept so far, for undo and redo: each save is one step, so a trim drag is one. The clip and
// text selected may not exist in the edit stepped to, so none is; the player stops, and its play head
// is held inside the edit, which may now be shorter.
const card = ref<HTMLElement | null>(null);
const history = useEditHistory(edit.value, card, {
  restore: (kept) => {
    edit.value = kept;
    transport.clearMarks();
    selectedClip.value = null;
    selectedText.value = null;
    sent.value = false;
    pause();
    editSteps.value += 1;
    keep();
    holdPlayHead();
  },
});

function persist() {
  if (edit.value) history.record(edit.value);
  editSteps.value += 1;
  keep();
}

/** A change on its way (a drag): shown, kept on commit. `keep` also keeps it. The player stops, and its play head is
 *  held inside the edit, which may now be shorter. */
function change(next: VideoEdit, keep = false) {
  if (next.clips !== edit.value?.clips) transport.clearMarks();
  edit.value = next;
  sent.value = false;
  pause();
  if (keep) persist();
}

const holdPlayHead = () => place(locate(clips.value, Math.min(outputTime.value, length.value)));

// The edit and selection when a trim drag began, so a drag the browser cancels can be undone.
const beforeDrag = ref<{ edit: VideoEdit; selected: number | null } | null>(null);

function dragStart() {
  if (edit.value) beforeDrag.value = { edit: edit.value, selected: selectedClip.value };
}

function dragCommit() {
  beforeDrag.value = null;
  persist();
}

function dragCancel() {
  if (!beforeDrag.value) return;
  selectedClip.value = beforeDrag.value.selected;
  change(beforeDrag.value.edit, true);
  beforeDrag.value = null;
  holdPlayHead();
}

/** An edge moved: the player shows the frame at it, so the user sees where the cut now is. */
function trim(index: number, edge: ClipEdge, sourceTime: number) {
  if (!edit.value) return;
  change(trimClip(edit.value, index, edge, sourceTime));
  const clip = clips.value[index];
  if (clip) place({ index, sourceTime: clip[edge] });
}

function split() {
  if (!edit.value) return;
  const result = splitAt(edit.value, outputTime.value);
  if (result.index === null) return;
  change(result.edit, true);
  selectedClip.value = result.index;
  holdPlayHead();
}

function move(from: number, to: number) {
  if (!edit.value) return;
  change(moveClip(edit.value, from, to), true);
  selectedClip.value = to;
  holdPlayHead();
}

function moveSelected(direction: number) {
  if (selectedClip.value !== null) move(selectedClip.value, selectedClip.value + direction);
}

/** The range marked in and out, cut from the clips that play it there; the play head goes to where it began. */
function cutMarked(from: number, to: number) {
  if (!edit.value) return;
  change(cutOutputRange(edit.value, from, to), true);
  jumpTo(Math.min(from, length.value));
}

function onCardKey(event: KeyboardEvent) {
  history.onKey(event);
  transport.onKey(event);
}

function removeSelected() {
  if (!edit.value || selectedClip.value === null) return;
  change(deleteClip(edit.value, selectedClip.value), true);
  selectedClip.value = null;
  holdPlayHead();
}

function resetToAgent() {
  if (!data.value) return;
  selectedClip.value = null;
  selectedText.value = null;
  const baseline = agentBaseline();
  if (baseline) change(baseline, true);
  holdPlayHead();
}

/** A change to the text, kept at once. The clips are as they were, so the player carries on. Whether anything changed. */
function changeText(apply: (current: VideoEdit) => VideoEdit): boolean {
  if (!edit.value) return false;
  const next = apply(edit.value);
  if (next === edit.value) return false;
  edit.value = next;
  sent.value = false;
  persist();
  return true;
}

const setWords = (index: number, words: string) => changeText((current) => setTextWords(current, index, words));
const setStart = (index: number, seconds: number) => changeText((current) => setTextStart(current, index, seconds));
const setEnd = (index: number, seconds: number) => changeText((current) => setTextEnd(current, index, seconds));
const setPosition = (index: number, position: TextPosition) => changeText((current) => setTextPosition(current, index, position));
const moveToPlayHead = (index: number) => changeText((current) => moveText(current, index, outputTime.value));

function removeTextAt(index: number) {
  if (changeText((current) => removeText(current, index))) selectedText.value = selectionAfterRemove(selectedText.value, index);
}

function addAtPlayHead(words: string) {
  if (!edit.value) return;
  const added = addText(edit.value, outputTime.value, words);
  if (added.index !== null && changeText(() => added.edit)) selectedText.value = added.index;
}

/** Plays from the text's start. A text past the edit's end is never on screen: the player stops at the end instead,
 *  since playing from there would start the edit over and show something else. */
async function playText(index: number) {
  const text = edit.value?.texts[index];
  if (!text) return;
  selectedText.value = index;
  if (!startsAfterEnd(text, length.value)) return playFrom(text.start);
  pause();
  jumpTo(length.value);
}

function sendToAgent() {
  if (edit.value) sent.value = props.sendTextMessage(handBackText(edit.value));
}

const sourceTime = computed(() => locate(clips.value, outputTime.value).sourceTime);

/** The transcript the card opens with: one a job or a correction kept, else the agent's. */
function openingTranscript(): KeptTranscript | null {
  const kept = keptTranscript(props.selectedResult.viewState);
  if (kept) return kept;
  const given = data.value;
  return given?.transcriptPath !== undefined && given.transcript !== undefined ? { transcriptPath: given.transcriptPath, transcript: given.transcript } : null;
}

const auto = useAutoEdit({
  videoPath: () => edit.value?.videoPath ?? null,
  initial: openingTranscript(),
  applyClips: (result) => {
    if (!edit.value) return;
    change({ ...edit.value, clips: result.clips }, true);
    holdPlayHead();
  },
  editSteps: () => editSteps.value,
  keepTranscript: (kept) => save({ transcript: kept }),
});
const lines = computed(() => auto.transcript.value?.transcript ?? data.value?.transcript);
const fixable = computed(() => isFixableTranscript(edit.value?.videoPath ?? null, auto.transcript.value?.transcriptPath));
const busy = computed(() => auto.status.value?.state === "queued" || auto.status.value?.state === "running");

// A video opened on its own (from the file tree, or named alone) with nothing done to it yet is edited for the user.
onMounted(() => {
  const untouched = data.value?.wholeVideo === true && auto.transcript.value === null && !isRecord(savedState.value.edit);
  void auto.resume(untouched);
});

function cutLine(line: TranscriptLine) {
  if (!edit.value) return;
  change(cutSpan(edit.value, line.start, line.end), true);
  holdPlayHead();
}

function restoreLine(line: TranscriptLine) {
  if (!edit.value) return;
  change(restoreSpan(edit.value, line.start, line.end), true);
  holdPlayHead();
}

const canSplit = computed(() => (edit.value ? canSplitAt(edit.value, outputTime.value) : false));
const fileName = computed(() => edit.value?.videoPath.split(/[\\/]/).pop() ?? "");
const canMove = (direction: number): boolean =>
  selectedClip.value !== null && selectedClip.value + direction >= 0 && selectedClip.value + direction < clips.value.length;
</script>

<template>
  <div
    v-if="edit"
    ref="card"
    class="ek-root focus:outline-none"
    tabindex="-1"
    data-testid="edit-video-card"
    @keydown="onCardKey"
    @pointerdown.capture="history.focusOnPress"
  >
    <div class="ek-toolbar">
      <div class="ek-title" data-testid="edit-video-title" :title="edit.videoPath">
        <span class="material-symbols-outlined text-[18px] text-[var(--ek-muted)]" aria-hidden="true">movie</span>
        <span>{{ fileName }}</span>
      </div>
      <button
        type="button"
        data-testid="edit-video-level"
        class="ek-tool"
        :aria-pressed="detailed"
        :title="detailed ? t('editVideo.level.toSimple') : t('editVideo.level.toDetailed')"
        @click="toggleLevel"
      >
        <span class="material-symbols-outlined" aria-hidden="true">{{ detailed ? "unfold_less" : "tune" }}</span><span class="ek-sr">{{
          detailed ? t("editVideo.level.toSimple") : t("editVideo.level.toDetailed")
        }}</span>
      </button>
      <ClipTools
        v-if="detailed"
        :can-split="canSplit"
        :can-earlier="canMove(EARLIER)"
        :can-later="canMove(LATER)"
        :can-delete="selectedClip !== null && clips.length > 1"
        @split="split"
        @earlier="moveSelected(EARLIER)"
        @later="moveSelected(LATER)"
        @delete="removeSelected"
      />
      <span class="ek-divider" aria-hidden="true" />
      <button
        type="button"
        data-testid="edit-video-undo"
        class="ek-tool"
        :disabled="!history.undoable.value"
        :title="t('editVideo.undo')"
        @click="history.step('undo')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">undo</span><span class="ek-sr">{{ t("editVideo.undo") }}</span>
      </button>
      <button
        type="button"
        data-testid="edit-video-redo"
        class="ek-tool"
        :disabled="!history.redoable.value"
        :title="t('editVideo.redo')"
        @click="history.step('redo')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">redo</span><span class="ek-sr">{{ t("editVideo.redo") }}</span>
      </button>
      <button type="button" data-testid="edit-video-reset" class="ek-tool" :title="t('editVideo.reset')" @click="resetToAgent">
        <span class="material-symbols-outlined" aria-hidden="true">restart_alt</span><span class="ek-sr">{{ t("editVideo.reset") }}</span>
      </button>
      <button type="button" data-testid="edit-video-send" class="ek-tool" :title="sent ? t('editVideo.sent') : t('editVideo.send')" @click="sendToAgent">
        <span class="material-symbols-outlined" aria-hidden="true">send</span><span class="ek-sr">{{ sent ? t("editVideo.sent") : t("editVideo.send") }}</span>
      </button>
      <RenderButton :renderable="render.renderable.value" :ready="status === 'ready'" :rendering="render.rendering.value" @start="render.start" />
    </div>
    <p v-if="data?.note" class="ek-note border-b border-[var(--ek-border)] px-3 py-2">{{ data.note }}</p>
    <RenderNote :status="render.status.value" :stale="render.stale.value" @cancel="render.cancel" />
    <CaptionWords :video-path="edit?.videoPath ?? null" :status="render.status.value" :stale="render.stale.value" :save="render.fixCaptions" />
    <PublishText
      :status="publishText.status.value"
      :stale="publishText.stale.value"
      :can-write="captioned"
      @start="publishText.start"
      @cancel="publishText.cancel"
    />
    <div class="ek-body">
      <div class="flex min-w-0 flex-1 flex-col">
        <!-- Not sticky: the transport below belongs with the picture, and a pinned stage would scroll over it. -->
        <div class="ek-stage static">
          <p v-if="status === 'loading'" class="ek-note">{{ t("editVideo.loading") }}</p>
          <p v-else-if="status === 'failed'" class="ek-error break-all" data-testid="edit-video-failed">
            {{ t("editVideo.failed", { path: edit.videoPath }) }}
          </p>
          <div v-else class="relative max-w-full">
            <video
              ref="video"
              :src="videoUrl ?? undefined"
              preload="auto"
              playsinline
              data-testid="edit-video-player"
              :aria-label="t('editVideo.video', { path: edit.videoPath })"
              class="block max-h-[60vh] max-w-full rounded-[3px] shadow-[0_8px_30px_rgba(0,0,0,0.45)]"
              @loadedmetadata="onLoadedMetadata"
              @timeupdate="step()"
              @ended="onEnded"
              @error="onMediaError"
            />
            <div
              v-for="group in overlay"
              :key="group.position"
              class="pointer-events-none absolute inset-x-0 flex flex-col items-center gap-1 px-4"
              :class="POSITION_CLASSES[group.position]"
              :data-testid="`edit-video-text-${group.position}`"
            >
              <span
                v-for="(text, index) in group.texts"
                :key="index"
                class="whitespace-pre-line rounded bg-black/60 px-2 py-0.5 text-center text-base text-white"
                >{{ text.text }}</span
              >
            </div>
          </div>
        </div>
        <!-- Under the picture, as in a video editor: the transport and the clips in play order. -->
        <div class="flex flex-col gap-2 border-t border-[var(--ek-border)] bg-[var(--ek-bg-raised)] px-3 py-2">
          <div class="flex items-center gap-2">
            <button
              type="button"
              data-testid="edit-video-play"
              class="ek-tool"
              :disabled="status !== 'ready'"
              :aria-label="playing || transport.backward.value ? t('editVideo.pause') : t('editVideo.play')"
              :title="playing || transport.backward.value ? t('editVideo.pause') : t('editVideo.play')"
              @click="playing || transport.backward.value ? pause() : play()"
            >
              <span class="material-symbols-outlined" aria-hidden="true">{{ playing || transport.backward.value ? "pause" : "play_arrow" }}</span>
            </button>
            <label class="ek-sr" for="edit-video-time">{{ t("editVideo.time") }}</label>
            <input
              id="edit-video-time"
              type="range"
              min="0"
              :max="length"
              :step="TIME_STEP_S"
              :value="outputTime"
              :disabled="status !== 'ready'"
              class="ek-range min-w-0 flex-1"
              :style="rangeFill(outputTime, 0, length)"
              @input="seek"
            />
            <span class="ek-value shrink-0" data-testid="edit-video-time-label">{{
              t("editVideo.timeLabel", { time: formatTime(outputTime), duration: formatTime(length) })
            }}</span>
          </div>
          <MarkControls
            v-if="detailed"
            :mark-in="transport.markIn.value"
            :mark-out="transport.markOut.value"
            :marked="transport.marked.value"
            :ready="status === 'ready'"
            @mark="(which) => transport.perform({ kind: which })"
            @cut="transport.perform({ kind: 'cutMarked' })"
          />
          <Timeline
            v-if="detailed"
            :clips="clips"
            :time="outputTime"
            :selected="selectedClip"
            :waveform="waveform"
            @select="selectedClip = $event"
            @drag-start="dragStart"
            @trim="trim"
            @commit="dragCommit"
            @cancel="dragCancel"
            @move="move"
          />
          <p v-if="detailed" class="ek-note" data-testid="edit-video-hint">{{ t("editVideo.timeline.hint") }} {{ t("editVideo.keys") }}</p>
        </div>
      </div>
      <div class="ek-panel">
        <div class="ek-tabpanel">
          <AutoEditNote :status="auto.status.value" :downloading="auto.downloading.value" :model-error="auto.modelError.value" @download="auto.download" />
          <TranscriptPanel
            :lines="lines"
            :clips="clips"
            :source-time="sourceTime"
            :ready="status === 'ready'"
            :busy="busy"
            :fixable="fixable"
            :fix-error="auto.fixError.value"
            @play="playFrom"
            @transcribe="auto.start('full')"
            @auto-cut="auto.start('cut')"
            @cut-line="cutLine"
            @restore-line="restoreLine"
            @fix-line="auto.fixLine"
          />
          <section v-if="detailed" class="flex flex-col gap-1">
            <h3 class="ek-heading">{{ t("editVideo.clips") }}</h3>
            <ol class="flex flex-col gap-1">
              <li v-for="(clip, index) in clips" :key="index">
                <button
                  type="button"
                  data-testid="edit-video-clip"
                  class="flex w-full items-center gap-2 rounded-md border px-2 py-1 text-left tabular-nums text-[var(--ek-text-2)] hover:bg-[var(--ek-bg-hover)] disabled:opacity-45"
                  :class="index === clipIndex ? 'border-[var(--ek-accent)] bg-[var(--ek-bg-selected)]' : 'border-[var(--ek-border)] bg-[var(--ek-bg-raised)]'"
                  :title="t('editVideo.jumpTo', { time: formatTime(offsets[index] ?? 0) })"
                  :disabled="status !== 'ready'"
                  @click="playFrom(offsets[index] ?? 0)"
                >
                  <span class="w-6 shrink-0 text-[var(--ek-muted)]">{{ index + 1 }}</span>
                  <span>{{ t("editVideo.range", { start: formatTime(clip.start), end: formatTime(clip.end) }) }}</span>
                  <span v-if="clip.speed !== DEFAULT_SPEED" class="text-[var(--ek-muted)]">{{ t("editVideo.speed", { speed: clip.speed }) }}</span>
                </button>
              </li>
            </ol>
          </section>
          <TextEditor
            v-if="detailed"
            :texts="edit.texts"
            :length="length"
            :time="outputTime"
            :selected="selectedText"
            @add="addAtPlayHead"
            @set-words="setWords"
            @set-start="setStart"
            @set-end="setEnd"
            @set-position="setPosition"
            @move-to-play-head="moveToPlayHead"
            @remove="removeTextAt"
            @jump="playText"
            @select="selectedText = $event"
          />
        </div>
      </div>
    </div>
  </div>
</template>
