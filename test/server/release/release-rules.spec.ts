// @vitest-environment node
// When the next release of a repository is prepared (#4365).
import { describe, expect, it } from "vitest";
import { MAX_RELEASE_AFTER_PRS } from "../../../common/releaseSettings.js";
import {
  begunRun,
  isSavedRuns,
  MAX_RELEASE_TRIES,
  releaseOverAtMs,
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
const run = (over: Partial<ReleaseRun> = {}): ReleaseRun => ({
  repo: "o/r",
  session: "s",
  startedAtMs: STARTED,
  tries: 1,
  triedAtMs: STARTED,
  isAssigned: true,
  isReplacing: false,
  overAtMs: null,
  ...over,
});
const step = (over: Partial<ReleaseState> = {}) =>
  releaseStep({
    ...{ facts: facts(), settings: { afterPrs: 3, afterDays: 10 }, run: null, isRunning: false, isClosed: false, isQueueBusy: false, nowMs: TAGGED + 2 * DAY },
    ...over,
  });
const prep = (state: "OPEN" | "MERGED" | "CLOSED", createdAtMs = STARTED + 1) => ({
  state,
  createdAtMs,
  closedAtMs: state === "OPEN" ? null : createdAtMs + 1,
  releasedAtMs: null,
});

describe("a repository with no release under way", () => {
  it.each<[string, Partial<ReleaseState>, string]>([
    ["enough has been merged", {}, "start"],
    ["one is missing", { facts: facts({ mergedAtMs: merges(2) }) }, "wait"],
    ["what was merged is in the last release", { facts: facts({ mergedAtMs: merges(5, TAGGED) }) }, "wait"],
    ["a single one has waited long enough", { facts: facts({ mergedAtMs: merges(1) }), nowMs: TAGGED + 10 * DAY }, "start"],
    ["a single one has not", { facts: facts({ mergedAtMs: merges(1) }), nowMs: TAGGED + 10 * DAY - 1 }, "wait"],
    ["nothing was merged, however long ago the last one was", { facts: facts({ mergedAtMs: [] }), nowMs: TAGGED + 99 * DAY }, "wait"],
    ["it never had one, and enough has been merged", { facts: facts({ tag: null, publishedAtMs: null }) }, "start"],
    ["it never had one, and has no day to count from", { facts: facts({ tag: null, publishedAtMs: null, mergedAtMs: merges(2) }), nowMs: 999 * DAY }, "wait"],
    ["the queue works on it", { isQueueBusy: true }, "wait"],
    ["the queue never stops working on it", { isQueueBusy: true, facts: facts({ mergedAtMs: merges(6) }) }, "start"],
    ["somebody else prepares one", { facts: facts({ prep: prep("OPEN") }) }, "wait"],
    ["one was closed before all that was merged", { facts: facts({ prep: prep("CLOSED", TAGGED + 1) }) }, "start"],
    ["one was closed after it, through another server", { facts: facts({ prep: prep("CLOSED", TAGGED + 1.5 * DAY) }), nowMs: TAGGED + 99 * DAY }, "wait"],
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

  it("is gone on with a few times, and then once a day", () => {
    const tried = (tries: number, agoMs: number) => step({ ...begun, run: run({ tries, triedAtMs: begun.nowMs - agoMs }) });
    expect(tried(MAX_RELEASE_TRIES - 1, 1)).toBe("goOn");
    expect(tried(MAX_RELEASE_TRIES, DAY - 1)).toBe("wait");
    expect(tried(MAX_RELEASE_TRIES, DAY)).toBe("goOn");
  });

  it("is gone on with when its session was closed to make way for the next", () => {
    expect(step({ ...begun, run: run({ isReplacing: true }), isClosed: true })).toBe("goOn");
  });

  it("counts from the answer, not from the start, after a not yet", () => {
    const closed = { ...prep("CLOSED"), closedAtMs: STARTED + 7 * DAY };
    const after = (count: number) => facts({ prep: closed, mergedAtMs: [...merges(20, STARTED + DAY), ...merges(count, STARTED + 7 * DAY + 1)] });
    expect(step({ run: run(), facts: after(0), nowMs: STARTED + 99 * DAY })).toBe("wait");
    expect(step({ run: run(), facts: after(2), nowMs: STARTED + 8 * DAY })).toBe("wait");
    expect(step({ run: run(), facts: after(2), nowMs: STARTED + 8 * DAY, isRunning: true })).toBe("wait");
    expect(step({ run: run(), facts: after(3), nowMs: STARTED + 8 * DAY })).toBe("start");
  });

  it("takes a closed cell for a not yet of that moment, and the next one takes its open pull request up", () => {
    const closing = { run: run(), isClosed: true, nowMs: STARTED + 7 * DAY, facts: facts({ prep: prep("OPEN"), mergedAtMs: merges(20, STARTED + DAY) }) };
    expect(step(closing)).toBe("wait");
    const over = run({ overAtMs: STARTED + 7 * DAY });
    const later = {
      ...closing,
      isClosed: false,
      run: over,
      nowMs: STARTED + 9 * DAY,
      facts: facts({ prep: prep("OPEN"), mergedAtMs: merges(3, STARTED + 8 * DAY) }),
    };
    expect(step(later)).toBe("start");
    const next = begunRun("o/r", "s2", { ...later, settings: { afterPrs: 3, afterDays: 10 }, isRunning: false, isQueueBusy: false });
    expect(next).toEqual(run({ session: "s2", triedAtMs: later.nowMs, isAssigned: false }));
    expect(step({ ...later, run: next })).toBe("goOn");
    const other = { ...later, facts: facts({ prep: prep("OPEN", STARTED - 1), mergedAtMs: merges(3, STARTED + 8 * DAY) }) };
    expect(step(other)).toBe("wait");
  });

  it.each<[string, number]>([
    ["released or turned down", STARTED + DAY],
    ["released by hand", 0],
  ])("leaves a pull request alone that was opened by hand after the last one was %s", (_how, overAtMs) => {
    const byHand = facts({ prep: prep("OPEN", STARTED + 8 * DAY), mergedAtMs: merges(20, STARTED + 8 * DAY) });
    expect(step({ run: run({ overAtMs }), facts: byHand, nowMs: STARTED + 99 * DAY })).toBe("wait");
    expect(step({ run: run({ overAtMs }), facts: { ...byHand, prep: null }, nowMs: STARTED + 99 * DAY })).toBe("start");
  });

  it.each<[string, Partial<ReleaseFacts>, number | null]>([
    ["it is published", { publishedAtMs: STARTED + 9, prep: prep("MERGED") }, STARTED + 2],
    ["it is published as a pre-release", { prep: { ...prep("MERGED"), releasedAtMs: STARTED + 9 } }, STARTED + 2],
    ["one that was merged before is finished", { prep: { ...prep("MERGED", STARTED - 9), releasedAtMs: STARTED + 9 } }, STARTED - 8],
    ["one that was merged before had been released", { prep: { ...prep("MERGED", STARTED - 9), releasedAtMs: STARTED - 1 } }, null],
    ["another was published before it was merged", { publishedAtMs: STARTED + 1, prep: prep("MERGED") }, null],
    ["another is published while it waits for an answer", { publishedAtMs: STARTED + 9, tag: { name: "1.0.1", atMs: STARTED + 9 }, prep: prep("OPEN") }, null],
    ["the user released by hand", { tag: { name: "1.1.0", atMs: STARTED + 1 } }, 0],
    ["the user published by hand", { publishedAtMs: STARTED + 1 }, 0],
    ["it is tagged and not published yet", { tag: { name: "1.1.0", atMs: STARTED + 9 }, prep: prep("MERGED") }, null],
    ["its pull request was closed", { prep: prep("CLOSED") }, STARTED + 2],
    ["an earlier pull request of the kind was closed", { prep: prep("CLOSED", STARTED - 9) }, null],
    ["nothing has happened", {}, null],
  ])("when %s, is over from: %#", (_what, over, atMs) => {
    expect(releaseOverAtMs(run(), { facts: facts(over), isRunning: false, isClosed: false, nowMs: STARTED + 10 })).toBe(atMs);
  });

  it("is not ended by what others release while its session has no pull request yet", () => {
    const others = facts({ tag: { name: "other@2.0.0", atMs: STARTED + 1 }, publishedAtMs: STARTED + 1 });
    expect(releaseOverAtMs(run(), { facts: others, isRunning: true, isClosed: false, nowMs: STARTED + 9 })).toBeNull();
  });

  it("released by hand from an older commit, leaves what came after that for the next one", () => {
    const older = facts({ tag: { name: "1.0.1", atMs: TAGGED + DAY }, publishedAtMs: STARTED + 1, mergedAtMs: merges(3, TAGGED + 2 * DAY) });
    expect(step({ run: run(), facts: older, nowMs: STARTED + 2 })).toBe("start");
  });
});

it("goes by the last published release when no version tag is found", () => {
  const untagged = facts({ tag: null, mergedAtMs: merges(9, TAGGED - 1) });
  expect(step({ facts: untagged, nowMs: TAGGED + 99 * DAY })).toBe("wait");
  expect(step({ facts: { ...untagged, mergedAtMs: merges(1) }, nowMs: TAGGED + 10 * DAY })).toBe("start");
});

it("has every number that may be set, twice over, fit into the merges that are read at once", () => {
  expect(MAX_RELEASE_AFTER_PRS * 2).toBeLessThan(100);
});

it("restores what was saved, and nothing it does not know", () => {
  expect([...restoredRuns([run({ repo: "O/R" })]).keys()]).toEqual(["o/r"]);
  expect(restoredRuns(null).size).toBe(0);
  expect(isSavedRuns([{ ...run(), tries: "1" }])).toBe(false);
  expect(isSavedRuns({})).toBe(false);
});

describe("a release that is decided on, whose cell is closed afterwards", () => {
  const MERGED_AT = STARTED + 5;
  const CLICKED_AT = STARTED + 50;
  const prepOf = (state: "MERGED" | "CLOSED" | "OPEN", releasedAtMs: number | null) => ({
    state,
    createdAtMs: STARTED + 1,
    closedAtMs: state === "OPEN" ? null : MERGED_AT,
    releasedAtMs,
  });
  it.each<[string, Partial<ReleaseFacts>, number]>([
    ["released", { prep: prepOf("MERGED", STARTED + 9) }, MERGED_AT],
    ["released with a tag elsewhere", { prep: prepOf("MERGED", null), publishedAtMs: STARTED + 9 }, MERGED_AT],
    ["turned down", { prep: prepOf("CLOSED", null) }, MERGED_AT],
    ["merged alone", { prep: prepOf("MERGED", null), publishedAtMs: null }, CLICKED_AT],
    ["still open", { prep: prepOf("OPEN", null) }, CLICKED_AT],
    ["one of before", { prep: { state: "MERGED", createdAtMs: 1, closedAtMs: 2, releasedAtMs: 3 } }, CLICKED_AT],
  ])("counts from the right day when it is %s", (_what, over, atMs) => {
    const seen = { facts: facts(over), isRunning: false, nowMs: CLICKED_AT };
    expect(releaseOverAtMs(run({ overAtMs: CLICKED_AT }), { ...seen, isClosed: false })).toBe(atMs);
    expect(releaseOverAtMs(run(), { ...seen, isClosed: true })).toBe(atMs);
  });
});
