// @vitest-environment node
import { describe, it, expect } from "vitest";
import { insightsPageArgs, insightsQuery } from "../../../server/git/insights-fetch";

describe("insightsPageArgs", () => {
  // The repos are github.com ones; an inherited GH_HOST must not send the query elsewhere.
  it("pins the host and passes every variable as a string", () => {
    const args = insightsPageArgs("0123/r", "issues", null);
    expect(args.slice(0, 4)).toEqual(["api", "graphql", "--hostname", "github.com"]);
    expect(args).toContain("owner=0123");
    expect(args).toContain("name=r");
    expect(args).not.toContain("-F");
    expect(args.some((arg) => arg.startsWith("after="))).toBe(false);
  });

  it("asks for the page after a cursor", () => expect(insightsPageArgs("o/r", "pullRequests", "c9").slice(-2)).toEqual(["-f", "after=c9"]));

  it("queries the connection it is asked for", () => {
    expect(insightsPageArgs("o/r", "pullRequests", null).find((arg) => arg.startsWith("query="))).toContain("pullRequests(first:100");
    expect(insightsPageArgs("o/r", "issues", null).find((arg) => arg.startsWith("query="))).toContain("issues(first:100");
  });
});

describe("insightsQuery", () => {
  it("asks for the size and paging of the connection, and the repository of each closing link", () => {
    expect(insightsQuery("issues")).toContain("totalCount pageInfo{hasNextPage endCursor}");
    expect(insightsQuery("pullRequests")).toContain("closingIssuesReferences(first:100){pageInfo{hasNextPage} nodes{number repository{nameWithOwner}}}");
    expect(insightsQuery("pullRequests")).not.toContain("author");
  });

  // Only the regression boolean is stored, but it is matched against the body, so both must ask for it.
  it("asks both connections for the body", () => {
    expect(insightsQuery("issues")).toMatch(/\bbody\b/);
    expect(insightsQuery("pullRequests")).toMatch(/\bbody\b/);
  });

  // The walk stops at the first node older than its mark, which is only right newest-updated first.
  it("orders both connections newest-updated first", () => {
    expect(insightsQuery("issues")).toContain("orderBy:{field:UPDATED_AT,direction:DESC}");
    expect(insightsQuery("pullRequests")).toContain("orderBy:{field:UPDATED_AT,direction:DESC}");
  });
});
