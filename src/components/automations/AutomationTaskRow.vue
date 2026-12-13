<script setup lang="ts">
// One scheduler task (#4014): when it runs, how its last run went, and — opened — what it does and
// its recent runs. The history is read when the row is opened, not for every row on the page.
import { computed, ref, shallowRef } from "vue";
import { useI18n } from "vue-i18n";
import type { SchedulerLogEntry, SchedulerRunResult, SchedulerTask } from "../../../common/schedulerTasks";
import { isFailing, lastRun, taskKind } from "../../composables/automationRows";
import { loadTaskHistory } from "../../composables/automationsApi";
import { formatDuration, formatMoment, formatSchedule } from "./automationFormat";

const props = defineProps<{
  task: SchedulerTask;
  /** Shown instead of the task's name — a feed refresh inside its group is named by its directory. */
  label?: string;
}>();

const { t, locale } = useI18n();

const RESULT_CLASS: Record<SchedulerRunResult, string> = { success: "bg-ok", error: "bg-err-text", skipped: "bg-amber" };
const KNOWN_TRIGGERS = ["scheduled", "catch-up", "manual"];

// A trigger the engine adds later is shown as it is spelled rather than as a missing key.
const triggerText = (trigger: string): string => (KNOWN_TRIGGERS.includes(trigger) ? t(`automationsView.trigger.${trigger}`) : trigger);

const open = ref(false);
const history = shallowRef<SchedulerLogEntry[] | null>(null);
const historyFailed = ref(false);

const failing = computed(() => isFailing(props.task));
const state = computed(() => props.task.state);
const previous = computed(() => lastRun(state.value));
const schedule = computed(() => formatSchedule(props.task.schedule, t, locale.value, new Date()));
const failingText = computed(() => {
  const count = state.value?.consecutiveFailures ?? 0;
  return count > 0 ? t("automationsView.failingInRow", { count }) : t("automationsView.failing");
});
const hasDetails = computed(() => props.task.description.length > 0 || props.task.prompt !== null || state.value !== null);

async function readHistory(): Promise<void> {
  const logTaskId = state.value?.taskId;
  if (logTaskId === undefined) return;
  const read = await loadTaskHistory(logTaskId);
  historyFailed.value = read === null;
  if (read !== null) history.value = read;
}

function toggle(): void {
  open.value = !open.value;
  if (open.value) void readHistory();
}
</script>

<template>
  <li class="border-t border-border py-2" :data-testid="`automation-task-${task.id}`" :class="{ 'opacity-60': !task.enabled }">
    <button
      type="button"
      class="flex w-full cursor-pointer items-center gap-2 border-none bg-transparent p-0 text-left"
      :aria-expanded="open"
      :disabled="!hasDetails"
      @click="toggle"
    >
      <span class="material-symbols-outlined text-[16px] text-secondary">{{ open ? "expand_more" : "chevron_right" }}</span>
      <span class="shrink-0 rounded-[3px] border border-border px-1 font-sans text-[10px] text-secondary">{{
        t(`automationsView.kind.${taskKind(task)}`)
      }}</span>
      <span class="min-w-0 flex-1 truncate font-sans text-[13px] text-fg" :class="{ 'font-mono text-[12px]': label !== undefined }">{{
        label ?? task.name
      }}</span>
      <span v-if="!task.enabled" class="shrink-0 font-sans text-[11px] text-dim">{{ t("automationsView.disabled") }}</span>
      <span v-if="failing" class="shrink-0 font-sans text-[11px] text-err-text" data-testid="automation-failing">{{ failingText }}</span>
    </button>
    <p class="m-0 mt-0.5 flex flex-wrap items-center gap-x-3 pl-6 font-sans text-[11px] text-dim">
      <span>{{ schedule }}</span>
      <span v-if="previous" class="flex items-center gap-1">
        <span class="inline-block h-2 w-2 rounded-full" :class="RESULT_CLASS[previous.result]"></span>
        {{ t("automationsView.lastRun", { time: formatMoment(previous.at, locale), result: t(`automationsView.result.${previous.result}`) }) }}
      </span>
      <span v-else>{{ t("automationsView.neverRun") }}</span>
      <span v-if="task.enabled && state?.nextScheduledAt">{{ t("automationsView.nextRun", { time: formatMoment(state.nextScheduledAt, locale) }) }}</span>
    </p>
    <p v-if="failing && state?.lastErrorMessage" class="m-0 mt-1 pl-6 font-mono text-[11px] break-words text-err-text">{{ state.lastErrorMessage }}</p>

    <div v-if="open" class="mt-2 pl-6" data-testid="automation-details">
      <p v-if="task.description" class="m-0 mb-2 font-sans text-[12px] whitespace-pre-line text-secondary">{{ task.description }}</p>
      <template v-if="task.prompt !== null">
        <p class="m-0 font-sans text-[11px] text-dim">{{ t("automationsView.prompt") }}</p>
        <pre class="m-0 mb-2 max-h-48 overflow-auto rounded-[4px] border border-border bg-elevated p-2 font-mono text-[11px] whitespace-pre-wrap text-fg">{{
          task.prompt
        }}</pre>
      </template>
      <p v-if="state" class="m-0 mb-1 font-sans text-[11px] text-dim">{{ t("automationsView.totalRuns", { count: state.totalRuns }) }}</p>
      <!-- The log route reads one UTC day's file, so this is today's runs and says so. -->
      <p class="m-0 mb-0.5 font-sans text-[11px] text-dim">{{ t("automationsView.historyToday") }}</p>
      <p v-if="historyFailed" class="m-0 font-sans text-[12px] text-err-text">{{ t("automationsView.historyFailed") }}</p>
      <p v-else-if="history === null" class="m-0 font-sans text-[12px] text-dim">{{ t("automationsView.loading") }}</p>
      <p v-else-if="history.length === 0" class="m-0 font-sans text-[12px] text-dim">{{ t("automationsView.noHistory") }}</p>
      <table v-else class="w-full border-collapse font-sans text-[11px]" data-testid="automation-history">
        <tbody>
          <tr v-for="entry in history" :key="`${entry.startedAt}-${entry.result}`" class="align-top">
            <td class="py-0.5 pr-3 whitespace-nowrap text-secondary">{{ formatMoment(entry.startedAt, locale) }}</td>
            <td class="py-0.5 pr-3 whitespace-nowrap text-fg">
              <span class="inline-block h-2 w-2 rounded-full" :class="RESULT_CLASS[entry.result]"></span>
              {{ t(`automationsView.result.${entry.result}`) }}
            </td>
            <td class="py-0.5 pr-3 whitespace-nowrap text-dim">{{ formatDuration(entry.durationMs) }}</td>
            <td class="py-0.5 pr-3 whitespace-nowrap text-dim">{{ triggerText(entry.trigger) }}</td>
            <td class="py-0.5 font-mono break-words text-err-text">{{ entry.errorMessage ?? "" }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </li>
</template>
