// One page of a repository's issues or PRs, newest-updated first, through the server's `gh` login
// (#4124). The walk over pages is insights-sync.ts; the reading of a page is insights-parse.ts.
import type { InsightsIssue, InsightsPr } from "../../common/repoInsights.js";
import { spawnCollect } from "./spawn-collect.js";
import { GH_MISSING_STDERR } from "./gh.js";
import { parseInsightsPage, parseIssueNode, parsePrNode, type InsightsConnection, type InsightsNode, type InsightsPage } from "./insights-parse.js";

export const INSIGHTS_PAGE_SIZE = 100;
// A page of PRs with their nested counts takes a few seconds; the shared 30s default is too tight
// for a slow link on the first full walk. `-f` (string) rather than `-F` throughout: `-F` would
// turn an all-digit owner into a number and the query would reject it.
const PAGE_TIMEOUT_MS = 90_000;
const STDERR_LIMIT = 300;

const LABELS = "labels(first:20){nodes{name}}";

const ISSUE_FIELDS = `number title state createdAt updatedAt closedAt body ${LABELS}`;

const PR_FIELDS = [
  "number title state createdAt updatedAt mergedAt closedAt body author{login}",
  LABELS,
  "comments{totalCount} reviewThreads{totalCount}",
  "changesRequested:reviews(states:CHANGES_REQUESTED){totalCount}",
  "closingIssuesReferences(first:10){nodes{number}}",
].join(" ");

export function insightsQuery(connection: InsightsConnection): string {
  const fields = connection === "issues" ? ISSUE_FIELDS : PR_FIELDS;
  return [
    "query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){",
    `${connection}(first:${String(INSIGHTS_PAGE_SIZE)},after:$after,orderBy:{field:UPDATED_AT,direction:DESC}){`,
    `pageInfo{hasNextPage endCursor} nodes{${fields}}}}}`,
  ].join("");
}

export type PageResult<T> = { ok: true; page: InsightsPage<T> } | { ok: false; error: string };

async function fetchPage<T>(
  repo: string,
  connection: InsightsConnection,
  after: string | null,
  parseNode: (node: Record<string, unknown>) => InsightsNode<T> | null,
): Promise<PageResult<T>> {
  const [owner = "", name = ""] = repo.split("/");
  const args = ["api", "graphql", "-f", `owner=${owner}`, "-f", `name=${name}`, "-f", `query=${insightsQuery(connection)}`];
  if (after !== null) args.push("-f", `after=${after}`);
  const run = await spawnCollect("gh", args, { errorStderr: GH_MISSING_STDERR, timeoutMs: PAGE_TIMEOUT_MS });
  if (!run.ok) return { ok: false, error: (run.stderr.trim() || `gh api graphql failed for ${repo} ${connection}`).slice(0, STDERR_LIMIT) };
  try {
    const page = parseInsightsPage(JSON.parse(run.stdout), connection, parseNode);
    return page ? { ok: true, page } : { ok: false, error: `unexpected gh api graphql response for ${repo} ${connection}` };
  } catch (err) {
    return { ok: false, error: `could not parse gh api graphql output for ${repo} ${connection}: ${String(err)}` };
  }
}

export const fetchIssuePage = (repo: string, after: string | null): Promise<PageResult<InsightsIssue>> => fetchPage(repo, "issues", after, parseIssueNode);

export const fetchPrPage = (repo: string, after: string | null): Promise<PageResult<InsightsPr>> => fetchPage(repo, "pullRequests", after, parsePrNode);
