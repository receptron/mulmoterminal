// ECharts options for the insights dashboard (#4124), pure: the report's months in, an option out.
// Colours come in as a theme so the same builder serves the dark and the light themes.
import type { EChartsOption } from "echarts";
import type { ChangeReason, InsightsMonth, Severity } from "../../common/repoInsights";
import { isLightTheme, type ThemeVars } from "../../common/themeVars";

export interface ChartTheme {
  /** Categorical slots in fixed order; a chart takes them from the first. */
  series: readonly string[];
  text: string;
  muted: string;
  grid: string;
  surface: string;
}

// The validated reference categorical palette (dataviz skill), stepped per surface.
export const SERIES_LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"] as const;
export const SERIES_DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"] as const;

// Midnight's own values, for where no stylesheet is loaded (a spec).
const FALLBACK_THEME: ChartTheme = { series: SERIES_DARK, text: "#e6e6f0", muted: "#9aa5c4", grid: "#2a2a4e", surface: "#16213e" };

/** The chart colours a theme's variables imply: the palette stepped for its surface, its own inks. */
export function chartThemeOf(vars: ThemeVars | null): ChartTheme {
  if (vars === null) return FALLBACK_THEME;
  return {
    series: isLightTheme(vars) ? SERIES_LIGHT : SERIES_DARK,
    text: vars["--text"],
    muted: vars["--text-muted"],
    grid: vars["--border"],
    surface: vars["--bg-panel"],
  };
}

export interface Series {
  name: string;
  values: readonly (number | null)[];
}

const LINE_WIDTH_PX = 2;
const SYMBOL_SIZE_PX = 8;
const BAR_RADIUS_PX = 4;
const BAR_GAP_PX = 2;
const DECIMALS = 1;

const axisStyle = (theme: ChartTheme) => ({
  axisLine: { lineStyle: { color: theme.grid } },
  axisLabel: { color: theme.muted },
  splitLine: { lineStyle: { color: theme.grid, opacity: 0.5 } },
});

const round = (value: number | null): number | null => (value === null ? null : Number(value.toFixed(DECIMALS)));

function frame(theme: ChartTheme, months: readonly string[], legend: boolean): EChartsOption {
  return {
    color: [...theme.series],
    textStyle: { color: theme.text },
    grid: { left: 8, right: 16, top: legend ? 32 : 12, bottom: 8, containLabel: true },
    legend: legend ? { top: 0, left: 0, textStyle: { color: theme.muted }, itemWidth: 14, itemHeight: 8 } : { show: false },
    tooltip: { trigger: "axis", backgroundColor: theme.surface, borderColor: theme.grid, textStyle: { color: theme.text } },
    xAxis: { type: "category", data: [...months], ...axisStyle(theme), splitLine: { show: false } },
    yAxis: { type: "value", minInterval: 1, ...axisStyle(theme) },
  };
}

// Past two years a marker on every month is clutter, so only the points no segment reaches keep one.
const MARKERS_UP_TO_MONTHS = 24;

/** A value with no non-null neighbour: with the markers off it would draw nothing at all. */
const isolated = (values: readonly (number | null)[], index: number): boolean =>
  values[index] !== null && (values[index - 1] ?? null) === null && (values[index + 1] ?? null) === null;

/** The points of one line: plain values, and an isolated one carrying its own marker. */
export function linePoints(values: readonly (number | null)[], markAll: boolean): (number | null | { value: number | null; symbolSize: number })[] {
  return values.map((value, index) => (!markAll && isolated(values, index) ? { value: round(value), symbolSize: SYMBOL_SIZE_PX } : round(value)));
}

