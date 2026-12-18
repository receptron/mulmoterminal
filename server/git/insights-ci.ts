// A repository's workflow runs (#4124), counted per UTC day. GitHub lists at most 1000 runs for one
// `created` filter and 40000 unfiltered, so each day is asked for on its own, halved again and
// again while a part holds more. Days older than FINAL_AFTER_DAYS are read once; the rest are read again every sync.
import type { InsightsCi } from "../../common/repoInsights.js";
import { GH_MISSING_STDERR } from "./gh.js";
import { GITHUB_HOST } from "./forge-host.js";
import {
  addDays,
  ciAfter,
  createdFilter,
  dayCountsOf,
  dayWindow,
  dayOf,
  daysFrom,
  daySpan,
  distinctRuns,
  halves,
  isRateLimited,
  runListingOf,
  wholeListing,
  type CiRun,
  type DayRead,
  type RunWindow,
} from "./insights-ci-parse.js";
import { spawnCollect } from "./spawn-collect.js";

const GH_TIMEOUT_MS = 90_000;
const STDERR_LIMIT = 300;
const LISTING_LIMIT = 1000;
// GitHub Actions opened in beta in August 2019; no run is older.
const ACTIONS_FIRST_DAY = "2019-08-01";
// A first sync of a long-lived repository is spread over several, so none runs for hours.
export const MAX_DAYS_PER_SYNC = 400;
export type CiResult = { ci: InsightsCi; error: string | null };

export interface CiSource {
  defaultBranch: (repo: string) => Promise<{ branch: string } | { error: string }>;
  /** Whether any run was created before `day`; filters on a range are reliable for zero against not. */
  anyBefore: (repo: string, day: string) => Promise<{ any: boolean } | { error: string }>;
  /** The runs created in `window`, as GitHub's `created` filter spells it. Past the listing limit
   *  only the first page is listed: the window is split rather than read. `refusal` says why no
   *  further request may start (a rate limit seen elsewhere in the read), and is asked before each. */
  runsIn: (repo: string, window: string, refusal?: () => string | null) => Promise<{ total: number; runs: CiRun[] } | { error: string }>;
}

const gh = (args: string[]) => spawnCollect("gh", args, { errorStderr: GH_MISSING_STDERR, timeoutMs: GH_TIMEOUT_MS });

const ghError = (stderr: string, what: string): string => (stderr.trim() || `gh could not read ${what}`).slice(0, STDERR_LIMIT);

const PAGE_SIZE = 100;

const runsUrl = (repo: string, created: string, perPage: number, page = 1): string => {
  const pageQuery = page > 1 ? "&page=" + String(page) : "";
  return `repos/${repo}/actions/runs?per_page=${String(perPage)}&exclude_pull_requests=true&created=${encodeURIComponent(created)}${pageQuery}`;
};

// One page per request, never `--paginate`: a paginating process would go on requesting pages
// after the read has been refused, where each request here asks first.
const LAST_PAGE = LISTING_LIMIT / PAGE_SIZE;

/** One page of a window's runs. */
export const runsArgs = (repo: string, window: string, page = 1): string[] => [
  "api",
  "--hostname",
  GITHUB_HOST,
  runsUrl(repo, window, PAGE_SIZE, page),
  "--jq",
  "{total: .total_count, runs: [.workflow_runs[] | [.id, .event, .head_branch, .conclusion]]} | tojson",
];

async function listed(args: string[], what: string): Promise<{ total: number; runs: CiRun[] } | { error: string }> {
  const run = await gh(args);
  // Classified whole: gh can print diagnostics first, and the cut could drop the rate limit.
  if (!run.ok) return { error: isRateLimited(run.stderr) ? `GitHub's rate limit refused ${what}: ${ghError(run.stderr, what)}` : ghError(run.stderr, what) };
  return runListingOf(run.stdout) ?? { error: `${what} did not read` };
}

