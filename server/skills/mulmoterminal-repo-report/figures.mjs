// The report's figures from pull requests and their turns. Pure: the window and the clock are passed in.
import { aloneFigures, ciFigures, endedIn, endedRuns, toStart } from "./ci.mjs";
import { asOf, hasVerdict, headOf, mergedOver, ranFor, wasOpenIn } from "./history.mjs";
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
const TEST_NAME = /\.(?:spec|test)\.|_test\.(?:go|py|rb)$|^test_.*\.py$|_spec\.rb$/;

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

/** The word of a conventional title, without its (scope) and !. Null for any other title. */
function prefixOf(title) {
  const word = title
    .split(":")[0]
    .trim()
    .replace(/!$/, "")
    .replace(/\([^()]*\)$/, "");
  return title.includes(":") && /^[a-z]+$/i.test(word) ? word.toLowerCase() : null;
}

/** How this repository titles its PRs, so that "no fixes" can be told from "fixes are called something else". */
function titlePrefixes(merged) {
  const counts = new Map();
  merged.map((pr) => prefixOf(pr.title)).forEach((prefix) => counts.set(prefix, (counts.get(prefix) ?? 0) + 1));
  return [...counts]
    .map(([prefix, prs]) => ({ prefix, prs }))
    .sort((a, b) => b.prs - a.prs)
    .slice(0, LIST_LIMIT);
}

/** Checks this repository merges over: they were failing on a good share of the heads they ran on at merge. */
export function toleratedChecks(prs) {
  const seen = new Map();
  const heads = new Map();
  prs.map(mergedOver).forEach(({ head, ran, failing }) => {
    const known = heads.get(head) ?? { ran: new Set(), failing: new Set() };
    heads.set(head, { ran: new Set([...known.ran, ...ran]), failing: new Set([...known.failing, ...failing]) });
  });
  heads.forEach(({ ran, failing }) =>
    ran.forEach((name) => {
      const count = seen.get(name) ?? { ran: 0, failed: 0 };
      seen.set(name, { ran: count.ran + 1, failed: count.failed + (failing.has(name) ? 1 : 0) });
    }),
  );
  return new Set([...seen].filter(([, { ran, failed }]) => failed > 1 && failed / ran >= TOLERATED_SHARE).map(([name]) => name));
}

const lengthOf = (segment) => segment.to - segment.from;
const sumOf = (segments) => segments.reduce((sum, segment) => sum + lengthOf(segment), 0);

/** The PRs people had open in the window, as they stood at its end, and their turns cut to it. */
export function measure(allPrs, window) {
  const known = allPrs.filter((pr) => wasOpenIn(pr, window)).map((pr) => asOf(pr, window.until));
  const people = known.filter((pr) => !pr.authorIsBot);
  const tolerated = toleratedChecks(people);
  const turns = people.map((pr) => {
    const whole = turnsOf(pr, window.until, tolerated);
    const segments = whole.map((segment) => ({ ...segment, from: Math.max(segment.from, window.since) })).filter((segment) => segment.to > segment.from);
    return { pr, segments, openMs: sumOf(whole), current: pr.endAt === null ? (whole.at(-1) ?? null) : null };
  });
  return { people, turns, tolerated, bots: known.length - people.length };
}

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
    .filter(({ current }) => current !== null)
    .map(({ pr, current, openMs }) => {
      const { turn, login, from } = current;
      return { number: pr.number, title: pr.title, turn, login, waitingHours: hours(window.until - from), openHours: hours(openMs) };
    })
    .sort((a, b) => b.waitingHours - a.waitingHours)
    .slice(0, LIST_LIMIT);
}

const spread = (entries) => {
  const lengths = entries.map(({ openMs }) => openMs);
  return { prs: entries.length, medianHours: hours(median(lengths) ?? 0), p90Hours: hours(percentile(lengths, P90) ?? 0) };
};
const bucketed = (merged, valueOf, bounds) =>
  bounds.map(([from, to]) => ({ from, to: to === Infinity ? null : to, ...spread(merged.filter(({ pr }) => valueOf(pr) >= from && valueOf(pr) <= to)) }));
const commitsAfterOpen = (pr) => pr.commits.filter((commit) => commit.at > pr.createdAt).length;

const SIZE_BOUNDS = [[0, 100], [101, 400], [401, 1000], [1001, Infinity]]; // prettier-ignore
const COMMIT_BOUNDS = [[0, 0], [1, 2], [3, 5], [6, Infinity]]; // prettier-ignore

/** The checks a PR stopped waiting for CI on: a CI turn of it ended the moment they finished. One entry per
 *  finish, though stacked PRs share commits. */
function lastToFinish(turns) {
  const finishes = turns.flatMap(({ pr, segments }) =>
    segments
      .filter((segment) => segment.turn === "ci")
      .flatMap(({ to }) => {
        const commit = headOf({ commits: pr.commits.filter(({ at }) => at < to) });
        const ended = (commit?.checks ?? []).filter((check) => ranFor(check) !== null && check.end === to);
        return ended.map((check) => [JSON.stringify([commit.id, check.name, check.end]), check]);
      }),
  );
  return [...new Map(finishes).values()];
}

