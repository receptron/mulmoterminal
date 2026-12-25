<script setup lang="ts">
// Which issue it is: its number, which opens it on GitHub, and its title.
import { useI18n } from "vue-i18n";
import type { QueuedIssue } from "../../../common/issueQueue";

defineProps<{ item: QueuedIssue }>();
const { t } = useI18n();
</script>

<template>
  <span class="min-w-0 break-words">
    <a
      :href="`https://github.com/${item.repo}/issues/${item.issue}`"
      target="_blank"
      rel="noopener noreferrer"
      :data-tip="t('overview.issues.openIssue')"
      :aria-label="`${item.repo}#${item.issue}`"
      class="text-accent hover:underline"
      data-testid="overview-issue-link"
      >#{{ item.issue }}</a
    >
    {{ item.title }}
  </span>
</template>
