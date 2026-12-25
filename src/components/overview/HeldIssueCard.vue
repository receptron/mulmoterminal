<script setup lang="ts">
// An issue of the queue that waits for the user (#4308): to say what becomes of it, or to look at the one at work on it.
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import {
  isGoOnOffered,
  isPromptUnsure,
  isStartOffered,
  mayHaveBegun,
  withoutPromptUnsure,
  type IssueDecision,
  type QueuedIssue,
} from "../../../common/issueQueue";
import { goOnSeed, implementerSeed } from "../../../common/implementerSeed";
import { decide, decisionOn } from "../../composables/issueDecisions";
import { openSessionInGrid } from "../../composables/gridSessionJump";
import IssueName from "./IssueName.vue";

const props = defineProps<{ item: QueuedIssue }>();
const { t } = useI18n();

const decision = computed(() => decisionOn(props.item));
const name = computed(() => `${props.item.repo}#${props.item.issue}`);
const isUntold = computed(() => props.item.state === "running" && isPromptUnsure(props.item));
// The last thing it was to be told.
const isInterrupted = computed(() => props.item.run?.timesGoneOn !== undefined);
const seed = computed(() => (isInterrupted.value ? goOnSeed : implementerSeed)(props.item, props.item.run?.parent ?? null));
const detail = computed(() => withoutPromptUnsure(props.item));
const startWord = computed(() => {
  if (isStartOffered(props.item)) return t("overview.issues.start");
  return isGoOnOffered(props.item) ? t("overview.issues.goOn") : null;
});
const labelOf = (text: string): string => `${text}${t("overview.separator")}${name.value}`;

// One at work cannot be taken off the list: the user closes its cell to stop it.
const otherWord = computed<{ act: IssueDecision; text: string }>(() =>
  props.item.state === "running" ? { act: "seen", text: t("overview.issues.seen") } : { act: "drop", text: t("overview.issues.takeOut") },
);
</script>

<template>
  <article class="flex flex-col gap-2 rounded-lg border border-border bg-panel p-4" data-testid="overview-held-issue" :aria-label="name">
    <header class="flex flex-col gap-0.5">
      <span class="text-[12px] wrap-anywhere text-secondary">{{ item.repo }}</span>
      <IssueName :item="item" class="text-[14px] font-medium text-fg" />
      <span v-if="item.from" class="text-[12px] wrap-anywhere text-dim">{{ t("overview.issues.foundIn", { from: item.from }) }}</span>
    </header>
    <p v-if="item.held" class="m-0 text-[14px] text-fg">{{ t(`overview.issues.held.${item.held}`) }}</p>
    <p v-if="mayHaveBegun(item)" class="m-0 text-[13px] break-words text-dim" data-testid="overview-issue-work-left">
      {{ item.run ? t("overview.issues.workLeft", { branch: item.run.branch, worktree: item.run.worktree }) : t("overview.issues.workBegun") }}
    </p>
    <p v-if="isUntold" class="m-0 text-[14px] text-fg">{{ t(isInterrupted ? "overview.issues.untoldToGoOn" : "overview.issues.untold") }}</p>
    <p
      v-if="isUntold && item.run"
      class="m-0 rounded border border-border bg-base p-2 text-[13px] wrap-anywhere whitespace-pre-wrap text-secondary select-all"
      data-testid="overview-issue-seed"
    >
      {{ seed }}
    </p>
    <p v-if="detail" class="m-0 text-[13px] break-words whitespace-pre-wrap text-dim">{{ detail }}</p>
    <p v-if="decision.phase === 'sending' || decision.phase === 'sent'" class="m-0 text-[14px] text-secondary" role="status">
      {{ t(`overview.issues.${decision.phase}`) }}
    </p>
    <p v-if="decision.notSaved" class="m-0 text-[13px] text-err-text" role="alert" data-testid="overview-issue-not-saved">
      {{ t(`overview.issues.${decision.notSaved}`) }}
    </p>
    <div class="flex flex-wrap gap-2">
      <button
        v-if="startWord"
        type="button"
        data-testid="overview-issue-start"
        :aria-label="labelOf(startWord)"
        :aria-disabled="decision.phase !== 'asking'"
        class="cursor-pointer rounded-md border border-accent bg-base px-3 py-1.5 text-[13px] text-fg hover:bg-hover aria-disabled:cursor-default aria-disabled:text-dim"
        @click="decide('start', item)"
      >
        {{ startWord }}
      </button>
      <button
        v-else-if="item.state === 'running' && item.run"
        type="button"
        data-testid="overview-issue-terminal"
        :aria-label="labelOf(t('overview.openTerminal'))"
        class="cursor-pointer rounded-md border border-accent bg-base px-3 py-1.5 text-[13px] text-fg hover:bg-hover"
        @click="openSessionInGrid(item.run.session)"
      >
        {{ t("overview.openTerminal") }}
      </button>
      <button
        type="button"
        :data-testid="`overview-issue-${otherWord.act}`"
        :aria-label="labelOf(otherWord.text)"
        :aria-disabled="decision.phase !== 'asking'"
        class="cursor-pointer rounded-md border-0 bg-transparent px-3 py-1.5 text-[13px] text-dim hover:text-fg aria-disabled:cursor-default"
        @click="decide(otherWord.act, item)"
      >
        {{ otherWord.text }}
      </button>
    </div>
  </article>
</template>
