// One page of a repository's issues or PRs, newest-updated first, through the server's `gh` login
// (#4124). The walk over pages is insights-sync.ts; the reading of a page is insights-parse.ts.
import type { InsightsIssue, InsightsPr } from "../../common/repoInsights.js";
import { spawnCollect } from "./spawn-collect.js";
import { GH_MISSING_STDERR } from "./gh.js";
import { GITHUB_HOST } from "./forge-host.js";
import { parseInsightsPage, parseIssueNode, prNodeParser, type InsightsConnection, type InsightsPage, type NodeParser } from "./insights-parse.js";

export const INSIGHTS_PAGE_SIZE = 100;
// A page of PRs with their nested counts takes a few seconds; the shared 30s default is too tight
// for a slow link on the first full walk.
const PAGE_TIMEOUT_MS = 90_000;
const STDERR_LIMIT = 300;

// GraphQL's largest page. Past it a label or a closing link is not read; `hasNextPage` marks the
// record truncated so the report can say its counts may be off, rather than paging per record.
const NESTED_LIMIT = 100;
const LABELS = `labels(first:${String(NESTED_LIMIT)}){pageInfo{hasNextPage} nodes{name}}`;

const ISSUE_FIELDS = `number title state createdAt updatedAt closedAt body ${LABELS}`;

const PR_FIELDS = [
  "number title state createdAt updatedAt mergedAt closedAt body",
  LABELS,
  "comments{totalCount} reviewThreads{totalCount}",
  "changesRequested:reviews(states:CHANGES_REQUESTED){totalCount}",
  `closingIssuesReferences(first:${String(NESTED_LIMIT)}){pageInfo{hasNextPage} nodes{number repository{nameWithOwner}}}`,
].join(" ");

export function insightsQuery(connection: InsightsConnection): string {
  const fields = connection === "issues" ? ISSUE_FIELDS : PR_FIELDS;
  return [
    "query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){",
    `${connection}(first:${String(INSIGHTS_PAGE_SIZE)},after:$after,orderBy:{field:UPDATED_AT,direction:DESC}){`,
    `totalCount pageInfo{hasNextPage endCursor} nodes{${fields}}}}}`,
  ].join("");
}

/** The `gh` argv for one page. `--hostname` because the repos are github.com ones whatever `GH_HOST`
 *  says; `-f` (string) rather than `-F` throughout, since `-F` turns an all-digit owner into a number. */
export function insightsPageArgs(repo: string, connection: InsightsConnection, after: string | null): string[] {
  const [owner = "", name = ""] = repo.split("/");
  const args = ["api", "graphql", "--hostname", GITHUB_HOST, "-f", `owner=${owner}`, "-f", `name=${name}`, "-f", `query=${insightsQuery(connection)}`];
  return after === null ? args : [...args, "-f", `after=${after}`];
}

export type PageResult<T> = { ok: true; page: InsightsPage<T> } | { ok: false; error: string };

async function fetchPage<T>(repo: string, connection: InsightsConnection, after: string | null, parseNode: NodeParser<T>): Promise<PageResult<T>> {
  const run = await spawnCollect("gh", insightsPageArgs(repo, connection, after), { errorStderr: GH_MISSING_STDERR, timeoutMs: PAGE_TIMEOUT_MS });
  if (!run.ok) return { ok: false, error: (run.stderr.trim() || `gh api graphql failed for ${repo} ${connection}`).slice(0, STDERR_LIMIT) };
  try {
    const page = parseInsightsPage(JSON.parse(run.stdout), connection, parseNode);
    return page ? { ok: true, page } : { ok: false, error: `unexpected gh api graphql response for ${repo} ${connection}` };
  } catch (err) {
    return { ok: false, error: `could not parse gh api graphql output for ${repo} ${connection}: ${String(err)}` };
  }
}

export const fetchIssuePage = (repo: string, after: string | null): Promise<PageResult<InsightsIssue>> => fetchPage(repo, "issues", after, parseIssueNode);

export const fetchPrPage = (repo: string, after: string | null): Promise<PageResult<InsightsPr>> => fetchPage(repo, "pullRequests", after, prNodeParser(repo));
