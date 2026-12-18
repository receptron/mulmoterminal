// The insights report, derived from the store (#4124). Pure: the clock is passed in.
// Months are UTC calendar months; a time metric belongs to the month the item closed or merged.
import {
  type ChangeReason,
  type CiRate,
  type InsightsCi,
  type InsightsCiDay,
  type DurationStats,
  type InsightsIssue,
  type InsightsMonth,
  type InsightsPr,
  type InsightsReport,
  type InsightsStore,
  type InsightsTotals,
  type Severity,
} from "./repoInsights.js";
import { changeReason, ciOutcomeOf, isBugFixPr, isBugIssue, isRegressionIssue, isRegressionPr, severityOf } from "./repoInsightsRules.js";

const MS_PER_DAY = 86_400_000;
const P90 = 0.9;
const MONTH_KEY_LENGTH = 7;

export const monthOf = (iso: string): string => iso.slice(0, MONTH_KEY_LENGTH);

const daysBetween = (fromIso: string, toIso: string): number => (Date.parse(toIso) - Date.parse(fromIso)) / MS_PER_DAY;

/** Nearest-rank percentile over an ascending list. */
const percentile = (sorted: readonly number[], fraction: number): number | null =>
  sorted.length === 0 ? null : (sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)] ?? null);

const median = (sorted: readonly number[]): number | null => {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
};

export function durationStats(days: readonly number[]): DurationStats {
  const sorted = [...days].sort((a, b) => a - b);
  return { count: sorted.length, medianDays: median(sorted), p90Days: percentile(sorted, P90) };
}

const mean = (values: readonly number[]): number | null => (values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length);

const zeroReasons = (): Record<ChangeReason, number> => ({ feat: 0, fix: 0, refactor: 0, docs: 0, chore: 0, perf: 0, test: 0, ci: 0, other: 0 });

const zeroSeverities = (): Record<Severity, number> => ({ major: 0, normal: 0, minor: 0, unclassified: 0 });

const countReasons = (prs: readonly InsightsPr[]): Record<ChangeReason, number> =>
  prs.reduce((counts, pr) => {
    counts[changeReason(pr.title)] += 1;
    return counts;
  }, zeroReasons());

const countSeverities = (issues: readonly InsightsIssue[]): Record<Severity, number> =>
  issues.reduce((counts, issue) => {
    counts[severityOf(issue.labels)] += 1;
    return counts;
  }, zeroSeverities());

const mergedPrs = (prs: readonly InsightsPr[]): InsightsPr[] => prs.filter((pr) => pr.mergedAt !== null);

const closedIssues = (issues: readonly InsightsIssue[]): InsightsIssue[] => issues.filter((issue) => issue.closedAt !== null);

const closeDays = (issue: InsightsIssue): number => daysBetween(issue.createdAt, issue.closedAt ?? issue.createdAt);

const mergeDays = (pr: InsightsPr): number => daysBetween(pr.createdAt, pr.mergedAt ?? pr.createdAt);

/** How many MERGED PRs named each issue as one they close: an abandoned PR resolved nothing. */
function prCountByIssue(prs: readonly InsightsPr[]): Map<number, number> {
  const counts = new Map<number, number>();
  mergedPrs(prs).forEach((pr) => pr.closingIssues.forEach((issue) => counts.set(issue, (counts.get(issue) ?? 0) + 1)));
  return counts;
}

/** One dated event per regression: a merged regression PR, or a regression issue no such PR closed.
 *  A fix PR is a regression one when its own text or that of an issue it closes says so. */
