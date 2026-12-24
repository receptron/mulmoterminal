import { describe, expect, it } from "vitest";
import { isQueuedIssue, issueKey, type QueuedIssue } from "../../common/issueQueue";

const ITEM: QueuedIssue = {
  repo: "o/r",
  issue: 7,
  title: "Fix it",
  agent: "claude",
  from: "o/r#3",
  queuedAtMs: 1,
  isApproved: false,
  state: "running",
  beganAtMs: 2,
  failedStarts: 0,
  run: { session: "s", parent: null, worktree: "/w", branch: null, startedAtMs: 2, isAssigned: true },
  held: null,
  isClosePending: false,
  detail: null,
};

describe("isQueuedIssue", () => {
  it("takes what the server writes", () => {
    expect(isQueuedIssue(ITEM)).toBe(true);
    expect(isQueuedIssue({ ...ITEM, state: "held", held: "outsider", run: null })).toBe(true);
  });
  it.each([
    ["no record", null],
    ["no repository", { ...ITEM, repo: undefined }],
    ["a repository written with its host", { ...ITEM, repo: "github.com/o/r" }],
    ["a repository that is a path", { ...ITEM, repo: "../.." + "/x" }],
    ["no title at all", { ...ITEM, title: undefined }],
    ["no word on the user's approval", { ...ITEM, isApproved: undefined }],
    ["an implementer while it waits", { ...ITEM, state: "queued" }],
    ["no issue number", { ...ITEM, issue: 0 }],
    ["an agent that takes no such work", { ...ITEM, agent: "grok" }],
    ["a title that is no text", { ...ITEM, title: 3 }],
    ["an unknown state", { ...ITEM, state: "paused" }],
    ["at work with no implementer", { ...ITEM, run: null }],
    ["an implementer with no session", { ...ITEM, run: { ...ITEM.run, session: 3 } }],
    ["no word on whether its implementer was told what to do", { ...ITEM, run: { ...ITEM.run, isAssigned: undefined } }],
    ["no word on a clean-up under way", { ...ITEM, isClosePending: undefined }],
    ["held for no reason", { ...ITEM, state: "held" }],
    ["a reason while it is not held", { ...ITEM, held: "outsider" }],
    ["a time that is none", { ...ITEM, queuedAtMs: "1" }],
  ])("refuses one with %s", (_what, value) => {
    expect(isQueuedIssue(value)).toBe(false);
  });
});

it("names a repository the same in any case", () => {
  expect(issueKey({ repo: "O/R", issue: 7 })).toBe(issueKey({ repo: "o/r", issue: 7 }));
});
