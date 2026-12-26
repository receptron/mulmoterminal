// @vitest-environment node
// The watch that has releases prepared (#4365), over restarts of the server.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BUNDLED_SKILL_NAMES } from "../../../common/bundledSkills.js";
import { createReleaseWatch, RELEASE_SKILL, TASK_GIVEN_WITHIN_MS, type ReleaseWatchDeps } from "../../../server/release/release-watch.js";
import type { ReleaseFacts, ReleaseRun } from "../../../server/release/release-rules.js";

const DUE: ReleaseFacts = { mayPush: true, tag: { name: "1.0.0", atMs: 10 }, publishedAtMs: 10, mergedAtMs: [11, 12], prep: null };
const release = { repo: "o/r", dir: "/clones/r", settings: { afterPrs: 2, afterDays: 9 } };

/** What outlasts a server, and what it is asked. */
const world = () => {
  const disk: { runs: readonly ReleaseRun[] | null } = { runs: null };
  const running = new Set<string>();
  const closed = new Set<string>();
  const given: { assign: () => void }[] = [];
  const prompted = new Set<string>();
  const clock = { ms: 100 };
  const spawns = (): number => deps.spawn.mock.calls.length;
  const deps = {
    file: { read: async () => disk.runs, write: async (runs: readonly ReleaseRun[]) => Object.assign(disk, { runs }) && undefined },
    declared: vi.fn(async () => [release]),
    factsOf: vi.fn<ReleaseWatchDeps["factsOf"]>(async () => DUE),
    lookAtSessions: vi.fn(async () => true),
    hasTakenPrompt: (session: string) => prompted.has(session),
    hasOpenQuestion: vi.fn(async () => false),
    isRunning: (session: string) => running.has(session),
    isClosed: vi.fn((session: string) => closed.has(session)),
    isQueueBusy: vi.fn(async () => false),
    newSessionId: () => `s${spawns() + 1}`,
    close: vi.fn<ReleaseWatchDeps["close"]>(async (session) => {
      running.delete(session);
      closed.add(session);
      return true;
    }),
    spawn: vi.fn<ReleaseWatchDeps["spawn"]>(async (session, _turn, assign) => {
      running.add(session);
      given.push({ assign });
    }),
    now: () => clock.ms,
  };
  const boot = () => createReleaseWatch(deps, disk.runs ?? []);
  return { prompted, clock, deps, disk, running, closed, given, boot };
};

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

it("starts one session when it is time, and no second one while that works", async () => {
  const { deps, boot, disk } = world();
  const watch = boot();
  await watch.pass();
  await watch.pass();
  expect(deps.spawn).toHaveBeenCalledTimes(1);
  const turn = deps.spawn.mock.calls[0]?.[1];
  expect(turn).toContain(RELEASE_SKILL);
  expect(turn).toContain("/clones/r");
  expect(turn).toContain("1.0.0");
  expect(turn).not.toContain("interrupted");
  expect(BUNDLED_SKILL_NAMES).toContain(RELEASE_SKILL);
  expect(watch.isAtRelease("s1")).toBe(true);
  expect(disk.runs).toEqual([
    { repo: "o/r", session: "s1", startedAtMs: 100, tries: 1, triedAtMs: 100, isAssigned: false, isReplacing: false, overAtMs: null },
  ]);
});

it.each<[string, (deps: ReturnType<typeof world>["deps"]) => unknown]>([
  ["nobody declares one", (deps) => deps.declared.mockResolvedValue([])],
  ["GitHub does not answer", (deps) => deps.factsOf.mockResolvedValue(null)],
  ["it cannot be told which sessions run", (deps) => deps.lookAtSessions.mockResolvedValue(false)],
  ["the queue works on it", (deps) => deps.isQueueBusy.mockResolvedValue(true)],
  ["the queue cannot be read", (deps) => deps.isQueueBusy.mockRejectedValue(new Error("unreadable"))],
])("starts nothing when %s", async (_what, happens) => {
  const { deps, boot } = world();
  happens(deps);
  await boot().pass();
  expect(deps.spawn).not.toHaveBeenCalled();
});

it("starts nothing once the server stops", async () => {
  const { deps, boot } = world();
  const watch = boot();
  const passing = watch.pass();
  await watch.stop();
  await passing;
  expect(deps.spawn).not.toHaveBeenCalled();
});

it("starts nothing that it could not write down", async () => {
  const { deps, boot } = world();
  deps.file.write = async () => Promise.reject(new Error("disk full"));
  await boot().pass();
  expect(deps.spawn).not.toHaveBeenCalled();
});

it("sees to the other repositories when one fails", async () => {
  const { deps, boot } = world();
  deps.declared.mockResolvedValue([release, { ...release, repo: "o/other" }]);
  deps.factsOf.mockRejectedValueOnce(new Error("gone"));
  await boot().pass();
  expect(deps.spawn).toHaveBeenCalledTimes(1);
  expect(deps.spawn.mock.calls[0]?.[1]).toContain("o/other");
});

