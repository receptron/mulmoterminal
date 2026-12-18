// What the insights dashboard shows, as data (#4124): the tiles and the charts for one report.
// Pure apart from the translator it is handed, so the choice of charts is testable without a DOM.
import type { EChartsOption } from "echarts";
import type { CiRate, DurationStats, InsightsMonth, InsightsReport, InsightsTotals } from "../../common/repoInsights";
import { categoryBarChart, lineChart, reasonSeries, SEVERITY_ORDER, stackedBarChart, type ChartTable, type ChartTheme, type Series } from "./insightsCharts";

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
  /** The same numbers as rows, for the chart's table view. */
  table: ChartTable;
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

export type ReportOrigin = Pick<InsightsReport, "deploySource" | "deployName" | "ciReadThrough">;

const PERCENT = 100;
const PERCENT_DECIMALS = 10;

/** The share of runs that failed, in percent to one decimal; null with no run to divide by. */
export const failurePercent = (rate: CiRate): number | null =>
  rate.runs === 0 ? null : Math.round((rate.failures * PERCENT * PERCENT_DECIMALS) / rate.runs) / PERCENT_DECIMALS;

const ciTile = (t: Translate, key: string, rate: CiRate, origin: ReportOrigin): InsightsTileData => {
  const percent = failurePercent(rate);
  const day = origin.ciReadThrough;
  return {
    key,
    label: t(`repoInsights.tiles.${key}`),
    value: day !== null && percent !== null ? t("repoInsights.ci.percent", { value: percent }) : t("repoInsights.none"),
    detail: day === null ? t("repoInsights.ci.unread") : t("repoInsights.ci.ofRuns", { failures: rate.failures, runs: rate.runs, day }),
  };
};

/** Which source the deploy count came from, as the tile says it. */
export function deployDetail(t: Translate, origin: ReportOrigin): string {
  if (origin.deploySource === null) return t("repoInsights.deploys.unread");
  if (origin.deploySource === "npm") return t("repoInsights.deploys.npm", { name: origin.deployName ?? "" });
  return t(`repoInsights.deploys.${origin.deploySource}`);
}

export function insightsTiles(t: Translate, totals: InsightsTotals, origin: ReportOrigin): InsightsTileData[] {
  const k = (key: string): string => `repoInsights.tiles.${key}`;
  return [
    { key: "issues", label: t(k("issues")), value: String(totals.issues), detail: t(k("openIssues"), { count: totals.openIssues }) },
    { key: "prs", label: t(k("prs")), value: String(totals.pullRequests), detail: t(k("merged"), { count: totals.mergedPrs }) },
    { key: "issueClose", label: t(k("issueClose")), value: days(t, totals.issueCloseTime.medianDays), detail: medianDetail(t, totals.issueCloseTime) },
    { key: "prMerge", label: t(k("prMerge")), value: days(t, totals.prMergeTime.medianDays), detail: medianDetail(t, totals.prMergeTime) },
    { key: "bugs", label: t(k("bugs")), value: String(totals.bugIssues), detail: t(k("bugFixes"), { count: totals.bugFixes }) },
    { key: "regressions", label: t(k("regressions")), value: String(totals.regressions), detail: t("repoInsights.estimate") },
    {
      key: "deploys",
      label: t(k("deploys")),
      value: origin.deploySource === null ? t("repoInsights.none") : String(totals.deploys),
      detail: deployDetail(t, origin),
    },
    ciTile(t, "ciDefaultBranch", totals.ciDefaultBranch, origin),
    ciTile(t, "ciPullRequests", totals.ciPullRequests, origin),
  ];
}

const s = (t: Translate, key: string): string => t(`repoInsights.series.${key}`);

interface ChartSpec {
  key: string;
  title: string;
  labels: string[];
  series: Series[];
  note?: string;
}

const withNote = (chart: Omit<InsightsChartData, "note">, note: string | undefined): InsightsChartData => (note === undefined ? chart : { ...chart, note });

const lineData = (theme: ChartTheme, spec: ChartSpec): InsightsChartData =>
  withNote(
    { key: spec.key, title: spec.title, option: lineChart(theme, spec.labels, spec.series), table: { categories: spec.labels, series: spec.series } },
    spec.note,
  );

const flowCharts = (t: Translate, theme: ChartTheme, labels: string[], months: InsightsMonth[]): InsightsChartData[] => [
  lineData(theme, {
    key: "issues",
    title: t("repoInsights.charts.issues"),
    labels,
    series: [
      { name: s(t, "opened"), values: months.map((m) => m.issuesOpened) },
      { name: s(t, "closed"), values: months.map((m) => m.issuesClosed) },
    ],
  }),
  lineData(theme, {
    key: "prs",
    title: t("repoInsights.charts.prs"),
    labels,
    series: [
      { name: s(t, "opened"), values: months.map((m) => m.prsOpened) },
      { name: s(t, "merged"), values: months.map((m) => m.prsMerged) },
    ],
  }),
];

