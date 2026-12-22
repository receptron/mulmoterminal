// What pull requests waited for while their turn was `ci`, and the runs that were cancelled. Pure.
import { hasVerdict, headOf, ranFor } from "./history.mjs";
import { cutAt, median, percentile, round1, unionWithin, totalMs } from "./intervals.mjs";

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const LIST_LIMIT = 15;
const MIN_MEMBERS = 2;
const P90 = 0.9;

const isBalanced = (text) => text.split("(").length === text.split(")").length;

/** What a matrix job's name says before its trailing "(…)", which may hold brackets of its own. Null for a job of its own. */
export function groupOf(name) {
  if (!name.endsWith(")")) return null;
  const opening = [...name.matchAll(/\(/g)].map((match) => match.index).findLast((index) => isBalanced(name.slice(index)));
  return opening === undefined ? null : name.slice(0, opening).trimEnd() || null;
}

const isRunningAt = (check, at, until) => {
  const span = ranFor(check, until);
  return span !== null && span[0] <= at && at < span[1];
};

const checksAt = (pr, at) => headOf({ commits: pr.commits.filter((commit) => commit.at <= at) })?.checks ?? [];

/** GitHub dates the start of a run cancelled before it had a runner at its creation, so nobody can tell that a cancelled
 *  one ran, nor one that ended after the period, which may have been cancelled then. */
const mayNotHaveRun = (check) => check.cancelled || check.unfinished === true;

function runningAt(pr, at, until) {
  const known = checksAt(pr, at).filter((check) => !check.queued && isRunningAt(check, at, until));
  return { names: [...new Set(known.map((check) => check.name))], isUnsure: known.some(mayNotHaveRun) };
}

/** [{ number, ms, names, isUnsure }]: every `ci` turn cut wherever a check of its newest commit starts or ends, with
 *  the names running in that piece. Two runs of one name count once: a faster check is faster in both. */
export const piecesOfCi = (turns, until) =>
  turns.flatMap(({ pr, segments }) => {
    const edges = pr.commits.flatMap(({ at, checks }) => [at, ...checks.flatMap((check) => ranFor(check, until) ?? [])]);
    return segments
      .filter((segment) => segment.turn === "ci")
      .flatMap(({ from, to }) => cutAt([from, to], edges))
      .map(([from, to]) => ({ number: pr.number, ms: to - from, ...runningAt(pr, from, until) }));
  });

/** Map of key to { ms, prs } over the pieces in which nothing but checks of that key was running. */
export function aloneBy(pieces, keyOf) {
  const alone = new Map();
  pieces.forEach(({ number, ms, names, isUnsure }) => {
    const [key, ...others] = new Set(names.map(keyOf));
    if (key === undefined || others.length > 0 || isUnsure) return;
    const entry = alone.get(key) ?? { ms: 0, prs: new Set() };
    alone.set(key, { ms: entry.ms + ms, prs: entry.prs.add(number) });
  });
  return alone;
}

export const aloneFigures = (entry) => ({ aloneHours: round1((entry?.ms ?? 0) / HOUR_MS), alonePrs: entry?.prs.size ?? 0 });

function matrixGroups(pieces) {
  // A job named like the matrix is not one of its members.
  const keyOf = (group) => `group ${group}`;
  const alone = aloneBy(pieces, (name) => (groupOf(name) === null ? `job ${name}` : keyOf(groupOf(name))));
  const aloneMs = ({ name }) => alone.get(keyOf(name))?.ms ?? 0;
  const names = [...new Set(pieces.flatMap((piece) => piece.names))];
  return [...new Set(names.map(groupOf))]
    .filter((name) => name !== null)
    .map((name) => ({ name, checks: names.filter((member) => groupOf(member) === name).length }))
    .filter(({ checks }) => checks >= MIN_MEMBERS)
    .sort((a, b) => aloneMs(b) - aloneMs(a))
    .slice(0, LIST_LIMIT)
    .map((group) => ({ ...group, ...aloneFigures(alone.get(keyOf(group.name))) }));
}

export const endedIn = ({ end }, { since, until }) => end !== null && end >= since && end < until;

/** The runs that ended in the window, once each though stacked PRs share commits. */
export function endedRuns(turns, window) {
  const commits = new Map(turns.flatMap(({ pr }) => pr.commits).map((commit) => [commit.id, commit]));
  return [...commits.values()].flatMap((commit) => commit.checks.filter((check) => endedIn(check, window)));
}

function cancelledRuns(turns, window) {
  const runs = endedRuns(turns, window).filter((check) => check.cancelled);
  const spent = runs.map(({ start, end }) => (start === null ? 0 : Math.max(0, end - start)));
  return { runs: runs.length, minutes: round1(spent.reduce((sum, ms) => sum + ms, 0) / MINUTE_MS) };
}

/** How long finished runs took to start after their workflow was set off, also those that passed or failed within a
 *  second. A skipped job never started, and of a cancelled one it is not known. */
export function toStart(runs) {
  const waits = runs
    .filter((check) => check.triggered !== null && check.start !== null && !check.cancelled && (hasVerdict(check) || ranFor(check) !== null))
    .map((check) => Math.max(0, check.start - check.triggered) / MINUTE_MS);
  return { medianMinutesToStart: round1(median(waits)), p90MinutesToStart: round1(percentile(waits, P90)) };
}

/** The spans of the checks waited for at an instant. One still running has no end yet. */
const spansAt = (pr, at) =>
  checksAt(pr, at)
    .map((check) => ranFor(check, Infinity))
    .filter((span) => span !== null);

/** The check whose end ended a stretch of CI. Null when a merge or the end of the period did, also between two jobs. */
function lastToFinish(spans, to) {
  if (spans.some(([start, end]) => start < to && end > to)) return null;
  return spans.filter(([, end]) => end === to).sort((a, b) => a[0] - b[0])[0] ?? null;
}

/** One stretch of CI on one commit, in ms. `idle` is the part of `beforeStart` in which nothing ran. */
function stretchOf(pr, [from, to], isLast) {
  const spans = spansAt(pr, from);
  const isCancelledAtEnd = checksAt(pr, from).some((check) => check.cancelled && check.end === to);
  const last = isLast && !isCancelledAtEnd ? lastToFinish(spans, to) : null;
  if (last === null) return { beforeStart: 0, idle: 0, whileRunning: 0, other: to - from };
  const start = Math.max(from, last[0]);
  const idle = start - from - totalMs(unionWithin(spans, from, start));
  return { beforeStart: start - from, idle, whileRunning: to - start, other: 0 };
}

/** Every `ci` turn, cut where a newer commit replaced the one being checked. */
export const stretchesOfCi = (turns) =>
  turns.flatMap(({ pr, segments }) =>
    segments
      .filter((segment) => segment.turn === "ci")
      .flatMap(({ from, to }) =>
        cutAt(
          [from, to],
          pr.commits.map(({ at }) => at),
        ).map((span) => stretchOf(pr, span, span[1] === to)),
      ),
  );

function turnHours(turns) {
  const stretches = stretchesOfCi(turns);
  const hoursOf = (part) => round1(stretches.reduce((sum, stretch) => sum + stretch[part], 0) / HOUR_MS);
  return {
    ...{ beforeLastToFinishStarted: hoursOf("beforeStart"), ofThatNothingRunning: hoursOf("idle") },
    ...{ whileLastToFinishRan: hoursOf("whileRunning"), replacedOrUnfinished: hoursOf("other") },
  };
}

/** By its start, so not one that waited without having begun. */
const wasUnfinishedAtMerge = (pr, until) =>
  (headOf(pr)?.checks ?? []).some((check) => !check.queued && check.start < pr.mergedAt && isRunningAt(check, pr.mergedAt, until));

const RESULTS = ["queued", "unfinished", "running", "failed", "passed", "cancelled"];

/** The newest commit and its checks, for the facts per PR. `result` is null for a skipped or neutral check. */
export function lastCommitOf(pr) {
  const head = headOf(pr);
  const checks = (head?.checks ?? []).map((check) => ({
    ...{ name: check.name, triggered: check.triggered, start: check.queued ? null : check.start, end: check.end },
    result: RESULTS.find((result) => check[result] && (result !== "running" || check.end === null)) ?? null,
  }));
  return head && { id: head.id, at: head.at, checks };
}

/** { alone, ci }: the time each check alone kept PRs waiting, by name, and the figures of CI as a whole. `merged` are the
 *  PRs merged in the window. */
export function ciFigures(turns, merged, window) {
  const pieces = piecesOfCi(turns, window.until);
  return {
    alone: aloneBy(pieces, (name) => name),
    ci: {
      ...toStart(endedRuns(turns, window)),
      ...{ hours: turnHours(turns), groups: matrixGroups(pieces) },
      ...{ cancelled: cancelledRuns(turns, window), mergedWithUnfinishedChecks: merged.filter((pr) => wasUnfinishedAtMerge(pr, window.until)).length },
    },
  };
}
