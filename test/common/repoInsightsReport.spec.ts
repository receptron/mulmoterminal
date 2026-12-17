// @vitest-environment node
import { describe, it, expect } from "vitest";
import { emptyInsightsStore, type InsightsIssue, type InsightsPr, type InsightsStore } from "../../common/repoInsights";
import { buildInsightsReport, durationStats, monthRange } from "../../common/repoInsightsReport";

const issue = (over: Partial<InsightsIssue> & Pick<InsightsIssue, "number">): InsightsIssue => ({
  title: "feat: something",
  state: "OPEN",
  createdAt: "2026-01-10T00:00:00Z",
  closedAt: null,
  labels: [],
  mentionsRegression: false,
  ...over,
});

const pr = (over: Partial<InsightsPr> & Pick<InsightsPr, "number">): InsightsPr => ({
  title: "feat: something",
  state: "OPEN",
  createdAt: "2026-01-10T00:00:00Z",
  mergedAt: null,
  closedAt: null,
  author: "alice",
  labels: [],
  comments: 0,
  reviewThreads: 0,
  changesRequested: 0,
  closingIssues: [],
  mentionsRegression: false,
  ...over,
});

const storeOf = (issues: InsightsIssue[], prs: InsightsPr[]): InsightsStore => ({
  ...emptyInsightsStore("o/r"),
  issues: Object.fromEntries(issues.map((entry) => [String(entry.number), entry])),
  pullRequests: Object.fromEntries(prs.map((entry) => [String(entry.number), entry])),
});

describe("durationStats", () => {
  it("is empty for no values", () => expect(durationStats([])).toEqual({ count: 0, medianDays: null, p90Days: null }));
  it("takes the middle of an odd list and the mean of the two middles of an even one", () => {
    expect(durationStats([3, 1, 2]).medianDays).toBe(2);
    expect(durationStats([4, 1, 3, 2]).medianDays).toBe(2.5);
  });
  it("takes the nearest-rank 90th percentile", () => {
    expect(durationStats([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).p90Days).toBe(9);
    expect(durationStats([7]).p90Days).toBe(7);
  });
});

describe("monthRange", () => {
  it("fills every month across a year boundary", () => expect(monthRange("2025-11", "2026-02")).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]));
  it("is one month when the ends meet", () => expect(monthRange("2026-03", "2026-03")).toEqual(["2026-03"]));
  it("is empty when the ends are reversed", () => expect(monthRange("2026-03", "2026-01")).toEqual([]));
});

describe("buildInsightsReport", () => {
  it("has no months and zero totals for an empty store", () => {
    const report = buildInsightsReport(emptyInsightsStore("o/r"));
    expect(report.months).toEqual([]);
    expect(report.firstActivity).toBeNull();
    expect(report.totals.issues).toBe(0);
    expect(report.totals.prMergeTime).toEqual({ count: 0, medianDays: null, p90Days: null });
  });

  it("dates each count by its own event and leaves a quiet month as zeros", () => {
    const report = buildInsightsReport(
      storeOf(
        [issue({ number: 1, createdAt: "2026-01-05T00:00:00Z", closedAt: "2026-03-05T00:00:00Z" })],
        [pr({ number: 2, createdAt: "2026-01-20T00:00:00Z", mergedAt: "2026-01-22T00:00:00Z", closedAt: "2026-01-22T00:00:00Z" })],
      ),
    );
    expect(report.months.map((m) => m.month)).toEqual(["2026-01", "2026-02", "2026-03"]);
    const [jan, feb, mar] = report.months;
    expect([jan?.issuesOpened, jan?.issuesClosed, jan?.prsOpened, jan?.prsMerged]).toEqual([1, 0, 1, 1]);
    expect(feb?.issuesOpened).toBe(0);
    expect(feb?.prMergeTime.medianDays).toBeNull();
    expect(mar?.issuesClosed).toBe(1);
    expect(mar?.issueCloseTime.medianDays).toBe(59);
    expect(jan?.prMergeTime.medianDays).toBe(2);
    expect(report.firstActivity).toBe("2026-01-05T00:00:00Z");
  });

  it("counts PRs per closed issue over the issues that have one", () => {
    const closed = "2026-02-01T00:00:00Z";
    const report = buildInsightsReport(
      storeOf(
        [issue({ number: 1, closedAt: closed }), issue({ number: 2, closedAt: closed }), issue({ number: 3, closedAt: closed })],
        [
          pr({ number: 10, closingIssues: [1] }),
          pr({ number: 11, closingIssues: [1, 2] }),
          pr({ number: 12, closingIssues: [2] }),
          pr({ number: 13, closingIssues: [2] }),
        ],
      ),
    );
    expect(report.months.find((m) => m.month === "2026-02")?.prsPerClosedIssue).toBe(2.5);
  });

  it("averages review activity over merged PRs only, and sorts them by reason", () => {
    const merged = "2026-01-15T00:00:00Z";
    const report = buildInsightsReport(
      storeOf(
        [],
        [
          pr({ number: 1, title: "feat: a", mergedAt: merged, reviewThreads: 2, changesRequested: 1, comments: 4 }),
          pr({ number: 2, title: "fix: b", mergedAt: merged, reviewThreads: 4, changesRequested: 0, comments: 0 }),
          pr({ number: 3, title: "wip", reviewThreads: 100 }),
        ],
      ),
    );
    const [jan] = report.months;
    expect(jan?.reviewThreadsPerPr).toBe(3);
    expect(jan?.changesRequestedPerPr).toBe(0.5);
    expect(jan?.commentsPerPr).toBe(2);
    expect(jan?.mergedByReason.feat).toBe(1);
    expect(jan?.mergedByReason.fix).toBe(1);
    expect(report.totals.mergedByReason.other).toBe(0);
    expect(report.totals.openPrs).toBe(1);
  });

  it("counts a regression once when its fix closes its issue, and an unfixed one by the issue", () => {
    const report = buildInsightsReport(
      storeOf(
        [
          issue({ number: 1, title: "fix: broke", labels: ["regression"], createdAt: "2026-01-01T00:00:00Z" }),
          issue({ number: 2, title: "bug: broke again", mentionsRegression: true, createdAt: "2026-02-01T00:00:00Z" }),
          issue({ number: 3, title: "feat: x", mentionsRegression: true, createdAt: "2026-02-01T00:00:00Z" }),
        ],
        [pr({ number: 9, title: "fix: mend", mergedAt: "2026-01-03T00:00:00Z", closingIssues: [1], mentionsRegression: true })],
      ),
    );
    expect(report.totals.regressions).toBe(2);
    expect(report.months.map((m) => m.regressions)).toEqual([1, 1]);
    expect(report.totals.bugIssues).toBe(2);
    expect(report.totals.bugFixes).toBe(1);
  });

  it("sorts bug issues by their severity label", () => {
    const report = buildInsightsReport(
      storeOf(
        [
          issue({ number: 1, labels: ["bug", "major"] }),
          issue({ number: 2, labels: ["bug"] }),
          issue({ number: 3, title: "fix: x", labels: ["minor"] }),
          issue({ number: 4, labels: ["major"] }),
        ],
        [],
      ),
    );
    expect(report.totals.bugsBySeverity).toEqual({ major: 1, normal: 0, minor: 1, unclassified: 1 });
  });
});
