<script setup lang="ts">
// One ECharts canvas for the insights dashboard (#4124). The option is built elsewhere
// (insightsCharts.ts); this owns the instance, its resizing and its disposal.
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { use, init, type ECharts } from "echarts/core";
import { BarChart, LineChart } from "echarts/charts";
import { GridComponent, LegendComponent, ToolboxComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsOption } from "echarts";

use([LineChart, BarChart, GridComponent, LegendComponent, TooltipComponent, ToolboxComponent, CanvasRenderer]);

const props = defineProps<{ title: string; option: EChartsOption; note?: string | undefined }>();

const host = ref<HTMLDivElement | null>(null);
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
    <h3 class="m-0 text-[13px] font-[650] text-fg">{{ title }}</h3>
    <p v-if="note" class="m-0 mt-0.5 text-[11px] text-muted">{{ note }}</p>
    <div ref="host" class="mt-2 h-60 w-full" role="img" :aria-label="title" />
  </section>
</template>
