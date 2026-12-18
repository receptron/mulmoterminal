<script setup lang="ts">
// One ECharts canvas for the insights dashboard (#4124). The option is built elsewhere
// (insightsCharts.ts); this owns the instance, its resizing and its disposal, and a button that
// shows the same numbers as a table — the canvas alone is unreadable to a keyboard or screen reader.
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { use, init, type ECharts } from "echarts/core";
import { BarChart, LineChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsOption } from "echarts";
import { tableRows, type ChartTable } from "./insightsCharts";

use([LineChart, BarChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

const props = defineProps<{ title: string; option: EChartsOption; table: ChartTable; note?: string | undefined }>();

const { t } = useI18n();
const host = ref<HTMLDivElement | null>(null);
const asTable = ref(false);
const rows = computed(() => tableRows(props.table, t("repoInsights.none")));
let chart: ECharts | null = null;
let observer: ResizeObserver | null = null;

onMounted(() => {
  if (!host.value) return;
  chart = init(host.value);
  chart.setOption(props.option);
  observer = new ResizeObserver(() => chart?.resize());
  observer.observe(host.value);
});

// `notMerge`: a range change drops months, and a merge would keep the old ones' categories.
watch(
  () => props.option,
  (option) => chart?.setOption(option, { notMerge: true }),
);

onBeforeUnmount(() => {
  observer?.disconnect();
  chart?.dispose();
  chart = null;
});
</script>

<template>
  <section class="flex min-w-0 flex-col rounded-lg border border-border bg-panel p-3">
    <div class="flex items-start gap-2">
      <h3 class="m-0 min-w-0 flex-auto text-[13px] font-[650] text-fg">{{ title }}</h3>
      <button
        type="button"
        class="h-6 flex-none cursor-pointer rounded-md border border-border bg-base px-2 text-[11px] text-secondary hover:bg-hover hover:text-fg"
        data-testid="insights-chart-table-toggle"
        @click="asTable = !asTable"
      >
        {{ asTable ? t("repoInsights.table.hide") : t("repoInsights.table.show") }}
      </button>
    </div>
    <p v-if="note" class="m-0 mt-0.5 text-[11px] text-muted">{{ note }}</p>
    <div v-show="!asTable" ref="host" class="mt-2 h-60 w-full" role="img" :aria-label="title" />
    <div v-if="asTable" class="mt-2 max-h-60 overflow-auto" tabindex="0" role="region" :aria-label="title" data-testid="insights-chart-table-region">
      <table class="w-full border-collapse text-[11px] text-fg" data-testid="insights-chart-table">
        <caption class="sr-only">
          {{
            title
          }}
        </caption>
        <thead>
          <tr>
            <th scope="col" class="sticky top-0 bg-panel px-1.5 py-1 text-left font-semibold text-muted">
              {{ table.categoryHeading ?? t("repoInsights.table.period") }}
            </th>
            <th v-for="entry in table.series" :key="entry.name" scope="col" class="sticky top-0 bg-panel px-1.5 py-1 text-right font-semibold text-muted">
              {{ entry.name }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.category" class="border-t border-border">
            <th scope="row" class="px-1.5 py-0.5 text-left font-normal text-secondary">{{ row.category }}</th>
            <td v-for="(cell, index) in row.cells" :key="index" class="px-1.5 py-0.5 text-right tabular-nums">{{ cell }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
