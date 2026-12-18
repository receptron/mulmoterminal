// A repository's workflow runs (#4124), counted per UTC day. GitHub lists at most 1000 runs for one
// `created` filter and 40000 unfiltered, so each day is asked for on its own, by the hour when it
// holds more. Days older than FINAL_AFTER_DAYS are read once; the rest are read again every sync.
import type { InsightsCi } from "../../common/repoInsights.js";
import { GH_MISSING_STDERR } from "./gh.js";
import { GITHUB_HOST } from "./forge-host.js";
import {
  addDays,
  ciAfter,
  dayCountsOf,
  dayOf,
  daysFrom,
  daySpan,
  distinctRuns,
  isRateLimited,
  runListingOf,
  wholeListing,
  type CiRun,
  type DayRead,
} from "./insights-ci-parse.js";
import { spawnCollect } from "./spawn-collect.js";

const GH_TIMEOUT_MS = 90_000;
const STDERR_LIMIT = 300;
const LISTING_LIMIT = 1000;
const HOURS = 24;
// GitHub Actions opened in beta in August 2019; no run is older.
const ACTIONS_FIRST_DAY = "2019-08-01";
// A first sync of a long-lived repository is spread over several, so none runs for hours.
export const MAX_DAYS_PER_SYNC = 400;
export type CiResult = { ci: InsightsCi; error: string | null };

export interface CiSource {
  defaultBranch: (repo: string) => Promise<{ branch: string } | { error: string }>;
  /** Whether any run was created before `day`; filters on a range are reliable for zero against not. */
  anyBefore: (repo: string, day: string) => Promise<{ any: boolean } | { error: string }>;
  /** The runs created in `window`, a day or an hour, as GitHub's `created` filter spells it. */
  runsIn: (repo: string, window: string) => Promise<{ total: number; runs: CiRun[] } | { error: string }>;
}

const gh = (args: string[]) => spawnCollect("gh", args, { errorStderr: GH_MISSING_STDERR, timeoutMs: GH_TIMEOUT_MS });

const ghError = (stderr: string, what: string): string => (stderr.trim() || `gh could not read ${what}`).slice(0, STDERR_LIMIT);

const runsUrl = (repo: string, created: string, perPage: number): string =>
  `repos/${repo}/actions/runs?per_page=${String(perPage)}&exclude_pull_requests=true&created=${encodeURIComponent(created)}`;

export const runsArgs = (repo: string, window: string): string[] => [
  "api",
  "--hostname",
  GITHUB_HOST,
  "--paginate",
  runsUrl(repo, window, 100),
  "--jq",
  "{total: .total_count, runs: [.workflow_runs[] | [.id, .event, .head_branch, .conclusion]]} | tojson",
];

export const githubCiSource: CiSource = {
  async defaultBranch(repo) {
    const run = await gh(["api", "--hostname", GITHUB_HOST, `repos/${repo}`, "--jq", ".default_branch"]);
    const branch = run.stdout.trim();
    return run.ok && branch !== "" ? { branch } : { error: ghError(run.stderr, `the default branch of ${repo}`) };
  },
  async anyBefore(repo, day) {
    const run = await gh(["api", "--hostname", GITHUB_HOST, runsUrl(repo, `<${day}`, 1), "--jq", ".total_count"]);
    const total = Number(run.stdout.trim());
    return run.ok && Number.isInteger(total) ? { any: total > 0 } : { error: ghError(run.stderr, `the workflow runs of ${repo}`) };
  },
  async runsIn(repo, window) {
    const run = await gh(runsArgs(repo, window));
    if (!run.ok) return { error: ghError(run.stderr, `the workflow runs of ${repo} on ${window}`) };
    return runListingOf(run.stdout) ?? { error: `the workflow runs of ${repo} on ${window} did not read` };
  },
};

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

// One read lets this many requests run at once, however they nest (a day split by the hour).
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
      const listing = await source.runsIn(repo, window);
      if ("error" in listing && isRateLimited(listing.error)) state.limitedBy = listing.error;
      return listing;
    } finally {
      release();
    }
  };
}

const hourWindows = (day: string): string[] =>
  Array.from({ length: HOURS }, (_, hour) => {
    const from = `${day}T${String(hour).padStart(2, "0")}`;
    return `${from}:00:00Z..${from}:59:59Z`;
  });

type RunsIn = (repo: string, window: string) => Promise<Listing>;

/** A day's runs; past the listing limit, by the hour, the hours together holding at least what the
 *  day counted (a run created meanwhile can only add). */
async function dayRuns(runsIn: RunsIn, repo: string, day: string): Promise<{ runs: CiRun[] } | { error: string }> {
  const listing = await runsIn(repo, day);
  if ("error" in listing || listing.total <= LISTING_LIMIT) return wholeListing(listing, `the workflow runs of ${repo} on ${day}`);
  const hours = await Promise.all(
    hourWindows(day).map(async (window) => wholeListing(await runsIn(repo, window), `the workflow runs of ${repo} on ${window}`)),
  );
  const failed = hours.find((hour) => "error" in hour);
  if (failed) return failed;
  const runs = distinctRuns(hours.flatMap((hour) => ("runs" in hour ? hour.runs : [])));
  if (runs.length >= listing.total) return { runs };
  return { error: `the workflow runs of ${repo} on ${day} read by the hour as ${String(runs.length)} against GitHub's ${String(listing.total)}` };
}

// A first sync makes hundreds of requests, and one connection reset among them should not stop it.
// A rate-limited retry costs nothing: the gate answers it without asking.
const DAY_ATTEMPTS = 2;

async function readDay(runsIn: RunsIn, repo: string, day: string, branch: string, attemptsLeft = DAY_ATTEMPTS): Promise<DayRead> {
  const read = await dayRuns(runsIn, repo, day);
  if ("runs" in read) return { day, counts: dayCountsOf(read.runs, branch) };
  if (attemptsLeft > 1) return readDay(runsIn, repo, day, branch, attemptsLeft - 1);
  return { day, error: read.error };
}

/** The days oldest first, a few at a time, stopping after the first batch with a day that failed:
 *  nothing after it is kept, so reading on would be spent. */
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
