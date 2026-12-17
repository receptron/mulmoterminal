// @vitest-environment node
import { describe, it, expect } from "vitest";
import { allowedInsightsRepo, insightsRepos } from "../../../server/git/insights-repos";

describe("insightsRepos", () => {
  it("takes configured GitHub repos, then cell repos, then stored ones, each once", () => {
    expect(insightsRepos(["a/one", "gitlab.com/g/two", "github.com/b/three"], ["A/One", "c/four"], ["c/four", "d/five"])).toEqual([
      "a/one",
      "b/three",
      "c/four",
      "d/five",
    ]);
  });

  it("is empty when nothing is known", () => expect(insightsRepos([], [], [])).toEqual([]));

  it("drops an entry that is not a repository", () => expect(insightsRepos(["just-one-segment", "a//b"], [], [])).toEqual([]));

  // Only a plain owner/repo maps to one file and back; `a__b/c` and `a/b__c` would share a stem.
  it("keeps only plain owner/repo names, from every source", () =>
    expect(insightsRepos(["a__b/c"], ["c/d e", "o/ok"], ["x/y/z", "../etc", "s/stored"])).toEqual(["o/ok", "s/stored"]));
});

describe("allowedInsightsRepo", () => {
  const allowed = ["Owner/Repo", "x/y"];
  it("answers with the allowed spelling", () => expect(allowedInsightsRepo("owner/repo", allowed)).toBe("Owner/Repo"));
  it.each([undefined, null, 3, "", "other/repo", ["x/y"], "owner/repo/extra"])("refuses %j", (requested) =>
    expect(allowedInsightsRepo(requested, allowed)).toBeNull(),
  );
});
