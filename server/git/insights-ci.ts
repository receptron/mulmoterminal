// A repository's workflow runs (#4124), counted per UTC day. GitHub lists at most 1000 runs for one
// `created` filter and 40000 unfiltered, so each day is asked for on its own, by the hour when it
// holds more. Days older than FINAL_AFTER_DAYS are read once; the rest are read again every sync.
import type { InsightsCi } from "../../common/repoInsights.js";
import { GH_MISSING_STDERR } from "./gh.js";
import { GITHUB_HOST } from "./forge-host.js";
import { addDays, ciAfter, dayCountsOf, dayOf, daysFrom, daySpan, runListingOf, type CiRun, type DayRead } from "./insights-ci-parse.js";
import { spawnCollect } from "./spawn-collect.js";

const GH_TIMEOUT_MS = 90_000;
const STDERR_LIMIT = 300;
const LISTING_LIMIT = 1000;
const HOURS = 24;
// GitHub Actions opened in beta in August 2019; no run is older.
const ACTIONS_FIRST_DAY = "2019-08-01";
// A first sync of a long-lived repository is spread over several, so none runs for hours.
export const MAX_DAYS_PER_SYNC = 400;
const PARALLEL_REQUESTS = 4;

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

/** `read` over the items in order, PARALLEL_REQUESTS at a time, so a day split by the hour does not
 *  start dozens of gh processes at once. */
async function inBatches<T, R>(items: readonly T[], read: (item: T) => Promise<R>): Promise<R[]> {
  const batches = Array.from({ length: Math.ceil(items.length / PARALLEL_REQUESTS) }, (_, index) =>
    items.slice(index * PARALLEL_REQUESTS, (index + 1) * PARALLEL_REQUESTS),
  );
  return batches.reduce<Promise<R[]>>(async (previous, batch) => [...(await previous), ...(await Promise.all(batch.map(read)))], Promise.resolve([]));
}

const hourWindows = (day: string): string[] =>
  Array.from({ length: HOURS }, (_, hour) => {
    const from = `${day}T${String(hour).padStart(2, "0")}`;
    return `${from}:00:00Z..${from}:59:59Z`;
  });

/** Every run of a window, or an error when the listing and its count disagree. */
async function wholeWindow(source: CiSource, repo: string, window: string): Promise<{ runs: CiRun[] } | { error: string }> {
  const listing = await source.runsIn(repo, window);
  if ("error" in listing) return listing;
  if (listing.runs.length === listing.total) return { runs: listing.runs };
  return { error: `the workflow runs of ${repo} on ${window} read as ${String(listing.runs.length)} against GitHub's ${String(listing.total)}` };
}

async function dayRuns(source: CiSource, repo: string, day: string): Promise<{ runs: CiRun[] } | { error: string }> {
  const listing = await source.runsIn(repo, day);
  if ("error" in listing) return listing;
  if (listing.total <= LISTING_LIMIT) return listing.runs.length === listing.total ? { runs: listing.runs } : wholeWindow(source, repo, day);
  const hours = await inBatches(hourWindows(day), (window) => wholeWindow(source, repo, window));
  const failed = hours.find((hour) => "error" in hour);
  return failed ?? { runs: hours.flatMap((hour) => ("runs" in hour ? hour.runs : [])) };
}

// A first sync makes hundreds of requests, and one connection reset among them should not stop it.
const DAY_ATTEMPTS = 2;

async function readDay(source: CiSource, repo: string, day: string, branch: string, attemptsLeft = DAY_ATTEMPTS): Promise<DayRead> {
  const read = await dayRuns(source, repo, day);
  if ("runs" in read) return { day, counts: dayCountsOf(read.runs, branch) };
  return attemptsLeft > 1 ? readDay(source, repo, day, branch, attemptsLeft - 1) : { day, error: read.error };
}

async function startDay(source: CiSource, repo: string, ci: InsightsCi, today: string): Promise<{ day: string | null } | { error: string }> {
  if (ci.finalThrough !== null) return { day: addDays(ci.finalThrough, 1) };
  const kept = Object.keys(ci.days).reduce<string | undefined>((first, day) => (first === undefined || day < first ? day : first), undefined);
  return kept === undefined ? firstRunDay(source, repo, today) : { day: kept };
}

/** The CI record after reading the days not yet settled. Never throws; an error keeps what was read. */
export async function readCi(repo: string, ci: InsightsCi, now: Date, source: CiSource = githubCiSource): Promise<CiResult> {
  const today = dayOf(now);
  const branch = await source.defaultBranch(repo);
  if ("error" in branch) return { ci, error: branch.error };
  const start = await startDay(source, repo, ci, today);
  if ("error" in start) return { ci, error: start.error };
  if (start.day === null) return { ci: { ...ci, readThrough: today }, error: null };
  const reads = await inBatches(daysFrom(start.day, today, MAX_DAYS_PER_SYNC), (day) => readDay(source, repo, day, branch.branch));
  const failed = reads.find((read): read is { day: string; error: string } => "error" in read);
  return { ci: ciAfter(ci, reads, today), error: failed?.error ?? null };
}