const durationChart = (t: Translate, theme: ChartTheme, key: string, labels: string[], stats: DurationStats[]): InsightsChartData => {
  const unit = durationUnit(stats);
  const scaled = (value: number | null): number | null => (value === null ? null : inUnit(value, unit));
  return lineData(theme, {
    key,
    title: t(`repoInsights.charts.${key}`, { unit: t(`repoInsights.unit.${unit}`) }),
    labels,
    series: [
      { name: s(t, "median"), values: stats.map((stat) => scaled(stat.medianDays)) },
      { name: s(t, "p90"), values: stats.map((stat) => scaled(stat.p90Days)) },
    ],
  });
};

const reviewCharts = (t: Translate, theme: ChartTheme, labels: string[], months: InsightsMonth[]): InsightsChartData[] => [
  lineData(theme, {
    key: "reviews",
    title: t("repoInsights.charts.reviews"),
    labels,
    series: [
      { name: s(t, "reviewThreads"), values: months.map((m) => m.reviewThreadsPerPr) },
      { name: s(t, "changesRequested"), values: months.map((m) => m.changesRequestedPerPr) },
      { name: s(t, "comments"), values: months.map((m) => m.commentsPerPr) },
    ],
  }),
  lineData(theme, {
    key: "prsPerIssue",
    title: t("repoInsights.charts.prsPerIssue"),
    labels,
    series: [{ name: s(t, "prsPerIssue"), values: months.map((m) => m.prsPerClosedIssue) }],
  }),
];

const reasonChart = (t: Translate, theme: ChartTheme, labels: string[], months: InsightsMonth[]): InsightsChartData => {
  const series = reasonSeries(months, s(t, "other"));
  return { key: "reasons", title: t("repoInsights.charts.reasons"), option: stackedBarChart(theme, labels, series), table: { categories: labels, series } };
};

// Lifetime totals, whatever period is chosen: the monthly figures carry no severity.
const severityChart = (t: Translate, theme: ChartTheme, totals: InsightsTotals): InsightsChartData => {
  const title = t("repoInsights.charts.severity");
  const categories = SEVERITY_ORDER.map((severity) => t(`repoInsights.severity.${severity}`));
  const values = SEVERITY_ORDER.map((severity) => totals.bugsBySeverity[severity]);
  return {
    key: "severity",
    title,
    option: categoryBarChart(theme, categories, values),
    table: { categoryHeading: t("repoInsights.table.severity"), categories, series: [{ name: title, values }] },
  };
};

const bugCharts = (t: Translate, theme: ChartTheme, labels: string[], months: InsightsMonth[], totals: InsightsTotals): InsightsChartData[] => [
  lineData(theme, {
    key: "bugs",
    title: t("repoInsights.charts.bugs"),
    note: t("repoInsights.rules"),
    labels,
    series: [
      { name: s(t, "bugIssues"), values: months.map((m) => m.bugIssuesOpened) },
      { name: s(t, "bugFixes"), values: months.map((m) => m.bugFixesMerged) },
      { name: s(t, "regressions"), values: months.map((m) => m.regressions) },
    ],
  }),
  severityChart(t, theme, totals),
];

const deployChart = (t: Translate, theme: ChartTheme, labels: string[], months: InsightsMonth[]): InsightsChartData => {
  const series = [{ name: s(t, "deploys"), values: months.map((m) => m.deploys) }];
  return {
    key: "deploys",
    title: t("repoInsights.charts.deploys"),
    option: stackedBarChart(theme, labels, series),
    table: { categories: labels, series },
    note: t("repoInsights.deploys.rule"),
  };
};

const ciChart = (t: Translate, theme: ChartTheme, labels: string[], months: InsightsMonth[], readThrough: string): InsightsChartData =>
  lineData(theme, {
    key: "ci",
    title: t("repoInsights.charts.ci"),
    note: t("repoInsights.ci.rule", { day: readThrough }),
    labels,
    series: [
      { name: s(t, "ciDefaultBranch"), values: months.map((m) => failurePercent(m.ciDefaultBranch)) },
      { name: s(t, "ciPullRequests"), values: months.map((m) => failurePercent(m.ciPullRequests)) },
    ],
  });

// No deploy or CI chart before a sync read them: every month would read as a measured zero.
export function insightsCharts(t: Translate, theme: ChartTheme, months: InsightsMonth[], totals: InsightsTotals, origin: ReportOrigin): InsightsChartData[] {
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
    reasonChart(t, theme, labels, months),
    ...bugCharts(t, theme, labels, months, totals),
    ...(origin.deploySource === null ? [] : [deployChart(t, theme, labels, months)]),
    ...(origin.ciReadThrough === null ? [] : [ciChart(t, theme, labels, months, origin.ciReadThrough)]),
  ];
}
