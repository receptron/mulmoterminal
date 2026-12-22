<script setup lang="ts">
// One repository's development insights (#4124): headline tiles and monthly charts, from the
// report the server derives from ~/.mulmoterminal/repo-stats/. Opening it starts a sync unless the
// stored report was synced moments ago (insightsSyncDue); Refresh always does.
import { computed, ref, toRef } from "vue";
import { useI18n } from "vue-i18n";
import { useRepoInsights } from "../composables/useRepoInsights";
import { activeThemeVars } from "../composables/useTheme";
import { chartThemeOf, INSIGHT_RANGES, monthsInRange, type InsightRange } from "./insightsCharts";
import { insightsCharts, insightsTiles } from "./repoInsightsView";
import InsightsChart from "./InsightsChart.vue";
import InsightsTile from "./InsightsTile.vue";
import { openRepoReportChat } from "./repoReportChat";

const props = defineProps<{ repo: string }>();
const emit = defineEmits<{ (e: "back" | "list" | "close"): void }>();

const { t, locale } = useI18n();
const { report, sync, failed, loaded, refresh } = useRepoInsights(toRef(props, "repo"));
const range = ref<InsightRange>("all");

const theme = computed(() => chartThemeOf(activeThemeVars.value));
const months = computed(() => (report.value ? monthsInRange(report.value.months, range.value) : []));
const tiles = computed(() => (report.value ? insightsTiles(t, report.value.totals, report.value) : []));
const charts = computed(() => (report.value ? insightsCharts(t, theme.value, months.value, report.value.totals, report.value) : []));
const starting = ref(false);
const startFailed = ref(false);
async function startReport(): Promise<void> {
  if (starting.value) return;
  starting.value = true;
  startFailed.value = false;
  startFailed.value = (await openRepoReportChat(props.repo).finally(() => (starting.value = false))) === null;
}
const syncing = computed(() => sync.value.state === "syncing");
const syncedAt = computed(() =>
  report.value?.syncedAt
    ? t("repoInsights.syncedAt", { when: new Date(report.value.syncedAt).toLocaleString(locale.value, { dateStyle: "short", timeStyle: "short" }) })
    : t("repoInsights.neverSynced"),
);

const headerButton =
  "h-6 cursor-pointer rounded-md border border-border bg-base px-2 text-[12px] text-secondary enabled:hover:bg-hover enabled:hover:text-fg disabled:cursor-default disabled:opacity-50";
</script>

<template>
  <div class="flex h-full min-h-0 min-w-0 flex-col bg-deep" role="region" :aria-label="t('repoInsights.region')">
    <header class="flex flex-none flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-border bg-panel px-4 py-2">
      <button type="button" :class="headerButton" :aria-label="t('repoInsights.back')" :data-tip="t('repoInsights.back')" @click="emit('back')">
        <span class="material-symbols-outlined text-[14px]" aria-hidden="true">arrow_back</span>
      </button>
      <span class="text-[14px] font-[650] text-fg">{{ t("repoInsights.title") }}</span>
      <span class="min-w-0 truncate text-[13px] text-secondary">{{ repo }}</span>
      <span class="text-[11px] text-muted" data-testid="insights-synced-at">{{ syncedAt }}</span>
      <button
        type="button"
        :class="headerButton"
        :disabled="syncing"
        :aria-busy="syncing"
        :aria-label="t('repoInsights.refresh')"
        :data-tip="t('repoInsights.refresh')"
        data-testid="insights-refresh"
        @click="refresh"
      >
        <span class="material-symbols-outlined text-[14px]" :class="{ 'animate-spin': syncing }" aria-hidden="true">refresh</span>
      </button>
      <div class="ml-auto flex items-center gap-2">
        <label class="flex items-center gap-1 text-[12px] text-muted">
          {{ t("repoInsights.range.label") }}
          <select v-model="range" class="h-6 rounded-md border border-border bg-input px-1 text-[12px] text-fg" data-testid="insights-range">
            <option v-for="option in INSIGHT_RANGES" :key="option" :value="option">{{ t(`repoInsights.range.${option}`) }}</option>
          </select>
        </label>
        <button
          type="button"
          :class="headerButton"
          :disabled="starting"
          :aria-busy="starting"
          :data-tip="t('repoInsights.report.hint')"
          data-testid="insights-report"
          @click="startReport"
        >
          <span class="material-symbols-outlined mr-1 text-[14px]" aria-hidden="true">troubleshoot</span>{{ t("repoInsights.report.start") }}
        </button>
        <button type="button" :class="headerButton" data-testid="insights-to-list" @click="emit('list')">{{ t("repoInsights.toList") }}</button>
        <button type="button" :class="headerButton" :aria-label="t('repoInsights.close')" :data-tip="t('repoInsights.close')" @click="emit('close')">
          <span class="material-symbols-outlined text-[14px]" aria-hidden="true">close</span>
        </button>
      </div>
    </header>
    <div class="min-h-0 flex-auto overflow-y-auto p-4">
      <p v-if="syncing" class="m-0 mb-3 text-[12px] text-secondary" data-testid="insights-syncing">{{ t("repoInsights.syncing") }}</p>
      <p v-if="sync.state === 'failed'" class="m-0 mb-3 text-[12px] text-err">{{ t("repoInsights.syncFailed", { error: sync.error ?? "" }) }}</p>
      <p v-if="startFailed" role="alert" class="m-0 mb-3 text-[12px] text-err" data-testid="insights-report-failed">{{ t("repoInsights.report.failed") }}</p>
      <p v-if="failed" class="m-0 mb-3 text-[12px] text-err">{{ t("repoInsights.loadFailed") }}</p>
      <p v-if="loaded && !report && !syncing" class="m-0 text-[12px] text-muted">{{ t("repoInsights.empty") }}</p>
      <template v-if="report">
        <p v-if="report.firstActivity" class="m-0 mb-3 text-[12px] text-muted">{{ t("repoInsights.since", { date: report.firstActivity.slice(0, 10) }) }}</p>
        <p v-if="report.totals.truncatedRecords > 0" class="m-0 mb-3 text-[12px] text-muted" data-testid="insights-truncated">
          {{ t("repoInsights.truncated", { count: report.totals.truncatedRecords }) }}
        </p>
        <div class="mb-4 grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3" data-testid="insights-tiles">
          <InsightsTile v-for="tile in tiles" :key="tile.key" :label="tile.label" :value="tile.value" :detail="tile.detail" />
        </div>
        <div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,420px),1fr))] gap-3">
          <InsightsChart v-for="chart in charts" :key="chart.key" :title="chart.title" :option="chart.option" :table="chart.table" :note="chart.note" />
        </div>
      </template>
    </div>
  </div>
</template>