export const githubCiSource: CiSource = {
  async defaultBranch(repo) {
    const run = await gh(["api", "--hostname", GITHUB_HOST, `repos/${repo}`, "--jq", ".default_branch"]);
    const branch = run.stdout.trim();
    return run.ok && branch !== "" ? { branch } : { error: ghError(run.stderr, `the default branch of ${repo}`) };
  },
  async anyBefore(repo, day) {
    const run = await gh(["api", "--hostname", GITHUB_HOST, runsUrl(repo, `<${day}`, 1), "--jq", ".total_count"]);
    const count = run.stdout.trim();
    if (!run.ok || !/^\d+$/.test(count)) return { error: ghError(run.stderr, `the workflow runs of ${repo}`) };
    return { any: Number(count) > 0 };
  },
  async runsIn(repo, window, refusal) {
    const what = `the workflow runs of ${repo} on ${window}`;
    const first = await listed(runsArgs(repo, window), what);
    if ("error" in first || first.total > LISTING_LIMIT) return first;
    return laterPages({ repo, window, what, refusal }, first, 2);
  },
};

interface PageRead {
  repo: string;
  window: string;
  what: string;
  refusal: (() => string | null) | undefined;
}

/** The pages after `page - 1` until the runs listed reach the count, each asking the refusal first. */
async function laterPages(
  read: PageRead,
  sofar: { total: number; runs: CiRun[] },
  page: number,
): Promise<{ total: number; runs: CiRun[] } | { error: string }> {
  if (sofar.runs.length >= sofar.total || sofar.total > LISTING_LIMIT || page > LAST_PAGE) return sofar;
  const refused = read.refusal?.() ?? null;
  if (refused !== null) return { error: refused };
  const next = await listed(runsArgs(read.repo, read.window, page), read.what);
  if ("error" in next) return next;
  const merged = { total: Math.max(sofar.total, next.total), runs: distinctRuns([...sofar.runs, ...next.runs]) };
  return next.runs.length === 0 ? merged : laterPages(read, merged, page + 1);
}

/** The first day with a run, by halving the span since Actions opened; null when there is none. */
async function firstRunDay(source: CiSource, repo: string, today: string): Promise<{ day: string | null } | { error: string }> {
  const span = daySpan(ACTIONS_FIRST_DAY, today);
  const searchFrom = async (low: number, high: number): Promise<{ index: number } | { error: string }> => {
    if (low >= high) return { index: low };
    const middle = Math.floor((low + high) / 2);
    const answer = await source.anyBefore(repo, addDays(ACTIONS_FIRST_DAY, middle + 1));
    if ("error" in answer) return answer;
    return answer.any ? searchFrom(low, middle) : searchFrom(middle + 1, high);
  };
  const found = await searchFrom(0, span);
  if ("error" in found) return found;
  return { day: found.index < span ? addDays(ACTIONS_FIRST_DAY, found.index) : null };
}

// One read lets this many requests run at once, however they nest (a day split into parts).
const PARALLEL_REQUESTS = 4;

type Listing = { total: number; runs: CiRun[] } | { error: string };

/** The source's `runsIn`, PARALLEL_REQUESTS at a time, and refusing every request once GitHub said its
 *  rate limit was reached: going on would only spend the next hour's allowance on refusals. */
function gatedRuns(source: CiSource): (repo: string, window: string) => Promise<Listing> {
  const state: { active: number; limitedBy: string | null } = { active: 0, limitedBy: null };
  const waiting: (() => void)[] = [];
  const release = (): void => {
    const next = waiting.shift();
    if (next) next();
    else state.active -= 1;
  };
  return async (repo, window) => {
    if (state.limitedBy !== null) return { error: state.limitedBy };
    if (state.active < PARALLEL_REQUESTS) state.active += 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      if (state.limitedBy !== null) return { error: state.limitedBy };
      const listing = await source.runsIn(repo, window, () => state.limitedBy);
      if ("error" in listing && isRateLimited(listing.error)) state.limitedBy = listing.error;
      return listing;
    } finally {
      release();
    }
  };
}

