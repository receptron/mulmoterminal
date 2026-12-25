<script setup lang="ts">
// The issue queue (#4308) for a look, with nothing to do here: what is worked on, what is next, and what was done last.
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { issueKey, needsUser, type QueuedIssue, type QueuedIssueState } from "../../../common/issueQueue";
import IssueName from "./IssueName.vue";

const props = defineProps<{ issues: readonly QueuedIssue[]; isUnread: boolean }>();
const { t } = useI18n();

const SHOWN_DONE = 5;
const shown = computed(() => {
  const all = props.issues.filter((item) => !needsUser(item));
  const those = (state: QueuedIssueState): QueuedIssue[] => all.filter((item) => item.state === state);
  return [...those("running"), ...those("starting"), ...those("queued"), ...those("done").slice(-SHOWN_DONE).reverse()];
});
</script>

<template>
  <section v-if="isUnread || shown.length > 0" class="flex flex-col gap-1" data-testid="overview-issues">
    <h2 class="m-0 mb-1 text-[16px] font-[650] text-fg">{{ t("overview.issues.title") }}</h2>
    <p v-if="isUnread" class="m-0 text-[13px] text-err-text" role="alert">{{ t("overview.issues.loadFailed") }}</p>
    <ul v-if="shown.length > 0" class="m-0 list-none p-0">
      <li
        v-for="item in shown"
        :key="issueKey(item)"
        data-testid="overview-issue"
        class="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 border-t border-border py-2 text-[14px]"
      >
        <span class="flex min-w-0 flex-1 flex-col">
          <IssueName :item="item" class="text-fg" />
          <span class="text-[12px] wrap-anywhere text-dim">{{ item.repo }}</span>
          <span v-if="item.detail" class="text-[12px] break-words text-dim" data-testid="overview-issue-detail">{{ item.detail }}</span>
        </span>
        <span :class="item.state === 'done' ? 'text-dim' : 'text-secondary'">{{ t(`overview.issues.${item.state}`) }}</span>
      </li>
    </ul>
  </section>
</template>
