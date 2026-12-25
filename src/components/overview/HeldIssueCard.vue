<script setup lang="ts">
// An issue of the queue that waits for the user (#4308): to say what becomes of it, or to look at the one at work on it.
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { canStartHeld, isPromptUnsure, withoutPromptUnsure, type IssueDecision, type QueuedIssue } from "../../../common/issueQueue";
import { decideIssue } from "../../composables/issueQueueApi";
import { openImplementer, type NotOpenedImplementer } from "../../composables/openImplementer";
import { refreshOverview } from "../../composables/overviewStore";
import IssueName from "./IssueName.vue";

const props = defineProps<{ item: QueuedIssue }>();
const { t } = useI18n();

type Phase = "asking" | "sending" | "sent";
const phase = ref<Phase>("asking");
const isRefused = ref(false);
const name = computed(() => `${props.item.repo}#${props.item.issue}`);
const isUntold = computed(() => props.item.state === "running" && isPromptUnsure(props.item));
const detail = computed(() => withoutPromptUnsure(props.item));
const labelOf = (text: string): string => `${text}${t("overview.separator")}${name.value}`;

// One at work cannot be taken off the list: the user closes its cell to stop it.
const otherWord = computed<{ act: IssueDecision; text: string }>(() =>
  props.item.state === "running" ? { act: "seen", text: t("overview.issues.seen") } : { act: "drop", text: t("overview.issues.takeOut") },
);

async function decide(act: IssueDecision): Promise<void> {
  if (phase.value !== "asking") return;
  phase.value = "sending";
  isRefused.value = false;
  const isDone = await decideIssue(act, props.item);
  if (isDone) phase.value = "sent";
  await refreshOverview();
  if (isDone) return;
  isRefused.value = true;
  phase.value = "asking";
}
// Still here once the list was read again: it is held anew, as it was before.
watch(
  () => props.item,
  () => {
    if (phase.value === "sent") phase.value = "asking";
  },
);

const isOpening = ref(false);
const notOpened = ref<NotOpenedImplementer | null>(null);
async function openTerminal(): Promise<void> {
  if (!props.item.run || isOpening.value) return;
  [isOpening.value, notOpened.value] = [true, null];
  notOpened.value = await openImplementer(props.item.agent, props.item.run);
  isOpening.value = false;
}
</script>

<template>
  <article class="flex flex-col gap-2 rounded-lg border border-border bg-panel p-4" data-testid="overview-held-issue" :aria-label="name">
    <header class="flex flex-col gap-0.5">
      <span class="text-[12px] text-secondary">{{ item.repo }}</span>
      <IssueName :item="item" class="text-[14px] font-medium text-fg" />
      <span v-if="item.from" class="text-[12px] text-dim">{{ t("overview.issues.foundIn", { from: item.from }) }}</span>
    </header>
    <p v-if="item.held" class="m-0 text-[14px] text-fg">{{ t(`overview.issues.held.${item.held}`) }}</p>
    <p v-if="isUntold" class="m-0 text-[14px] text-fg">{{ t("overview.issues.untold") }}</p>
    <p v-if="detail" class="m-0 text-[13px] break-words whitespace-pre-wrap text-dim">{{ detail }}</p>
    <p v-if="phase !== 'asking'" class="m-0 text-[14px] text-secondary" role="status">{{ t(`overview.issues.${phase}`) }}</p>
    <p v-if="isRefused && phase === 'asking'" class="m-0 text-[13px] text-err-text" role="alert" data-testid="overview-issue-refused">
      {{ t("overview.issues.refused") }}
    </p>
    <p v-if="notOpened" class="m-0 text-[13px] text-err-text" role="alert" data-testid="overview-issue-not-opened">
      {{ t(`overview.issues.${notOpened}`, { place: item.run?.worktree ?? "", branch: item.run?.branch ?? "" }) }}
    </p>
    <div class="flex flex-wrap gap-2">
      <button
        v-if="canStartHeld(item)"
        type="button"
        data-testid="overview-issue-start"
        :aria-label="labelOf(t('overview.issues.start'))"
        :aria-disabled="phase !== 'asking'"
        class="cursor-pointer rounded-md border border-accent bg-base px-3 py-1.5 text-[13px] text-fg hover:bg-hover aria-disabled:cursor-default aria-disabled:text-dim"
        @click="decide('start')"
      >
        {{ t("overview.issues.start") }}
      </button>
      <button
        v-else-if="item.run"
        type="button"
        data-testid="overview-issue-terminal"
        :aria-label="labelOf(t('overview.openTerminal'))"
        :aria-disabled="isOpening"
        class="cursor-pointer rounded-md border border-accent bg-base px-3 py-1.5 text-[13px] text-fg hover:bg-hover"
        @click="openTerminal"
      >
        {{ t("overview.openTerminal") }}
      </button>
      <button
        type="button"
        :data-testid="`overview-issue-${otherWord.act}`"
        :aria-label="labelOf(otherWord.text)"
        :aria-disabled="phase !== 'asking'"
        class="cursor-pointer rounded-md border-0 bg-transparent px-3 py-1.5 text-[13px] text-dim hover:text-fg aria-disabled:cursor-default"
        @click="decide(otherWord.act)"
      >
        {{ otherWord.text }}
      </button>
    </div>
  </article>
</template>
