<script setup lang="ts">
// A question an agent put with the askUser tool (#4229): what to decide, why, what each choice leads to.
import { computed, onMounted, ref, shallowRef, useId } from "vue";
import { useI18n } from "vue-i18n";
import { ASK_LIMITS, type AskAnswer, type AskedQuestion, type AskFailure } from "../../../common/askUser";
import type { OverviewWaiting } from "../../../common/overview";
import { answerAsked, askedDrafts, putAwayAsked } from "../../composables/askedAnswer";
import { refreshOverview } from "../../composables/overviewStore";
import { drawFigure, type Figure } from "./drawFigure";
import OverviewCard from "./OverviewCard.vue";

const props = defineProps<{ item: OverviewWaiting; asked: AskedQuestion }>();
const { t } = useI18n();
const wordsId = useId();

type Phase = "asking" | "sending" | "sent" | "putAway";
const phase = ref<Phase>("asking");
const failure = ref<AskFailure | null>(null);
const figure = shallowRef<Figure | null>(null);

const words = computed({
  get: () => askedDrafts.get(props.asked.id) ?? "",
  set: (text) => askedDrafts.set(props.asked.id, text),
});
// What this page saw, or else what the server says became of an answer sent before.
const problem = computed<AskFailure | null>(
  () => failure.value ?? (props.asked.status === "undelivered" || props.asked.status === "unknown" ? props.asked.status : null),
);
const progress = computed(() => {
  if (phase.value === "sent") return t("overview.sent");
  if (phase.value === "putAway") return t("overview.asked.putAwayDone");
  return phase.value === "sending" || props.asked.status === "sending" ? t("overview.sending") : null;
});

async function send(post: () => Promise<AskFailure | null>, done: Phase): Promise<void> {
  if (progress.value !== null) return;
  phase.value = "sending";
  failure.value = await post();
  phase.value = failure.value === null ? done : "asking";
  if (failure.value === null) askedDrafts.delete(props.asked.id);
  await refreshOverview();
}

const answer = (given: AskAnswer): Promise<void> => send(() => answerAsked(props.asked, given), "sent");
const putAway = (): Promise<void> => send(() => putAwayAsked(props.asked), "putAway");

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
      <p v-if="problem" class="m-0 text-[13px] text-err-text" role="alert" data-testid="asked-problem">{{ t(`overview.asked.failure.${problem}`) }}</p>
      <button
        v-for="(option, index) in asked.options"
        :key="index"
        type="button"
        data-testid="asked-option"
        class="flex cursor-pointer flex-col gap-0.5 rounded-md border bg-base px-3 py-2 text-left text-[14px] text-fg hover:bg-hover"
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
        data-testid="asked-words"
        class="w-full resize-y rounded-md border border-border bg-elevated px-2 py-1.5 text-[13px] text-fg"
      />
      <button
        type="button"
        data-testid="asked-send-words"
        :disabled="words.trim() === ''"
        class="cursor-pointer self-start rounded-md border border-border bg-base px-3 py-1.5 text-[13px] text-fg hover:bg-hover disabled:cursor-not-allowed disabled:text-dim"
        @click="answer({ words })"
      >
        {{ t("questionPane.sendWords") }}
      </button>
    </template>
    <template v-if="!progress" #actions>
      <button
        type="button"
        data-testid="asked-put-away"
        class="cursor-pointer rounded-md border-0 bg-transparent px-3 py-1.5 text-[13px] text-dim hover:text-fg"
        @click="putAway"
      >
        {{ t("overview.asked.putAway") }}
      </button>
    </template>
  </OverviewCard>
</template>
