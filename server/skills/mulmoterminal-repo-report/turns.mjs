// Whose turn an open pull request was, at every instant between open and close. Pure.
//
//   draft   the author has not offered it yet
//   ci      checks of the newest commit are running
//   author  a check failed, or someone answered and the author has not moved since
//   review  a reviewer was asked (or an outside contributor is waiting for one)
//   merge   nothing left but to merge it
//
// Bots' reviews and comments never move the turn: they are not someone being waited for.
import { unionWithin } from "./intervals.mjs";

export const TURNS = ["draft", "ci", "author", "review", "merge"];

// Jobs of one workflow start one after another, and the first starts a little after the push.
const CI_BRIDGE_MS = 5 * 60_000;
const INSIDERS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

const latest = (items, at) => items.reduce((found, item) => (item.at <= at && (found === null || item.at >= found.at) ? item : found), null);

function ciOf(commit, ignored) {
  const timed = commit.checks.filter((check) => check.start !== null && check.end !== null);
  const pushed = timed.length > 0 ? [[commit.at, commit.at]] : [];
  const spans = [...pushed, ...timed.map((check) => [check.start, check.end])];
  const from = Math.min(...spans.map(([start]) => start));
  const to = Math.max(...spans.map(([, end]) => end));
  // The push itself has no length, so it is widened to 1 ms for the union to keep it.
  const widened = spans.map(([start, end]) => [start, Math.max(end, start + 1)]);
  const failures = commit.checks.filter((check) => check.failed && check.end !== null && !ignored.has(check.name)).map((check) => check.end);
  return {
    at: commit.at,
    running: spans.length === 0 ? [] : unionWithin(widened, from, to + 1, CI_BRIDGE_MS),
    failedAt: failures.length === 0 ? null : Math.min(...failures),
  };
}

/** Each reviewer's standing verdict: a later comment does not withdraw an approval or a request. */
function verdicts(events, at) {
  const standing = new Map();
  events
    .filter((event) => event.at <= at && (event.kind === "approved" || event.kind === "changes" || event.kind === "dismissed"))
    .forEach((event) => standing.set(event.login, event));
  return [...standing.values()];
}

function humanTurn(pr, events, at) {
  const before = events.filter((event) => event.at <= at);
  const others = before.filter((event) => event.login !== pr.author);
  const moves = before.filter((event) => event.login === pr.author).map((event) => event.at);
  const moved = Math.max(pr.createdAt, ...moves, ...pr.commits.filter((commit) => commit.at <= at).map((commit) => commit.at));
  const standing = verdicts(others, at);
  const answered = others.some((event) => event.at > moved && (event.kind === "changes" || event.kind === "comment"));
  const approvals = standing.filter((event) => event.kind === "approved");
  const blocked = standing.filter((event) => event.kind === "changes");
  const approvedLast = approvals.some((event) => event.at > moved);
  if (answered && !(approvedLast && blocked.length === 0)) return { turn: "author", login: pr.author };
  if (blocked.length > 0) return { turn: "review", login: blocked[0].login };
  if (approvals.length > 0) return { turn: "merge", login: pr.mergedBy };
  const asked = before.filter((event) => event.kind === "requested" && event.target !== null);
  const reviewer = asked.at(-1)?.target ?? others.findLast((event) => event.kind === "comment")?.login ?? null;
  if (reviewer !== null) return { turn: "review", login: reviewer };
  // Nobody was asked. Someone who can merge is only waiting for themselves; anyone else, for a first look.
  return INSIDERS.has(pr.association) ? { turn: "merge", login: pr.mergedBy ?? pr.author } : { turn: "review", login: null };
}

function isDraftAt(pr, at) {
  const switched = latest(
    pr.events.filter((event) => event.kind === "drafted" || event.kind === "ready"),
    at,
  );
  if (switched !== null) return switched.kind === "drafted";
  const next = pr.events.find((event) => event.at > at && (event.kind === "drafted" || event.kind === "ready"));
  return next ? next.kind === "ready" : pr.isDraft;
}

/** [{ from, to, turn, login }] covering open to close (or `until`), neighbours of one turn joined.
 *  `ignored` names checks whose failure does not hold a PR here. */
export function turnsOf(pr, until, ignored = new Set()) {
  const end = Math.min(pr.endAt ?? until, until);
  const start = pr.createdAt;
  const events = [...pr.events].filter((event) => !event.bot).sort((a, b) => a.at - b.at);
  const cis = pr.commits.map((commit) => ciOf(commit, ignored));
  const edges = [
    start,
    ...events.map((event) => event.at),
    ...cis.flatMap((ci) => [ci.at, ...ci.running.flat(), ...(ci.failedAt === null ? [] : [ci.failedAt])]),
  ].filter((at) => at >= start && at < end);
  const at = [...new Set(edges)].sort((a, b) => a - b);
  const turnAt = (instant) => {
    if (isDraftAt(pr, instant)) return { turn: "draft", login: pr.author };
    const ci = latest(cis, instant);
    if (ci?.running.some(([from, to]) => from <= instant && instant < to)) return { turn: "ci", login: null };
    if (ci && ci.failedAt !== null && ci.failedAt <= instant) return { turn: "author", login: pr.author };
    return humanTurn(pr, events, instant);
  };
  return at.reduce((segments, from, index) => {
    const to = at[index + 1] ?? end;
    const { turn, login } = turnAt(from);
    const last = segments.at(-1);
    if (last && last.turn === turn && last.login === login) last.to = to;
    else segments.push({ from, to, turn, login });
    return segments;
  }, []);
}
