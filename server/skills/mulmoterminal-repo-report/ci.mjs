// What pull requests waited for while their turn was `ci`, and the runs that were cancelled. Pure.
import { headOf } from "./history.mjs";
import { cutAt, median, percentile, round1, unionWithin, totalMs } from "./intervals.mjs";

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const LIST_LIMIT = 15;
const MIN_MEMBERS = 2;
const P90 = 0.9;

const isBalanced = (text) => text.split("(").length === text.split(")").length;

/** The name of a matrix job without its trailing "(…)", which may hold brackets of its own. */
export function groupOf(name) {
  if (!name.endsWith(")")) return name;
  const opening = [...name.matchAll(/\(/g)].map((match) => match.index).findLast((index) => isBalanced(name.slice(index)));
  return name.slice(0, opening).trimEnd() || name;
}

/** [start, end], up to `until` while it runs. Null when GitHub did not say when it started or ended.
 *  GitHub leaves some checks IN_PROGRESS for good after giving them an end and a conclusion: the end holds. */
function spanOf(check, until) {
  const end = check.end ?? (check.running ? until : null);
  return check.start === null || end === null ? null : [check.start, end];
}

// A skipped job has no length, and GitHub can date its end before its start.
const hasRun = (span) => span !== null && span[1] > span[0];

const isRunningAt = (check, at, until) => {
  const span = spanOf(check, until);
  return span !== null && span[0] <= at && at < span[1];
};

const checksAt = (pr, at) => headOf({ commits: pr.commits.filter((commit) => commit.at <= at) })?.checks ?? [];

function namesRunning(pr, at, until) {
  const running = checksAt(pr, at).filter((check) => isRunningAt(check, at, until));
  return [...new Set(running.map((check) => check.name))];
}

/** [{ number, ms, names }]: every `ci` turn cut wherever a check of its newest commit starts or ends, with
 *  the names running in that piece. Two runs of one name count once: a faster check is faster in both. */
export const piecesOfCi = (turns, until) =>
  turns.flatMap(({ pr, segments }) => {
    const edges = pr.commits.flatMap(({ at, checks }) => [at, ...checks.flatMap((check) => spanOf(check, until) ?? [])]);
    return segments
      .filter((segment) => segment.turn === "ci")
      .flatMap(({ from, to }) => cutAt([from, to], edges))
      .map(([from, to]) => ({ number: pr.number, ms: to - from, names: namesRunning(pr, from, until) }));
  });

/** Map of key to { ms, prs } over the pieces in which nothing but checks of that key was running. */
export function aloneBy(pieces, keyOf) {
  const alone = new Map();
  pieces.forEach(({ number, ms, names }) => {
    const [key, ...others] = new Set(names.map(keyOf));
    if (key === undefined || others.length > 0) return;
    const entry = alone.get(key) ?? { ms: 0, prs: new Set() };
    alone.set(key, { ms: entry.ms + ms, prs: entry.prs.add(number) });
  });
  return alone;
}

export const aloneFigures = (entry) => ({ aloneHours: round1((entry?.ms ?? 0) / HOUR_MS), alonePrs: entry?.prs.size ?? 0 });

function matrixGroups(pieces) {
  const alone = aloneBy(pieces, groupOf);
  const aloneMs = ({ name }) => alone.get(name)?.ms ?? 0;
  const names = [...new Set(pieces.flatMap((piece) => piece.names))];
  return [...new Set(names.map(groupOf))]
    .map((name) => ({ name, checks: names.filter((member) => groupOf(member) === name).length }))
    .filter(({ checks }) => checks >= MIN_MEMBERS)
    .sort((a, b) => aloneMs(b) - aloneMs(a))
    .slice(0, LIST_LIMIT)
    .map((group) => ({ ...group, ...aloneFigures(alone.get(group.name)) }));
}

/** The runs that ended in the window, once each though stacked PRs share commits. */
export function endedRuns(turns, { since, until }) {
  const commits = new Map(turns.flatMap(({ pr }) => pr.commits).map((commit) => [commit.id, commit]));
  return [...commits.values()].flatMap((commit) => commit.checks.filter(({ end }) => end !== null && end >= since && end < until));
}

function cancelledRuns(turns, window) {
  const runs = endedRuns(turns, window).filter((check) => check.cancelled);
  const spent = runs.map(({ start, end }) => (start === null ? 0 : Math.max(0, end - start)));
  return { runs: runs.length, minutes: round1(spent.reduce((sum, ms) => sum + ms, 0) / MINUTE_MS) };
}

/** How long finished runs took to start after their workflow was set off. A cancelled run is left out:
 *  GitHub dates the start of one that never got a runner at its creation. */
export function toStart(runs) {
  const waits = runs
    .filter((check) => check.triggered !== null && !check.cancelled && hasRun(spanOf(check, null)))
    .map((check) => Math.max(0, check.start - check.triggered) / MINUTE_MS);
  return { medianMinutesToStart: round1(median(waits)), p90MinutesToStart: round1(percentile(waits, P90)) };
}

/** The spans of the checks waited for at an instant. One still running has no end yet. */
const spansAt = (pr, at) =>
  checksAt(pr, at)
    .map((check) => spanOf(check, Infinity))
    .filter(hasRun);

/** The last check to finish in a stretch of CI, unless one was still running when it stopped. */
function lastFinished(spans, [from, to]) {
  if (spans.some(([start, end]) => start < to && end > to)) return null;
  const finished = spans.filter(([, end]) => end > from && end <= to);
  return finished.sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] ?? null;
}

