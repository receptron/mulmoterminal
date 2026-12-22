// Pull requests read through the user's own `gh` login, reduced to what the figures need.
// No body or comment text is read.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { wasOpenIn } from "./history.mjs";

const run = promisify(execFile);
const PAGE_SIZE = 20;
const SMALLEST_PAGE = 5;
// A past period is reached by walking over newer PRs, and that walk has to end somewhere.
const SEEN_PER_KEPT = 5;
const MESSAGE_LENGTH = 300;
const TIMEOUT_MS = 90_000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const FAILED = new Set(["FAILURE", "TIMED_OUT", "STARTUP_FAILURE", "ERROR"]);

const LABELS = "labels(first:20){totalCount nodes{name}}";
/** What says that a PR repairs a bug, besides its title. */
export const BUG_MARKS = `${LABELS} closingIssuesReferences(first:10){totalCount nodes{${LABELS}}}`;
const ACTOR = "{login __typename}";
const FIELDS = [
  `number title isDraft createdAt updatedAt mergedAt closedAt additions deletions authorAssociation author${ACTOR} mergedBy${ACTOR}`,
  `headRefOid baseRefOid ${BUG_MARKS}`,
  "files(first:100){totalCount nodes{path}}",
  `reviews(last:50){totalCount nodes{id submittedAt state author${ACTOR}}}`,
  `comments(last:50){totalCount nodes{createdAt author${ACTOR}}}`,
  "timelineItems(last:50,itemTypes:[READY_FOR_REVIEW_EVENT,CONVERT_TO_DRAFT_EVENT,REVIEW_REQUESTED_EVENT,REVIEW_REQUEST_REMOVED_EVENT,REVIEW_DISMISSED_EVENT,CLOSED_EVENT,REOPENED_EVENT])",
  "{pageInfo{hasPreviousPage} nodes{__typename",
  ...["ReadyForReviewEvent", "ConvertToDraftEvent", "ClosedEvent", "ReopenedEvent"].map((type) => `... on ${type}{createdAt actor${ACTOR}}`),
  ...["ReviewRequestedEvent", "ReviewRequestRemovedEvent"].map(
    (type) => `... on ${type}{createdAt actor${ACTOR} requestedReviewer{__typename ... on User{login} ... on Team{slug}}}`,
  ),
  "... on ReviewDismissedEvent{createdAt previousReviewState review{id}}}}",
  "commits(last:20){totalCount nodes{commit{oid committedDate statusCheckRollup{contexts(first:60){totalCount nodes{__typename",
  "... on CheckRun{name status conclusion startedAt completedAt checkSuite{createdAt}} ... on StatusContext{context state createdAt}}}}}}}",
].join(" ");

const QUERY = `query($owner:String!,$name:String!,$after:String,$size:Int!,$states:[PullRequestState!]){repository(owner:$owner,name:$name){pullRequests(first:$size,after:$after,states:$states,orderBy:{field:UPDATED_AT,direction:DESC}){totalCount pageInfo{hasNextPage endCursor} nodes{${FIELDS}}}}}`;

const ms = (iso) => (iso ? Date.parse(iso) : null);
// Many bots are ordinary accounts, known by their name at best. The rest are named by whoever runs the report.
const BOT_LOGIN = /\[bot\]$|(?:^|[-_])bot$/i;
const botTest = (named) => {
  const logins = new Set(named.map((login) => login.toLowerCase()));
  return (actor) => actor?.__typename === "Bot" || BOT_LOGIN.test(actor?.login ?? "") || logins.has(actor?.login?.toLowerCase());
};
const loginOf = (actor) => actor?.login ?? null;
const BUG_LABELS = new Set(["bug", "type:bug", "type/bug", "kind/bug", "kind:bug"]);
const hasBugLabel = (node) => (node.labels?.nodes ?? []).some((label) => BUG_LABELS.has(label.name.toLowerCase().replaceAll(" ", "")));
/** The node has to be asked for with `BUG_MARKS`. */
export const isMarkedBug = (node) => hasBugLabel(node) || node.closingIssuesReferences.nodes.some(hasBugLabel);

const REVIEW_KINDS = { APPROVED: "approved", CHANGES_REQUESTED: "changes", COMMENTED: "comment" };
const TIMELINE_KINDS = {
  ...{ ReadyForReviewEvent: "ready", ConvertToDraftEvent: "drafted", ClosedEvent: "closed", ReopenedEvent: "reopened" },
  ...{ ReviewRequestedEvent: "requested", ReviewRequestRemovedEvent: "unrequested" },
};

