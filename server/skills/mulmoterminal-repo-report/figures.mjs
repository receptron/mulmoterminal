// The report's figures from pull requests and their turns. Pure: the window and the clock are passed in.
import { median, percentile, round1, totalMs, unionWithin } from "./intervals.mjs";
import { TURNS, turnsOf } from "./turns.mjs";

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * HOUR_MS;
const LONG_GAP_MS = 4 * HOUR_MS;
const FOLLOW_UP_MS = 7 * DAY_MS;
const P90 = 0.9;
const TOP_SHARE = 0.1;
const LIST_LIMIT = 15;
const EVIDENCE_LIMIT = 5;
const MIN_FILE_PRS = 4;
const MIN_FILE_FIXES = 2;
const TOLERATED_SHARE = 0.2;
const Z_95 = 1.96;

const FIX_TITLE = /^\s*(?:fix|bug|bugfix|hotfix)\b/i;
const FEATURE_TITLE = /^\s*(?:feat|feature)\b/i;
// Files that change with almost every PR, or whose change says nothing about a defect.
const NOT_CODE_FOLDERS = new Set(["test", "tests", "__tests__", "spec", "e2e", "doc", "docs", "plans", "locale", "locales", "i18n", "__snapshots__", "dist"]);
const NOT_CODE_EXTENSIONS = new Set(["md", "mdx", "txt", "lock", "png", "jpg", "jpeg", "gif", "svg", "snap"]);
const NOT_CODE_NAMES = new Set(["package.json", "package-lock.json", "pnpm-lock.yaml", "go.sum"]);
const TEST_NAME = /\.(?:spec|test)\./;

const hours = (ms) => round1(ms / HOUR_MS);
const share = (part, whole) => (whole === 0 ? null : Math.round((part / whole) * 100) / 100);

export const isFix = (pr) => FIX_TITLE.test(pr.title) || pr.bugLabel;
export const isFeature = (pr) => !isFix(pr) && FEATURE_TITLE.test(pr.title);

function isCode(file) {
  const folders = file.toLowerCase().split("/");
  const name = folders.pop();
  if (folders.some((folder) => NOT_CODE_FOLDERS.has(folder))) return false;
  return !NOT_CODE_NAMES.has(name) && !NOT_CODE_EXTENSIONS.has(name.split(".").at(-1)) && !TEST_NAME.test(name);
}

export const codeFiles = (pr) => pr.files.filter(isCode);

/** A conventional title: one word, perhaps a (scope) and a !, then a colon. */
const hasPrefix = (title) =>
  /^[a-z]+$/i.test(
    title
      .split(":")[0]
      .trim()
      .replace(/!$/, "")
      .replace(/\([^()]*\)$/, ""),
  ) && title.includes(":");

const headOf = (pr) => pr.commits.reduce((newest, commit) => (newest === null || commit.at >= newest.at ? commit : newest), null);
const failedNames = (commit) => (commit?.checks ?? []).filter((check) => check.failed).map((check) => check.name);

/** Checks this repository merges over: they failed on a good share of the heads they ran on at merge. */
export function toleratedChecks(prs) {
  const seen = new Map();
  prs
    .filter((pr) => pr.mergedAt !== null)
    .flatMap((pr) => headOf(pr)?.checks ?? [])
    .forEach((check) => {
      const count = seen.get(check.name) ?? { ran: 0, failed: 0 };
      seen.set(check.name, { ran: count.ran + 1, failed: count.failed + (check.failed ? 1 : 0) });
    });
  return new Set([...seen].filter(([, { ran, failed }]) => failed > 1 && failed / ran >= TOLERATED_SHARE).map(([name]) => name));
}

/** The turns of every PR, cut to the window. A merged PR was not held by a check that failed on its merged head. */
export function windowTurns(prs, window) {
  const tolerated = toleratedChecks(prs);
  return prs.map((pr) => {
    const ignored = pr.mergedAt === null ? tolerated : new Set([...tolerated, ...failedNames(headOf(pr))]);
    const whole = turnsOf(pr, window.until, ignored);
    const segments = whole.map((segment) => ({ ...segment, from: Math.max(segment.from, window.since) })).filter((segment) => segment.to > segment.from);
    return { pr, segments, current: whole.at(-1) ?? null };
  });
}

const lengthOf = (segment) => segment.to - segment.from;
const sumOf = (segments) => segments.reduce((sum, segment) => sum + lengthOf(segment), 0);
const wallOf = (segments, window) =>
  totalMs(
    unionWithin(
      segments.map((segment) => [segment.from, segment.to]),
      window.since,
      window.until,
    ),
  );

