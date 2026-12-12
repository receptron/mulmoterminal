// @vitest-environment node
import { describe, it, expect } from "vitest";
import { countsCallFor, parseCounts, parseGithubCounts, parseGitlabCounts } from "../../../server/git/forge-counts-query.js";
import type { RemoteForge } from "../../../server/git/forge-host.js";

const github = (path: string): RemoteForge => ({ host: "github.com", kind: "github", path, webUrl: `https://github.com/${path}` });
const gitlab = (path: string, host = "gitlab.com"): RemoteForge => ({ host, kind: "gitlab", path, webUrl: `https://${host}/${path}` });

const variable = (args: string[], name: string): string | undefined =>
  args.find((arg, i) => args[i - 1] === "-f" && arg.startsWith(`${name}=`))?.slice(name.length + 1);

describe("countsCallFor", () => {
  it("asks gh for a GitHub repository by owner and name, on its host", () => {
    const call = countsCallFor(github("receptron/mulmoterminal"));
    expect(call?.cli).toBe("gh");
    expect(call?.args.slice(0, 4)).toEqual(["api", "graphql", "--hostname", "github.com"]);
    expect(variable(call?.args ?? [], "owner")).toBe("receptron");
    expect(variable(call?.args ?? [], "name")).toBe("mulmoterminal");
    expect(variable(call?.args ?? [], "query")).toContain("pullRequests(states:OPEN)");
  });

  it("asks glab for a GitLab project by its whole group path, on a self-hosted host too", () => {
    const call = countsCallFor(gitlab("group/sub/project", "git.example.com"));
    expect(call?.cli).toBe("glab");
    expect(call?.args.slice(0, 4)).toEqual(["api", "graphql", "--hostname", "git.example.com"]);
    expect(variable(call?.args ?? [], "path")).toBe("group/sub/project");
    expect(variable(call?.args ?? [], "query")).toContain("mergeRequests(state:opened)");
  });

  it("passes every variable raw, so a repository named like a number or a boolean stays a string", () => {
    const call = countsCallFor(github("true/123"));
    expect(call?.args.filter((arg) => arg === "-F")).toEqual([]);
    expect(variable(call?.args ?? [], "owner")).toBe("true");
  });

  it("has no call for a forge it cannot address", () => {
    expect(countsCallFor({ host: "git.example.org", kind: "unknown", path: "a/b", webUrl: null })).toBeNull();
    expect(countsCallFor(github("onlyone"))).toBeNull();
  });
});

describe("parseGithubCounts", () => {
  it("reads both totals", () => {
    const out = JSON.stringify({ data: { repository: { issues: { totalCount: 3 }, pullRequests: { totalCount: 0 } } } });
    expect(parseGithubCounts(out)).toEqual({ issues: 3, pullRequests: 0 });
  });

  it.each([
    ["an unknown repository", JSON.stringify({ data: { repository: null }, errors: [{ type: "NOT_FOUND" }] })],
    ["a missing total", JSON.stringify({ data: { repository: { issues: { totalCount: 3 } } } })],
    ["a negative total", JSON.stringify({ data: { repository: { issues: { totalCount: -1 }, pullRequests: { totalCount: 0 } } } })],
    ["a fractional total", JSON.stringify({ data: { repository: { issues: { totalCount: 1.5 }, pullRequests: { totalCount: 0 } } } })],
    ["a string total", JSON.stringify({ data: { repository: { issues: { totalCount: "3" }, pullRequests: { totalCount: 0 } } } })],
    ["an array", "[]"],
    ["empty output", ""],
    ["non-JSON", "gh: Could not resolve to a Repository"],
    ["JSON null", "null"],
  ])("is null for %s", (_name, out) => {
    expect(parseGithubCounts(out)).toBeNull();
  });
});

describe("parseGitlabCounts", () => {
  it("reads issues and merge requests", () => {
    const out = JSON.stringify({ data: { project: { issues: { count: 257 }, mergeRequests: { count: 94 } } } });
    expect(parseGitlabCounts(out)).toEqual({ issues: 257, pullRequests: 94 });
  });

  it.each([
    ["an unknown or private project (exit 0, project null)", JSON.stringify({ data: { project: null } })],
    ["GitHub's shape", JSON.stringify({ data: { repository: { issues: { totalCount: 1 }, pullRequests: { totalCount: 1 } } } })],
    ["non-JSON", "glab: 401 Unauthorized"],
  ])("is null for %s", (_name, out) => {
    expect(parseGitlabCounts(out)).toBeNull();
  });
});

describe("parseCounts", () => {
  it("reads each CLI's answer with its own forge's shape", () => {
    const githubOut = JSON.stringify({ data: { repository: { issues: { totalCount: 1 }, pullRequests: { totalCount: 2 } } } });
    expect(parseCounts("gh", githubOut)).toEqual({ issues: 1, pullRequests: 2 });
    expect(parseCounts("glab", githubOut)).toBeNull();
  });
});
