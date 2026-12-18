import { describe, it, expect } from "vitest";
import { emptyInsightsStore, type InsightsMonth } from "../../common/repoInsights";
import { buildInsightsReport } from "../../common/repoInsightsReport";
import {
  chartThemeOf,
  lineChart,
  linePoints,
  monthsInRange,
  reasonSeries,
  SERIES_DARK,
  SERIES_LIGHT,
  stackedBarChart,
  tableRows,
} from "../../src/components/insightsCharts";
import { durationUnit, failurePercent, insightsCharts, insightsTiles, type ReportOrigin, type Translate } from "../../src/components/repoInsightsView";
import { THEME_VAR_KEYS, type ThemeVars } from "../../common/themeVars";

const READ: ReportOrigin = { deploySource: "tags", deployName: null, ciReadThrough: "2026-02-28" };

const month = (key: string, over: Partial<InsightsMonth> = {}): InsightsMonth => ({
  month: key,
  issuesOpened: 0,
  issuesClosed: 0,
  prsOpened: 0,
  prsMerged: 0,
  issueCloseTime: { count: 0, medianDays: null, p90Days: null },
  prMergeTime: { count: 0, medianDays: null, p90Days: null },
  prsPerClosedIssue: null,
  reviewThreadsPerPr: null,
  changesRequestedPerPr: null,
  commentsPerPr: null,
  mergedByReason: { feat: 0, fix: 0, refactor: 0, docs: 0, chore: 0, perf: 0, test: 0, ci: 0, other: 0 },
  deploys: 0,
  ciDefaultBranch: { runs: 0, failures: 0 },
  ciPullRequests: { runs: 0, failures: 0 },
  bugIssuesOpened: 0,
  bugFixesMerged: 0,
  regressions: 0,
  ...over,
});

const theme = chartThemeOf(null);
const keyOnly: Translate = (key) => key;

const isThemeVars = (value: Record<string, string>): value is ThemeVars => THEME_VAR_KEYS.every((key) => typeof value[key] === "string");

function varsOn(surface: string): ThemeVars {
  const vars: Record<string, string> = { ...Object.fromEntries(THEME_VAR_KEYS.map((key) => [key, "#808080"])), "--bg-base": surface, "--text": "#010101" };
  if (!isThemeVars(vars)) throw new Error("incomplete theme vars");
  return vars;
}

describe("chartThemeOf", () => {
  it("steps the palette for the surface and takes the theme's own ink", () => {
    expect(chartThemeOf(varsOn("#f4f6fb")).series).toEqual(SERIES_LIGHT);
    expect(chartThemeOf(varsOn("#1a1a2e")).series).toEqual(SERIES_DARK);
    expect(chartThemeOf(varsOn("#1a1a2e")).text).toBe("#010101");
  });
});

describe("reasonSeries", () => {
  it("shows the five common reasons and folds the rest into one series", () => {
    const series = reasonSeries(
      [month("2026-01", { mergedByReason: { feat: 3, fix: 2, refactor: 1, docs: 0, chore: 0, perf: 1, test: 2, ci: 1, other: 4 } })],
      "Other",
    );
    expect(series.map((entry) => entry.name)).toEqual(["feat", "fix", "refactor", "docs", "chore", "Other"]);
    expect(series.map((entry) => entry.values[0])).toEqual([3, 2, 1, 0, 0, 8]);
  });
});

describe("monthsInRange", () => {
  const months = Array.from({ length: 30 }, (_, index) => month(`m${String(index)}`));
  it("keeps all, or the trailing months", () => {
    expect(monthsInRange(months, "all")).toHaveLength(30);
    expect(monthsInRange(months, "months12").map((m) => m.month)[0]).toBe("m18");
    expect(monthsInRange(months.slice(0, 5), "months24")).toHaveLength(5);
    const trailing24 = monthsInRange(months, "months24").map((m) => m.month);
    expect([trailing24[0], trailing24.at(-1)]).toEqual(["m6", "m29"]);
  });
});

