// @vitest-environment node
// What of the reviews is saved for the next server, and what is taken from the file (#4308).
import { expect, it, vi } from "vitest";
import { keepReviewLoops } from "../../../server/routes/review-loops-kept.js";
import type { ReviewLoop } from "../../../server/routes/reviewLoop.js";

const AUTHOR = "0b7d2c1e-1111-4222-8333-944455556666";
const REVIEWER = "1c8e3d2f-2222-4333-8444-a55566667777";
const HEAD = "a".repeat(40);
const TARGET = { repo: "owner/repo", pr: 7 };

const NOT_MOVED = (): Promise<string> => Promise.reject(new Error("read-only"));

it("leaves the file alone when it can be neither read nor moved", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const write = vi.fn(async () => undefined);
  const kept = keepReviewLoops({ setAside: NOT_MOVED, read: () => Promise.reject(new Error("disk")), write });
  expect(await kept.restore()).toEqual([]);
  kept.loops.set("a", { ...TARGET, author: AUTHOR, reviewer: REVIEWER, workspace: null, rounds: [], running: true, launches: 1 });
  kept.save();
  await kept.idle();
  expect(write).not.toHaveBeenCalled();
});

it("goes on saving once what it cannot read is out of the way", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const write = vi.fn(async () => undefined);
  const setAside = vi.fn(async () => "elsewhere");
  const kept = keepReviewLoops({ read: () => Promise.reject(new Error("disk")), write, setAside });
  expect(await kept.restore()).toEqual([]);
  kept.save();
  await kept.idle();
  expect([setAside.mock.calls.length, write.mock.calls.length]).toEqual([1, 1]);
});

it("starts with none when what was saved cannot be read, and leaves out what is no review", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const unreadable = keepReviewLoops({ setAside: NOT_MOVED, read: () => Promise.reject(new Error("disk")), write: async () => undefined });
  expect(await unreadable.restore()).toEqual([]);
  const good = { ...TARGET, author: AUTHOR, reviewer: REVIEWER, workspace: null, rounds: [], running: true, launches: 1 };
  const bad = [
    null,
    "x",
    {},
    { ...good, author: "../x" },
    { ...good, rounds: [{ head: HEAD, verdict: "yes" }] },
    { ...good, awaited: { head: HEAD } },
    { ...good, agent: "vim" },
    { ...good, launches: -1 },
    { ...good, untold: "text" },
    { ...good, untold: { kind: "answered", settings: null } },
    { ...good, untold: { kind: "unread" } },
    { ...good, untold: { kind: "other" } },
    { ...good, seedDue: false },
    { ...good, openedAnew: ["yes"] },
  ];
  const some = keepReviewLoops({ setAside: NOT_MOVED, read: async () => [...bad, { ...good, describing: true }], write: async () => undefined });
  // Nothing awaited it: the call that was starting its round went with the server.
  expect(await some.restore()).toEqual([{ ...good, running: false }]);
  expect([...some.loops.keys()]).toEqual(["owner/repo#7"]);
});

it("leaves nothing of before where it could not write what is so now, and writes it as the server stops", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const write = vi.fn<(records: readonly ReviewLoop[]) => Promise<void>>().mockRejectedValueOnce(new Error("full")).mockResolvedValue(undefined);
  const setAside = vi.fn(async () => "elsewhere");
  const kept = keepReviewLoops({ read: async () => null, write, setAside });
  const loop: ReviewLoop = { ...TARGET, author: AUTHOR, reviewer: "", workspace: null, rounds: [], running: false, launches: 1 };
  kept.loops.set("a", loop);
  kept.save();
  await vi.waitFor(() => expect(setAside).toHaveBeenCalledTimes(1));
  await kept.idle();
  await kept.idle();
  const savedNow = { ...loop, savedAt: expect.any(Number) };
  expect(write.mock.calls.map(([records]) => records)).toEqual([[savedNow], [savedNow]]);
});

it("says when it saved a review, and leaves what the server before said of one until it is taken up", async () => {
  const write = vi.fn<(records: readonly ReviewLoop[]) => Promise<void>>().mockResolvedValue(undefined);
  const loop: ReviewLoop = { ...TARGET, author: AUTHOR, reviewer: "", workspace: null, rounds: [], running: false, launches: 1 };
  const kept = keepReviewLoops({
    setAside: NOT_MOVED,
    read: async () => [
      { ...loop, savedAt: 5 },
      { ...loop, pr: 9, savedAt: "x" },
    ],
    write,
  });
  expect(await kept.restore()).toEqual([{ ...loop, savedAt: 5 }]);
  const before = Date.now();
  kept.loops.set("new", { ...loop, pr: 8 });
  kept.save();
  await kept.idle();
  const [old, made] = write.mock.calls[0]?.[0] ?? [];
  expect([old?.savedAt, (made?.savedAt ?? 0) >= before]).toEqual([5, true]);
});

it("saves no review whose first round has not gone out, and goes on after a write that failed", async () => {
  const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const write = vi.fn<(records: readonly ReviewLoop[]) => Promise<void>>().mockRejectedValueOnce(new Error("full")).mockResolvedValue(undefined);
  const kept = keepReviewLoops({ setAside: NOT_MOVED, read: async () => null, write });
  const loop: ReviewLoop = { ...TARGET, author: AUTHOR, reviewer: "", workspace: null, rounds: [], running: true, launches: 0 };
  kept.loops.set("a", loop);
  kept.save();
  kept.loops.set("named", { ...loop, reviewer: REVIEWER });
  kept.loops.set("b", { ...loop, reviewer: REVIEWER, launches: 1 });
  kept.save();
  // Changed after that: this is for the next save.
  kept.loops.set("b", Object.assign(kept.loops.get("b") ?? loop, { launches: 9 }));
  await kept.idle();
  expect(warned).toHaveBeenCalledTimes(1);
  expect(write.mock.calls.map(([records]) => records.map(({ launches }) => launches))).toEqual([[], [1]]);
});
