// Whose turn an open pull request was, at every instant between open and close. Pure.
//
//   draft   the author has not offered it yet
//   ci      checks of the newest commit are running
//   author  a check failed, or someone answered and the author has not moved since
//   review  a reviewer was asked (or an outside contributor is waiting for one)
//   merge   nothing left but to merge it
//
// Bots' reviews and comments never move the turn: they are not someone being waited for.
import { failuresOf, headOf, isDraftAt, mergedOver, openSpansOf } from "./history.mjs";
import { unionWithin } from "./intervals.mjs";

export const TURNS = ["draft", "ci", "author", "review", "merge"];

// Jobs of one workflow start one after another, and the first starts a little after the push.
const CI_BRIDGE_MS = 5 * 60_000;
const INSIDERS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

const latest = (items, at) => items.reduce((found, item) => (item.at <= at && (found === null || item.at >= found.at) ? item : found), null);

function ciOf(commit, ignored, until) {
  const jobs = commit.checks
    .map((check) => (check.running ? [check.start ?? commit.at, until] : [check.start, check.end]))
    .filter(([start, end]) => start !== null && end !== null);
  const spans = jobs.length === 0 ? [] : [[commit.at, commit.at], ...jobs];
  const from = Math.min(...spans.map(([start]) => start));
  const to = Math.max(...spans.map(([, end]) => end));
  // The push itself has no length, so it is widened to 1 ms for the union to keep it.
  const widened = spans.map(([start, end]) => [start, Math.max(end, start + 1)]);
  return {
    at: commit.at,
    running: spans.length === 0 ? [] : unionWithin(widened, from, to + 1, CI_BRIDGE_MS),
    failing: failuresOf(commit)
      .filter((failure) => !ignored.has(failure.name))
      .map((failure) => [failure.from, failure.to]),
  };
}

/** Each reviewer's standing verdict: a later comment does not withdraw an approval or a request. `since` is
 *  when they first gave it, if they have repeated it. */
function standingVerdicts(events) {
  const standing = new Map();
  events.forEach((event) => {
    const given = standing.get(event.login);
    if (event.kind === "approved" || event.kind === "changes") {
      standing.set(event.login, { ...event, since: given?.kind === event.kind ? given.since : event.at });
    }
    if (event.kind === "dismissed" && given?.review === event.review) standing.delete(event.login);
  });
  return [...standing.values()];
}

const ANSWERS = new Set(["approved", "changes", "comment"]);

/** Review requests nobody has answered or withdrawn. Who is in a team is not known, so anyone's verdict answers one. */
const openRequests = (events, author) =>
  events.reduce((open, event) => {
    const others = open.filter((request) => request.target !== event.target || request.team !== event.team);
    if (event.kind === "requested") return event.target === null ? open : [...others, event];
    if (event.kind === "unrequested") return others;
    if (!ANSWERS.has(event.kind) || event.login === author) return open;
    return open.filter((request) => (request.team ? event.kind === "comment" : request.target !== event.login));
  }, []);

const lastOf = (events) => Math.max(-Infinity, ...events.map((event) => event.at));

function humanTurn(pr, events, at) {
  const before = events.filter((event) => event.at <= at);
  const others = before.filter((event) => event.login !== pr.author);
  const moves = before.filter((event) => event.login === pr.author);
  const moved = Math.max(pr.createdAt, lastOf(moves), lastOf(pr.commits.filter((commit) => commit.at <= at)));
  const standing = standingVerdicts(others);
  const approvals = standing.filter((event) => event.kind === "approved");
  const blocked = standing.filter((event) => event.kind === "changes");
  const approvedAt = lastOf(approvals);
  const isQuestion = (event) => event.kind === "comment" && event.at > approvedAt && !approvals.some(({ login }) => login === event.login);
  if ([...blocked, ...others.filter(isQuestion)].some((event) => event.at > moved)) return { turn: "author", login: pr.author };
  if (blocked.length > 0) return { turn: "review", login: blocked[0].login };
  // Of several reviewers asked together, one approval is enough. One asked after it was wanted besides.
  const firstApprovedAt = Math.min(Infinity, ...approvals.map((event) => event.since));
  const request = openRequests(before, pr.author).findLast((event) => approvals.length === 0 || event.at > firstApprovedAt);
  if (request) return { turn: "review", login: request.target };
  if (approvals.length > 0) return { turn: "merge", login: pr.mergedBy };
  const commenter = others.findLast((event) => event.kind === "comment");
  if (commenter) return { turn: "review", login: commenter.login };
  // Nobody was asked. Someone who can merge is only waiting for themselves; anyone else, for a first look.
  return INSIDERS.has(pr.association) ? { turn: "merge", login: pr.mergedBy ?? pr.author } : { turn: "review", login: null };
}

const covers = (spans, at) => spans.some(([from, to]) => from <= at && at < to);

/** [{ from, to, turn, login }] covering every moment it was open until `until`, neighbours of one turn
 *  joined. `tolerated` names checks whose failure does not hold a PR here; what a PR was merged over
 *  did not hold it either. */
export function turnsOf(pr, until, tolerated = new Set()) {
  const events = pr.events.filter((event) => !event.bot).sort((a, b) => a.at - b.at);
  const head = headOf(pr);
  const onHead = new Set([...tolerated, ...mergedOver(pr).failing]);
  const cis = pr.commits.map((commit) => ciOf(commit, commit === head ? onHead : tolerated, until));
  const edges = [...events.map((event) => event.at), ...cis.flatMap((ci) => [ci.at, ...ci.running.flat(), ...ci.failing.flat()])];
  const turnAt = (at) => {
    if (isDraftAt(pr, at)) return { turn: "draft", login: pr.author };
    const ci = latest(cis, at);
    if (ci && covers(ci.running, at)) return { turn: "ci", login: null };
    if (ci && covers(ci.failing, at)) return { turn: "author", login: pr.author };
    return humanTurn(pr, events, at);
  };
  const pieces = openSpansOf(pr, until).flatMap(([start, end]) => {
    const inside = [...new Set([start, ...edges.filter((at) => at > start && at < end)])].sort((a, b) => a - b);
    return inside.map((from, index) => ({ from, to: inside[index + 1] ?? end, ...turnAt(from) }));
  });
  return pieces.reduce((segments, piece) => {
    const last = segments.at(-1);
    if (last && last.to === piece.from && last.turn === piece.turn && last.login === piece.login) last.to = piece.to;
    else segments.push(piece);
    return segments;
  }, []);
}
