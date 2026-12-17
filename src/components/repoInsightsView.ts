// What the insights dashboard shows, as data (#4124): the tiles and the charts for one report.
// Pure apart from the translator it is handed, so the choice of charts is testable without a DOM.
import type { EChartsOption } from "echarts";
import type { DurationStats, InsightsMonth, InsightsTotals } from "../../common/repoInsights";
import { categoryBarChart, lineChart, reasonSeries, SEVERITY_ORDER, stackedBarChart, type ChartTheme } from "./insightsCharts";

export type Translate = (key: string, values?: Record<string, unknown>) => string;

export interface InsightsTileData {
  key: string;
  label: string;
  value: string;
  detail?: string;
}

export interface InsightsChartData {
  key: string;
  title: string;
  option: EChartsOption;
  note?: string;
}

const DECIMALS = 1;
const HOURS_PER_DAY = 24;
// Below this many days the 90th percentile is read in hours: on a repo that merges in minutes,
// a days axis rounds every month to 0.0.
const HOURS_BELOW_DAYS = 2;

export type DurationUnit = "hours" | "days";

/** Hours when even the slow end is short, so the values do not all round to zero. */
export function durationUnit(stats: readonly DurationStats[]): DurationUnit {
  const slowest = stats.reduce((max, stat) => Math.max(max, stat.p90Days ?? 0), 0);
  return slowest < HOURS_BELOW_DAYS ? "hours" : "days";
}

const inUnit = (value: number, unit: DurationUnit): number => (unit === "hours" ? value * HOURS_PER_DAY : value);

const days = (t: Translate, value: number | null): string => {
  if (value === null) return t("repoInsights.none");
  const unit: DurationUnit = value < 1 ? "hours" : "days";
  return t(`repoInsights.${unit}`, { value: inUnit(value, unit).toFixed(DECIMALS) });
};

const medianDetail = (t: Translate, stats: DurationStats): string =>
  `${t("repoInsights.tiles.median")} · ${t("repoInsights.series.p90")} ${days(t, stats.p90Days)}`;

export function insightsTiles(t: Translate, totals: InsightsTotals): InsightsTileData[] {
  const k = (key: string): string => `repoInsights.tiles.${key}`;
  return [
    { key: "issues", label: t(k("issues")), value: String(totals.issues), detail: t(k("openIssues"), { count: totals.openIssues }) },
    { key: "prs", label: t(k("prs")), value: String(totals.pullRequests), detail: t(k("merged"), { count: totals.mergedPrs }) },
    { key: "issueClose", label: t(k("issueClose")), value: days(t, totals.issueCloseTime.medianDays), detail: medianDetail(t, totals.issueCloseTime) },
    { key: "prMerge", label: t(k("prMerge")), value: days(t, totals.prMergeTime.medianDays), detail: medianDetail(t, totals.prMergeTime) },
    { key: "bugs", label: t(k("bugs")), value: String(totals.bugIssues), detail: t(k("bugFixes"), { count: totals.bugFixes }) },
    { key: "regressions", label: t(k("regressions")), value: String(totals.regressions), detail: t("repoInsights.estimate") },
  ];
}

const s = (t: Translate, key: string): string => t(`repoInsights.series.${key}`);

const flowCharts = (t: Translate, theme: ChartTheme, labels: string[], months: InsightsMonth[]): InsightsChartData[] => [
  {
    key: "issues",
    title: t("repoInsights.charts.issues"),
    option: lineChart(theme, labels, [
      { name: s(t, "opened"), values: months.map((m) => m.issuesOpened) },
      { name: s(t, "closed"), values: months.map((m) => m.issuesClosed) },
    ]),
  },
  {
    key: "prs",
    title: t("repoInsights.charts.prs"),
    option: lineChart(theme, labels, [
      { name: s(t, "opened"), values: months.map((m) => m.prsOpened) },
      { name: s(t, "merged"), values: months.map((m) => m.prsMerged) },
    ]),
  },
];

const durationChart = (t: Translate, theme: ChartTheme, key: string, labels: string[], stats: DurationStats[]): InsightsChartData => {
  const unit = durationUnit(stats);
  const scaled = (value: number | null): number | null => (value === null ? null : inUnit(value, unit));
  return {
    key,
    title: t(`repoInsights.charts.${key}`, { unit: t(`repoInsights.unit.${unit}`) }),
    option: lineChart(theme, labels, [
      { name: s(t, "median"), values: stats.map((stat) => scaled(stat.medianDays)) },
      { name: s(t, "p90"), values: stats.map((stat) => scaled(stat.p90Days)) },
    ]),
  };
};

const reviewCharts = (t: Translate, theme: ChartTheme, labels: string[], months: InsightsMonth[]): InsightsChartData[] => [
  {
    key: "reviews",
    title: t("repoInsights.charts.reviews"),
    option: lineChart(theme, labels, [
      { name: s(t, "reviewThreads"), values: months.map((m) => m.reviewThreadsPerPr) },
      { name: s(t, "changesRequested"), values: months.map((m) => m.changesRequestedPerPr) },
      { name: s(t, "comments"), values: months.map((m) => m.commentsPerPr) },
    ]),
  },
  {
    key: "prsPerIssue",
    title: t("repoInsights.charts.prsPerIssue"),
    option: lineChart(theme, labels, [{ name: s(t, "prsPerIssue"), values: months.map((m) => m.prsPerClosedIssue) }]),
  },
];

const bugCharts = (t: Translate, theme: ChartTheme, labels: string[], months: InsightsMonth[], totals: InsightsTotals): InsightsChartData[] => [
  {
    key: "bugs",
    title: t("repoInsights.charts.bugs"),
    note: t("repoInsights.rules"),
    option: lineChart(theme, labels, [
      { name: s(t, "bugIssues"), values: months.map((m) => m.bugIssuesOpened) },
      { name: s(t, "bugFixes"), values: months.map((m) => m.bugFixesMerged) },
      { name: s(t, "regressions"), values: months.map((m) => m.regressions) },
    ]),
  },
  {
    key: "severity",
    title: t("repoInsights.charts.severity"),
    option: categoryBarChart(
      theme,
      SEVERITY_ORDER.map((severity) => t(`repoInsights.severity.${severity}`)),
      SEVERITY_ORDER.map((severity) => totals.bugsBySeverity[severity]),
    ),
  },
];

export function insightsCharts(t: Translate, theme: ChartTheme, months: InsightsMonth[], totals: InsightsTotals): InsightsChartData[] {
  const labels = months.map((month) => month.month);
  return [
    ...flowCharts(t, theme, labels, months),
    durationChart(
      t,
      theme,
      "issueClose",
      labels,
      months.map((m) => m.issueCloseTime),
    ),
    durationChart(
      t,
      theme,
      "prMerge",
      labels,
      months.map((m) => m.prMergeTime),
    ),
    ...reviewCharts(t, theme, labels, months),
    { key: "reasons", title: t("repoInsights.charts.reasons"), option: stackedBarChart(theme, labels, reasonSeries(months, s(t, "other"))) },
    ...bugCharts(t, theme, labels, months, totals),
  ];
}
