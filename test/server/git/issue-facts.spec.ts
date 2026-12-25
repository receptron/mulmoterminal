// @vitest-environment node
import { expect, it, vi } from "vitest";
import { fetchIssueDetail } from "../../../server/git/issue-work.js";
import { fetchIssueFacts, NO_SUCH_ISSUE, parseIssueFacts } from "../../../server/git/issue-facts.js";

const runGh = vi.hoisted(() => vi.fn<(args: string[]) => Promise<{ ok: boolean; stdout: string; stderr: string }>>());
vi.mock("../../../server/git/gh.js", () => ({ runGh }));

const answer = (over: object): string =>
  JSON.stringify({ number: 7, title: "Fix it", state: "open", created_at: "2026-12-01T00:00:00Z", author_association: "OWNER", ...over });

it("reads who wrote an issue, when, and whether it is open", () => {
  expect(parseIssueFacts(answer({}), 7, "o/r")).toEqual({
    title: "Fix it",
    isOpen: true,
    isPullRequest: false,
    isFromInside: true,
    createdAtMs: Date.UTC(2026, 11, 1),
    movedTo: null,
    isRenumbered: false,
  });
  expect(parseIssueFacts(answer({ state: "closed", pull_request: { url: "x" } }), 7, "o/r")).toMatchObject({ isOpen: false, isPullRequest: true });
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
  expect(parseIssueFacts(answer({ author_association: association }), 7, "o/r")).toMatchObject({ isFromInside });
});

it.each(["", "[]", "null", answer({ state: "gone" }), answer({ created_at: "soon" }), answer({ created_at: undefined })])("says nothing from %s", (stdout) => {
  expect(parseIssueFacts(stdout, 7, "o/r")).toBeNull();
});

it.each([
  ["https://api.github.com/repos/O/R", 7, null],
  ["https://api.github.com/repos/o/other", 7, "o/other#7"],
  ["https://api.github.com/repos/o/other", 70, "o/other#70"],
  [undefined, 7, null],
])("says where an issue is by now: %s, %s", (repository_url, number, movedTo) => {
  expect(parseIssueFacts(answer({ repository_url, number }), 7, "o/r")).toMatchObject({ movedTo, isRenumbered: number !== 7 });
});

it("does not take another issue of the repository for the one asked for", () => {
  expect(parseIssueFacts(answer({ number: 70 }), 7, "o/r")).toBe(NO_SUCH_ISSUE);
});

it("asks for the very issue, and says nothing when gh cannot", async () => {
  runGh.mockImplementation(async ([, , , address = ""]) => ({
    ok: address !== "repos/o/r/issues/9",
    stdout: answer({ title: address, number: Number(address.split("/").at(-1)) }),
    stderr: "gh: Bad gateway (HTTP 502)",
  }));
  expect(await fetchIssueFacts("o/r", 7)).toMatchObject({ title: "repos/o/r/issues/7" });
  expect(await fetchIssueFacts("other/one", 8)).toMatchObject({ title: "repos/other/one/issues/8" });
  expect(await fetchIssueFacts("o/r", 9)).toBeNull();
  expect(runGh.mock.calls[0]).toEqual([["api", "--hostname", "github.com", "repos/o/r/issues/7"]]);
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

it.each(["o/r", "github.com/o/r"])("reads the text of an issue of %s on github.com, whatever host gh would take by itself", async (repo) => {
  runGh.mockResolvedValue({ ok: true, stdout: JSON.stringify({ number: 7, title: "Fix it", body: "" }), stderr: "" });
  expect(await fetchIssueDetail(repo, 7)).toMatchObject({ number: 7, title: "Fix it" });
  expect(runGh.mock.lastCall?.[0]).toEqual(["issue", "view", "7", "--repo", "github.com/o/r", "--json", "number,title,body"]);
});

it("reads no issue to work on from the answer about another one", async () => {
  runGh.mockResolvedValue({ ok: true, stdout: JSON.stringify({ number: 70, title: "Moved", body: "" }), stderr: "" });
  expect(await fetchIssueDetail("o/r", 7)).toBeNull();
});
