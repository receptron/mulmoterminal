import { describe, it, expect } from "vitest";
import { emptyInsightsStore, type InsightsMonth } from "../../common/repoInsights";
import { buildInsightsReport } from "../../common/repoInsightsReport";
import { chartThemeOf, lineChart, monthsInRange, reasonSeries, SERIES_DARK, SERIES_LIGHT, stackedBarChart } from "../../src/components/insightsCharts";
import { durationUnit, insightsCharts, insightsTiles, type Translate } from "../../src/components/repoInsightsView";
import { THEME_VAR_KEYS, type ThemeVars } from "../../common/themeVars";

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
    const report = buildInsightsReport(emptyInsightsStore("o/r"));
    expect(insightsTiles(keyOnly, report.totals).map((tile) => tile.key)).toEqual(["issues", "prs", "issueClose", "prMerge", "bugs", "regressions"]);
    expect(insightsCharts(keyOnly, theme, [], report.totals).map((chart) => chart.key)).toEqual([
      "issues",
      "prs",
      "issueClose",
      "prMerge",
      "reviews",
      "prsPerIssue",
      "reasons",
      "bugs",
      "severity",
    ]);
  });

  it("names a time with no measurement as none", () => {
    const report = buildInsightsReport(emptyInsightsStore("o/r"));
    expect(insightsTiles(keyOnly, report.totals).find((tile) => tile.key === "prMerge")?.value).toBe("repoInsights.none");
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
      buildInsightsReport(emptyInsightsStore("o/r")).totals,
    ).find((entry) => entry.key === "prMerge");
    expect(chart?.title).toContain("repoInsights.unit.hours");
    expect(chart?.option.series).toMatchObject([{ data: [12] }, { data: [24] }]);
  });
});