function waitingByTurn(turns, window) {
  const all = turns.flatMap(({ segments }) => segments);
  const open = sumOf(all);
  return Object.fromEntries(
    TURNS.map((turn) => {
      const mine = all.filter((segment) => segment.turn === turn);
      const long = mine.filter((segment) => lengthOf(segment) > LONG_GAP_MS);
      return [
        turn,
        { hours: hours(sumOf(mine)), share: share(sumOf(mine), open), wallClockHours: hours(wallOf(mine, window)), hoursInGapsOver4h: hours(sumOf(long)) },
      ];
    }),
  );
}

const waitingOf = (turns, window) => ({ openHours: hours(sumOf(turns.flatMap(({ segments }) => segments))), byTurn: waitingByTurn(turns, window) });

const slowest = (turns) => turns.map(({ pr, segments }) => ({ pr, segments, ms: sumOf(segments) })).sort((a, b) => b.ms - a.ms);

function concentration(turns) {
  const ranked = slowest(turns);
  const top = ranked.slice(0, Math.ceil(ranked.length * TOP_SHARE));
  const total = ranked.reduce((sum, entry) => sum + entry.ms, 0);
  return {
    slowestTenthPrs: top.length,
    shareOfOpenTime: share(
      top.reduce((sum, entry) => sum + entry.ms, 0),
      total,
    ),
    slowest: ranked.slice(0, LIST_LIMIT).map(({ pr, segments, ms }) => ({
      ...{ number: pr.number, title: pr.title, hours: hours(ms) },
      byTurn: Object.fromEntries(
        TURNS.map((turn) => [turn, hours(sumOf(segments.filter((segment) => segment.turn === turn)))]).filter(([, value]) => value > 0),
      ),
    })),
  };
}

/** What waited on each login, per role. A login that is null was nobody in particular. */
function heldBy(turns) {
  const groups = new Map();
  turns.forEach(({ pr, segments }) =>
    segments
      .filter((segment) => segment.turn !== "ci" && segment.turn !== "draft")
      .forEach((segment) => {
        const key = JSON.stringify([segment.login, segment.turn]);
        const group = groups.get(key) ?? { login: segment.login, turn: segment.turn, prs: new Set(), waits: [] };
        group.prs.add(pr.number);
        group.waits.push(lengthOf(segment));
        groups.set(key, group);
      }),
  );
  return [...groups.values()]
    .map(({ login, turn, prs, waits }) => ({
      ...{ login, turn, prs: prs.size, hours: hours(waits.reduce((sum, wait) => sum + wait, 0)) },
      ...{ medianWaitHours: hours(median(waits)), p90WaitHours: hours(percentile(waits, P90)) },
    }))
    .sort((a, b) => b.hours - a.hours)
    .slice(0, LIST_LIMIT);
}

function openNow(turns, window) {
  return turns
    .filter(({ pr }) => pr.endAt === null || pr.endAt > window.until)
    .map(({ pr, current }) => {
      const { turn, login, from } = current;
      return { number: pr.number, title: pr.title, turn, login, waitingHours: hours(window.until - from), openHours: hours(window.until - pr.createdAt) };
    })
    .sort((a, b) => b.waitingHours - a.waitingHours)
    .slice(0, LIST_LIMIT);
}

const openMs = (pr) => pr.mergedAt - pr.createdAt;
const spread = (prs) => ({ prs: prs.length, medianHours: hours(median(prs.map(openMs)) ?? 0), p90Hours: hours(percentile(prs.map(openMs), P90) ?? 0) });
const bucketed = (merged, valueOf, bounds) =>
  bounds.map(([from, to]) => ({ from, to: to === Infinity ? null : to, ...spread(merged.filter((pr) => valueOf(pr) >= from && valueOf(pr) <= to)) }));
const pushesAfterOpen = (pr) => pr.commits.filter((commit) => commit.at > pr.createdAt).length;

const SIZE_BOUNDS = [[0, 100], [101, 400], [401, 1000], [1001, Infinity]]; // prettier-ignore
const PUSH_BOUNDS = [[0, 0], [1, 2], [3, 5], [6, Infinity]]; // prettier-ignore

function checksOf(prs, window) {
  const groups = new Map();
  const group = (name) => {
    const found = groups.get(name) ?? { name, minutes: [], runs: 0, failures: 0, finishedLast: 0 };
    groups.set(name, found);
    return found;
  };
  prs
    .flatMap((pr) => pr.commits)
    .filter((commit) => commit.at >= window.since && commit.at <= window.until)
    .forEach((commit) => {
      const done = commit.checks.filter((check) => check.end !== null && (check.failed || check.passed));
      done.forEach((check) => {
        const found = group(check.name);
        found.runs += 1;
        if (check.failed) found.failures += 1;
        if (check.start !== null) found.minutes.push((check.end - check.start) / MINUTE_MS);
      });
      const last = done.reduce((slow, check) => (slow === null || check.end > slow.end ? check : slow), null);
      if (last) group(last.name).finishedLast += 1;
    });
  return [...groups.values()]
    .map(({ name, minutes, runs, failures, finishedLast }) => ({
      ...{ name, runs, failureShare: share(failures, runs), finishedLast },
      ...{ medianMinutes: round1(median(minutes)), p90Minutes: round1(percentile(minutes, P90)) },
    }))
    .sort((a, b) => b.finishedLast - a.finishedLast || b.runs - a.runs)
    .slice(0, LIST_LIMIT);
}

