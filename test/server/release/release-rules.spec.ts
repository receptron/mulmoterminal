// @vitest-environment node
// When the next release of a repository is prepared (#4365).
import { describe, expect, it } from "vitest";
import {
  isReleaseOver,
  isSavedRuns,
  MAX_RELEASE_TRIES,
  releaseStep,
  restoredRuns,
  type ReleaseFacts,
  type ReleaseRun,
  type ReleaseState,
} from "../../../server/release/release-rules.js";

const DAY = 24 * 60 * 60 * 1000;
const TAGGED = 100 * DAY;
const STARTED = TAGGED + 5 * DAY;
const merges = (count: number, atMs = TAGGED + DAY): number[] => Array.from({ length: count }, () => atMs);
const facts = (over: Partial<ReleaseFacts> = {}): ReleaseFacts => ({
  ...{ mayPush: true, tag: { name: "1.0.0", atMs: TAGGED }, publishedAtMs: TAGGED, mergedAtMs: merges(3), prep: null },
  ...over,
});
const run = (over: Partial<ReleaseRun> = {}): ReleaseRun => ({ repo: "o/r", session: "s", startedAtMs: STARTED, tries: 1, isAssigned: true, ...over });
const step = (over: Partial<ReleaseState> = {}) =>
  releaseStep({
    ...{ facts: facts(), settings: { afterPrs: 3, afterDays: 10 }, run: null, isRunning: false, isClosed: false, isQueueBusy: false, nowMs: TAGGED + 2 * DAY },
    ...over,
  });
const prep = (state: "OPEN" | "MERGED" | "CLOSED", createdAtMs = STARTED + 1) => ({ state, createdAtMs });

describe("a repository with no release under way", () => {
  it.each<[string, Partial<ReleaseState>, string]>([
    ["enough has been merged", {}, "start"],
    ["one is missing", { facts: facts({ mergedAtMs: merges(2) }) }, "wait"],
    ["what was merged is in the last release", { facts: facts({ mergedAtMs: merges(5, TAGGED) }) }, "wait"],
    ["a single one has waited long enough", { facts: facts({ mergedAtMs: merges(1) }), nowMs: TAGGED + 10 * DAY }, "start"],
    ["a single one has not", { facts: facts({ mergedAtMs: merges(1) }), nowMs: TAGGED + 10 * DAY - 1 }, "wait"],
    ["nothing was merged, however long ago the last one was", { facts: facts({ mergedAtMs: [] }), nowMs: TAGGED + 99 * DAY }, "wait"],
    ["it never had one, and enough has been merged", { facts: facts({ tag: null }) }, "start"],
    ["it never had one, and has no day to count from", { facts: facts({ tag: null, mergedAtMs: merges(2) }), nowMs: 999 * DAY }, "wait"],
    ["the queue works on it", { isQueueBusy: true }, "wait"],
    ["the queue never stops working on it", { isQueueBusy: true, facts: facts({ mergedAtMs: merges(6) }) }, "start"],
    ["somebody else prepares one", { facts: facts({ prep: prep("OPEN") }) }, "wait"],
    ["an old one was closed", { facts: facts({ prep: prep("CLOSED") }) }, "start"],
    ["this login may not push", { facts: facts({ mayPush: false }) }, "wait"],
  ])("%s", (_what, over, expected) => expect(step(over)).toBe(expected));
});

describe("a release that was begun here", () => {
  const enough = facts({ mergedAtMs: merges(9) });
  const begun = { run: run(), nowMs: STARTED + DAY, facts: enough };

  it("is waited for while its session runs, and gone on with when that is gone", () => {
    expect(step({ ...begun, isRunning: true })).toBe("wait");
    expect(step(begun)).toBe("goOn");
  });

  it.each<[string, ReleaseFacts["prep"]]>([
    ["open", prep("OPEN")],
    ["merged, with the tag or the package still to come", prep("MERGED")],
  ])("is gone on with when its pull request is %s", (_what, is) => {
    expect(step({ ...begun, facts: { ...enough, prep: is } })).toBe("goOn");
    expect(step({ ...begun, facts: { ...enough, prep: is, tag: { name: "1.1.0", atMs: STARTED + 2 } } })).toBe("goOn");
  });

  it("is gone on with a few times only", () => {
    expect(step({ ...begun, run: run({ tries: MAX_RELEASE_TRIES - 1 }) })).toBe("goOn");
    expect(step({ ...begun, run: run({ tries: MAX_RELEASE_TRIES }) })).toBe("wait");
  });

  it.each<[string, Partial<ReleaseState>]>([
    ["not yet, which closes its pull request", { facts: { ...enough, prep: prep("CLOSED") } }],
    ["nothing, and closed its cell", { isClosed: true }],
  ])("is not asked about again after the user said %s", (_what, over) => {
    expect(step({ ...begun, ...over })).toBe("wait");
    expect(step({ ...begun, ...over, isRunning: true })).toBe("wait");
    const later = [...merges(9), ...merges(2, STARTED + 1)];
    expect(step({ ...begun, ...over, facts: { ...enough, ...over.facts, mergedAtMs: later } })).toBe("wait");
    expect(step({ ...begun, ...over, facts: { ...enough, ...over.facts, mergedAtMs: [...later, STARTED + 1] } })).toBe("start");
  });

  it.each<[string, Partial<ReleaseFacts>, boolean]>([
    ["it is published", { publishedAtMs: STARTED + 1, prep: prep("MERGED") }, true],
    ["the user released by hand", { tag: { name: "1.1.0", atMs: STARTED + 1 } }, true],
    ["it is tagged and not published yet", { tag: { name: "1.1.0", atMs: STARTED + 1 }, prep: prep("MERGED") }, false],
    ["an earlier pull request of the kind was closed", { prep: prep("CLOSED", STARTED - 1) }, false],
    ["nothing has happened", {}, false],
  ])("over when %s: %#", (_what, over, isOver) => expect(isReleaseOver(run(), facts(over), false)).toBe(isOver));
});

it("restores what was saved, and nothing it does not know", () => {
  expect([...restoredRuns([run({ repo: "O/R" })]).keys()]).toEqual(["o/r"]);
  expect(restoredRuns(null).size).toBe(0);
  expect(isSavedRuns([{ ...run(), tries: "1" }])).toBe(false);
  expect(isSavedRuns({})).toBe(false);
});
