// The development-insights store and report (#4124). The store is the raw facts on disk, one record
// per issue / PR; the report is derived from it on every read (common/repoInsightsReport.ts).
// In common/ because the server writes the store and builds the report, and the view reads the report.
import { z } from "zod";
import { isRecord } from "./isRecord.js";

export const INSIGHTS_STORE_VERSION = 1;

export const insightsIssueSchema = z.object({
  number: z.number(),
  title: z.string(),
  state: z.string(),
  createdAt: z.string(),
  closedAt: z.string().nullable(),
  labels: z.array(z.string()),
  mentionsRegression: z.boolean(),
});

export const insightsPrSchema = z.object({
  number: z.number(),
  title: z.string(),
  state: z.string(),
  createdAt: z.string(),
  mergedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  author: z.string(),
  labels: z.array(z.string()),
  comments: z.number(),
  reviewThreads: z.number(),
  changesRequested: z.number(),
  closingIssues: z.array(z.number()),
  mentionsRegression: z.boolean(),
});

export const insightsStoreSchema = z.object({
  version: z.literal(INSIGHTS_STORE_VERSION),
  repo: z.string(),
  syncedAt: z.string().nullable(),
  /** The newest `updatedAt` seen by the last COMPLETE walk; the next walk stops below it. */
  issuesUpdatedThrough: z.string().nullable(),
  prsUpdatedThrough: z.string().nullable(),
  issues: z.record(z.string(), insightsIssueSchema),
  pullRequests: z.record(z.string(), insightsPrSchema),
});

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
});

/** `owner/repo` as a file stem. `__` cannot occur in a GitHub owner, so the mapping is reversible. */
export const insightsFileStem = (repo: string): string => repo.toLowerCase().replace("/", "__");

export const CHANGE_REASONS = ["feat", "fix", "refactor", "docs", "chore", "perf", "test", "ci", "other"] as const;
export type ChangeReason = (typeof CHANGE_REASONS)[number];

export const SEVERITIES = ["major", "normal", "minor", "unclassified"] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface DurationStats {
  count: number;
  medianDays: number | null;
  p90Days: number | null;
}

/** One calendar month, `YYYY-MM` in UTC. */
export interface InsightsMonth {
  month: string;
  issuesOpened: number;
  issuesClosed: number;
  prsOpened: number;
  prsMerged: number;
  issueCloseTime: DurationStats;
  prMergeTime: DurationStats;
  /** Mean PRs that closed each issue closed this month, over issues with at least one. */
  prsPerClosedIssue: number | null;
  /** Means over the PRs merged this month. */
  reviewThreadsPerPr: number | null;
  changesRequestedPerPr: number | null;
  commentsPerPr: number | null;
  mergedByReason: Record<ChangeReason, number>;
  bugIssuesOpened: number;
  bugFixesMerged: number;
  regressions: number;
}

export interface InsightsTotals {
  issues: number;
  openIssues: number;
  pullRequests: number;
  mergedPrs: number;
  openPrs: number;
  bugIssues: number;
  bugFixes: number;
  regressions: number;
  issueCloseTime: DurationStats;
  prMergeTime: DurationStats;
  mergedByReason: Record<ChangeReason, number>;
  bugsBySeverity: Record<Severity, number>;
}

export interface InsightsReport {
  repo: string;
  syncedAt: string | null;
  firstActivity: string | null;
  months: InsightsMonth[];
  totals: InsightsTotals;
}

export const INSIGHTS_SYNC_STATES = ["idle", "syncing", "failed"] as const;
export type InsightsSyncState = (typeof INSIGHTS_SYNC_STATES)[number];

export interface InsightsSyncStatus {
  state: InsightsSyncState;
  error: string | null;
}

/** GET /api/github/insights?repo= */
export interface InsightsResponse {
  repo: string;
  report: InsightsReport | null;
  sync: InsightsSyncStatus;
}

/** GET /api/github/insights/repos */
export interface InsightsReposResponse {
  repos: { repo: string; syncedAt: string | null }[];
}

const isSyncStatus = (value: unknown): value is InsightsSyncStatus =>
  isRecord(value) && INSIGHTS_SYNC_STATES.some((state) => state === value.state) && (value.error === null || typeof value.error === "string");

// Shallow on the report: it is this server's own output, and the shape that matters for reading
// it safely is that the arrays and objects the view walks are there.
const isReport = (value: unknown): value is InsightsReport =>
  isRecord(value) && typeof value.repo === "string" && Array.isArray(value.months) && isRecord(value.totals);

export const isInsightsResponse = (value: unknown): value is InsightsResponse =>
  isRecord(value) && typeof value.repo === "string" && (value.report === null || isReport(value.report)) && isSyncStatus(value.sync);

export const isInsightsReposResponse = (value: unknown): value is InsightsReposResponse =>
  isRecord(value) &&
  Array.isArray(value.repos) &&
  value.repos.every((row) => isRecord(row) && typeof row.repo === "string" && (row.syncedAt === null || typeof row.syncedAt === "string"));