/** One stretch of CI on one commit, in ms. `idle` is the part of `beforeStart` in which nothing ran. */
function stretchOf(pr, [from, to], isLast) {
  const spans = spansAt(pr, from);
  const last = isLast ? lastFinished(spans, [from, to]) : null;
  if (last === null) return { beforeStart: 0, idle: 0, whileRunning: 0, other: to - from };
  const start = Math.max(from, last[0]);
  const idle = start - from - totalMs(unionWithin(spans, from, start));
  return { beforeStart: start - from, idle, whileRunning: last[1] - start, other: to - last[1] };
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
    ...{ beforeLastCheckStarted: hoursOf("beforeStart"), ofThatNothingRunning: hoursOf("idle") },
    ...{ whileLastCheckRan: hoursOf("whileRunning"), replacedOrUnfinished: hoursOf("other") },
  };
}

/** Merged PRs whose last commit had a check running at the merge, or one set off before it that failed after. */
function mergedEarly(turns, window) {
  const merged = turns.map(({ pr }) => pr).filter((pr) => pr.mergedAt !== null && pr.mergedAt >= window.since);
  const count = (matches) => merged.filter((pr) => (headOf(pr)?.checks ?? []).some((check) => matches(check, pr.mergedAt))).length;
  return {
    whileACheckRan: count((check, at) => check.start !== null && check.start < at && isRunningAt(check, at, window.until)),
    beforeACheckFailed: count((check, at) => check.failed && check.end > at && (check.triggered ?? check.start ?? at) < at),
  };
}

const RESULTS = ["running", "failed", "passed", "cancelled"];

/** The newest commit and its checks, for the facts per PR. `result` is null for a skipped or neutral check. */
export function lastCommitOf(pr) {
  const head = headOf(pr);
  const checks = (head?.checks ?? []).map((check) => ({
    ...{ name: check.name, triggered: check.triggered, start: check.start, end: check.end },
    result: RESULTS.find((result) => check[result] && (result !== "running" || check.end === null)) ?? null,
  }));
  return head && { id: head.id, at: head.at, checks };
}

/** { alone, ci }: the time each check alone kept PRs waiting, by name, and the figures of CI as a whole. */
export function ciFigures(turns, window) {
  const pieces = piecesOfCi(turns, window.until);
  return {
    alone: aloneBy(pieces, (name) => name),
    ci: {
      ...toStart(endedRuns(turns, window)),
      ...{ hours: turnHours(turns), groups: matrixGroups(pieces) },
      ...{ cancelled: cancelledRuns(turns, window), merged: mergedEarly(turns, window) },
    },
  };
}
