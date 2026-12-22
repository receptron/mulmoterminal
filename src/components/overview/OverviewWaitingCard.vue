<script setup lang="ts">
// One session stopped on the user (#4225): its question answered here, or the way to its terminal when
// only the terminal can answer.
import { computed, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { CHAT_SURFACE, type AnswerFailure, type AskQuestionEvent } from "../../../common/askQuestion";
import type { OverviewWaiting } from "../../../common/overview";
import { gridSessionJump } from "../../composables/gridSessionJump";
import { postAnswer, postWords } from "../../composables/openQuestion";
import { refreshOverview } from "../../composables/overviewStore";
import QuestionPane from "../QuestionPane.vue";

const props = defineProps<{ item: OverviewWaiting }>();
const { t } = useI18n();

type Phase = "asking" | "sending" | "sent";
const phase = ref<Phase>("asking");
const failure = ref<AnswerFailure | null>(null);

// An answered question leaves the list, and this card with it. One still here after this long did not
// take the answer, so it is asked again rather than left reading as answered.
const ASK_AGAIN_MS = 20_000;
let askAgain: ReturnType<typeof setTimeout> | undefined;
onUnmounted(() => clearTimeout(askAgain));

const answerHere = computed(() => props.item.question !== null && props.item.answerable);
const inGrid = computed(() => gridSessionJump.value?.has(props.item.session) ?? false);
const openTerminal = (): void => gridSessionJump.value?.goTo(props.item.session);

// The chat's surface: the terminal is covered here as it is there, so the setting for the pane beside a
// terminal does not decide whether this screen may answer.
async function send(post: (event: AskQuestionEvent) => Promise<AnswerFailure | null>): Promise<void> {
  const event = props.item.question;
  if (!event || phase.value !== "asking") return;
  phase.value = "sending";
  failure.value = await post(event);
  phase.value = failure.value === null || failure.value === "closed" ? "sent" : "asking";
  if (phase.value === "sent") askAgain = setTimeout(() => (phase.value = "asking"), ASK_AGAIN_MS);
  await refreshOverview();
}

const answer = (picks: number[][]): Promise<void> => send((event) => postAnswer(event.sessionId, event.toolUseId, picks, CHAT_SURFACE));
const say = (words: string): Promise<void> => send((event) => postWords(event.sessionId, event.toolUseId, words, CHAT_SURFACE));
</script>

<template>
  <article class="flex flex-col gap-2 rounded-lg border border-border bg-panel p-4" data-testid="overview-waiting">
    <header class="flex flex-col gap-0.5">
      <span class="text-[12px] text-secondary">{{ item.project }}</span>
      <span v-if="item.title" class="line-clamp-2 text-[13px] text-dim">{{ item.title }}</span>
    </header>
    <p v-if="phase !== 'asking'" class="m-0 text-[14px] text-secondary" role="status" data-testid="overview-sent">
      {{ phase === "sending" ? t("overview.sending") : t("overview.sent") }}
    </p>
    <QuestionPane v-else-if="answerHere" plain embedded :event="item.question" :failure="failure" @answer="answer" @say="say" />
    <template v-else>
      <p v-for="(question, index) in item.question?.questions ?? []" :key="index" class="m-0 text-[14px] text-fg">{{ question.question }}</p>
      <p class="m-0 text-[14px] text-fg">{{ item.question ? t("overview.answerInTerminal") : t("overview.permission") }}</p>
    </template>
    <button
      v-if="phase === 'asking' && inGrid"
      type="button"
      data-testid="overview-open-terminal"
      class="cursor-pointer self-start rounded-md border border-border bg-base px-3 py-1.5 text-[13px] text-secondary hover:bg-hover hover:text-fg"
      @click="openTerminal"
    >
      {{ t("overview.openTerminal") }}
    </button>
    <p v-else-if="phase === 'asking' && !answerHere" class="m-0 text-[12px] text-dim">{{ t("overview.notInGrid") }}</p>
  </article>
</template>
