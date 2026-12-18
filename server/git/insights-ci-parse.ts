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

/** A span of UTC seconds, both ends included. */
export interface RunWindow {
  from: number;
  to: number;
}

const SECOND_MS = 1000;
const DAY_SECONDS = DAY_MS / SECOND_MS;

export const dayWindow = (day: string): RunWindow => {
  const from = Date.parse(`${day}T00:00:00Z`) / SECOND_MS;
  return { from, to: from + DAY_SECONDS - 1 };
};

const instantOf = (second: number): string => new Date(second * SECOND_MS).toISOString().replace(".000Z", "Z");

/** The `created` filter for a window: a whole UTC day as its date, anything else as a range. */
export function createdFilter(window: RunWindow): string {
  const day = dayOf(new Date(window.from * SECOND_MS));
  const whole = dayWindow(day);
  return whole.from === window.from && whole.to === window.to ? day : `${instantOf(window.from)}..${instantOf(window.to)}`;
}

/** The two halves of a window, or null for a single second. */
export function halves(window: RunWindow): [RunWindow, RunWindow] | null {
  if (window.to <= window.from) return null;
  const middle = Math.floor((window.from + window.to) / 2);
  return [
    { from: window.from, to: middle },
    { from: middle + 1, to: window.to },
  ];
}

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
  const runs = read.flatMap((page) => page.runs).map(([id, event, branch, conclusion]) => ({ id, event, branch, conclusion: conclusion ?? PENDING }));
  return { total: Math.max(...read.map((page) => page.total)), runs: distinctRuns(runs) };
}

/** The runs, one per id. */
export const distinctRuns = (runs: readonly CiRun[]): CiRun[] => [...new Map(runs.map((run) => [run.id, run])).values()];

/** A listing's runs when they are as many as GitHub counted, else an error naming `what`. */
export function wholeListing(listing: RunListing | { error: string }, what: string): { runs: CiRun[] } | { error: string } {
  if ("error" in listing) return listing;
  if (listing.runs.length === listing.total) return { runs: listing.runs };
  return { error: `${what} read as ${String(listing.runs.length)} against GitHub's ${String(listing.total)}` };
}

/** Whether gh's error is GitHub refusing for its rate limit, primary or secondary. */
export const isRateLimited = (error: string): boolean => /rate limit/i.test(error) || error.includes("HTTP 429");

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

/** The CI record after `reads`, the days asked for in order from the first unsettled one. Only the
 *  readings before the first failure are applied, so the days kept were read unbroken through
 *  `readThrough`; days kept from earlier reads stay. Settling stops a week short of today. */
export function ciAfter(ci: InsightsCi, reads: readonly DayRead[], today: string): InsightsCi {
  const firstFailure = reads.findIndex((read) => "error" in read);
  const unbroken = firstFailure < 0 ? reads : reads.slice(0, firstFailure);
  const replaced = new Map<string, InsightsCiDay>();
  unbroken.forEach((read) => {
    if ("counts" in read) replaced.set(read.day, read.counts);
  });
  const kept = Object.entries(ci.days).filter(([day]) => !replaced.has(day));
  const days = Object.fromEntries([...kept, ...[...replaced].filter(([, counts]) => !isEmptyDay(counts))]);
  const settledBy = addDays(today, -FINAL_AFTER_DAYS);
  const settled = unbroken.filter((read) => read.day <= settledBy).at(-1)?.day ?? ci.finalThrough;
  const lastRead = unbroken.at(-1)?.day ?? null;
  const readThrough = lastRead !== null && (ci.readThrough === null || lastRead > ci.readThrough) ? lastRead : ci.readThrough;
  return { finalThrough: settled, readThrough, days };
}
