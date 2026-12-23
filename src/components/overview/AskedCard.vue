<script setup lang="ts">
// A question an agent put with the askUser tool (#4229): what to decide, why, what each choice leads to.
import { computed, onMounted, ref, shallowRef, useId } from "vue";
import { useI18n } from "vue-i18n";
import { ASK_LIMITS, readAskAnswer, type AskAnswer, type AskedQuestion, type AskFailure } from "../../../common/askUser";
import type { OverviewWaiting } from "../../../common/overview";
import { answerAsked, askedDrafts, keepDraft, putAwayAsked } from "../../composables/askedAnswer";
import { refreshOverview } from "../../composables/overviewStore";
import { drawFigure, type Figure } from "./drawFigure";
import OverviewCard from "./OverviewCard.vue";

const props = defineProps<{ item: OverviewWaiting; asked: AskedQuestion }>();
const { t } = useI18n();
const wordsId = useId();

type Phase = "asking" | "sending" | "puttingAway" | "sent" | "putAway";
const phase = ref<Phase>("asking");
// With the attempts it was about: once the server has seen another, what it says counts.
const failure = ref<{ reason: AskFailure; attempts: number } | null>(null);
const isNotPutAway = ref(false);
// The attempts the user has said they looked into. A second click of a double-click has not.
const lookedInto = ref<number | null>(null);
const figure = shallowRef<Figure | null>(null);

const words = computed({
  get: () => askedDrafts.get(props.asked.id) ?? "",
  set: (text) => keepDraft(props.asked.id, text),
});
const problem = computed<AskFailure | null>(() => {
  const { status, attempts } = props.asked;
  // Until it is answered or put away: a try that failed since takes nothing back.
  if (status === "unknown") return status;
  if (failure.value?.attempts === attempts) return failure.value.reason;
  return status === "undelivered" ? status : null;
});
const progress = computed(() => {
  if (phase.value === "sent") return t("overview.sent");
  if (phase.value === "puttingAway") return t("overview.asked.puttingAway");
  if (phase.value === "putAway") return t("overview.asked.putAwayDone");
  return phase.value === "sending" || props.asked.status === "sending" ? t("overview.sending") : null;
});

// The controls stay where they are meanwhile: one that is taken away, or disabled, takes the keyboard's place with it.
const isBusy = computed(() => progress.value !== null);
// Answering again could send it twice, so it takes a decision of its own.
const isHeld = computed(() => problem.value === "unknown" && lookedInto.value !== props.asked.attempts);
const cannotAnswer = computed(() => isBusy.value || isHeld.value);

async function close(done: Phase): Promise<void> {
  phase.value = done;
  if (done !== "asking") askedDrafts.delete(props.asked.id);
  await refreshOverview();
}

async function answer(given: AskAnswer): Promise<void> {
  if (cannotAnswer.value) return;
  const { attempts } = props.asked;
  [phase.value, isNotPutAway.value, lookedInto.value] = ["sending", false, null];
  const reason = await answerAsked(props.asked, given);
  failure.value = reason && { reason, attempts };
  await close(reason === null ? "sent" : "asking");
}
// As the server reads it: what it would refuse is never sent, since a refusal cannot be told from an answer that went.
const wordsAnswer = computed(() => readAskAnswer({ words: words.value }, props.asked));
const sendWords = async (): Promise<void> => {
  if (wordsAnswer.value) await answer(wordsAnswer.value);
};
async function putAway(): Promise<void> {
  if (isBusy.value) return;
  phase.value = "puttingAway";
  isNotPutAway.value = (await putAwayAsked(props.asked)) !== null;
  await close(isNotPutAway.value ? "asking" : "putAway");
}

onMounted(async () => {
  if (props.asked.figure) figure.value = await drawFigure(props.asked.figure.mermaid);
});
</script>

