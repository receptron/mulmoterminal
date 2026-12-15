<script setup lang="ts">
// A file the pane draws instead of reading as text, straight from the raw route: the route streams
// it and answers Range, so a video seeks without the whole file being fetched.
//
// A new version of the same video or sound (the file was rewritten, #4059) picks up where it was and
// keeps playing if it was: the browser would otherwise start it over, paused.
import { ref, watch } from "vue";
import type { FileMediaKind } from "./filePreviewKind";
import { pendingAcrossSwap, resumePlan, type PlaybackState } from "./mediaResume";

const props = defineProps<{ kind: FileMediaKind; src: string; name: string }>();

const player = ref<HTMLMediaElement | null>(null);
let pending: PlaybackState | null = null;

// `pre`: runs before the DOM takes the new `src`, while the element still plays the old one.
watch(
  () => props.src,
  (next, previous) => {
    const element = player.value;
    pending = pendingAcrossSwap(pending, previous, next, () => (element ? { time_s: element.currentTime, paused: element.paused } : null));
  },
  { flush: "pre" },
);

function resume(): void {
  const element = player.value;
  const state = pending;
  pending = null;
  if (!element || !state) return;
  const plan = resumePlan(state, element.duration);
  element.currentTime = plan.time_s;
  if (plan.play) void element.play().catch(() => {});
}
</script>

<template>
  <img
    v-if="kind === 'image'"
    :src="src"
    :alt="name"
    data-testid="files-image"
    class="max-h-[70vh] max-w-full rounded border border-border bg-[var(--bg-base)] object-contain"
  />
  <!-- No `sandbox`: the raw route serves a PDF unsandboxed because WebKit draws nothing in an
       opaque-origin frame, and a tab has always opened it the same way. -->
  <iframe v-else-if="kind === 'pdf'" :src="src" :title="name" data-testid="files-pdf" class="min-h-0 w-full flex-auto rounded border-0 bg-white" />
  <video
    v-else-if="kind === 'video'"
    ref="player"
    :src="src"
    controls
    preload="metadata"
    data-testid="files-video"
    class="max-h-[70vh] max-w-full rounded bg-black"
    @loadedmetadata="resume"
  />
  <audio v-else ref="player" :src="src" controls preload="metadata" data-testid="files-audio" class="w-[28rem] max-w-full" @loadedmetadata="resume" />
</template>
