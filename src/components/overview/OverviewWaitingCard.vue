<script setup lang="ts">
// One session stopped on the user (#4225): its question answered here, or the way to its terminal when
// only the terminal can answer.
import { computed, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { OVERVIEW_SURFACE, type AnswerFailure, type AskQuestionEvent } from "../../../common/askQuestion";
import type { OverviewWaiting } from "../../../common/overview";
import { gridSessionJump, openSessionInGrid } from "../../composables/gridSessionJump";
import { postAnswer, postWords } from "../../composables/openQuestion";
import { refreshOverview } from "../../composables/overviewStore";
import QuestionPane from "../QuestionPane.vue";

const props = defineProps<{ item: OverviewWaiting }>();
const { t } = useI18n();

type Phase = "asking" | "sending" | "sent";
const phase = ref<Phase>("asking");
const failure = ref<AnswerFailure | null>(null);
// Kept here, since the pane goes while they are sent and when the question becomes one for the terminal.
const words = ref("");

// An answered question leaves the list, and this card with it. One still here after this long is shown
// again, as the server then reports it: answered from here once, it is left to its terminal.
const SHOW_AGAIN_MS = 20_000;
let showAgain: ReturnType<typeof setTimeout> | undefined;
onUnmounted(() => clearTimeout(showAgain));

// By this card's own knowledge too: the list may be an older one when the reads since have failed.
const answered = ref<string | null>(null);
const answerHere = computed(() => props.item.question !== null && props.item.answerable && props.item.question.toolUseId !== answered.value);
const inGrid = computed(() => gridSessionJump.value?.has(props.item.session) ?? false);
const destination = computed(() => [props.item.project, props.item.title].filter(Boolean).join(t("overview.separator")));

async function send(post: (event: AskQuestionEvent) => Promise<AnswerFailure | null>): Promise<void> {
  const event = props.item.question;
  if (!event || phase.value !== "asking") return;
  phase.value = "sending";
  failure.value = await post(event);
  phase.value = failure.value === null ? "sent" : "asking";
  if (phase.value === "sent") {
    answered.value = event.toolUseId;
    words.value = "";
    showAgain = setTimeout(() => (phase.value = "asking"), SHOW_AGAIN_MS);
  }
  await refreshOverview();
}

const answer = (picks: number[][]): Promise<void> => send((event) => postAnswer(props.item.session, event.toolUseId, picks, OVERVIEW_SURFACE));
const say = (text: string): Promise<void> => send((event) => postWords(props.item.session, event.toolUseId, text, OVERVIEW_SURFACE));
</script>

<template>
  <article class="flex flex-col gap-2 rounded-lg border border-border bg-panel p-4" data-testid="overview-waiting" :aria-label="destination">
    <header class="flex flex-col gap-0.5">
      <span class="text-[12px] text-secondary">{{ item.project }}</span>
      <span v-if="item.title" class="line-clamp-2 text-[13px] text-dim">{{ item.title }}</span>
    </header>
    <p v-if="phase !== 'asking'" class="m-0 text-[14px] text-secondary" role="status" data-testid="overview-sent">
      {{ phase === "sending" ? t("overview.sending") : t("overview.sent") }}
    </p>
    <QuestionPane v-else-if="answerHere" v-model:words="words" plain embedded :event="item.question" :failure="failure" @answer="answer" @say="say" />
    <template v-else>
      <p v-if="failure" class="m-0 text-[13px] text-err-text" role="alert" data-testid="overview-refused">{{ t(`questionPane.failure.${failure}`) }}</p>
      <p v-for="(question, index) in item.question?.questions ?? []" :key="index" class="m-0 text-[14px] text-fg">{{ question.question }}</p>
      <p class="m-0 text-[14px] text-fg">{{ item.question ? t("overview.answerInTerminal") : t("overview.terminalOnly") }}</p>
    </template>
    <div v-if="phase === 'asking' && words && (failure || !answerHere)" class="flex flex-col gap-1 text-[13px]" data-testid="overview-unsent">
      <span class="text-dim">{{ t("overview.yourWords") }}</span>
      <p class="m-0 select-text break-words whitespace-pre-wrap text-fg">{{ words }}</p>
    </div>
    <button
      type="button"
      data-testid="overview-open-terminal"
      :aria-label="`${t('overview.openTerminal')}${t('overview.separator')}${destination}`"
      class="cursor-pointer self-start rounded-md border border-border bg-base px-3 py-1.5 text-[13px] text-secondary hover:bg-hover hover:text-fg"
      @click="openSessionInGrid(item.session)"
    >
      {{ t("overview.openTerminal") }}
    </button>
    <p v-if="!inGrid" class="m-0 text-[12px] text-dim">{{ t("overview.notInGrid") }}</p>
  </article>
</template>
