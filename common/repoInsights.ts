// The development-insights store and report (#4124). The store is the raw facts on disk, one record
// per issue / PR; the report is derived from it (common/repoInsightsReport.ts), and the server keeps one per store and month.
// In common/ because the server writes the store and builds the report, and the view reads the report.
import { z } from "zod";

// 2: closing-issue links are filtered to the repo itself. A version-1 file may hold another repo's
// issue numbers there, so it reads as no store and the next sync rebuilds it.
export const INSIGHTS_STORE_VERSION = 2;

const timestamp = z.iso.datetime();

/** An ISO-8601 instant the store accepts: what an incoming node's dates must be before they are kept. */
export const isInsightsTimestamp = (value: unknown): value is string => timestamp.safeParse(value).success;

export const insightsIssueSchema = z.object({
  number: z.number(),
  title: z.string(),
  state: z.string(),
  createdAt: timestamp,
  closedAt: timestamp.nullable(),
  labels: z.array(z.string()),
  mentionsRegression: z.boolean(),
  /** A nested list (labels) was longer than one page, so what is stored is its first page. */
  truncated: z.boolean(),
});

export const insightsPrSchema = z.object({
  number: z.number(),
  title: z.string(),
  state: z.string(),
  createdAt: timestamp,
  mergedAt: timestamp.nullable(),
  closedAt: timestamp.nullable(),
  labels: z.array(z.string()),
  comments: z.number(),
  reviewThreads: z.number(),
  changesRequested: z.number(),
  /** Issues of THIS repository the PR names as ones it closes. */
  closingIssues: z.array(z.number()),
  mentionsRegression: z.boolean(),
  /** Labels or closing links were longer than one page, so what is stored is their first page. */
  truncated: z.boolean(),
});

/** Where deploys were counted from: the first of these that the repository has. */
export const DEPLOY_SOURCES = ["npm", "releases", "tags", "none"] as const;
export type DeploySource = (typeof DEPLOY_SOURCES)[number];

export const insightsDeploysSchema = z.object({
  source: z.enum(DEPLOY_SOURCES),
  /** The npm package counted; null for the other sources. */
  name: z.string().nullable(),
  /** When each version, release or tag appeared. */
  at: z.array(timestamp),
});

/** Which line a workflow run is counted on: a push to the default branch, a pull request, or neither. */
export const CI_CLASSES = ["defaultPush", "pullRequest", "other"] as const;
export type CiClass = (typeof CI_CLASSES)[number];

/** A UTC calendar day, `YYYY-MM-DD`. */
const dayKey = z.iso.date();

/** One day's workflow runs, counted per line and per conclusion (`pending` for one still running). */
const ciDaySchema = z.object({
  defaultPush: z.record(z.string(), z.number()),
  pullRequest: z.record(z.string(), z.number()),
  other: z.record(z.string(), z.number()),
});

export const insightsCiSchema = z.object({
  /** Every day through this one is settled, not read again: it was read on a UTC date at least seven
   *  days after it. A run re-run later than that is not seen. */
  finalThrough: dayKey.nullable(),
  /** The last day read at all; null before a sync has read any. Days with no runs are not kept. */
  readThrough: dayKey.nullable(),
  days: z.record(dayKey, ciDaySchema),
});

export type InsightsCiDay = z.infer<typeof ciDaySchema>;
export type InsightsCi = z.infer<typeof insightsCiSchema>;

export const emptyInsightsCi = (): InsightsCi => ({ finalThrough: null, readThrough: null, days: {} });

export const insightsStoreSchema = z.object({
  version: z.literal(INSIGHTS_STORE_VERSION),
  repo: z.string(),
  syncedAt: timestamp.nullable(),
  /** The newest `updatedAt` seen by the last COMPLETE walk; the next walk stops below it. */
  issuesUpdatedThrough: timestamp.nullable(),
  prsUpdatedThrough: timestamp.nullable(),
  issues: z.record(z.string(), insightsIssueSchema),
  pullRequests: z.record(z.string(), insightsPrSchema),
  // Defaulted, so a store written before deploys were counted still reads; its next sync fills it.
  deploys: insightsDeploysSchema.nullable().default(null),
  ci: insightsCiSchema.default(emptyInsightsCi),
});

export type InsightsDeploys = z.infer<typeof insightsDeploysSchema>;
export type InsightsIssue = z.infer<typeof insightsIssueSchema>;
export type InsightsPr = z.infer<typeof insightsPrSchema>;
export type InsightsStore = z.infer<typeof insightsStoreSchema>;

export const emptyInsightsStore = (repo: string): InsightsStore => ({
  version: INSIGHTS_STORE_VERSION,
  repo,
  syncedAt: null,
  issuesUpdatedThrough: null,
  prsUpdatedThrough: null,
  issues: {},
  pullRequests: {},
  deploys: null,
  ci: emptyInsightsCi(),
});

