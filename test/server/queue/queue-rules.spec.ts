// @vitest-environment node
// What of the queue's rules shows only at an edge: a file that holds something else, and a wait that is not over.
import { describe, expect, it } from "vitest";
import { claimed, assigned, isPromptOverdue, isSavedQueue, started, takenUp } from "../../../server/queue/queue-rules.js";
import { ask, NOW } from "./queue-world.js";

const FIVE_MINUTES_MS = 300_000;
const claimedNow = claimed(ask(7), undefined, { nowMs: NOW, from: null, isByQueue: true });
const running = started(claimedNow, { session: "s-7", parent: null, worktree: "/wt/7", branch: "issue/7", startedAtMs: NOW });

describe("a saved queue", () => {
  it.each([
    ["an object", {}],
    ["null", null],
    ["text", "[]"],
    ["a list of something else", [{ issue: 7 }]],
  ])("is not one when it holds %s", (_what, saved) => {
    expect(isSavedQueue(saved)).toBe(false);
  });

  it("is one when it holds its issues, or none", () => {
    expect(isSavedQueue([running])).toBe(true);
    expect(isSavedQueue([])).toBe(true);
  });
});

describe("the first prompt of an implementer", () => {
  it.each([
    ["not before five minutes are over", running, FIVE_MINUTES_MS - 1, false],
    ["once they are", running, FIVE_MINUTES_MS, true],
    ["not when it was sent", assigned(running), FIVE_MINUTES_MS, false],
    ["not when the user has been told", takenUp(running), FIVE_MINUTES_MS, false],
    ["not of one that is only being started", claimedNow, FIVE_MINUTES_MS, false],
  ])("is overdue %s", (_when, item, waitedMs, isOverdue) => {
    expect(isPromptOverdue(item, NOW + waitedMs)).toBe(isOverdue);
  });
});
