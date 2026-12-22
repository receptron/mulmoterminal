// Pull requests read through the user's own `gh` login, reduced to what the figures need.
// No body, comment text or diff is read.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const PAGE_SIZE = 20;
const SMALLEST_PAGE = 5;
const TIMEOUT_MS = 90_000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const FAILED = new Set(["FAILURE", "TIMED_OUT", "STARTUP_FAILURE", "ERROR"]);

const ACTOR = "{login __typename}";
const FIELDS = [
  `number title isDraft createdAt updatedAt mergedAt closedAt additions deletions authorAssociation author${ACTOR} mergedBy${ACTOR}`,
  "labels(first:20){nodes{name}} closingIssuesReferences(first:10){nodes{labels(first:20){nodes{name}}}}",
  "files(first:100){totalCount nodes{path}}",
  `reviews(last:50){totalCount nodes{createdAt state author${ACTOR}}}`,
  `comments(last:50){totalCount nodes{createdAt author${ACTOR}}}`,
  "timelineItems(last:50,itemTypes:[READY_FOR_REVIEW_EVENT,CONVERT_TO_DRAFT_EVENT,REVIEW_REQUESTED_EVENT]){nodes{__typename",
  `... on ReadyForReviewEvent{createdAt actor${ACTOR}} ... on ConvertToDraftEvent{createdAt actor${ACTOR}}`,
  `... on ReviewRequestedEvent{createdAt actor${ACTOR} requestedReviewer{__typename ... on User{login} ... on Team{slug}}}}}`,
  "commits(last:20){totalCount nodes{commit{committedDate statusCheckRollup{contexts(first:60){nodes{__typename",
  "... on CheckRun{name conclusion startedAt completedAt} ... on StatusContext{context state createdAt}}}}}}}",
].join(" ");

const QUERY = `query($owner:String!,$name:String!,$after:String,$size:Int!,$states:[PullRequestState!]){repository(owner:$owner,name:$name){pullRequests(first:$size,after:$after,states:$states,orderBy:{field:UPDATED_AT,direction:DESC}){pageInfo{hasNextPage endCursor} nodes{${FIELDS}}}}}`;

const ms = (iso) => (iso ? Date.parse(iso) : null);
// Many bots are ordinary accounts, known only by their name.
const BOT_LOGIN = /\[bot\]$|(?:^|[-_])bot$/i;
const isBot = (actor) => actor?.__typename === "Bot" || BOT_LOGIN.test(actor?.login ?? "");
const loginOf = (actor) => actor?.login ?? null;
const BUG_LABELS = new Set(["bug", "type:bug", "type/bug", "kind/bug", "kind:bug"]);
const hasBugLabel = (node) => (node.labels?.nodes ?? []).some((label) => BUG_LABELS.has(label.name.toLowerCase().replaceAll(" ", "")));

const REVIEW_KINDS = { APPROVED: "approved", CHANGES_REQUESTED: "changes", COMMENTED: "comment", DISMISSED: "dismissed" };
const TIMELINE_KINDS = { ReadyForReviewEvent: "ready", ConvertToDraftEvent: "drafted", ReviewRequestedEvent: "requested" };

const event = (kind, node, actor, target = null) => ({ kind, at: ms(node.createdAt), login: loginOf(actor), bot: isBot(actor), target });
const targetOf = (reviewer) => {
  const name = reviewer?.login ?? reviewer?.slug ?? null;
  return name === null || isBot(reviewer) ? null : name;
};

function eventsOf(node) {
  return [
    ...node.reviews.nodes.filter((review) => REVIEW_KINDS[review.state]).map((review) => event(REVIEW_KINDS[review.state], review, review.author)),
    ...node.comments.nodes.map((comment) => event("comment", comment, comment.author)),
    // Never a bot's: opening a PR as ready or asking for a review moves the turn whoever's tool did it.
    ...node.timelineItems.nodes.map((item) => ({ ...event(TIMELINE_KINDS[item.__typename], item, item.actor, targetOf(item.requestedReviewer)), bot: false })),
  ].filter((entry) => entry.at !== null);
}

function checkOf(context) {
  if (context.__typename === "StatusContext") {
    return { name: context.context, start: null, end: ms(context.createdAt), failed: FAILED.has(context.state), passed: context.state === "SUCCESS" };
  }
  return {
    name: context.name,
    start: ms(context.startedAt),
    end: ms(context.completedAt),
    failed: FAILED.has(context.conclusion),
    passed: context.conclusion === "SUCCESS",
  };
}

export function pullRequestOf(node) {
  const cut = [node.files, node.reviews, node.comments, node.commits].some((list) => list && list.totalCount > list.nodes.length);
  return {
    ...{ number: node.number, title: node.title, isDraft: node.isDraft, association: node.authorAssociation, size: node.additions + node.deletions, cut },
    ...{ author: loginOf(node.author), authorIsBot: isBot(node.author), mergedBy: loginOf(node.mergedBy) },
    ...{ createdAt: ms(node.createdAt), updatedAt: ms(node.updatedAt), mergedAt: ms(node.mergedAt), endAt: ms(node.mergedAt ?? node.closedAt) },
    bugLabel: hasBugLabel(node) || node.closingIssuesReferences.nodes.some(hasBugLabel),
    files: (node.files?.nodes ?? []).map((file) => file.path),
    events: eventsOf(node),
    commits: node.commits.nodes.map(({ commit }) => ({ at: ms(commit.committedDate), checks: (commit.statusCheckRollup?.contexts.nodes ?? []).map(checkOf) })),
  };
}

async function fetchPage(repo, states, after, size) {
  const [owner, name] = repo.split("/");
  const args = ["api", "graphql", "--hostname", "github.com", "-f", `query=${QUERY}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `size=${size}`];
  const all = [...args, ...states.flatMap((state) => ["-f", `states[]=${state}`]), ...(after === null ? [] : ["-f", `after=${after}`])];
  try {
    const { stdout } = await run("gh", all, { timeout: TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES });
    const page = JSON.parse(stdout).data?.repository?.pullRequests;
    if (!page) throw new Error("GitHub answered without pull requests");
    return page;
  } catch (err) {
    if (err.code === "ENOENT") throw new Error("the GitHub CLI (gh) is not installed: https://cli.github.com", { cause: err });
    // A page this rich can time out on GitHub's side; a smaller one of the same PRs usually answers.
    if (size > SMALLEST_PAGE) return fetchPage(repo, states, after, Math.floor(size / 2));
    throw new Error(
      `could not read the pull requests of ${repo}: ${String(err.stderr || err.message)
        .trim()
        .slice(0, 300)}`,
      { cause: err },
    );
  }
}

/** PRs newest-updated first, until one was last updated before `since` or `max` were read.
 *  `coveredSince` is later than `since` when `max` stopped the walk. */
export async function readPullRequests(repo, { states, since, max, onPage = () => {} }) {
  const walk = async (after, read) => {
    const page = await fetchPage(repo, states, after, PAGE_SIZE);
    const all = [...read, ...page.nodes.map(pullRequestOf)];
    onPage(all.length);
    const oldest = all.at(-1)?.updatedAt ?? since;
    const more = page.pageInfo.hasNextPage && oldest >= since;
    if (!more) return { prs: all, coveredSince: since };
    return all.length >= max ? { prs: all, coveredSince: Math.max(since, oldest) } : walk(page.pageInfo.endCursor, all);
  };
  return walk(null, []);
}
