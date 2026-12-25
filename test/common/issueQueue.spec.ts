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
  run: { session: "s", parent: null, worktree: "/w", branch: "issue/7", startedAtMs: 2, isAssigned: true },
  held: null,
  detail: null,
};

const WAITING: QueuedIssue = { ...ITEM, state: "queued", beganAtMs: null, run: null };

// Written out: queues that are saved already hold these numbers, and one of them refused is a queue that cannot be read.
describe("isQueuedIssue", () => {
  it("takes what the server writes", () => {
    expect(isQueuedIssue(ITEM)).toBe(true);
    expect(isQueuedIssue({ ...ITEM, state: "held", held: "outsider", beganAtMs: null, run: null })).toBe(true);
    expect(isQueuedIssue({ ...WAITING, failedStarts: 2 })).toBe(true);
    expect(isQueuedIssue({ ...WAITING, state: "held", held: "start-failed", failedStarts: 3 })).toBe(true);
  });
  it("takes one whose implementer waits to go on", () => {
    expect(isQueuedIssue({ ...ITEM, state: "queued", run: { ...ITEM.run, timesGoneOn: 1 } })).toBe(true);
  });

  it.each([
    ["no record", null],
    ["no repository", { ...ITEM, repo: undefined }],
    ["a repository written with its host", { ...ITEM, repo: "github.com/o/r" }],
    ["a repository that is a path", { ...ITEM, repo: "../.." + "/x" }],
    ["a repository no start would take", { ...ITEM, repo: "o/r r" }],
    ["no title at all", { ...ITEM, title: undefined }],
    ["no word on the user's approval", { ...ITEM, isApproved: undefined }],
    ["an implementer that waits to go on and never began", { ...ITEM, state: "queued", beganAtMs: null }],
    ["a count of going on that is none", { ...ITEM, run: { ...ITEM.run, timesGoneOn: -1 } }],
    ["no issue number", { ...ITEM, issue: 0 }],
    ["an agent that takes no such work", { ...ITEM, agent: "grok" }],
    ["a title that is no text", { ...ITEM, title: 3 }],
    ["an unknown state", { ...ITEM, state: "paused" }],
    ["at work with no implementer", { ...ITEM, run: null }],
    ["an implementer with no session", { ...ITEM, run: { ...ITEM.run, session: 3 } }],
    ["no word on whether its implementer was told what to do", { ...ITEM, run: { ...ITEM.run, isAssigned: undefined } }],
    ["an implementer on no branch", { ...ITEM, run: { ...ITEM.run, branch: null } }],
    ["an implementer on a branch with no name", { ...ITEM, run: { ...ITEM.run, branch: "" } }],
    ["held for no reason", { ...ITEM, state: "held" }],
    ["a reason while it is not held", { ...ITEM, held: "outsider" }],
    ["an implementer that ended and is not named", { ...ITEM, state: "held", held: "session-ended", run: null }],
    ["work that began on what waits for the user to let it", { ...ITEM, state: "held", held: "outsider" }],
    ["at work since no known time", { ...ITEM, beganAtMs: null }],
    ["work that began while it waits", { ...ITEM, state: "queued", run: null }],
    ["fewer than no failed starts", { ...ITEM, failedStarts: -1 }],
    ["more failed starts than it is held at", { ...ITEM, failedStarts: 4 }],
    ["as many failed starts as it is held at, while it waits", { ...WAITING, failedStarts: 3 }],
    ["half a failed start", { ...ITEM, failedStarts: 0.5 }],
    ["a time before all others", { ...ITEM, beganAtMs: -1 }],
    ["a time that is none", { ...ITEM, queuedAtMs: "1" }],
  ])("refuses one with %s", (_what, value) => {
    expect(isQueuedIssue(value)).toBe(false);
  });
});

it("names a repository the same in any case", () => {
  expect(issueKey({ repo: "O/R", issue: 7 })).toBe(issueKey({ repo: "o/r", issue: 7 }));
});
