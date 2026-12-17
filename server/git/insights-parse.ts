// One `gh api graphql` page of issues or PRs read into insights records (#4124). Pure. A node missing
// its identity fields is dropped rather than failing the page; the body is reduced to the one
// boolean the rules need, so PR and issue text is never written to disk.
import type { InsightsIssue, InsightsPr } from "../../common/repoInsights.js";
import { mentionsRegression } from "../../common/repoInsightsRules.js";
import { isRecord } from "../../common/isRecord.js";
import { readString } from "../../common/readString.js";

export interface InsightsNode<T> {
  record: T;
  updatedAt: string;
}

export interface InsightsPage<T> {
  nodes: InsightsNode<T>[];
  hasNextPage: boolean;
  endCursor: string | null;
}

const records = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);

const nodesOf = (connection: unknown): Record<string, unknown>[] => (isRecord(connection) ? records(connection.nodes) : []);

const totalCount = (connection: unknown): number =>
  isRecord(connection) && typeof connection.totalCount === "number" && Number.isFinite(connection.totalCount) ? connection.totalCount : 0;

const nullableString = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

const labelNames = (connection: unknown): string[] =>
  nodesOf(connection)
    .map((label) => readString(label.name))
    .filter((name) => name !== "");

const issueNumbers = (connection: unknown): number[] =>
  nodesOf(connection)
    .map((issue) => issue.number)
    .filter((value): value is number => typeof value === "number");

const hasIdentity = (node: Record<string, unknown>): boolean =>
  typeof node.number === "number" && typeof node.createdAt === "string" && typeof node.updatedAt === "string";

export function parseIssueNode(node: Record<string, unknown>): InsightsNode<InsightsIssue> | null {
  if (!hasIdentity(node) || typeof node.number !== "number") return null;
  const record: InsightsIssue = {
    number: node.number,
    title: readString(node.title),
    state: readString(node.state),
    createdAt: readString(node.createdAt),
    closedAt: nullableString(node.closedAt),
    labels: labelNames(node.labels),
    mentionsRegression: mentionsRegression(readString(node.body)),
  };
  return { record, updatedAt: readString(node.updatedAt) };
}

export function parsePrNode(node: Record<string, unknown>): InsightsNode<InsightsPr> | null {
  if (!hasIdentity(node) || typeof node.number !== "number") return null;
  const record: InsightsPr = {
    number: node.number,
    title: readString(node.title),
    state: readString(node.state),
    createdAt: readString(node.createdAt),
    mergedAt: nullableString(node.mergedAt),
    closedAt: nullableString(node.closedAt),
    author: isRecord(node.author) ? readString(node.author.login) : "",
    labels: labelNames(node.labels),
    comments: totalCount(node.comments),
    reviewThreads: totalCount(node.reviewThreads),
    changesRequested: totalCount(node.changesRequested),
    closingIssues: issueNumbers(node.closingIssuesReferences),
    mentionsRegression: mentionsRegression(readString(node.body)),
  };
  return { record, updatedAt: readString(node.updatedAt) };
}

export type InsightsConnection = "issues" | "pullRequests";

/** The page under `data.repository.<connection>`, or null when the response is not one. */
export function parseInsightsPage<T>(
  body: unknown,
  connection: InsightsConnection,
  parseNode: (node: Record<string, unknown>) => InsightsNode<T> | null,
): InsightsPage<T> | null {
  const data = isRecord(body) && isRecord(body.data) ? body.data : null;
  const repository = data && isRecord(data.repository) ? data.repository : null;
  const page = repository && isRecord(repository[connection]) ? repository[connection] : null;
  if (!isRecord(page)) return null;
  const info = isRecord(page.pageInfo) ? page.pageInfo : {};
  const nodes = records(page.nodes)
    .map(parseNode)
    .filter((node): node is InsightsNode<T> => node !== null);
  return { nodes, hasNextPage: info.hasNextPage === true, endCursor: nullableString(info.endCursor) };
}
