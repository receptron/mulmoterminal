// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  changeReason,
  isBugFixPr,
  isBugIssue,
  isRegressionIssue,
  isRegressionPr,
  mentionsRegression,
  severityOf,
  titlePrefix,
} from "../../common/repoInsightsRules";

describe("titlePrefix", () => {
  it.each([
    ["feat: add a thing", "feat"],
    ["fix(server): stop the crash", "fix"],
    ["refactor!: drop the old path", "refactor"],
    ["  Docs: typo", "docs"],
    ["FEAT(ui)!: loud", "feat"],
  ])("reads %j as %s", (title, expected) => expect(titlePrefix(title)).toBe(expected));

  it.each([
    "",
    "Merge pull request #1",
    "feat add no colon",
    ": empty",
    "fix (space): no",
    "feat-x: hyphen",
    "fix(a)b): odd",
    "feat(ui)(x): two scopes",
    "feat(: open",
  ])("has none for %j", (title) => expect(titlePrefix(title)).toBeNull());
});

describe("changeReason", () => {
  it.each([
    ["feat: a", "feat"],
    ["fix: a", "fix"],
    ["refactor: a", "refactor"],
    ["docs: a", "docs"],
    ["chore: a", "chore"],
    ["perf: a", "perf"],
    ["test: a", "test"],
    ["ci: a", "ci"],
    ["revert: a", "other"],
    ["other: a", "other"],
    ["no prefix at all", "other"],
  ])("files %j under %s", (title, reason) => expect(changeReason(title)).toBe(reason));
});

describe("bug rules", () => {
  it("counts an issue as a bug by its label or its fix: / bug: title", () => {
    expect(isBugIssue({ title: "crash on start", labels: ["bug"] })).toBe(true);
    expect(isBugIssue({ title: "crash on start", labels: ["Bug"] })).toBe(true);
    expect(isBugIssue({ title: "fix: crash", labels: [] })).toBe(true);
    expect(isBugIssue({ title: "bug: crash", labels: [] })).toBe(true);
    expect(isBugIssue({ title: "feat: crash", labels: ["enhancement"] })).toBe(false);
    expect(isBugIssue({ title: "", labels: [] })).toBe(false);
  });

  it("counts a PR as a fix only by its title", () => {
    expect(isBugFixPr({ title: "fix: crash" })).toBe(true);
    expect(isBugFixPr({ title: "bug: crash" })).toBe(false);
    expect(isBugFixPr({ title: "feat: fix the crash" })).toBe(false);
  });

  it("takes the most severe severity label, else unclassified", () => {
    expect(severityOf(["minor", "major"])).toBe("major");
    expect(severityOf(["Normal"])).toBe("normal");
    expect(severityOf(["minor"])).toBe("minor");
    expect(severityOf(["bug"])).toBe("unclassified");
    expect(severityOf([])).toBe("unclassified");
  });
});

describe("regressions", () => {
  it.each([
    "This is a regression from #12",
    "regressed after the upgrade",
    "デグレです",
    "it broke in 3.1",
    "broken since the refactor",
    "introduced by #4000",
    "REGRESSION",
  ])("hears one in %j", (body) => expect(mentionsRegression(body)).toBe(true));

  it.each(["", "adds a regression test", "regression tests pass", "progress", "introduced a flag", "no change"])("hears none in %j", (body) =>
    expect(mentionsRegression(body)).toBe(false),
  );

  it("needs the label, or a bug whose text says so", () => {
    expect(isRegressionIssue({ title: "anything", labels: ["regression"], mentionsRegression: false })).toBe(true);
    expect(isRegressionIssue({ title: "fix: x", labels: [], mentionsRegression: true })).toBe(true);
    expect(isRegressionIssue({ title: "feat: x", labels: [], mentionsRegression: true })).toBe(false);
    expect(isRegressionPr({ title: "fix: x", labels: [], mentionsRegression: true })).toBe(true);
    expect(isRegressionPr({ title: "docs: x", labels: [], mentionsRegression: true })).toBe(false);
    expect(isRegressionPr({ title: "docs: x", labels: ["Regression"], mentionsRegression: false })).toBe(true);
    expect(isRegressionPr({ title: "fix: x", labels: [], mentionsRegression: false })).toBe(false);
  });
});