/** One line per series, monthly. A null is a month with nothing to measure, drawn as a gap. */
export function lineChart(theme: ChartTheme, months: readonly string[], series: readonly Series[]): EChartsOption {
  const markAll = months.length <= MARKERS_UP_TO_MONTHS;
  return {
    ...frame(theme, months, series.length > 1),
    series: series.map((entry) => ({
      type: "line",
      name: entry.name,
      data: linePoints(entry.values, markAll),
      lineStyle: { width: LINE_WIDTH_PX },
      symbolSize: markAll ? SYMBOL_SIZE_PX : 0,
      // ECharts' default thins markers to match thinned axis labels, which would drop the marker of
      // an isolated month — the only thing that month draws.
      showAllSymbol: true,
      connectNulls: false,
    })),
  };
}

/** Stacked monthly bars, one segment per series, a surface gap between segments. */
export function stackedBarChart(theme: ChartTheme, months: readonly string[], series: readonly Series[]): EChartsOption {
  const last = series.length - 1;
  return {
    ...frame(theme, months, series.length > 1),
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, backgroundColor: theme.surface, borderColor: theme.grid, textStyle: { color: theme.text } },
    series: series.map((entry, index) => ({
      type: "bar",
      stack: "total",
      name: entry.name,
      data: [...entry.values],
      itemStyle: { borderColor: theme.surface, borderWidth: BAR_GAP_PX, borderRadius: index === last ? [BAR_RADIUS_PX, BAR_RADIUS_PX, 0, 0] : 0 },
    })),
  };
}

/** One bar per category, a single series, so a single colour. */
export function categoryBarChart(theme: ChartTheme, categories: readonly string[], values: readonly number[]): EChartsOption {
  const base = frame(theme, categories, false);
  return {
    ...base,
    tooltip: { trigger: "item", backgroundColor: theme.surface, borderColor: theme.grid, textStyle: { color: theme.text } },
    series: [
      {
        type: "bar",
        data: [...values],
        barMaxWidth: 48,
        itemStyle: { borderRadius: [BAR_RADIUS_PX, BAR_RADIUS_PX, 0, 0] },
        label: { show: true, position: "top", color: theme.text },
      },
    ],
  };
}

// Past five, reasons fold into "other": a stack of nine hues is not readable, and the small ones
// (perf / test / ci) are a sliver each.
export const SHOWN_REASONS: readonly ChangeReason[] = ["feat", "fix", "refactor", "docs", "chore"];

export const reasonSeries = (months: readonly InsightsMonth[], otherLabel: string): Series[] => [
  ...SHOWN_REASONS.map((reason) => ({ name: reason, values: months.map((month) => month.mergedByReason[reason]) })),
  {
    name: otherLabel,
    values: months.map((month) =>
      Object.entries(month.mergedByReason)
        .filter(([reason]) => !SHOWN_REASONS.some((shown) => shown === reason))
        .reduce((sum, [, count]) => sum + count, 0),
    ),
  },
];

export const SEVERITY_ORDER: readonly Severity[] = ["major", "normal", "minor", "unclassified"];

export const INSIGHT_RANGES = ["all", "months24", "months12"] as const;
export type InsightRange = (typeof INSIGHT_RANGES)[number];

const RANGE_MONTHS: Record<InsightRange, number | null> = { all: null, months24: 24, months12: 12 };

/** The trailing months a range keeps. */
export const monthsInRange = (months: readonly InsightsMonth[], range: InsightRange): InsightsMonth[] => {
  const count = RANGE_MONTHS[range];
  return count === null ? [...months] : months.slice(-count);
};

/** What a chart shows, as rows: the same numbers, for reading without the canvas. */
export interface ChartTable {
  /** The first column's heading; months when absent. */
  categoryHeading?: string;
  categories: readonly string[];
  series: readonly Series[];
}

export interface ChartTableRow {
  category: string;
  cells: string[];
}

/** One row per category, each series' value to one decimal; a month with nothing to measure is `empty`. */
export const tableRows = (table: ChartTable, empty: string): ChartTableRow[] =>
  table.categories.map((category, index) => ({
    category,
    cells: table.series.map((entry) => {
      const value = round(entry.values[index] ?? null);
      return value === null ? empty : String(value);
    }),
  }));
