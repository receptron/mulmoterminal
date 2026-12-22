// A pull request as it stood at an instant: a report on a past period must not know what came after. Pure.

const byTime = (a, b) => a.at - b.at;
const isDraftSwitch = (event) => event.kind === "drafted" || event.kind === "ready";

export function isDraftAt(pr, at) {
  const switches = pr.events.filter(isDraftSwitch).sort(byTime);
  const before = switches.findLast((event) => event.at <= at);
  if (before) return before.kind === "drafted";
  const next = switches.find((event) => event.at > at);
  return next ? next.kind === "ready" : pr.isDraft;
}

/** [from, to] for each time the PR was open, up to `until`. Closed and reopened, it has several. */
export function openSpansOf(pr, until) {
  const switches = pr.events.filter((event) => event.kind === "closed" || event.kind === "reopened").sort(byTime);
  const { spans, from } = switches.reduce(
    (state, event) => {
      if (event.kind === "reopened") return { ...state, from: state.from ?? event.at };
      return state.from === null ? state : { spans: [...state.spans, [state.from, event.at]], from: null };
    },
    { spans: [], from: pr.createdAt },
  );
  const all = from === null ? spans : [...spans, [from, pr.endAt ?? until]];
  return all.map(([start, end]) => [start, Math.min(end, until)]).filter(([start, end]) => end > start);
}

function checkAsOf(known, until) {
  const check = known.triggered !== null && known.triggered >= until ? { ...known, triggered: null } : known;
  const finished = check.end !== null && check.end < until;
  return finished || check.end === null ? check : { ...check, end: null, running: true, unfinished: true, failed: false, passed: false, cancelled: false };
}

export function asOf(pr, until) {
  const merged = pr.mergedAt !== null && pr.mergedAt < until;
  const closedAt = openSpansOf(pr, until).at(-1)?.[1] ?? pr.endAt ?? until;
  return {
    ...pr,
    ...{ isDraft: isDraftAt(pr, until - 1), mergedAt: merged ? pr.mergedAt : null, mergedBy: merged ? pr.mergedBy : null },
    endAt: closedAt < until ? closedAt : null,
    events: pr.events.filter((event) => event.at < until),
    commits: pr.commits
      .filter((commit) => commit.at < until)
      .map((commit) => ({
        ...commit,
        checks: commit.checks.filter((check) => (check.start ?? check.end ?? commit.at) < until).map((check) => checkAsOf(check, until)),
      })),
  };
}

/** The span a check ran for, up to `until` while it runs; null when it has no length. That is the one test of
 *  whether a PR can have waited for it, whatever its result: a skipped job starts and ends at one instant. */
export function ranFor(check, until = null) {
  const end = check.running ? until : check.end;
  return check.start !== null && end !== null && end > check.start ? [check.start, end] : null;
}

/** Skipped, neutral and cancelled checks say neither. */
export const hasVerdict = (check) => check.end !== null && (check.failed || check.passed);

export const headOf = (pr) => pr.commits.reduce((newest, commit) => (newest === null || commit.at >= newest.at ? commit : newest), null);

/** Each failure of a commit, lasting until a later run of the same check passed. A run that had already
 *  started when it failed is another job of that name, not a re-run. */
export const failuresOf = (commit) =>
  commit.checks
    .filter((check) => check.failed && check.end !== null)
    .map((failure) => {
      const passes = commit.checks.filter(
        (check) => check.passed && check.name === failure.name && check.end !== null && (check.start ?? check.end) >= failure.end,
      );
      return { name: failure.name, from: failure.end, to: Math.min(Infinity, ...passes.map((check) => check.end)) };
    });

/** Whether it was open at some moment of the window, or ended at its first. */
export function wasOpenIn(pr, { since, until }) {
  const { endAt } = asOf(pr, until);
  return pr.createdAt < until && (endAt === null || endAt >= since);
}

/** What a merged PR was merged over: { head, ran, failing }, the names of the checks on its head that had passed
 *  or failed when it was merged, and of those still failing. */
export function mergedOver(pr) {
  const head = pr.mergedAt === null ? null : headOf(pr);
  const checks = (head?.checks ?? []).filter((check) => check.end !== null && check.end <= pr.mergedAt);
  const failing = failuresOf({ checks }).filter((failure) => failure.to === Infinity);
  return {
    head: head?.id ?? null,
    ran: new Set(checks.filter(hasVerdict).map((check) => check.name)),
    failing: new Set(failing.map((failure) => failure.name)),
  };
}
