// @vitest-environment node
import { describe, it, expect } from "vitest";
import { parseInsightsPage, parseIssueNode, parsePrNode } from "../../../server/git/insights-parse";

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
  closingIssuesReferences: { nodes: [{ number: 3 }, { number: "x" }] },
};

describe("parsePrNode", () => {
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
      author: "alice",
      labels: ["bug"],
      comments: 3,
      reviewThreads: 2,
      changesRequested: 1,
      closingIssues: [3],
      mentionsRegression: true,
    });
    expect(JSON.stringify(parsed)).not.toContain("regression from");
  });

  it("defaults what is missing, as a deleted author or an absent connection", () => {
    const parsed = parsePrNode({ number: 8, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", author: null, mergedAt: "" });
    expect(parsed?.record).toMatchObject({ author: "", labels: [], comments: 0, closingIssues: [], mergedAt: null, mentionsRegression: false });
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
      createdAt: "a",
      updatedAt: "b",
      closedAt: "c",
      body: "デグレ",
      labels: { nodes: [{ name: "bug" }] },
    });
    expect(parsed?.record).toEqual({ number: 1, title: "bug: x", state: "CLOSED", createdAt: "a", closedAt: "c", labels: ["bug"], mentionsRegression: true });
  });
});

describe("parseInsightsPage", () => {
  const wrap = (connection: string, page: unknown): unknown => ({ data: { repository: { [connection]: page } } });

  it("reads the nodes and the cursor, dropping a node without identity", () => {
    const page = parseInsightsPage(
      wrap("pullRequests", { pageInfo: { hasNextPage: true, endCursor: "c1" }, nodes: [prNode, { title: "no number" }, 5] }),
      "pullRequests",
      parsePrNode,
    );
    expect(page?.nodes.map((node) => node.record.number)).toEqual([7]);
    expect(page?.hasNextPage).toBe(true);
    expect(page?.endCursor).toBe("c1");
  });

  it("reads a last page", () => {
    const page = parseInsightsPage(wrap("issues", { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] }), "issues", parseIssueNode);
    expect(page).toEqual({ nodes: [], hasNextPage: false, endCursor: null });
  });

  it.each([null, "x", {}, { data: null }, { data: { repository: null } }, { errors: [{ message: "Could not resolve" }] }])("is null for %j", (body) =>
    expect(parseInsightsPage(body, "issues", parseIssueNode)).toBeNull(),
  );

  it("is null when the other connection is asked for", () => expect(parseInsightsPage(wrap("issues", { nodes: [] }), "pullRequests", parsePrNode)).toBeNull());
});