it("waits for a session that goes on over a restart of the server", async () => {
  const { deps, boot, given } = world();
  await boot().pass();
  given[0]?.assign();
  const next = boot();
  expect(next.isAtRelease("s1")).toBe(true);
  await next.pass();
  expect(deps.spawn).toHaveBeenCalledTimes(1);
});

it.each<[string, (made: ReturnType<typeof world>) => void]>([
  ["is gone", ({ running, given }) => (given[0]?.assign(), running.clear())],
  ["was never given its task", () => undefined],
])("goes on with the same release after a restart when its session %s", async (_what, happens) => {
  const made = world();
  await made.boot().pass();
  happens(made);
  made.clock.ms += TASK_GIVEN_WITHIN_MS;
  await made.boot().pass();
  expect(made.deps.spawn).toHaveBeenCalledTimes(2);
  expect(made.deps.spawn.mock.calls[1]?.[1]).toContain("interrupted");
  expect(made.disk.runs).toEqual([
    { repo: "o/r", session: "s2", startedAtMs: 100, tries: 2, triedAtMs: 100 + TASK_GIVEN_WITHIN_MS, isAssigned: false, isReplacing: false, overAtMs: null },
  ]);
  expect(made.deps.close.mock.calls).toEqual([["s1"]]);
});

it("starts another when the first did not take its task in time", async () => {
  const { deps, boot, clock, given } = world();
  const watch = boot();
  await watch.pass();
  clock.ms += TASK_GIVEN_WITHIN_MS - 1;
  await watch.pass();
  expect(deps.spawn).toHaveBeenCalledTimes(1);
  clock.ms += 1;
  await watch.pass();
  expect(deps.spawn).toHaveBeenCalledTimes(2);
  given[1]?.assign();
  clock.ms += TASK_GIVEN_WITHIN_MS;
  await watch.pass();
  expect(deps.spawn).toHaveBeenCalledTimes(2);
});

it("asks no second time after a not yet, also after a restart, and lets its session go", async () => {
  const { deps, boot, given, running } = world();
  const watch = boot();
  await watch.pass();
  given[0]?.assign();
  deps.factsOf.mockResolvedValue({ ...DUE, prep: { state: "CLOSED", createdAtMs: 101, closedAtMs: 102, releasedAtMs: null } });
  await watch.pass();
  expect(watch.isAtRelease("s1")).toBe(false);
  running.clear();
  await boot().pass();
  expect(deps.spawn).toHaveBeenCalledTimes(1);
});

it("does not go on in a release whose cell the user closed", async () => {
  const { deps, boot, closed, running } = world();
  await boot().pass();
  running.clear();
  closed.add("s1");
  await boot().pass();
  expect(deps.spawn).toHaveBeenCalledTimes(1);
});

it("starts no second session beside one that it could not end, and tries again at the next look", async () => {
  const { deps, boot, running, disk, given } = world();
  await boot().pass();
  given[0]?.assign();
  running.clear();
  deps.close.mockResolvedValueOnce(false);
  const watch = boot();
  await watch.pass();
  expect(deps.spawn).toHaveBeenCalledTimes(1);
  running.add("s1");
  await watch.pass();
  expect(deps.spawn).toHaveBeenCalledTimes(2);
  expect(disk.runs?.[0]).toMatchObject({ session: "s2", isReplacing: false });
  expect([watch.isAtRelease("s1"), watch.isAtRelease("s2")]).toEqual([false, true]);
});

it("remembers a not yet that was told by ending the session, when a restart has forgotten how it ended", async () => {
  const { deps, boot, closed, running, disk, clock } = world();
  const watch = boot();
  await watch.pass();
  running.clear();
  closed.add("s1");
  clock.ms = 500;
  await watch.pass();
  expect(disk.runs?.[0]?.overAtMs).toBe(500);
  closed.clear();
  clock.ms = 900;
  await boot().pass();
  expect(deps.spawn).toHaveBeenCalledTimes(1);
  expect(disk.runs?.[0]?.overAtMs).toBe(500);
});

it("has a page wait with a session of before until the first look, whatever that finds", async () => {
  const { deps, boot } = world();
  await boot().pass();
  const watch = boot();
  expect([await watch.mayComeBack("s1"), await watch.mayComeBack("other")]).toEqual([true, false]);
  deps.lookAtSessions.mockResolvedValueOnce(false);
  await watch.pass();
  expect(await watch.mayComeBack("s1")).toBe(false);
  expect(watch.isAtRelease("s1")).toBe(true);
});

it("lets the session go when the repository does not declare it any more", async () => {
  const { deps, boot } = world();
  const watch = boot();
  await watch.pass();
  deps.declared.mockResolvedValue([]);
  await watch.pass();
  expect(watch.isAtRelease("s1")).toBe(false);
});