const event = (kind, at, actor, more = {}) => ({
  kind,
  at: ms(at),
  login: loginOf(actor),
  bot: false,
  target: null,
  team: false,
  review: null,
  ...more,
});
const targetOf = (reviewer, isBot) => {
  const name = reviewer?.login ?? reviewer?.slug ?? null;
  return { target: name === null || isBot(reviewer) ? null : name, team: reviewer?.__typename === "Team" };
};

/** A dismissed review reads as what it was until the day it was dismissed. */
function reviewEvents(reviews, dismissals, isBot) {
  return reviews.flatMap((review) => {
    const dismissal = dismissals.find((item) => item.review?.id === review.id);
    const given = event(REVIEW_KINDS[dismissal?.previousReviewState ?? review.state], review.submittedAt, review.author, {
      ...{ review: review.id, bot: isBot(review.author) },
    });
    return dismissal ? [given, { ...given, kind: "dismissed", at: ms(dismissal.createdAt) }] : [given];
  });
}

function eventsOf(node, isBot) {
  const items = node.timelineItems.nodes;
  return [
    ...reviewEvents(
      node.reviews.nodes,
      items.filter((item) => item.__typename === "ReviewDismissedEvent"),
      isBot,
    ),
    ...node.comments.nodes.map((comment) => event("comment", comment.createdAt, comment.author, { bot: isBot(comment.author) })),
    // Never a bot's: opening a PR as ready or asking for a review moves the turn whoever's tool did it.
    ...items.map((item) => event(TIMELINE_KINDS[item.__typename], item.createdAt, item.actor, targetOf(item.requestedReviewer, isBot))),
  ].filter((entry) => entry.at !== null && entry.kind !== undefined);
}

// PENDING waits for a free runner or concurrency slot. WAITING is left out: it waits for a person's approval.
const QUEUED = new Set(["QUEUED", "PENDING"]);
const RUNNING = new Set(["IN_PROGRESS", ...QUEUED]);

function checkOf(context) {
  if (context.__typename === "StatusContext") {
    // A pending status has no end, and is not taken as running: many mean "not mergeable yet" for as long as the PR is open.
    const end = context.state === "PENDING" || context.state === "EXPECTED" ? null : ms(context.createdAt);
    return {
      name: context.context,
      triggered: null,
      start: null,
      end,
      running: false,
      queued: false,
      failed: FAILED.has(context.state),
      passed: context.state === "SUCCESS",
      cancelled: false,
    };
  }
  return {
    name: context.name,
    triggered: ms(context.checkSuite?.createdAt),
    start: ms(context.startedAt),
    end: ms(context.completedAt),
    // GitHub leaves some checks IN_PROGRESS for good after giving them an end and a conclusion.
    running: RUNNING.has(context.status) && !context.completedAt,
    // Also with a start: some apps give a check one while it still waits.
    queued: RUNNING.has(context.status) && !context.completedAt && (QUEUED.has(context.status) || !context.startedAt),
    failed: FAILED.has(context.conclusion),
    passed: context.conclusion === "SUCCESS",
    cancelled: context.conclusion === "CANCELLED",
  };
}

const isShort = (list) => !list || list.totalCount > list.nodes.length || list.pageInfo?.hasPreviousPage === true;

const isCut = (node) =>
  [node.files, node.reviews, node.comments, node.commits, node.labels, node.timelineItems, node.closingIssuesReferences].some(isShort) ||
  node.closingIssuesReferences.nodes.some((issue) => isShort(issue.labels)) ||
  node.commits.nodes.some(({ commit }) => commit.statusCheckRollup && isShort(commit.statusCheckRollup.contexts));

/** In GitHub's order, parents first, with the head last. A rebase or a wrong clock can date a commit before
 *  its parent, and it was not pushed earlier than that. */
function commitsOf(node) {
  const listed = node.commits.nodes.map(({ commit }) => commit);
  const ordered = [...listed.filter((commit) => commit.oid !== node.headRefOid), ...listed.filter((commit) => commit.oid === node.headRefOid)];
  return ordered.reduce((commits, commit) => {
    const at = Math.max(commits.at(-1)?.at ?? -Infinity, ms(commit.committedDate));
    return [...commits, { id: commit.oid, at, checks: (commit.statusCheckRollup?.contexts.nodes ?? []).map(checkOf) }];
  }, []);
}

