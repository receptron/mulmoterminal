<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { isCaptionedRender } from "./captionedRender";
import { isChanged, type CaptionsFix, type CaptionsFixAnswer, type CaptionsToFix, type FixRefusal } from "./captionsFix";
import { EDIT_VIDEO_MESSAGES } from "./i18n";
import { captionsToFix } from "./renderClient";
import type { RenderStatus } from "./renderStatus";
import { formatTime } from "./timeline";

// The words of a finished render's captions, telops and topic labels, to fix and burn again. Shown only while the
// render's captions are done and the render is of the card's edit; read again after every render.
const props = defineProps<{
  videoPath: string | null;
  status: RenderStatus | null;
  stale: boolean;
  save: (fix: CaptionsFix) => Promise<CaptionsFixAnswer | null>;
}>();

const { t } = useI18n({ messages: EDIT_VIDEO_MESSAGES });

const captions = ref<CaptionsToFix | null>(null);
const words = ref<CaptionsFix | null>(null);
const problem = ref<string | null>(null);
const saving = ref(false);

const captioned = computed(() => isCaptionedRender(props.status, props.stale));
const changed = computed(() => captions.value !== null && words.value !== null && isChanged(captions.value, words.value));

const wordsOf = (read: CaptionsToFix): CaptionsFix => ({
  madeFrom: read.madeFrom,
  cues: read.cues.map((cue) => cue.text),
  telops: read.telops.map((telop) => telop.text),
  topics: read.topics.map((topic) => topic.text),
});

/** Reads numbered as they are sent: only the latest may fill the list, so an older render's words never land late. */
const reads = { sent: 0 };

async function load(): Promise<void> {
  const video = props.videoPath;
  if (video === null || !captioned.value) return;
  const ticket = ++reads.sent;
  captions.value = null;
  words.value = null;
  const answer = await captionsToFix(video);
  if (ticket !== reads.sent || !captioned.value) return;
  if (answer.state === "failed") {
    problem.value = t("editVideo.render.fix.loadFailed", { error: answer.error });
    return;
  }
  captions.value = answer.state === "ready" ? answer.captions : null;
  words.value = answer.state === "ready" ? wordsOf(answer.captions) : null;
}

// A finished render (or burn) is a new status; the words are read again so a fix starts from what was burned.
watch(
  () => props.status,
  async () => {
    if (!captioned.value) return;
    problem.value = null;
    await load();
  },
  { immediate: true },
);

const REFUSAL_KEYS: Record<FixRefusal, string> = {
  stale: "editVideo.render.fix.refused.stale",
  rendering: "editVideo.render.fix.refused.rendering",
  missing: "editVideo.render.fix.refused.missing",
  malformed: "editVideo.render.fix.refused.malformed",
  notCaptioned: "editVideo.render.fix.refused.notCaptioned",
  failed: "editVideo.render.fix.refused.failed",
};

async function submit(): Promise<void> {
  if (words.value === null || !changed.value || saving.value) return;
  saving.value = true;
  problem.value = null;
  const { madeFrom, cues, telops, topics } = words.value;
  const answer = await props.save({ madeFrom, cues: [...cues], telops: [...telops], topics: [...topics] });
  saving.value = false;
  if (answer?.state !== "refused") return;
  problem.value = t(REFUSAL_KEYS[answer.reason], { error: answer.error });
  if (answer.reason === "stale") await load();
}

type WordsKey = "cues" | "telops" | "topics";
const WORDS_KEYS: readonly WordsKey[] = ["cues", "telops", "topics"];

/** Each kind of words with the times they show at; a kind with none is left out. */
const sections = computed(() => {
  const read = captions.value;
  if (read === null) return [];
  return WORDS_KEYS.map((key) => ({ key, title: t(`editVideo.render.fix.${key}`), times: read[key].map((each) => each.start_s) })).filter(
    (section) => section.times.length > 0,
  );
});
</script>

<template>
  <section v-if="captioned && words" class="flex flex-col gap-2 border-b border-[var(--ek-border)] px-3 py-2" data-testid="edit-video-captions-fix">
    <h3 class="ek-heading">{{ t("editVideo.render.fix.heading") }}</h3>
    <p class="ek-note">{{ t("editVideo.render.fix.note") }}</p>
    <!-- Capped: a long video has hundreds of captions, and the player under them must stay in reach. -->
    <div class="flex max-h-72 flex-col gap-2 overflow-y-auto" data-testid="edit-video-captions-fix-list">
      <div v-for="section in sections" :key="section.key" class="flex flex-col gap-1">
        <span class="ek-label">{{ section.title }}</span>
        <label v-for="(time, index) in section.times" :key="`${section.key}-${index}`" class="flex items-center gap-2">
          <span class="ek-note w-12 shrink-0 tabular-nums">{{ formatTime(time) }}</span>
          <input
            v-model="words[section.key][index]"
            type="text"
            class="ek-input min-w-0 flex-1"
            :data-testid="`edit-video-captions-fix-${section.key}-${index}`"
          />
        </label>
      </div>
    </div>
    <div class="flex items-center gap-2">
      <button type="button" class="ek-btn" :disabled="!changed || saving" data-testid="edit-video-captions-fix-save" @click="submit">
        {{ t("editVideo.render.fix.save") }}
      </button>
      <p v-if="problem" class="ek-note ek-error min-w-0 flex-1 break-words" data-testid="edit-video-captions-fix-problem">{{ problem }}</p>
    </div>
  </section>
  <p v-else-if="captioned && problem" class="ek-note ek-error px-3 py-2" data-testid="edit-video-captions-fix-problem">{{ problem }}</p>
</template>
