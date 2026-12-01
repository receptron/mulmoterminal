// @vitest-environment node
//
// The GitHub token an install sends (#3705), and the line added to a failed GitHub install that sent
// none: both directions, since a hint on the wrong failure misleads as much as a missing one.
import { describe, it, expect } from "vitest";
import { GITHUB_TOKEN_ENV, githubTokenFrom, privateRepositoryHint } from "../../bin/github-token.js";

describe("githubTokenFrom", () => {
  it("reads GITHUB_TOKEN, trimmed", () => {
    expect(GITHUB_TOKEN_ENV).toBe("GITHUB_TOKEN");
    expect(githubTokenFrom({ GITHUB_TOKEN: "abc" })).toBe("abc");
    expect(githubTokenFrom({ GITHUB_TOKEN: "  abc\n" })).toBe("abc");
  });

  it("is undefined when unset, empty or blank — core then sends no authorization at all", () => {
    expect(githubTokenFrom({})).toBeUndefined();
    expect(githubTokenFrom({ GITHUB_TOKEN: "" })).toBeUndefined();
    expect(githubTokenFrom({ GITHUB_TOKEN: " \t\n" })).toBeUndefined();
    expect(githubTokenFrom({ GITHUB_TOKEN: undefined })).toBeUndefined();
  });

  it("reads no other variable", () => {
    expect(githubTokenFrom({ GH_TOKEN: "abc", github_token: "abc" })).toBeUndefined();
  });
});

describe("privateRepositoryHint", () => {
  const NOT_FOUND = "https://api.github.com/repos/o/r/releases/tags/v1 answered HTTP 404";

  it("names GITHUB_TOKEN and where to set it when a GitHub source answered 404 without a token", () => {
    const hint = privateRepositoryHint("github:o/r#v1", NOT_FOUND, false, "in this shell");
    expect(hint).toBe("If the repository is private, set GITHUB_TOKEN to a token that can read it in this shell.");
    expect(privateRepositoryHint("  github:o/r", NOT_FOUND, false, "x")).not.toBeNull();
  });

  it("says nothing once a token was sent: the 404 is then about the repository, not about access", () => {
    expect(privateRepositoryHint("github:o/r#v1", NOT_FOUND, true, "x")).toBeNull();
  });

  it("says nothing for an npm source, or for a failure that is not a 404", () => {
    expect(privateRepositoryHint("@scope/name", "https://registry.npmjs.org/@scope%2fname answered HTTP 404", false, "x")).toBeNull();
    expect(privateRepositoryHint("github:o/r", "https://api.github.com/... answered HTTP 403", false, "x")).toBeNull();
    expect(privateRepositoryHint("github:o/r", "release v1 has 2 .tgz assets", false, "x")).toBeNull();
    expect(privateRepositoryHint("github:o/r", "answered HTTP 4040", false, "x")).toBeNull();
  });

  it("says nothing for a source that is not a string", () => {
    expect(privateRepositoryHint(undefined, NOT_FOUND, false, "x")).toBeNull();
    expect(privateRepositoryHint(42, NOT_FOUND, false, "x")).toBeNull();
  });
});
