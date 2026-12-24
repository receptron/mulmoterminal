// @vitest-environment node
import { expect, it } from "vitest";
import { parseIssueFacts } from "../../../server/git/issue-facts.js";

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
