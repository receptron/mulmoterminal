// One `gh api graphql` page of issues or PRs read into insights records (#4124). Pure. The body is
// reduced to the one boolean the rules need, so issue and PR bodies are never written to disk.
// A page is all or nothing: a node or page field of the wrong shape fails the page, because a
// page that silently lost a node would still let the walk call itself complete.
import { isInsightsTimestamp, type InsightsIssue, type InsightsPr } from "../../common/repoInsights.js";
import { mentionsRegression } from "../../common/repoInsightsRules.js";
import { isRecord } from "../../common/isRecord.js";
import { readString } from "../../common/readString.js";
import { repoIdentity } from "../../common/repoEntry.js";

export interface InsightsNode<T> {
  record: T;
  updatedAt: string;
}

export interface InsightsPage<T> {
  nodes: InsightsNode<T>[];
  hasNextPage: boolean;
  endCursor: string | null;
  /** How many the whole connection holds, which is how a store that kept a deleted item is noticed. */
  totalCount: number;
}

export type NodeParser<T> = (node: Record<string, unknown>) => InsightsNode<T> | null;

const records = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);

const nodesOf = (connection: unknown): Record<string, unknown>[] => (isRecord(connection) ? records(connection.nodes) : []);

const totalCount = (connection: unknown): number =>
  isRecord(connection) && typeof connection.totalCount === "number" && Number.isFinite(connection.totalCount) ? connection.totalCount : 0;

const nullableString = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

const labelNames = (connection: unknown): string[] =>
  nodesOf(connection)
    .map((label) => readString(label.name))
    .filter((name) => name !== "");

const repositoryOf = (issue: Record<string, unknown>): string => (isRecord(issue.repository) ? readString(issue.repository.nameWithOwner) : "");

/** The issues a PR closes that live in `repo`: a cross-repository `Fixes o/r#1` names another repo's #1. */
const ownIssueNumbers = (connection: unknown, repo: string): number[] =>
  nodesOf(connection)
    .filter((issue) => repoIdentity(repositoryOf(issue)) === repoIdentity(repo))
    .map((issue) => issue.number)
    .filter((value): value is number => typeof value === "number");

/** True when a nested connection said there is more than the page that was read. */
const cutShort = (connection: unknown): boolean => isRecord(connection) && isRecord(connection.pageInfo) && connection.pageInfo.hasNextPage === true;

/** An absent or empty date reads as none; anything else has to be a date the store accepts. */
const optionalDateValid = (value: unknown): boolean => value === undefined || value === null || value === "" || isInsightsTimestamp(value);

// Checked before a node is kept, because the walk compares `updatedAt` and the store is written from
// these: a date the store's own schema refuses would end a walk early or leave an unreadable file.
const hasIdentity = (node: Record<string, unknown>): node is Record<string, unknown> & { number: number } =>
  Number.isInteger(node.number) &&
  isInsightsTimestamp(node.createdAt) &&
  isInsightsTimestamp(node.updatedAt) &&
  optionalDateValid(node.closedAt) &&
  optionalDateValid(node.mergedAt);

export function parseIssueNode(node: Record<string, unknown>): InsightsNode<InsightsIssue> | null {
  if (!hasIdentity(node)) return null;
  const record: InsightsIssue = {
    number: node.number,
    title: readString(node.title),
    state: readString(node.state),
    createdAt: readString(node.createdAt),
    closedAt: nullableString(node.closedAt),
    labels: labelNames(node.labels),
    mentionsRegression: mentionsRegression(readString(node.body)),
    truncated: cutShort(node.labels),
  };
  return { record, updatedAt: readString(node.updatedAt) };
}

/** A PR parser for `repo`, which is what its closing-issue links are filtered to. */
export const prNodeParser =
  (repo: string): NodeParser<InsightsPr> =>
  (node) => {
    if (!hasIdentity(node)) return null;
    const record: InsightsPr = {
      number: node.number,
      title: readString(node.title),
      state: readString(node.state),
      createdAt: readString(node.createdAt),
      mergedAt: nullableString(node.mergedAt),
      closedAt: nullableString(node.closedAt),
      labels: labelNames(node.labels),
      comments: totalCount(node.comments),
      reviewThreads: totalCount(node.reviewThreads),
      changesRequested: totalCount(node.changesRequested),
      closingIssues: ownIssueNumbers(node.closingIssuesReferences, repo),
      mentionsRegression: mentionsRegression(readString(node.body)),
      truncated: cutShort(node.labels) || cutShort(node.closingIssuesReferences),
    };
    return { record, updatedAt: readString(node.updatedAt) };
  };

export type InsightsConnection = "issues" | "pullRequests";

const connectionOf = (body: unknown, connection: InsightsConnection): Record<string, unknown> | null => {
  const data = isRecord(body) && isRecord(body.data) ? body.data : null;
  const repository = data && isRecord(data.repository) ? data.repository : null;
  const page = repository ? repository[connection] : null;
  return isRecord(page) ? page : null;
};

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

/** Every node parsed, or null when any one of them is not a node. */
const parseAll = <T>(nodes: readonly unknown[], parseNode: NodeParser<T>): InsightsNode<T>[] | null => {
  const parsed = nodes.flatMap((node) => {
    const read = isRecord(node) ? parseNode(node) : null;
    return read === null ? [] : [read];
  });
  return parsed.length === nodes.length ? parsed : null;
};

/** The page under `data.repository.<connection>`, or null when the response is not a whole one. */
export function parseInsightsPage<T>(body: unknown, connection: InsightsConnection, parseNode: NodeParser<T>): InsightsPage<T> | null {
  const page = connectionOf(body, connection);
  if (page === null || !isRecord(page.pageInfo) || !Array.isArray(page.nodes) || !isCount(page.totalCount)) return null;
  const hasNextPage = page.pageInfo.hasNextPage;
  if (typeof hasNextPage !== "boolean") return null;
  const endCursor = nullableString(page.pageInfo.endCursor);
  // A next page with no cursor to reach it would end the walk early and still call it complete.
  if (hasNextPage && endCursor === null) return null;
  const nodes = parseAll(page.nodes, parseNode);
  return nodes === null ? null : { nodes, hasNextPage, endCursor, totalCount: page.totalCount };
}