describe("chart options", () => {
  it("draws a null month as a gap and rounds to one decimal", () => {
    const option = lineChart(theme, ["a", "b"], [{ name: "x", values: [1.26, null] }]);
    expect(option.series).toMatchObject([{ type: "line", data: [1.3, null], connectNulls: false }]);
    expect(option.legend).toEqual({ show: false });
  });

  it("gives a stack a legend and rounds only its top segment", () => {
    const option = stackedBarChart(
      theme,
      ["a"],
      [
        { name: "x", values: [1] },
        { name: "y", values: [2] },
      ],
    );
    expect(option.legend).toMatchObject({ top: 0 });
    expect(option.series).toMatchObject([
      { stack: "total", itemStyle: { borderRadius: 0 } },
      { stack: "total", itemStyle: { borderRadius: [4, 4, 0, 0] } },
    ]);
  });
});

describe("repoInsightsView", () => {
  it("builds every tile and chart for an empty report without throwing", () => {
    const report = buildInsightsReport(emptyInsightsStore("o/r"), new Date("2026-01-15T00:00:00Z"));
    expect(insightsTiles(keyOnly, report.totals, report).map((tile) => tile.key)).toEqual([
      "issues",
      "prs",
      "issueClose",
      "prMerge",
      "bugs",
      "regressions",
      "deploys",
      "ciDefaultBranch",
      "ciPullRequests",
    ]);
    expect(insightsCharts(keyOnly, theme, [], report.totals, READ).map((chart) => chart.key)).toEqual([
      "issues",
      "prs",
      "issueClose",
      "prMerge",
      "reviews",
      "prsPerIssue",
      "reasons",
      "bugs",
      "severity",
      "deploys",
      "ci",
    ]);
  });

  it("names a time with no measurement as none", () => {
    const report = buildInsightsReport(emptyInsightsStore("o/r"), new Date("2026-01-15T00:00:00Z"));
    expect(insightsTiles(keyOnly, report.totals, report).find((tile) => tile.key === "prMerge")?.value).toBe("repoInsights.none");
  });

  it("gives each CI line's failure rate, and none before a sync read the runs", () => {
    const totals = buildInsightsReport(emptyInsightsStore("o/r"), new Date("2026-01-15T00:00:00Z")).totals;
    const rated = { ...totals, ciDefaultBranch: { runs: 3, failures: 1 }, ciPullRequests: { runs: 0, failures: 0 } };
    const tile = (origin: ReportOrigin, key: string) => insightsTiles(keyOnly, rated, origin).find((entry) => entry.key === key);
    expect(tile(READ, "ciDefaultBranch")).toMatchObject({ value: "repoInsights.ci.percent", detail: "repoInsights.ci.ofRuns" });
    expect(tile(READ, "ciPullRequests")).toMatchObject({ value: "repoInsights.none", detail: "repoInsights.ci.ofRuns" });
    expect(tile({ ...READ, ciReadThrough: null }, "ciDefaultBranch")).toMatchObject({ value: "repoInsights.none", detail: "repoInsights.ci.unread" });
  });

  it("puts the counts, the rate and the day read through into the CI tile's text", () => {
    const said: { key: string; values: Record<string, unknown> | undefined }[] = [];
    const recording: Translate = (key, values) => {
      said.push({ key, values });
      return key;
    };
    const totals = buildInsightsReport(emptyInsightsStore("o/r"), new Date("2026-01-15T00:00:00Z")).totals;
    insightsTiles(recording, { ...totals, ciDefaultBranch: { runs: 8, failures: 2 } }, READ);
    const ofRuns = said.filter((entry) => entry.key === "repoInsights.ci.ofRuns");
    expect(ofRuns[0]?.values).toEqual({ failures: 2, runs: 8, day: "2026-02-28" });
    expect(said.find((entry) => entry.key === "repoInsights.ci.percent")?.values).toEqual({ value: 25 });
    said.length = 0;
    insightsCharts(recording, theme, [month("2026-01")], totals, READ);
    expect(said.find((entry) => entry.key === "repoInsights.ci.rule")?.values).toEqual({ day: "2026-02-28" });
  });

  it("rounds a failure rate to one decimal, and has none without a run", () => {
    expect(failurePercent({ runs: 3, failures: 1 })).toBeCloseTo(33.3, 5);
    expect(failurePercent({ runs: 8, failures: 8 })).toBe(100);
    expect(failurePercent({ runs: 80, failures: 23 })).toBeCloseTo(28.8, 5);
    expect(failurePercent({ runs: 7, failures: 0 })).toBe(0);
    expect(failurePercent({ runs: 0, failures: 0 })).toBeNull();
  });

  it("charts the two CI lines per month once the runs were read, a month without runs as a gap", () => {
    const months = [month("2026-01", { ciDefaultBranch: { runs: 4, failures: 1 }, ciPullRequests: { runs: 10, failures: 3 } }), month("2026-02")];
    const totals = buildInsightsReport(emptyInsightsStore("o/r"), new Date("2026-02-15T00:00:00Z")).totals;
    const chart = insightsCharts(keyOnly, theme, months, totals, READ).find((entry) => entry.key === "ci");
    expect(chart?.table.series.map((line) => line.values)).toEqual([
      [25, null],
      [30, null],
    ]);
    expect(insightsCharts(keyOnly, theme, months, totals, { ...READ, ciReadThrough: null }).map((entry) => entry.key)).not.toContain("ci");
  });

  it("says where the deploy count came from, and shows none before a sync looked", () => {
    const totals = buildInsightsReport(emptyInsightsStore("o/r"), new Date("2026-01-15T00:00:00Z")).totals;
    const tile = (deploySource: ReportOrigin["deploySource"], deployName: string | null) =>
      insightsTiles(keyOnly, { ...totals, deploys: 3 }, { ...READ, deploySource, deployName }).find((entry) => entry.key === "deploys");
    expect(tile(null, null)).toMatchObject({ value: "repoInsights.none", detail: "repoInsights.deploys.unread" });
    expect(tile("npm", "pkg")).toMatchObject({ value: "3", detail: "repoInsights.deploys.npm" });
    expect(tile("releases", null)?.detail).toBe("repoInsights.deploys.releases");
    expect(tile("none", null)).toMatchObject({ value: "3", detail: "repoInsights.deploys.none" });
  });

  it("charts deploys per month with the counting rule as its note, a measured zero included", () => {
    const report = buildInsightsReport(emptyInsightsStore("o/r"), new Date("2026-01-15T00:00:00Z"));
    const months = [month("2026-01", { deploys: 4 }), month("2026-02")];
    const chart = insightsCharts(keyOnly, theme, months, report.totals, READ).find((entry) => entry.key === "deploys");
    expect(chart?.table.series).toEqual([{ name: "repoInsights.series.deploys", values: [4, 0] }]);
    expect(chart?.note).toBe("repoInsights.deploys.rule");
    const nothingFound = insightsCharts(keyOnly, theme, [month("2026-01"), month("2026-02")], report.totals, {
      ...READ,
      deploySource: "none",
      deployName: null,
    });
    expect(nothingFound.find((entry) => entry.key === "deploys")?.table.series[0]?.values).toEqual([0, 0]);
  });

  it("draws no deploy chart before a sync looked for deploys", () => {
    const report = buildInsightsReport(emptyInsightsStore("o/r"), new Date("2026-01-15T00:00:00Z"));
    const charts = insightsCharts(keyOnly, theme, [month("2026-01")], report.totals, { ...READ, deploySource: null, deployName: null });
    expect(charts.map((chart) => chart.key)).not.toContain("deploys");
  });
});