function regressionDates(issues: readonly InsightsIssue[], prs: readonly InsightsPr[]): string[] {
  const evidenced = new Set(issues.filter((issue) => issue.mentionsRegression).map((issue) => issue.number));
  const closesEvidenced = (pr: InsightsPr): boolean => isBugFixPr(pr) && pr.closingIssues.some((number) => evidenced.has(number));
  const regressionPrs = mergedPrs(prs).filter((pr) => isRegressionPr(pr) || closesEvidenced(pr));
  const covered = new Set(regressionPrs.flatMap((pr) => pr.closingIssues));
  const prDates = regressionPrs.map((pr) => pr.mergedAt ?? pr.createdAt);
  const issueDates = issues.filter((issue) => isRegressionIssue(issue) && !covered.has(issue.number)).map((issue) => issue.createdAt);
  return [...prDates, ...issueDates];
}

/** Every month from the first to the last, so a quiet month is a zero rather than a gap. */
export function monthRange(first: string, last: string): string[] {
  const [startYear = 0, startMonth = 1] = first.split("-").map(Number);
  const [endYear = 0, endMonth = 1] = last.split("-").map(Number);
  const span = (endYear - startYear) * 12 + (endMonth - startMonth);
  return Array.from({ length: Math.max(0, span + 1) }, (_, offset) => {
    const index = startMonth - 1 + offset;
    return `${String(startYear + Math.floor(index / 12))}-${String((index % 12) + 1).padStart(2, "0")}`;
  });
}

const NO_RUNS: CiRate = { runs: 0, failures: 0 };

/** The runs of one line of one day that ended in success or failure, and the failures among them. */
function rateOf(counts: Record<string, number>): CiRate {
  return Object.entries(counts).reduce<CiRate>((rate, [conclusion, runs]) => {
    const outcome = ciOutcomeOf(conclusion);
    if (outcome === null) return rate;
    return { runs: rate.runs + runs, failures: rate.failures + (outcome === "failure" ? runs : 0) };
  }, NO_RUNS);
}

const addRates = (a: CiRate, b: CiRate): CiRate => ({ runs: a.runs + b.runs, failures: a.failures + b.failures });

interface CiRates {
  ciDefaultBranch: CiRate;
  ciPullRequests: CiRate;
}

/** The two lines summed over the days `include` accepts. */
function ciRates(days: readonly [string, InsightsCiDay][], include: (day: string) => boolean): CiRates {
  return days.reduce<CiRates>(
    (rates, [day, counts]) =>
      include(day)
        ? {
            ciDefaultBranch: addRates(rates.ciDefaultBranch, rateOf(counts.defaultPush)),
            ciPullRequests: addRates(rates.ciPullRequests, rateOf(counts.pullRequest)),
          }
        : rates,
    { ciDefaultBranch: NO_RUNS, ciPullRequests: NO_RUNS },
  );
}

// A day key is already UTC, so its month is its first seven characters, as a timestamp's is.
const ciDaysOf = (ci: InsightsCi): [string, InsightsCiDay][] => Object.entries(ci.days);

interface Sources {
  issues: InsightsIssue[];
  prs: InsightsPr[];
  deploys: string[];
  ciDays: [string, InsightsCiDay][];
  prsByIssue: Map<number, number>;
  regressions: string[];
}

const inMonth =
  (month: string) =>
  (iso: string | null): boolean =>
    iso !== null && monthOf(iso) === month;

type MonthFlow = Pick<
  InsightsMonth,
  "issuesOpened" | "issuesClosed" | "prsOpened" | "prsMerged" | "bugIssuesOpened" | "bugFixesMerged" | "regressions" | "deploys"
>;

function monthFlow(at: (iso: string | null) => boolean, closed: InsightsIssue[], merged: InsightsPr[], src: Sources): MonthFlow {
  return {
    issuesOpened: src.issues.filter((issue) => at(issue.createdAt)).length,
    issuesClosed: closed.length,
    prsOpened: src.prs.filter((pr) => at(pr.createdAt)).length,
    prsMerged: merged.length,
    bugIssuesOpened: src.issues.filter((issue) => at(issue.createdAt) && isBugIssue(issue)).length,
    bugFixesMerged: merged.filter(isBugFixPr).length,
    regressions: src.regressions.filter(at).length,
    deploys: src.deploys.filter(at).length,
  };
}

