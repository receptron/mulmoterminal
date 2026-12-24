// @vitest-environment node
import { expect, it, vi } from "vitest";
import { fetchIssueFacts, NO_SUCH_ISSUE, parseIssueFacts } from "../../../server/git/issue-facts.js";

const runGh = vi.hoisted(() => vi.fn<(args: string[]) => Promise<{ ok: boolean; stdout: string; stderr: string }>>());
vi.mock("../../../server/git/gh.js", () => ({ runGh }));

const answer = (over: object): string =>
  JSON.stringify({ title: "Fix it", state: "open", created_at: "2026-12-01T00:00:00Z", author_association: "OWNER", ...over });

it("reads who wrote an issue, when, and whether it is open", () => {
  expect(parseIssueFacts(answer({}))).toEqual({ title: "Fix it", isOpen: true, isPullRequest: false, isFromInside: true, createdAtMs: Date.UTC(2026, 11, 1) });
  expect(parseIssueFacts(answer({ state: "closed", pull_request: { url: "x" } }))).toMatchObject({ isOpen: false, isPullRequest: true });
});

it.each([
  ["OWNER", true],
  ["MEMBER", true],
  ["COLLABORATOR", true],
  ["CONTRIBUTOR", false],
  ["FIRST_TIME_CONTRIBUTOR", false],
  ["NONE", false],
  [undefined, false],
])("takes an author who is %s as from inside: %s", (association, isFromInside) => {
  expect(parseIssueFacts(answer({ author_association: association }))?.isFromInside).toBe(isFromInside);
});

it.each(["", "[]", "null", answer({ state: "gone" }), answer({ created_at: "soon" }), answer({ created_at: undefined })])("says nothing from %s", (stdout) => {
  expect(parseIssueFacts(stdout)).toBeNull();
});

it("asks for the very issue, and says nothing when gh cannot", async () => {
  runGh.mockImplementation(async ([, address]) => ({
    ok: address !== "repos/o/r/issues/9",
    stdout: answer({ title: address }),
    stderr: "gh: Bad gateway (HTTP 502)",
  }));
  expect(await fetchIssueFacts("o/r", 7)).toMatchObject({ title: "repos/o/r/issues/7" });
  expect(await fetchIssueFacts("other/one", 8)).toMatchObject({ title: "repos/other/one/issues/8" });
  expect(await fetchIssueFacts("o/r", 9)).toBeNull();
  expect(runGh.mock.calls[0]).toEqual([["api", "repos/o/r/issues/7"]]);
});

it.each([
  ["gh: Not Found (HTTP 404)", NO_SUCH_ISSUE],
  ["gh: This issue was deleted (HTTP 410)", NO_SUCH_ISSUE],
  ["gh not found (install the GitHub CLI and run `gh auth login`)", null],
  ["error connecting to api.github.com", null],
])("takes %j for an answer, or for none", async (stderr, looked) => {
  runGh.mockResolvedValue({ ok: false, stdout: "", stderr });
  expect(await fetchIssueFacts("o/r", 9)).toBe(looked);
});
