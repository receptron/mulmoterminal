<script setup lang="ts">
// One scheduler task (#4014): when it runs, how its last run went, and — opened — what it does and
// its recent runs. The history is read when the row is opened, not for every row on the page.
import { computed, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { SchedulerLogEntry, SchedulerRunResult, SchedulerTask } from "../../../common/schedulerTasks";
import { isFailing, lastRun, nextRun, runsDetached, taskKind, wontRun } from "../../composables/automationRows";
import { loadTaskHistory, TASK_HISTORY_LIMIT } from "../../composables/automationsApi";
import { formatDuration, formatMoment, formatSchedule } from "./automationFormat";

const props = defineProps<{
  task: SchedulerTask;
  /** When the list was read: the next run is the schedule's first window from then. */
  nowMs: number;
  /** Shown instead of the task's name — a feed refresh inside its group is named by its directory. */
  label?: string;
}>();

const { t, locale } = useI18n();

const RESULT_CLASS: Record<SchedulerRunResult, string> = { success: "bg-ok", error: "bg-err-text", skipped: "bg-amber" };
const KNOWN_TRIGGERS = ["scheduled", "catch-up", "manual"];
const HISTORY_COLUMNS = ["started", "result", "duration", "trigger", "error"] as const;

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
// A built-in task's last run is filed under the slot it was FOR (a catch-up run on Monday can be for
// Saturday's slot); a user task's under when it started. A detached one's can be either — work that
// fails after dispatch files its start — so it claims neither. History rows always say when it started.
function lastRunKeyFor(task: SchedulerTask): string {
  if (task.origin !== "system") return "automationsView.lastRun";
  return runsDetached(task) ? "automationsView.lastRecord" : "automationsView.lastWindowRun";
}
const lastRunKey = computed(() => lastRunKeyFor(props.task));
const rejected = computed(() => wontRun(props.task));
const next = computed(() => nextRun(props.task, props.nowMs));
const hasDetails = computed(() => props.task.description.length > 0 || props.task.prompt !== null || state.value !== null);

// Only the newest read is kept: closing, reopening or a refreshed task each start a new one, and an
// older answer arriving after it would put another moment's runs under this row.
let latestRead = 0;

async function readHistory(logTaskId: string): Promise<void> {
  const readNumber = ++latestRead;
  historyFailed.value = false;
  // Not the previous answer, which may be another day's: Loading until this one lands.
  history.value = null;
  const read = await loadTaskHistory(logTaskId);
  if (readNumber !== latestRead) return;
  historyFailed.value = read === null;
  if (read !== null) history.value = read;
}

function toggle(): void {
  open.value = !open.value;
}

// Read on opening, and again whenever the screen's refresh hands this row a new snapshot of its task.
watch([open, () => props.task], ([isOpen]) => {
  const logTaskId = state.value?.taskId;
  if (isOpen && logTaskId !== undefined) void readHistory(logTaskId);
  else latestRead++;
});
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
      <span class="material-symbols-outlined text-[16px] text-secondary" aria-hidden="true">{{ open ? "expand_more" : "chevron_right" }}</span>
      <span class="shrink-0 rounded-[3px] border border-border px-1 font-sans text-[10px] text-secondary">{{
        t(`automationsView.kind.${taskKind(task)}`)
      }}</span>
      <span class="min-w-0 flex-1 truncate font-sans text-[13px] text-fg" :class="{ 'font-mono text-[12px]': label !== undefined }">{{
        label ?? task.name
      }}</span>
      <span v-if="!task.enabled" class="shrink-0 font-sans text-[11px] text-dim">{{ t("automationsView.disabled") }}</span>
      <span v-if="rejected" class="shrink-0 font-sans text-[11px] text-amber" data-testid="automation-wont-run">{{ t("automationsView.wontRun") }}</span>
      <span v-if="failing" class="shrink-0 font-sans text-[11px] text-err-text" data-testid="automation-failing">{{ failingText }}</span>
    </button>
    <p class="m-0 mt-0.5 flex flex-wrap items-center gap-x-3 pl-6 font-sans text-[11px] text-dim">
      <span>{{ schedule }}</span>
      <span v-if="previous" class="flex items-center gap-1">
        <span class="inline-block h-2 w-2 rounded-full" :class="RESULT_CLASS[previous.result]"></span>
        {{ t(lastRunKey, { time: formatMoment(previous.at, locale), result: t(`automationsView.result.${previous.result}`) }) }}
      </span>
      <span v-else>{{ t("automationsView.neverRun") }}</span>
      <span v-if="next">{{ t("automationsView.nextRun", { time: formatMoment(next, locale) }) }}</span>
    </p>
    <p v-if="failing && state?.lastErrorMessage" class="m-0 mt-1 pl-6 font-mono text-[11px] break-words text-err-text">{{ state.lastErrorMessage }}</p>

    <div v-if="open" class="mt-2 pl-6" data-testid="automation-details">
      <!-- The heading truncates, and names can be blank or repeated: the full path or id tells rows apart. -->
      <p class="m-0 mb-1 font-mono text-[11px] [overflow-wrap:anywhere] text-dim" data-testid="automation-identity">{{ label ?? task.id }}</p>
      <p v-if="task.description" class="m-0 mb-2 font-sans text-[12px] whitespace-pre-line text-secondary">{{ task.description }}</p>
      <template v-if="task.prompt !== null">
        <p class="m-0 font-sans text-[11px] text-dim">{{ t("automationsView.prompt") }}</p>
        <pre class="m-0 mb-2 max-h-48 overflow-auto rounded-[4px] border border-border bg-elevated p-2 font-mono text-[11px] whitespace-pre-wrap text-fg">{{
          task.prompt
        }}</pre>
      </template>
      <!-- No state means no id to ask the log for, so there is no history to show. -->
      <template v-if="state">
        <p class="m-0 mb-1 font-sans text-[11px] text-dim">{{ t("automationsView.totalRuns", { count: state.totalRuns }) }}</p>
        <!-- These runs return once their work is started; work that later fails is filed as its own record. -->
        <p v-if="taskKind(task) === 'worklog'" class="m-0 mb-1 font-sans text-[11px] text-secondary" data-testid="automation-worklog-note">
          {{ t("automationsView.worklogNote") }}
        </p>
        <p v-else-if="taskKind(task) === 'insights'" class="m-0 mb-1 font-sans text-[11px] text-secondary" data-testid="automation-insights-note">
          {{ t("automationsView.insightsNote") }}
        </p>
        <!-- The log route reads one UTC day's file, so this is today's runs and says so. -->
        <p class="m-0 mb-0.5 font-sans text-[11px] text-dim">{{ t("automationsView.historyToday", { limit: TASK_HISTORY_LIMIT }) }}</p>
        <p v-if="historyFailed" class="m-0 font-sans text-[12px] text-err-text">{{ t("automationsView.historyFailed") }}</p>
        <p v-else-if="history === null" class="m-0 font-sans text-[12px] text-dim">{{ t("automationsView.loading") }}</p>
        <p v-else-if="history.length === 0" class="m-0 font-sans text-[12px] text-dim">{{ t("automationsView.noHistory") }}</p>
        <table v-else class="w-full border-collapse font-sans text-[11px]" data-testid="automation-history">
          <thead class="text-left text-[10px] text-dim">
            <tr>
              <th v-for="column in HISTORY_COLUMNS" :key="column" scope="col" class="pr-3 font-normal">{{ t(`automationsView.historyColumns.${column}`) }}</th>
            </tr>
          </thead>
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
      </template>
    </div>
  </li>
</template>