function buildMonth(month: string, src: Sources): InsightsMonth {
  const at = inMonth(month);
  const closed = src.issues.filter((issue) => at(issue.closedAt));
  const merged = src.prs.filter((pr) => at(pr.mergedAt));
  const linked = closed.map((issue) => src.prsByIssue.get(issue.number) ?? 0).filter((count) => count > 0);
  return {
    month,
    ...monthFlow(at, closed, merged, src),
    issueCloseTime: durationStats(closed.map(closeDays)),
    prMergeTime: durationStats(merged.map(mergeDays)),
    prsPerClosedIssue: mean(linked),
    reviewThreadsPerPr: mean(merged.map((pr) => pr.reviewThreads)),
    changesRequestedPerPr: mean(merged.map((pr) => pr.changesRequested)),
    commentsPerPr: mean(merged.map((pr) => pr.comments)),
    mergedByReason: countReasons(merged),
    ...ciRates(src.ciDays, (day) => monthOf(day) === month),
  };
}

function buildTotals(src: Sources): InsightsTotals {
  const merged = mergedPrs(src.prs);
  const bugIssues = src.issues.filter(isBugIssue);
  return {
    issues: src.issues.length,
    openIssues: src.issues.filter((issue) => issue.closedAt === null).length,
    pullRequests: src.prs.length,
    mergedPrs: merged.length,
    openPrs: src.prs.filter((pr) => pr.closedAt === null && pr.mergedAt === null).length,
    bugIssues: bugIssues.length,
    bugFixes: merged.filter(isBugFixPr).length,
    regressions: src.regressions.length,
    deploys: src.deploys.length,
    ...ciRates(src.ciDays, () => true),
    issueCloseTime: durationStats(closedIssues(src.issues).map(closeDays)),
    prMergeTime: durationStats(merged.map(mergeDays)),
    mergedByReason: countReasons(merged),
    bugsBySeverity: countSeverities(bugIssues),
    truncatedRecords: [...src.issues, ...src.prs].filter((record) => record.truncated).length,
  };
}

/** Every date the report's months must cover. */
const activityDates = (src: Sources): string[] =>
  [
    ...src.issues.flatMap((issue) => [issue.createdAt, issue.closedAt]),
    ...src.prs.flatMap((pr) => [pr.createdAt, pr.mergedAt, pr.closedAt]),
    ...src.deploys,
    ...src.ciDays.map(([day]) => `${day}T00:00:00Z`),
  ].filter((iso): iso is string => iso !== null);

/** The report as of `now`: its months run through `now`'s month, so a trailing window ends today. */
export function buildInsightsReport(store: InsightsStore, now: Date): InsightsReport {
  const issues = Object.values(store.issues);
  const prs = Object.values(store.pullRequests);
  const src: Sources = {
    issues,
    prs,
    deploys: store.deploys?.at ?? [],
    ciDays: ciDaysOf(store.ci),
    prsByIssue: prCountByIssue(prs),
    regressions: regressionDates(issues, prs),
  };
  const dates = activityDates(src);
  // As instants: the store accepts more than one ISO precision, which do not order as text.
  const first = dates.reduce<string | null>((min, iso) => (min === null || Date.parse(iso) < Date.parse(min) ? iso : min), null);
  const last = dates.reduce<string | null>((max, iso) => (max === null || Date.parse(iso) > Date.parse(max) ? iso : max), null);
  const nowMonth = monthOf(now.toISOString());
  const through = last !== null && monthOf(last) > nowMonth ? monthOf(last) : nowMonth;
  const months = first !== null ? monthRange(monthOf(first), through).map((month) => buildMonth(month, src)) : [];
  return {
    repo: store.repo,
    syncedAt: store.syncedAt,
    firstActivity: first,
    months,
    totals: buildTotals(src),
    deploySource: store.deploys?.source ?? null,
    deployName: store.deploys?.name ?? null,
    ciReadThrough: store.ci.readThrough,
  };
}
