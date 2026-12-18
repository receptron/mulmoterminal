// @vitest-environment node
import { describe, it, expect } from "vitest";
import { parseInsightsPage, parseIssueNode, prNodeParser } from "../../../server/git/insights-parse";
import { insightsQuery } from "../../../server/git/insights-fetch";

const parsePrNode = prNodeParser("o/r");

const prNode = {
  number: 7,
  title: "fix: crash",
  state: "MERGED",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-03T00:00:00Z",
  mergedAt: "2026-01-02T00:00:00Z",
  closedAt: "2026-01-02T00:00:00Z",
  body: "This is a regression from #3",
  author: { login: "alice" },
  labels: { nodes: [{ name: "bug" }, { name: "" }, null] },
  comments: { totalCount: 3 },
  reviewThreads: { totalCount: 2 },
  changesRequested: { totalCount: 1 },
  closingIssuesReferences: {
    nodes: [
      { number: 3, repository: { nameWithOwner: "O/R" } },
      { number: 4, repository: { nameWithOwner: "other/repo" } },
      { number: 5 },
      { number: "x", repository: { nameWithOwner: "o/r" } },
    ],
  },
};

describe("prNodeParser", () => {
  it("reads the counts and links, and keeps only whether the body names a regression", () => {
    const parsed = parsePrNode(prNode);
    expect(parsed?.updatedAt).toBe("2026-01-03T00:00:00Z");
    expect(parsed?.record).toEqual({
      number: 7,
      title: "fix: crash",
      state: "MERGED",
      createdAt: "2026-01-01T00:00:00Z",
      mergedAt: "2026-01-02T00:00:00Z",
      closedAt: "2026-01-02T00:00:00Z",
      labels: ["bug"],
      comments: 3,
      reviewThreads: 2,
      changesRequested: 1,
      closingIssues: [3],
      mentionsRegression: true,
      truncated: false,
    });
    expect(JSON.stringify(parsed)).not.toContain("regression from");
    expect(JSON.stringify(parsed)).not.toContain("alice");
  });

  // `Fixes other/repo#4` names another repository's #4, which would otherwise be counted as this one's.
  it("keeps only the closing links into its own repository", () => {
    expect(prNodeParser("other/repo")(prNode)?.record.closingIssues).toEqual([4]);
    expect(prNodeParser("nobody/else")(prNode)?.record.closingIssues).toEqual([]);
  });

  it("defaults what is missing, as an absent connection", () => {
    const parsed = parsePrNode({ number: 8, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", mergedAt: "" });
    expect(parsed?.record).toMatchObject({ labels: [], comments: 0, closingIssues: [], mergedAt: null, mentionsRegression: false, truncated: false });
  });

  // Past one page of labels or links the rest is not read; the record says so instead of passing as whole.
  it.each([
    [{ labels: { pageInfo: { hasNextPage: true }, nodes: [] } }, true],
    [{ closingIssuesReferences: { pageInfo: { hasNextPage: true }, nodes: [] } }, true],
    [{ labels: { pageInfo: { hasNextPage: false }, nodes: [] }, closingIssuesReferences: { pageInfo: { hasNextPage: false }, nodes: [] } }, false],
    [{ labels: { pageInfo: { hasNextPage: "true" }, nodes: [] } }, false],
  ])("marks a record truncated when a nested list has another page: %j", (nested, truncated) => {
    const parsed = parsePrNode({ number: 8, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", ...nested });
    expect(parsed?.record.truncated).toBe(truncated);
  });

  it("asks for the nested lists' paging, so a cut list can be told apart from a whole one", () => {
    expect(insightsQuery("pullRequests")).toContain("labels(first:100){pageInfo{hasNextPage}");
    expect(insightsQuery("pullRequests")).toContain("closingIssuesReferences(first:100){pageInfo{hasNextPage}");
    expect(insightsQuery("issues")).toContain("labels(first:100){pageInfo{hasNextPage}");
  });

  it.each([{}, { number: "7", createdAt: "a", updatedAt: "b" }, { number: 7, updatedAt: "b" }, { number: 7, createdAt: "a" }])("drops %j", (node) =>
    expect(parsePrNode(node)).toBeNull(),
  );
});

describe("parseIssueNode", () => {
  it("reads an issue", () => {
    const parsed = parseIssueNode({
      number: 1,
      title: "bug: x",
      state: "CLOSED",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-03T00:00:00Z",
      closedAt: "2026-01-02T00:00:00Z",
      body: "デグレ",
      labels: { nodes: [{ name: "bug" }] },
    });
    expect(parsed?.record).toEqual({
      number: 1,
      title: "bug: x",
      state: "CLOSED",
      createdAt: "2026-01-01T00:00:00Z",
      closedAt: "2026-01-02T00:00:00Z",
      labels: ["bug"],
      mentionsRegression: true,
      truncated: false,
    });
  });
});

describe("parseInsightsPage", () => {
  const wrap = (connection: string, page: unknown): unknown => ({ data: { repository: { [connection]: page } } });
  const whole = (over: Record<string, unknown>): Record<string, unknown> => ({
    totalCount: 1,
    pageInfo: { hasNextPage: true, endCursor: "c1" },
    nodes: [prNode],
    ...over,
  });

  it("reads the nodes, the cursor and the connection's size", () => {
    const page = parseInsightsPage(wrap("pullRequests", whole({ totalCount: 40 })), "pullRequests", parsePrNode);
    expect(page?.nodes.map((node) => node.record.number)).toEqual([7]);
    expect(page).toMatchObject({ hasNextPage: true, endCursor: "c1", totalCount: 40 });
  });

  it("reads a last page", () => {
    const page = parseInsightsPage(
      wrap("issues", whole({ totalCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] })),
      "issues",
      parseIssueNode,
    );
    expect(page).toEqual({ nodes: [], hasNextPage: false, endCursor: null, totalCount: 0 });
  });

  // A page that quietly lost a node, its paging or its size would let the walk finish and move
  // the mark past what it never saw.
  it.each([
    ["a node without identity", whole({ nodes: [prNode, { title: "no number" }] })],
    ["a node that is not an object", whole({ nodes: [prNode, 5] })],
    ["no pageInfo", whole({ pageInfo: undefined })],
    ["nodes that are not a list", whole({ nodes: null })],
    ["no totalCount", whole({ totalCount: undefined })],
    ["a next page with no cursor", whole({ pageInfo: { hasNextPage: true, endCursor: null } })],
    ["no hasNextPage", whole({ pageInfo: { endCursor: "c1" } })],
    ["a hasNextPage that is not a boolean", whole({ pageInfo: { hasNextPage: "true", endCursor: "c1" } })],
    ["a negative totalCount", whole({ totalCount: -1 })],
    ["a fractional totalCount", whole({ totalCount: 1.5 })],
    ["a node with a createdAt that is not a date", whole({ nodes: [{ ...prNode, createdAt: "bad" }] })],
    ["a node with an updatedAt that is not a date", whole({ nodes: [{ ...prNode, updatedAt: "2026-13-40" }] })],
    ["a node with a mergedAt that is not a date", whole({ nodes: [{ ...prNode, mergedAt: "yesterday" }] })],
    ["a node with a closedAt that is not a date", whole({ nodes: [{ ...prNode, closedAt: 5 }] })],
    ["a node with a fractional number", whole({ nodes: [{ ...prNode, number: 7.5 }] })],
  ])("is null for %s", (_name, page) => expect(parseInsightsPage(wrap("pullRequests", page), "pullRequests", parsePrNode)).toBeNull());

  it.each([null, "x", {}, { data: null }, { data: { repository: null } }, { errors: [{ message: "Could not resolve" }] }])("is null for %j", (body) =>
    expect(parseInsightsPage(body, "issues", parseIssueNode)).toBeNull(),
  );

  it("is null when the other connection is asked for", () => expect(parseInsightsPage(wrap("issues", whole({})), "pullRequests", parsePrNode)).toBeNull());
});
