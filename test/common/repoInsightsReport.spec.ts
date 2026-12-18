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
  truncated: false,
  ...over,
});

const pr = (over: Partial<InsightsPr> & Pick<InsightsPr, "number">): InsightsPr => ({
  title: "feat: something",
  state: "OPEN",
  createdAt: "2026-01-10T00:00:00Z",
  mergedAt: null,
  closedAt: null,
  labels: [],
  comments: 0,
  reviewThreads: 0,
  changesRequested: 0,
  closingIssues: [],
  mentionsRegression: false,
  truncated: false,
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

// The clock the report is built at. Its month is the last one the report covers.
const NOW = new Date("2026-02-15T00:00:00Z");

describe("buildInsightsReport", () => {
  it("has no months and zero totals for an empty store", () => {
    const report = buildInsightsReport(emptyInsightsStore("o/r"), NOW);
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
      NOW,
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

  // "…00.500Z" sorts before "…00Z" as text; the earliest moment is the one that counts.
  it("finds the first activity by instant, whatever the timestamps' precision", () => {
    const store: InsightsStore = {
      ...emptyInsightsStore("o/r"),
      issues: { "1": issue({ number: 1, createdAt: "2026-01-05T00:00:00.500Z" }), "2": issue({ number: 2, createdAt: "2026-01-05T00:00:00Z" }) },
    };
    expect(buildInsightsReport(store, new Date("2026-02-01T00:00:00Z")).firstActivity).toBe("2026-01-05T00:00:00Z");
  });

  // An open or abandoned PR resolved nothing, and an issue no merged PR names is not in the mean.
  it("counts merged PRs per closed issue, over the issues one names", () => {
    const closed = "2026-02-01T00:00:00Z";
    const merged = "2026-01-30T00:00:00Z";
    const report = buildInsightsReport(
      storeOf(
        [issue({ number: 1, closedAt: closed }), issue({ number: 2, closedAt: closed }), issue({ number: 3, closedAt: closed })],
        [
          pr({ number: 10, mergedAt: merged, closingIssues: [1] }),
          pr({ number: 11, mergedAt: merged, closingIssues: [1, 2] }),
          pr({ number: 12, mergedAt: merged, closingIssues: [2] }),
          pr({ number: 13, state: "OPEN", closingIssues: [2] }),
          pr({ number: 14, state: "CLOSED", closedAt: closed, closingIssues: [2, 3] }),
        ],
      ),
      NOW,
    );
    expect(report.months.find((m) => m.month === "2026-02")?.prsPerClosedIssue).toBe(2);
  });

  // A trailing window ("last 12 months") is taken off the end, so the end has to be now.
  it("runs its months through the month it is built in, past the last activity", () => {
    const report = buildInsightsReport(storeOf([issue({ number: 1, createdAt: "2025-11-03T00:00:00Z" })], []), NOW);
    expect(report.months.map((m) => m.month)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(report.months.at(-1)?.issuesOpened).toBe(0);
  });

  it("still reaches activity dated after the clock", () => {
    const report = buildInsightsReport(storeOf([issue({ number: 1, createdAt: "2026-04-01T00:00:00Z" })], []), NOW);
    expect(report.months.map((m) => m.month)).toEqual(["2026-04"]);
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
      NOW,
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
      NOW,
    );
    expect(report.totals.regressions).toBe(2);
    expect(report.months.map((m) => m.regressions)).toEqual([1, 1]);
    expect(report.totals.bugIssues).toBe(2);
    expect(report.totals.bugFixes).toBe(1);
  });

  // The issue says it is a regression; the fix closing it does not, and the issue is no bug by its
  // own title or labels. The fix is the regression event, in the month it merged.
  it("counts a fix as a regression when the issue it closes says so", () => {
    const report = buildInsightsReport(
      storeOf(
        [issue({ number: 1, title: "Crash", mentionsRegression: true, createdAt: "2026-01-01T00:00:00Z", closedAt: "2026-02-02T00:00:00Z" })],
        [pr({ number: 9, title: "fix: crash", createdAt: "2026-02-01T00:00:00Z", mergedAt: "2026-02-02T00:00:00Z", closingIssues: [1] })],
      ),
      NOW,
    );
    expect(report.totals.regressions).toBe(1);
    expect(report.months.map((m) => m.regressions)).toEqual([0, 1]);
  });

  // Only a MERGED FIX inherits, and only from an issue that says so. The issues are no bugs by title
  // or label, so each PR alone decides whether a regression is counted.
  it.each([
    ["a merged non-fix closing an evidenced issue", { title: "feat: crash", mergedAt: "2026-02-02T00:00:00Z" }, true],
    ["a merged fix closing an unevidenced issue", { title: "fix: crash", mergedAt: "2026-02-02T00:00:00Z" }, false],
    ["an unmerged fix closing an evidenced issue", { title: "fix: crash", mergedAt: null }, true],
  ])("does not count %s", (_name, over, evidence) => {
    const report = buildInsightsReport(
      storeOf(
        [issue({ number: 1, title: "Crash", mentionsRegression: evidence, createdAt: "2026-01-01T00:00:00Z" })],
        [pr({ number: 9, createdAt: "2026-02-01T00:00:00Z", closingIssues: [1], ...over })],
      ),
      NOW,
    );
    expect(report.totals.regressions).toBe(0);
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
      NOW,
    );
    expect(report.totals.bugsBySeverity).toEqual({ major: 1, normal: 0, minor: 1, unclassified: 1 });
  });

  it("counts the issues and PRs whose labels or links were cut at one page", () => {
    const report = buildInsightsReport(storeOf([issue({ number: 1, truncated: true }), issue({ number: 2 })], [pr({ number: 3, truncated: true })]), NOW);
    expect(report.totals.truncatedRecords).toBe(2);
    expect(buildInsightsReport(storeOf([issue({ number: 1 })], []), NOW).totals.truncatedRecords).toBe(0);
  });
});

describe("workflow runs", () => {
  const day = (defaultPush: Record<string, number>, pullRequest: Record<string, number>) => ({ defaultPush, pullRequest, other: { failure: 9 } });
  const withRuns = (days: InsightsStore["ci"]["days"], readThrough: string | null = "2026-02-14"): InsightsStore => ({
    ...storeOf([], []),
    ci: { finalThrough: null, readThrough, days },
  });

  it("rates each line per month and in total, leaving cancelled and skipped runs and the other runs out", () => {
    const store = withRuns({
      "2026-01-05": day({ success: 3, failure: 1, cancelled: 4 }, { success: 1, timed_out: 1 }),
      "2026-02-01": day({ startup_failure: 2, skipped: 5 }, { success: 2, action_required: 1 }),
    });
    const report = buildInsightsReport(store, NOW);
    expect(report.months.map((month) => [month.month, month.ciDefaultBranch, month.ciPullRequests])).toEqual([
      ["2026-01", { runs: 4, failures: 1 }, { runs: 2, failures: 1 }],
      ["2026-02", { runs: 2, failures: 2 }, { runs: 2, failures: 0 }],
    ]);
    expect(report.totals.ciDefaultBranch).toEqual({ runs: 6, failures: 3 });
    expect(report.totals.ciPullRequests).toEqual({ runs: 4, failures: 1 });
    expect(report.ciReadThrough).toBe("2026-02-14");
  });

  it("starts the months at the first day with runs", () => {
    expect(buildInsightsReport(withRuns({ "2025-12-30": day({ success: 1 }, {}) }), NOW).firstActivity).toBe("2025-12-30T00:00:00Z");
  });

  it("has no read-through day before a sync read the runs", () => {
    expect(buildInsightsReport(storeOf([], []), NOW).ciReadThrough).toBeNull();
  });
});

describe("deploys", () => {
  const withDeploys = (at: string[]): InsightsStore => ({ ...storeOf([], []), deploys: { source: "npm", name: "pkg", at } });

  it("counts each deploy in its month and in the total, and says where they came from", () => {
    const report = buildInsightsReport(withDeploys(["2026-01-03T00:00:00Z", "2026-01-20T00:00:00Z", "2026-02-01T00:00:00Z"]), NOW);
    expect(report.months.map((month) => [month.month, month.deploys])).toEqual([
      ["2026-01", 2],
      ["2026-02", 1],
    ]);
    expect(report.totals.deploys).toBe(3);
    expect([report.deploySource, report.deployName]).toEqual(["npm", "pkg"]);
  });

  it("starts the months at a deploy older than every issue and PR", () => {
    const store = { ...withDeploys(["2025-12-01T00:00:00Z"]), issues: { "1": issue({ number: 1, createdAt: "2026-01-05T00:00:00Z" }) } };
    expect(buildInsightsReport(store, NOW).firstActivity).toBe("2025-12-01T00:00:00Z");
  });

  // The report reads the clock only for the month, which is what lets the route cache it per store
  // and month: a deploy dated ahead of now is kept out by the sync that stores it.
  it("counts every stored deploy whatever the time within the month", () => {
    const store = withDeploys(["2026-02-14T00:00:00Z", "2026-02-15T12:00:00Z"]);
    expect(buildInsightsReport(store, new Date("2026-02-15T00:00:00Z"))).toEqual(buildInsightsReport(store, new Date("2026-02-28T00:00:00Z")));
  });

  it("has no source before a sync looked for deploys", () => {
    const report = buildInsightsReport(storeOf([], []), NOW);
    expect([report.deploySource, report.deployName, report.totals.deploys]).toEqual([null, null, 0]);
  });
});