type RunsIn = (repo: string, window: string) => Promise<Listing>;

/** Every run of `window`. Past the listing limit the window is halved, down to a second, and the
 *  halves together must hold at least what it counted (a run created meanwhile can only add). */
async function windowRuns(runsIn: RunsIn, repo: string, window: RunWindow): Promise<{ runs: CiRun[] } | { error: string }> {
  const filter = createdFilter(window);
  const what = `the workflow runs of ${repo} on ${filter}`;
  const listing = await runsIn(repo, filter);
  if ("error" in listing || listing.total <= LISTING_LIMIT) return wholeListing(listing, what);
  const parts = halves(window);
  if (parts === null) return { error: `${what} are more than GitHub lists for one second` };
  const read = await Promise.all(parts.map((part) => windowRuns(runsIn, repo, part)));
  const failed = read.find((part) => "error" in part);
  if (failed) return failed;
  const runs = distinctRuns(read.flatMap((part) => ("runs" in part ? part.runs : [])));
  if (runs.length >= listing.total) return { runs };
  return { error: `${what} read in parts as ${String(runs.length)} against GitHub's ${String(listing.total)}` };
}

// A first sync makes hundreds of requests, and one connection reset among them should not stop it.
// A rate-limited retry costs nothing: the gate answers it without asking.
const DAY_ATTEMPTS = 2;

async function readDay(runsIn: RunsIn, repo: string, day: string, branch: string, attemptsLeft = DAY_ATTEMPTS): Promise<DayRead> {
  const read = await windowRuns(runsIn, repo, dayWindow(day));
  if ("runs" in read) return { day, counts: dayCountsOf(read.runs, branch) };
  if (attemptsLeft > 1) return readDay(runsIn, repo, day, branch, attemptsLeft - 1);
  return { day, error: read.error };
}

/** The days oldest first, a few at a time, stopping after the first batch with a day that failed:
 *  no reading from it on is applied, so reading on would be spent. */
async function readDays(runsIn: RunsIn, repo: string, days: readonly string[], branch: string, done: DayRead[] = []): Promise<DayRead[]> {
  if (days.length === 0) return done;
  const batch = await Promise.all(days.slice(0, PARALLEL_REQUESTS).map((day) => readDay(runsIn, repo, day, branch)));
  const reads = [...done, ...batch];
  return batch.some((read) => "error" in read) ? reads : readDays(runsIn, repo, days.slice(PARALLEL_REQUESTS), branch, reads);
}

// Without a settled day, the search runs again (a day kept is no proof that none before it failed),
// and a day kept before the run it finds is read again too, so a run deleted there leaves the count.
async function startDay(source: CiSource, repo: string, ci: InsightsCi, today: string): Promise<{ day: string | null } | { error: string }> {
  if (ci.finalThrough !== null) return { day: addDays(ci.finalThrough, 1) };
  const found = await firstRunDay(source, repo, today);
  if ("error" in found) return found;
  const kept = Object.keys(ci.days).reduce<string | null>((first, day) => (first === null || day < first ? day : first), null);
  if (kept === null || found.day === null) return { day: kept ?? found.day };
  return { day: kept < found.day ? kept : found.day };
}

/** The CI record after reading the days not yet settled. Never throws; an error keeps what was read. */
export async function readCi(repo: string, ci: InsightsCi, now: Date, source: CiSource = githubCiSource): Promise<CiResult> {
  const today = dayOf(now);
  const branch = await source.defaultBranch(repo);
  if ("error" in branch) return { ci, error: branch.error };
  const start = await startDay(source, repo, ci, today);
  if ("error" in start) return { ci, error: start.error };
  if (start.day === null) return { ci: { ...ci, readThrough: today }, error: null };
  const reads = await readDays(gatedRuns(source), repo, daysFrom(start.day, today, MAX_DAYS_PER_SYNC), branch.branch);
  const failed = reads.find((read): read is { day: string; error: string } => "error" in read);
  return { ci: ciAfter(ci, reads, today), error: failed?.error ?? null };
}