it("ends the session of the last release, with its question, before the next one begins", async () => {
  const { deps, boot, given, running, clock } = world();
  const watch = boot();
  await watch.pass();
  given[0]?.assign();
  const prep = { state: "CLOSED" as const, createdAtMs: 101, closedAtMs: 102, releasedAtMs: null };
  deps.factsOf.mockResolvedValue({ ...DUE, mergedAtMs: [103, 104], prep });
  clock.ms = 200;
  deps.close.mockResolvedValueOnce(false);
  await watch.pass();
  expect([deps.spawn.mock.calls.length, ...running]).toEqual([1, "s1"]);
  await watch.pass();
  expect([deps.spawn.mock.calls.length, ...running]).toEqual([2, "s2"]);
});

it("keeps a session again when the key was away for one look", async () => {
  const { deps, boot, given } = world();
  const watch = boot();
  await watch.pass();
  given[0]?.assign();
  deps.declared.mockResolvedValueOnce([]);
  await watch.pass();
  await watch.pass();
  expect(watch.isAtRelease("s1")).toBe(true);
  expect(deps.spawn).toHaveBeenCalledTimes(1);
});

it("takes a session that was ended for good for a not yet, at once and over a restart", async () => {
  const { deps, boot, running, given, disk, clock } = world();
  const watch = boot();
  await watch.pass();
  given[0]?.assign();
  running.clear();
  clock.ms = 300;
  watch.noteEnded("another");
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(disk.runs?.[0]?.overAtMs).toBeNull();
  watch.noteEnded("s1");
  await watch.stop();
  expect(disk.runs?.[0]?.overAtMs).toBe(300);
  await boot().pass();
  expect(deps.spawn).toHaveBeenCalledTimes(1);
});

it("does not take its own closing of a session for a not yet, also when that is not certain at once", async () => {
  const { deps, boot, running, given, disk } = world();
  await boot().pass();
  given[0]?.assign();
  running.clear();
  const watch = boot();
  deps.close.mockImplementationOnce(async (session) => (watch.noteEnded(session), false));
  await watch.pass();
  expect(disk.runs?.[0]).toMatchObject({ session: "s1", overAtMs: null });
  await watch.pass();
  expect(disk.runs?.[0]).toMatchObject({ session: "s2", tries: 2, overAtMs: null });
});

it("leaves a session alone that took a prompt long after its task was typed", async () => {
  const { deps, boot, clock, prompted } = world();
  const watch = boot();
  await watch.pass();
  clock.ms += 9 * TASK_GIVEN_WITHIN_MS;
  prompted.add("s1");
  await watch.pass();
  expect(deps.close).not.toHaveBeenCalled();
  expect(deps.spawn).toHaveBeenCalledTimes(1);
});

it("keeps the session of a published release while it waits for an answer, also over a restart", async () => {
  const { deps, boot, given } = world();
  await boot().pass();
  given[0]?.assign();
  deps.factsOf.mockResolvedValue({ ...DUE, prep: { state: "MERGED", createdAtMs: 101, closedAtMs: 102, releasedAtMs: 103 } });
  deps.hasOpenQuestion.mockResolvedValue(true);
  await boot().pass();
  const watch = boot();
  expect([watch.isAtRelease("s1"), await watch.mayComeBack("s1")]).toEqual([true, false]);
  await watch.pass();
  expect(watch.isAtRelease("s1")).toBe(true);
  deps.hasOpenQuestion.mockResolvedValue(false);
  await watch.pass();
  expect(watch.isAtRelease("s1")).toBe(false);
});

it("still takes the closing of a session for a not yet that it had to leave open before", async () => {
  const { deps, boot, running, given, disk } = world();
  await boot().pass();
  given[0]?.assign();
  running.clear();
  const watch = boot();
  deps.close.mockResolvedValueOnce(null);
  await watch.pass();
  expect(disk.runs?.[0]).toMatchObject({ session: "s1", isReplacing: false, overAtMs: null });
  watch.noteEnded("s1");
  await watch.pass();
  expect(deps.spawn).toHaveBeenCalledTimes(1);
});

it("puts the time right that the closed cell of a finished release gave", async () => {
  const { deps, boot, given, clock, disk } = world();
  const watch = boot();
  await watch.pass();
  given[0]?.assign();
  deps.factsOf.mockResolvedValue({ ...DUE, prep: { state: "MERGED", createdAtMs: 101, closedAtMs: 102, releasedAtMs: 103 } });
  clock.ms = 500;
  watch.noteEnded("s1");
  await watch.pass();
  expect(disk.runs?.[0]?.overAtMs).toBe(102);
});

it("does not go on with one whose cell is closed while it looks", async () => {
  const { deps, boot, running, given, disk } = world();
  await boot().pass();
  given[0]?.assign();
  running.clear();
  const watch = boot();
  deps.isClosed.mockImplementationOnce((session) => {
    watch.noteEnded(session);
    return false;
  });
  await watch.pass();
  expect(disk.runs?.[0]).toMatchObject({ session: "s1", isReplacing: false, overAtMs: expect.any(Number) });
  expect(deps.spawn).toHaveBeenCalledTimes(1);
  expect(deps.close).not.toHaveBeenCalled();
});