/** The low end of the 95% interval of a share: two fixes out of two is not more certain than 12 of 20. */
export function wilsonLow(part, whole) {
  if (whole === 0) return 0;
  const rate = part / whole;
  const z2 = Z_95 * Z_95;
  const spreadBy = Z_95 * Math.sqrt((rate * (1 - rate) + z2 / (4 * whole)) / whole);
  return (rate + z2 / (2 * whole) - spreadBy) / (1 + z2 / whole);
}

function bugFiles(merged) {
  const touched = new Map();
  merged.forEach((pr) =>
    codeFiles(pr).forEach((file) => {
      const entry = touched.get(file) ?? { file, prs: 0, fixes: [] };
      entry.prs += 1;
      if (isFix(pr)) entry.fixes.push(pr.number);
      touched.set(file, entry);
    }),
  );
  return [...touched.values()]
    .filter((entry) => entry.prs >= MIN_FILE_PRS && entry.fixes.length >= MIN_FILE_FIXES)
    .map(({ file, prs, fixes }) => ({
      file,
      prs,
      fixPrs: fixes.length,
      share: share(fixes.length, prs),
      atLeast: Math.round(wilsonLow(fixes.length, prs) * 100) / 100,
      examples: [...fixes].sort((a, b) => b - a).slice(0, EVIDENCE_LIMIT),
    }))
    .sort((a, b) => b.atLeast - a.atLeast || b.fixPrs - a.fixPrs)
    .slice(0, LIST_LIMIT);
}

/** Fixes on the files of a feature in the week after it merged, and in the week before it opened. Only
 *  features with both weeks inside the window count, or the shorter side would look quieter. */
export function fixesAroundFeatures(merged, window) {
  const withFiles = merged.map((pr) => ({ pr, files: new Set(codeFiles(pr)) }));
  const fixes = withFiles.filter(({ pr }) => isFix(pr));
  const features = withFiles.filter(
    ({ pr, files }) => isFeature(pr) && files.size > 0 && pr.createdAt - FOLLOW_UP_MS >= window.since && pr.mergedAt + FOLLOW_UP_MS <= window.until,
  );
  const shares = (one, other) => [...one].some((file) => other.has(file));
  const within = (gap) => gap > 0 && gap <= FOLLOW_UP_MS;
  const count = (near) => features.filter((feature) => fixes.some((fix) => near(feature.pr, fix.pr) && shares(feature.files, fix.files))).length;
  return {
    features: features.length,
    withFixInWeekAfter: count((feature, fix) => within(fix.createdAt - feature.mergedAt)),
    withFixInWeekBefore: count((feature, fix) => within(feature.createdAt - fix.mergedAt)),
  };
}

export function figuresOf(allPrs, window) {
  const people = allPrs.filter((pr) => !pr.authorIsBot);
  const turns = windowTurns(people, window).filter(({ segments }) => segments.length > 0);
  const merged = people.filter((pr) => pr.mergedAt !== null && pr.mergedAt >= window.since && pr.mergedAt <= window.until);
  return {
    prs: {
      ...{ measured: turns.length, merged: merged.length, byBotsLeftOut: allPrs.length - people.length },
      ...{ cutShort: people.filter((pr) => pr.cut).length, toleratedChecks: [...toleratedChecks(people)] },
    },
    openToMerge: spread(merged),
    waiting: waitingOf(turns, window),
    // Apart, because a few abandoned PRs can outweigh everything that was finished.
    waitingOfMerged: waitingOf(
      turns.filter(({ pr }) => merged.includes(pr)),
      window,
    ),
    concentration: concentration(turns),
    heldBy: heldBy(turns),
    openNow: openNow(turns, window),
    bySize: bucketed(merged, (pr) => pr.size, SIZE_BOUNDS),
    byPushesAfterOpen: bucketed(merged, pushesAfterOpen, PUSH_BOUNDS),
    checks: checksOf(people, window),
    bugs: {
      fixPrs: merged.filter(isFix).length,
      fixShare: share(merged.filter(isFix).length, merged.length),
      titlesWithPrefixShare: share(merged.filter((pr) => hasPrefix(pr.title)).length, merged.length),
      files: bugFiles(merged),
      aroundFeatures: fixesAroundFeatures(merged, window),
    },
  };
}
