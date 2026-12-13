<script setup lang="ts">
// Every feed refresh as one row (#4014): there is one task per saved directory, so listed one by one
// they would bury everything else. Opened, it lists the directories, failing ones first.
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import AutomationTaskRow from "./AutomationTaskRow.vue";
import { feedRefreshRoot, type FeedGroupEntry } from "../../composables/automationRows";
import { formatMoment } from "./automationFormat";

defineProps<{ group: FeedGroupEntry; nowMs: number }>();

const { t, locale } = useI18n();
const open = ref(false);
</script>

<template>
  <li class="border-t border-border py-2" data-testid="automation-feed-group">
    <button
      type="button"
      class="flex w-full cursor-pointer items-center gap-2 border-none bg-transparent p-0 text-left"
      :aria-expanded="open"
      @click="open = !open"
    >
      <span class="material-symbols-outlined text-[16px] text-secondary" aria-hidden="true">{{ open ? "expand_more" : "chevron_right" }}</span>
      <span class="shrink-0 rounded-[3px] border border-border px-1 font-sans text-[10px] text-secondary">{{ t("automationsView.kind.feed") }}</span>
      <span class="min-w-0 flex-1 truncate font-sans text-[13px] text-fg">{{ t("automationsView.feedGroup", { count: group.tasks.length }) }}</span>
      <span v-if="group.failingCount > 0" class="shrink-0 font-sans text-[11px] text-err-text" data-testid="automation-failing">{{
        t("automationsView.feedGroupFailing", { count: group.failingCount })
      }}</span>
    </button>
    <p class="m-0 mt-0.5 flex flex-wrap gap-x-3 pl-6 font-sans text-[11px] text-dim">
      <span v-if="group.lastRunAt">{{ t("automationsView.feedGroupLastRun", { time: formatMoment(group.lastRunAt, locale) }) }}</span>
      <span v-if="group.nextScheduledAt">{{ t("automationsView.nextRun", { time: formatMoment(group.nextScheduledAt, locale) }) }}</span>
    </p>
    <ul v-if="open" class="m-0 mt-1 list-none pl-6">
      <AutomationTaskRow v-for="task in group.tasks" :key="task.id" :task="task" :label="feedRefreshRoot(task)" :now-ms="nowMs" />
    </ul>
  </li>
</template>