/** `bots` are logins to take as bots though GitHub calls them users. */
export function pullRequestOf(node, bots = []) {
  const isBot = botTest(bots);
  return {
    ...{ number: node.number, title: node.title, isDraft: node.isDraft, association: node.authorAssociation, size: node.additions + node.deletions },
    ...{ author: loginOf(node.author), authorIsBot: isBot(node.author), mergedBy: isBot(node.mergedBy) ? null : loginOf(node.mergedBy), cut: isCut(node) },
    ...{ createdAt: ms(node.createdAt), updatedAt: ms(node.updatedAt), mergedAt: ms(node.mergedAt), endAt: ms(node.mergedAt ?? node.closedAt) },
    bugLabel: isMarkedBug(node),
    files: (node.files?.nodes ?? []).map((file) => file.path),
    events: eventsOf(node, isBot),
    ...{ baseId: node.baseRefOid, headId: node.headRefOid },
    commits: commitsOf(node),
  };
}

/** GitHub may give a queued check no start, and a re-run can be queued days after the commit. It is only known
 *  to be waiting now: that counts from the last moment of a period ending now. A past one knows nothing of a check
 *  without any date, and one running today is to it what one that ended since is. */
function withStarts(pr, { until, isLive }) {
  const isDated = (check) => check.start !== null || check.end !== null;
  const liveCheck = (check) => (check.running && !isDated(check) ? { ...check, start: until - 1 } : check);
  const pastCheck = (check) => (check.running ? { ...check, queued: false, unfinished: true } : check);
  const checksOf = ({ checks }) => (isLive ? checks.map(liveCheck) : checks.filter(isDated).map(pastCheck));
  return { ...pr, commits: pr.commits.map((commit) => ({ ...commit, checks: checksOf(commit) })) };
}

export const callGh = async (args, signal) => (await run("gh", args, { timeout: TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES, signal })).stdout;

// What GitHub answers when a page was too much for it. A login or rate limit problem is not one of these.
const TOO_MUCH = /HTTP 50\d|time[d ]*out|something went wrong|stream error|unexpected (?:end|EOF)/i;
const isTooMuch = (err) => err.killed === true || err instanceof SyntaxError || TOO_MUCH.test(`${err.stderr ?? ""} ${err.message}`);

export function explained(err, repo) {
  if (err.code === "ENOENT") return new Error("the GitHub CLI (gh) is not installed: https://cli.github.com", { cause: err });
  const said = String(err.stderr || err.message).trim();
  return new Error(`could not read the pull requests of ${repo}: ${said.slice(0, MESSAGE_LENGTH)}`, { cause: err });
}

async function fetchPage({ repo, states, signal, gh }, after, size) {
  const [owner, name] = repo.split("/");
  const args = ["api", "graphql", "--hostname", "github.com", "-f", `query=${QUERY}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `size=${size}`];
  const all = [...args, ...states.flatMap((state) => ["-f", `states[]=${state}`]), ...(after === null ? [] : ["-f", `after=${after}`])];
  try {
    const page = JSON.parse(await gh(all, signal)).data?.repository?.pullRequests;
    if (!page) throw new Error("GitHub answered without pull requests");
    return { page, size };
  } catch (err) {
    if (size > SMALLEST_PAGE && !signal?.aborted && isTooMuch(err)) return fetchPage({ repo, states, signal, gh }, after, Math.floor(size / 2));
    throw explained(err, repo);
  }
}

/** The PRs that were open at some moment of [since, until), at most `max`, walking from the last updated.
 *  Every one that ended at or after `coveredSince` was read; that is later than `since` when a limit
 *  stopped the walk, and `notRead` then says how many PRs were never looked at. */
export async function readPullRequests({ repo, states, since, until, isLive = true, bots = [], max, signal, onPage = () => {}, gh = callGh }) {
  const walk = async (after, { prs, seen, pageSize }) => {
    const asked = Math.min(pageSize, max - prs.length);
    const { page, size } = await fetchPage({ repo, states, signal, gh }, after, asked);
    const read = page.nodes.map((node) => withStarts(pullRequestOf(node, bots), { until, isLive }));
    const next = { prs: [...prs, ...read.filter((pr) => wasOpenIn(pr, { since, until }))], seen: seen + read.length, pageSize: size < asked ? size : pageSize };
    onPage(next.prs.length);
    const oldest = read.at(-1)?.updatedAt ?? since;
    // An open PR nobody has touched for a year is still waiting; a finished one cannot have ended after its last update.
    const isPastPeriod = oldest < since && !states.includes("OPEN");
    if (!page.pageInfo.hasNextPage || isPastPeriod) return { prs: next.prs, coveredSince: since, notRead: 0 };
    const isFull = next.prs.length >= max || next.seen >= max * SEEN_PER_KEPT;
    // Another PR may share the last one's timestamp, so that instant itself is not covered.
    return isFull ? { prs: next.prs, coveredSince: Math.max(since, oldest + 1), notRead: page.totalCount - next.seen } : walk(page.pageInfo.endCursor, next);
  };
  return walk(null, { prs: [], seen: 0, pageSize: PAGE_SIZE });
}