<template>
  <OverviewCard :item="item">
    <h3 class="m-0 text-[16px] leading-snug font-[650] text-fg" data-testid="asked-decision">{{ asked.decision }}</h3>
    <p class="m-0 text-[14px] leading-relaxed break-words whitespace-pre-wrap text-fg">{{ asked.background }}</p>
    <figure v-if="asked.figure" class="m-0 flex flex-col gap-1">
      <img
        v-if="figure"
        :src="figure.src"
        :width="figure.width"
        :height="figure.height"
        alt=""
        class="h-auto max-w-full self-start rounded-md bg-white p-2"
        data-testid="asked-figure"
      />
      <figcaption class="text-[13px] whitespace-pre-wrap text-secondary">{{ asked.figure.caption }}</figcaption>
    </figure>
    <p v-if="progress" class="m-0 text-[14px] text-secondary" role="status" data-testid="asked-progress">{{ progress }}</p>
    <template v-else>
      <p v-if="isNotPutAway" class="m-0 text-[13px] text-err-text" role="alert" data-testid="asked-not-put-away">{{ t("overview.asked.notPutAway") }}</p>
      <p v-if="problem" class="m-0 text-[13px] text-err-text" role="alert" data-testid="asked-problem">{{ t(`overview.asked.failure.${problem}`) }}</p>
    </template>
    <button
      v-if="problem === 'unknown' && !isBusy"
      type="button"
      data-testid="asked-again"
      :aria-disabled="!isHeld"
      class="cursor-pointer self-start rounded-md border border-border bg-base px-3 py-1.5 text-[13px] text-fg hover:bg-hover aria-disabled:cursor-default aria-disabled:text-dim"
      @click="lookedInto = asked.attempts"
    >
      {{ t("overview.asked.again") }}
    </button>
    <button
      v-for="(option, index) in asked.options"
      :key="index"
      type="button"
      data-testid="asked-option"
      :aria-disabled="cannotAnswer"
      class="flex cursor-pointer flex-col gap-0.5 rounded-md border bg-base px-3 py-2 text-left text-[14px] text-fg hover:bg-hover aria-disabled:cursor-default aria-disabled:opacity-60"
      :class="index === asked.recommended ? 'border-accent' : 'border-border'"
      @click="answer({ option: index })"
    >
      <span class="flex flex-wrap items-baseline gap-x-2">
        <span class="font-medium">{{ option.label }}</span>
        <span v-if="index === asked.recommended" class="text-[12px] text-accent">{{ t("overview.asked.recommended") }}</span>
      </span>
      <span class="text-[13px] whitespace-pre-wrap text-secondary">{{ option.consequence }}</span>
      <span v-if="index === asked.recommended" class="text-[13px] whitespace-pre-wrap text-dim">{{ t("overview.asked.why") }}: {{ asked.reason }}</span>
    </button>
    <label class="mt-1 text-[12px] text-dim" :for="wordsId">{{ t("questionPane.ownWords") }}</label>
    <textarea
      :id="wordsId"
      v-model="words"
      rows="2"
      :maxlength="ASK_LIMITS.words"
      :readonly="isBusy"
      data-testid="asked-words"
      class="w-full resize-y rounded-md border border-border bg-elevated px-2 py-1.5 text-[13px] text-fg"
    />
    <button
      type="button"
      data-testid="asked-send-words"
      :aria-disabled="cannotAnswer || wordsAnswer === null"
      class="cursor-pointer self-start rounded-md border border-border bg-base px-3 py-1.5 text-[13px] text-fg hover:bg-hover aria-disabled:cursor-not-allowed aria-disabled:text-dim"
      @click="sendWords"
    >
      {{ t("questionPane.sendWords") }}
    </button>
    <template #actions>
      <button
        type="button"
        data-testid="asked-put-away"
        :aria-disabled="isBusy"
        class="cursor-pointer rounded-md border-0 bg-transparent px-3 py-1.5 text-[13px] text-dim hover:text-fg"
        @click="putAway"
      >
        {{ t("overview.asked.putAway") }}
      </button>
    </template>
  </OverviewCard>
</template>