describe("durationUnit", () => {
  const stat = (p90Days: number | null) => ({ count: 1, medianDays: p90Days, p90Days });
  it("reads short durations in hours and long ones in days", () => {
    expect(durationUnit([stat(0.1), stat(1.9)])).toBe("hours");
    expect(durationUnit([stat(0.1), stat(2)])).toBe("days");
    expect(durationUnit([])).toBe("hours");
    expect(durationUnit([stat(null)])).toBe("hours");
  });

  it("scales the chart and names the unit in its title", () => {
    const months = [month("2026-01", { prMergeTime: { count: 2, medianDays: 0.5, p90Days: 1 } })];
    const chart = insightsCharts(
      (key, values) => `${key}${values ? JSON.stringify(values) : ""}`,
      theme,
      months,
      buildInsightsReport(emptyInsightsStore("o/r"), new Date("2026-01-15T00:00:00Z")).totals,
      READ,
    ).find((entry) => entry.key === "prMerge");
    expect(chart?.title).toContain("repoInsights.unit.hours");
    expect(chart?.option.series).toMatchObject([{ data: [12] }, { data: [24] }]);
  });
});

describe("linePoints", () => {
  // Past two years the markers are off, and a month with no neighbour has no segment either: it
  // would draw nothing although it is a real measurement.
  it("gives an isolated value its own marker when the markers are off", () => {
    expect(linePoints([null, 2, null, 3, 4, null], false)).toEqual([null, { value: 2, symbolSize: 8 }, null, 3, 4, null]);
    expect(linePoints([5], false)).toEqual([{ value: 5, symbolSize: 8 }]);
  });

  it("leaves every value plain when the markers are on", () => expect(linePoints([null, 2.04, null], true)).toEqual([null, 2, null]));

  it("turns the markers off past two years", () => {
    const labels = Array.from({ length: 25 }, (_, index) => `m${String(index)}`);
    expect(lineChart(theme, labels, [{ name: "a", values: labels.map(() => 1) }]).series).toMatchObject([{ symbolSize: 0 }]);
    expect(lineChart(theme, labels.slice(1), [{ name: "a", values: labels.slice(1).map(() => 1) }]).series).toMatchObject([{ symbolSize: 8 }]);
  });

  // ECharts thins markers along with thinned axis labels unless told not to; an isolated month
  // has nothing else to draw.
  it("shows every marker it sized, whatever the axis thins", () => {
    expect(lineChart(theme, ["a", "b"], [{ name: "a", values: [1, null] }]).series).toMatchObject([{ showAllSymbol: true }]);
  });
});