/** A commit status, unlike a check run, says when it ended and never when it started. */
const hasStart = (check) => check.start !== null;

function lengthsOf(runs) {
  const minutes = runs.filter(hasStart).map((check) => (check.end - check.start) / MINUTE_MS);
  return { medianMinutes: round1(median(minutes)), p90Minutes: round1(percentile(minutes, P90)) };
}

/** A cancelled run is left out: how long it got says nothing about how long the check takes. */
const isRun = (check) => !check.cancelled && (hasVerdict(check) || ranFor(check) !== null);

function checksOf(turns, window, alone) {
  const ended = endedRuns(turns, window).filter(isRun);
  const last = lastToFinish(turns)
    .filter((check) => endedIn(check, window))
    .map((check) => check.name);
  const aloneMs = ({ name }) => alone.get(name)?.ms ?? 0;
  return [...new Set([...ended.map((check) => check.name), ...last, ...alone.keys()])]
    .map((name) => {
      const runs = ended.filter((check) => check.name === name);
      const verdicts = runs.filter(hasVerdict);
      // Without a start nobody can tell whether a PR waited for it: that is not "never".
      const isUntimed = runs.length > 0 && !runs.some(hasStart);
      const finishes = last.filter((other) => other === name).length;
      return {
        ...{ name, runs: runs.length, failureShare: share(verdicts.filter((check) => check.failed).length, verdicts.length) },
        ...(isUntimed && !alone.has(name) ? { aloneHours: null, alonePrs: null } : aloneFigures(alone.get(name))),
        finishedLast: isUntimed && finishes === 0 ? null : finishes,
        ...lengthsOf(runs),
        ...toStart(runs),
      };
    })
    .sort((a, b) => aloneMs(b) - aloneMs(a) || b.finishedLast - a.finishedLast || b.runs - a.runs)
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

/** Features whose files a fix was merged into in the week after the feature merged, and in the week before.
 *  Only features with both weeks inside the window count, or the shorter side would look quieter. */
export function fixesAroundFeatures(merged, window) {
  const withFiles = merged.map((pr) => ({ pr, files: new Set(codeFiles(pr)) }));
  const fixes = withFiles.filter(({ pr }) => isFix(pr));
  const features = withFiles.filter(
    ({ pr, files }) => isFeature(pr) && files.size > 0 && pr.mergedAt - FOLLOW_UP_MS >= window.since && pr.mergedAt + FOLLOW_UP_MS < window.until,
  );
  const shares = (one, other) => [...one].some((file) => other.has(file));
  const within = (gap) => gap > 0 && gap <= FOLLOW_UP_MS;
  const count = (near) => features.filter((feature) => fixes.some((fix) => near(feature.pr, fix.pr) && shares(feature.files, fix.files))).length;
  return {
    features: features.length,
    withFixInWeekAfter: count((feature, fix) => within(fix.mergedAt - feature.mergedAt)),
    withFixInWeekBefore: count((feature, fix) => within(feature.mergedAt - fix.mergedAt)),
  };
}

export function figuresFrom({ people, turns: all, tolerated, bots }, window) {
  const turns = all.filter(({ segments }) => segments.length > 0);
  const runs = endedRuns(turns, window).filter(isRun);
  const finished = all.filter(({ pr }) => pr.mergedAt !== null && pr.mergedAt >= window.since);
  const merged = finished.map(({ pr }) => pr);
  const { alone, ci } = ciFigures(turns, merged, window);
  return {
    prs: {
      ...{ measured: turns.length, merged: merged.length, byBotsLeftOut: bots },
      ...{ cutShort: people.filter((pr) => pr.cut).length, toleratedChecks: [...tolerated] },
    },
    openToMerge: spread(finished),
    waiting: waitingOf(turns, window),
    // Apart, because a few abandoned PRs can outweigh everything that was finished.
    waitingOfMerged: waitingOf(
      turns.filter(({ pr }) => merged.includes(pr)),
      window,
    ),
    concentration: concentration(turns),
    heldBy: heldBy(turns),
    openNow: openNow(turns, window),
    bySize: bucketed(finished, (pr) => pr.size, SIZE_BOUNDS),
    byCommitsAfterOpen: bucketed(finished, commitsAfterOpen, COMMIT_BOUNDS),
    checkRuns: { ended: runs.length, withoutStart: runs.filter((check) => !hasStart(check)).length },
    checks: checksOf(turns, window, alone),
    ci,
    bugs: {
      fixPrs: merged.filter(isFix).length,
      fixShare: share(merged.filter(isFix).length, merged.length),
      titlePrefixes: titlePrefixes(merged),
      files: bugFiles(merged),
      aroundFeatures: fixesAroundFeatures(merged, window),
    },
  };
}

export const figuresOf = (allPrs, window) => figuresFrom(measure(allPrs, window), window);
