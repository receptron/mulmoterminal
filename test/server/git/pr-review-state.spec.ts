// @vitest-environment node
// One PR's state for the review loop (#3409), read out of `gh pr view --json`.
import { describe, it, expect, vi } from "vitest";
import { fetchPrReviewState, parsePrReviewState } from "../../../server/git/pr-review-state.js";

const runGh = vi.hoisted(() => vi.fn<(args: string[]) => Promise<{ ok: boolean; stdout: string; stderr: string }>>());
vi.mock("../../../server/git/gh.js", () => ({ runGh }));

describe("parsePrReviewState", () => {
  it("reads whether it is open, its head in lower case, and CI rolled up", () => {
    const stdout = JSON.stringify({ state: "OPEN", headRefOid: "ABCDEF0123", statusCheckRollup: [{ conclusion: "SUCCESS" }] });
    expect(parsePrReviewState(stdout)).toEqual({ open: true, head: "abcdef0123", ci: "passing" });
  });

  it("reads a merged or closed PR as not open, and no checks as none", () => {
    expect(parsePrReviewState(JSON.stringify({ state: "MERGED", headRefOid: "abc", statusCheckRollup: [] }))).toEqual({ open: false, head: "abc", ci: "none" });
    expect(parsePrReviewState(JSON.stringify({ state: "CLOSED", headRefOid: "abc" }))?.open).toBe(false);
  });

  it.each([[""], ["not json"], ["[]"], ["null"], [JSON.stringify({ state: "OPEN" })], [JSON.stringify({ state: "OPEN", headRefOid: 7 })]])(
    "is null for what is not a PR: %s",
    (stdout) => {
      expect(parsePrReviewState(stdout)).toBeNull();
    },
  );
});

it("asks github.com, whatever host gh would take by itself", async () => {
  runGh.mockResolvedValue({ ok: true, stdout: JSON.stringify({ state: "OPEN", headRefOid: "abc" }), stderr: "" });
  expect(await fetchPrReviewState("o/r", 7)).toMatchObject({ head: "abc" });
  expect(runGh.mock.calls[0]?.[0].slice(0, 5)).toEqual(["pr", "view", "7", "--repo", "github.com/o/r"]);
});