describe("tableRows", () => {
  it("lays the same numbers out as one row per category", () =>
    expect(
      tableRows(
        {
          categories: ["2026-01", "2026-02"],
          series: [
            { name: "a", values: [1.25, null] },
            { name: "b", values: [3] },
          ],
        },
        "-",
      ),
    ).toEqual([
      { category: "2026-01", cells: ["1.3", "3"] },
      { category: "2026-02", cells: ["-", "-"] },
    ]));

  it("comes with every chart the dashboard draws", () => {
    const months = [month("2026-01", { issuesOpened: 4 })];
    const charts = insightsCharts(keyOnly, theme, months, buildInsightsReport(emptyInsightsStore("o/r"), new Date("2026-01-15T00:00:00Z")).totals, READ);
    charts.forEach((chart) => expect(chart.table.series.length).toBeGreaterThan(0));
    expect(charts.find((chart) => chart.key === "issues")?.table).toEqual({
      categories: ["2026-01"],
      series: [
        { name: "repoInsights.series.opened", values: [4] },
        { name: "repoInsights.series.closed", values: [0] },
      ],
    }); // The severity rows are categories, not periods, and their heading says so.
    expect(charts.find((chart) => chart.key === "severity")?.table.categoryHeading).toBe("repoInsights.table.severity");
    expect(charts.find((chart) => chart.key === "issues")?.table.categoryHeading).toBeUndefined();
  });
});