// A GitHub owner is letters, digits and hyphens; a repo name adds `.` and `_`. Only names of that
// shape are read, written or fetched, which is also what makes the file stem below reversible.
const GITHUB_REPO_NAME = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

export const isGithubRepoName = (value: unknown): value is string => typeof value === "string" && GITHUB_REPO_NAME.test(value);

/** `owner/repo` as a file stem. An owner has no `_`, so the first `__` is the separator. */
export const insightsFileStem = (repo: string): string => repo.toLowerCase().replace("/", "__");

export const CHANGE_REASONS = ["feat", "fix", "refactor", "docs", "chore", "perf", "test", "ci", "other"] as const;
export type ChangeReason = (typeof CHANGE_REASONS)[number];

export const SEVERITIES = ["major", "normal", "minor", "unclassified"] as const;
export type Severity = (typeof SEVERITIES)[number];

const count = z.number();
const nullableNumber = z.number().nullable();
const reasonCounts = z.object({ feat: count, fix: count, refactor: count, docs: count, chore: count, perf: count, test: count, ci: count, other: count });
const severityCounts = z.object({ major: count, normal: count, minor: count, unclassified: count });

const durationStatsSchema = z.object({ count, medianDays: nullableNumber, p90Days: nullableNumber });

/** Runs that ended in success or failure, and the failures among them; cancelled and skipped ones are neither. */
const ciRateSchema = z.object({ runs: count, failures: count });

/** One calendar month, `YYYY-MM` in UTC. */
const insightsMonthSchema = z.object({
  month: z.string(),
  issuesOpened: count,
  issuesClosed: count,
  prsOpened: count,
  prsMerged: count,
  issueCloseTime: durationStatsSchema,
  prMergeTime: durationStatsSchema,
  /** Mean MERGED PRs naming each issue closed this month, over the issues at least one names. */
  prsPerClosedIssue: nullableNumber,
  /** Means over the PRs merged this month. */
  reviewThreadsPerPr: nullableNumber,
  changesRequestedPerPr: nullableNumber,
  commentsPerPr: nullableNumber,
  mergedByReason: reasonCounts,
  bugIssuesOpened: count,
  bugFixesMerged: count,
  regressions: count,
  deploys: count,
  ciDefaultBranch: ciRateSchema,
  ciPullRequests: ciRateSchema,
});

const insightsTotalsSchema = z.object({
  issues: count,
  openIssues: count,
  pullRequests: count,
  mergedPrs: count,
  openPrs: count,
  bugIssues: count,
  bugFixes: count,
  regressions: count,
  issueCloseTime: durationStatsSchema,
  prMergeTime: durationStatsSchema,
  mergedByReason: reasonCounts,
  bugsBySeverity: severityCounts,
  deploys: count,
  ciDefaultBranch: ciRateSchema,
  ciPullRequests: ciRateSchema,
  /** Issues and PRs whose labels or closing links were cut at one page: the counts above may miss them. */
  truncatedRecords: count,
});

export const insightsReportSchema = z.object({
  repo: z.string(),
  syncedAt: z.string().nullable(),
  firstActivity: z.string().nullable(),
  /** Every month from the first activity through the month the report was built in. */
  months: z.array(insightsMonthSchema),
  totals: insightsTotalsSchema,
  /** Null until a sync has looked for deploys. */
  deploySource: z.enum(DEPLOY_SOURCES).nullable(),
  deployName: z.string().nullable(),
  /** Workflow runs were read unbroken through this day; null until a sync has read any. */
  ciReadThrough: dayKey.nullable(),
});

export type DurationStats = z.infer<typeof durationStatsSchema>;
export type CiRate = z.infer<typeof ciRateSchema>;
export type InsightsMonth = z.infer<typeof insightsMonthSchema>;
export type InsightsTotals = z.infer<typeof insightsTotalsSchema>;
export type InsightsReport = z.infer<typeof insightsReportSchema>;

export const INSIGHTS_SYNC_STATES = ["idle", "syncing", "failed"] as const;

const insightsSyncStatusSchema = z.object({ state: z.enum(INSIGHTS_SYNC_STATES), error: z.string().nullable() });
export type InsightsSyncStatus = z.infer<typeof insightsSyncStatusSchema>;

/** GET /api/github/insights?repo= */
const insightsResponseSchema = z.object({ repo: z.string(), report: insightsReportSchema.nullable(), sync: insightsSyncStatusSchema });
export type InsightsResponse = z.infer<typeof insightsResponseSchema>;

/** GET /api/github/insights/repos */
const insightsReposResponseSchema = z.object({ repos: z.array(z.object({ repo: z.string(), syncedAt: z.string().nullable() })) });
export type InsightsReposResponse = z.infer<typeof insightsReposResponseSchema>;

export const isInsightsResponse = (value: unknown): value is InsightsResponse => insightsResponseSchema.safeParse(value).success;

export const isInsightsReposResponse = (value: unknown): value is InsightsReposResponse => insightsReposResponseSchema.safeParse(value).success;
