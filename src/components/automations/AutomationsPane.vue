<script setup lang="ts">
// Every task the scheduler has registered (#4014), read when the screen is shown and on Refresh.
// Read-only: switching the built-in tasks off is in Settings, and a user task lives in tasks.json.
import { computed, ref, shallowRef } from "vue";
import { useI18n } from "vue-i18n";
import AutomationTaskRow from "./AutomationTaskRow.vue";
import FeedRefreshGroup from "./FeedRefreshGroup.vue";
import { whileOverlayVisible } from "../../composables/overlayVisibility";
import { loadSchedulerTasks } from "../../composables/automationsApi";
import { automationEntries, isFailing, type AutomationEntry } from "../../composables/automationRows";
import type { SchedulerTask } from "../../../common/schedulerTasks";

const { t } = useI18n();

const tasks = shallowRef<SchedulerTask[] | null>(null);
const loadFailed = ref(false);
// Every Refresh reads; only the newest read is kept, so a click during a slow read is not lost
// and an older answer arriving late cannot overwrite a newer one.
let latestRead = 0;

const entries = computed(() => automationEntries(tasks.value ?? []));
// A user task may share a built-in's id, so the origin is part of the key.
const entryKey = (entry: AutomationEntry): string => (entry.type === "task" ? `task:${entry.task.origin}:${entry.task.id}` : "group:feed");
const failingCount = computed(() => (tasks.value ?? []).filter(isFailing).length);

async function refresh(): Promise<void> {
  const readNumber = ++latestRead;
  const read = await loadSchedulerTasks();
  if (readNumber !== latestRead) return;
  loadFailed.value = read === null;
  // A failed re-read keeps the list it had, under the failure line.
  if (read !== null) tasks.value = read;
}

whileOverlayVisible(() => void refresh());
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto p-4" data-testid="automations-pane">
    <p class="m-0 mb-2 font-sans text-[12px] text-secondary">{{ t("automationsView.intro") }}</p>
    <div class="mb-3 flex items-center gap-3">
      <span v-if="tasks" class="font-sans text-[12px]" :class="failingCount > 0 ? 'text-err-text' : 'text-secondary'" data-testid="automations-summary">{{
        failingCount > 0
          ? t("automationsView.summaryFailing", { count: tasks.length, failing: failingCount })
          : t("automationsView.summary", { count: tasks.length })
      }}</span>
      <button
        type="button"
        data-testid="automations-refresh"
        class="cursor-pointer rounded-[4px] border border-border bg-transparent px-2 py-0.5 font-sans text-[11px] text-secondary hover:bg-hover hover:text-fg"
        @click="refresh"
      >
        {{ t("automationsView.refresh") }}
      </button>
    </div>
    <p v-if="loadFailed" class="m-0 mb-2 font-sans text-[13px] text-err-text">{{ t("automationsView.loadFailed") }}</p>
    <template v-if="!tasks">
      <p v-if="!loadFailed" class="m-0 font-sans text-[13px] text-dim">{{ t("automationsView.loading") }}</p>
    </template>
    <p v-else-if="!tasks.length" class="m-0 font-sans text-[13px] text-dim">{{ t("automationsView.empty") }}</p>
    <ul v-else class="m-0 list-none p-0">
      <template v-for="entry in entries" :key="entryKey(entry)">
        <AutomationTaskRow v-if="entry.type === 'task'" :task="entry.task" />
        <FeedRefreshGroup v-else :group="entry" />
      </template>
    </ul>
  </div>
</template>
