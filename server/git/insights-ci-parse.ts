// Pure: workflow runs counted per UTC day (#4124). The fetching is insights-ci.ts. A day is read
// whole and replaced whole; a day older than FINAL_AFTER_DAYS is read once and kept.
import { z } from "zod";
import { CI_CLASSES, type InsightsCi, type InsightsCiDay } from "../../common/repoInsights.js";
import { ciClassOf } from "../../common/repoInsightsRules.js";

/** A run can be re-run for a while after it was created; a day this old is taken as settled. */
export const FINAL_AFTER_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_LENGTH = "YYYY-MM-DD".length;
const PENDING = "pending";

export const dayOf = (date: Date): string => date.toISOString().slice(0, DAY_LENGTH);
export const addDays = (day: string, days: number): string => dayOf(new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS));

/** The days from `start` through `last`, oldest first, at most `limit` of them. */
export function daysFrom(start: string, last: string, limit: number): string[] {
  return Array.from({ length: Math.max(0, Math.min(daySpan(start, last), limit)) }, (_, index) => addDays(start, index));
}

/** How many days `start` through `last` is, both counted. */
export const daySpan = (start: string, last: string): number => Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS) + 1;

const runSchema = z.tuple([z.number(), z.string(), z.string().nullable(), z.string().nullable()]);
const pageSchema = z.object({ total: z.number(), runs: z.array(runSchema) });

export interface CiRun {
  id: number;
  event: string;
  branch: string | null;
  conclusion: string;
}

export interface RunListing {
  total: number;
  runs: CiRun[];
}

/** One page per line of `{total, runs: [[id, event, head_branch, conclusion]]}`, the runs
 *  deduplicated by id (a run created mid-listing shifts the pages); null when a line does not read. */
export function runListingOf(stdout: string): RunListing | null {
  const pages = stdout.split("\n").filter((line) => line.trim() !== "");
  const parsed = pages.map((line) => {
    try {
      return pageSchema.safeParse(JSON.parse(line));
    } catch {
      return null;
    }
  });
  if (parsed.length === 0 || parsed.some((page) => page === null || !page.success)) return null;
  const read = parsed.flatMap((page) => (page?.success ? [page.data] : []));
  const byId = new Map(
    read.flatMap((page) => page.runs).map(([id, event, branch, conclusion]) => [id, { id, event, branch, conclusion: conclusion ?? PENDING }]),
  );
  return { total: Math.max(...read.map((page) => page.total)), runs: [...byId.values()] };
}

/** A day's runs counted per line and per conclusion. */
export function dayCountsOf(runs: readonly CiRun[], defaultBranch: string): InsightsCiDay {
  const day: InsightsCiDay = { defaultPush: {}, pullRequest: {}, other: {} };
  runs.forEach((run) => {
    const counts = day[ciClassOf(run.event, run.branch === defaultBranch)];
    counts[run.conclusion] = (counts[run.conclusion] ?? 0) + 1;
  });
  return day;
}

const isEmptyDay = (day: InsightsCiDay): boolean => CI_CLASSES.every((line) => Object.keys(day[line]).length === 0);

export type DayRead = { day: string; counts: InsightsCiDay } | { day: string; error: string };

/** The CI record after `reads`, the days asked for in order. A day read replaces what was kept for
 *  it; the days settled move on only while every day before them read. */
export function ciAfter(ci: InsightsCi, reads: readonly DayRead[], today: string): InsightsCi {
  const replaced = new Map<string, InsightsCiDay>();
  reads.forEach((read) => {
    if ("counts" in read) replaced.set(read.day, read.counts);
  });
  const kept = Object.entries(ci.days).filter(([day]) => !replaced.has(day));
  const days = Object.fromEntries([...kept, ...[...replaced].filter(([, counts]) => !isEmptyDay(counts))]);
  const settledBy = addDays(today, -FINAL_AFTER_DAYS);
  const firstFailure = reads.findIndex((read) => "error" in read);
  const unbroken = firstFailure < 0 ? reads : reads.slice(0, firstFailure);
  const settled = unbroken.filter((read) => read.day <= settledBy).at(-1)?.day ?? ci.finalThrough;
  const lastRead = reads.filter((read) => "counts" in read).at(-1)?.day ?? null;
  const readThrough = lastRead !== null && (ci.readThrough === null || lastRead > ci.readThrough) ? lastRead : ci.readThrough;
  return { finalThrough: settled, readThrough, days };
}
