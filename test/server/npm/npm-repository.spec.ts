// @vitest-environment node
import { describe, it, expect } from "vitest";
import { repositoryIdOf, repositoryIdOfForge } from "../../../server/npm/npm-repository.js";

describe("repositoryIdOf", () => {
  it.each([
    ["git+https URL", "git+https://github.com/receptron/agentcalc.git"],
    ["https URL", "https://github.com/receptron/agentcalc"],
    ["git URL", "git://github.com/receptron/agentcalc.git"],
    ["ssh URL", "git+ssh://git@github.com/receptron/agentcalc.git"],
    ["ssh URL with scp-style path", "git+ssh://git@github.com:receptron/agentcalc.git"],
    ["scp form", "git@github.com:receptron/agentcalc.git"],
    ["github shorthand", "github:receptron/agentcalc"],
    ["bare owner/repo", "receptron/agentcalc"],
    ["object form", { type: "git", url: "git+https://github.com/receptron/agentcalc.git" }],
    ["monorepo sub-path", { url: "https://github.com/receptron/agentcalc/tree/main/packages/a", directory: "packages/a" }],
    ["mixed case", "https://GitHub.com/Receptron/AgentCalc"],
    ["surrounding space", "  https://github.com/receptron/agentcalc  "],
    [".git with a trailing slash", "https://github.com/receptron/agentcalc.git/"],
  ])("reads the %s as the same repository", (_label, field) => {
    expect(repositoryIdOf(field)).toBe("github.com/receptron/agentcalc");
  });

  it("reads the gitlab and bitbucket shorthands as their hosts", () => {
    expect(repositoryIdOf("gitlab:group/sub/project")).toBe("gitlab.com/group/sub/project");
    expect(repositoryIdOf("bitbucket:team/repo")).toBe("bitbucket.org/team/repo");
  });

  it.each(["git+ssh://git@[2001:db8::1]/team/repo.git", "ssh://git@[2001:db8::1]:2222/team/repo.git"])("keeps an IPv6 host whole (%s)", (url) => {
    expect(repositoryIdOf(url)).toBe("[2001:db8::1]/team/repo");
  });

  it("keeps a numeric ssh port as a port", () => {
    expect(repositoryIdOf("ssh://git@git.example.com:2222/team/tool.git")).toBe("git.example.com/team/tool");
  });

  it("keeps GitLab's nested groups whole", () => {
    expect(repositoryIdOf("https://gitlab.com/group/sub/project.git")).toBe("gitlab.com/group/sub/project");
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["a number", 1],
    ["an empty string", ""],
    ["an object without url", { type: "git" }],
    ["a url that is not a string", { url: 1 }],
    ["an unknown shorthand", "svn:a/b"],
    ["a single word", "agentcalc"],
    ["a host with no path", "https://github.com/"],
    ["a GitHub owner with no repository", "https://github.com/receptron"],
    ["a GitLab group page", "https://gitlab.com/team"],
    ["a Bitbucket workspace page", "https://bitbucket.org/team"],
    ["an unknown host's single segment", "https://git.example.com/team"],
  ])("answers null for %s", (_label, field) => {
    expect(repositoryIdOf(field)).toBeNull();
  });
});

describe("repositoryIdOfForge", () => {
  it("names a GitHub remote by owner/repo, whatever follows", () => {
    expect(repositoryIdOfForge({ host: "github.com", kind: "github", path: "Receptron/AgentCalc/extra", webUrl: null })).toBe("github.com/receptron/agentcalc");
  });

  it("answers null for a known forge path that names no project", () => {
    expect(repositoryIdOfForge({ host: "github.com", kind: "github", path: "o", webUrl: null })).toBeNull();
  });

  it("keeps an unknown host's whole path", () => {
    expect(repositoryIdOfForge({ host: "git.example.com", kind: "unknown", path: "a/b/c", webUrl: null })).toBe("git.example.com/a/b/c");
  });
});
