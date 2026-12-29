// @vitest-environment node
import { describe, it, expect } from "vitest";
import { seededRandom, type SeededRandom } from "../../../helpers/seededRandom";
import {
  boundIdleActivity,
  buildActivitySnapshot,
  mergeOwnedActivity,
  parseActivityState,
  type PersistedActivity,
  type RestartActivity,
} from "../../../../server/session/activity/activity-state.js";

const never = () => false;
const anyId = () => true;

const P = (over: Partial<PersistedActivity> = {}): PersistedActivity => ({ working: false, waiting: false, event: null, ...over });

describe("buildActivitySnapshot", () => {
  it("keeps working OR waiting sessions with their full state, dropping idle ones with no time", () => {
    const entries: Array<[string, RestartActivity]> = [
      ["a", { waiting: true, event: "Notification" }],
      ["b", { working: true, event: "UserPromptSubmit" }],
      ["c", { working: false, waiting: false, event: null }],
    ];
    expect(buildActivitySnapshot(entries, never)).toEqual({
      a: { working: false, waiting: true, event: "Notification" },
      b: { working: true, waiting: false, event: "UserPromptSubmit" },
    });
  });

  it("keeps an idle session whose change time is known, for the order a grid reads from it", () => {
    const entries: Array<[string, RestartActivity]> = [
      ["seen", { working: false, waiting: false, event: "Stop", at: 1234 }],
      ["never", { working: false, waiting: false, event: null }],
    ];
    expect(buildActivitySnapshot(entries, never)).toEqual({ seen: P({ event: "Stop", at: 1234 }) });
  });

  it("drops an idle session whose stamp is not a usable time", () => {
    [-1, Number.NaN, Number.POSITIVE_INFINITY].forEach((at) => expect(buildActivitySnapshot([["a", { at }]], never)).toEqual({}));
  });

  it("excludes a hidden idle session too", () => {
    expect(buildActivitySnapshot([["hidden", { at: 1234 }]], (id) => id === "hidden")).toEqual({});
  });

  it("excludes hidden sessions (translation workers)", () => {
    const entries: Array<[string, RestartActivity]> = [
      ["a", { waiting: true, event: "Stop" }],
      ["hidden", { working: true, event: "x" }],
    ];
    expect(buildActivitySnapshot(entries, (id) => id === "hidden")).toEqual({ a: { working: false, waiting: true, event: "Stop" } });
  });

  it("defaults a missing event to null", () => {
    expect(buildActivitySnapshot([["a", { waiting: true }]], never)).toEqual({ a: { working: false, waiting: true, event: null } });
  });
});

describe("open dialogs", () => {
  const dialogs = [{ kind: "permission" as const, at: 7, call: "digest" }];
  it("survive a restart, though nothing else about the session would", () => {
    const written = buildActivitySnapshot([["a", { dialogs }]], never);
    expect(parseActivityState(JSON.parse(JSON.stringify(written)), anyId)).toEqual([{ id: "a", ...P({ dialogs }) }]);
  });
  it("keep a session from counting among the idle ones that are let go", () => {
    expect(boundIdleActivity({ a: P({ at: 1, dialogs }), b: P({ at: 2 }) }, 0)).toEqual({ a: P({ at: 1, dialogs }) });
  });
});

describe("parseActivityState", () => {
  it("parses id -> {working, waiting, event}", () => {
    const raw = { a: { working: false, waiting: true, event: "Stop" }, b: { working: true, waiting: false, event: null } };
    expect(parseActivityState(raw, anyId)).toEqual([
      { id: "a", working: false, waiting: true, event: "Stop" },
      { id: "b", working: true, waiting: false, event: null },
    ]);
  });

  it("drops ids that fail validation and non-object entries", () => {
    const raw = { good: { waiting: true, event: "Stop" }, "../bad": { waiting: true }, x: "nope" };
    expect(parseActivityState(raw, (id) => id === "good")).toEqual([{ id: "good", working: false, waiting: true, event: "Stop" }]);
  });

  it("coerces missing/invalid fields to false/null", () => {
    expect(parseActivityState({ a: { event: 5 } }, anyId)).toEqual([{ id: "a", working: false, waiting: false, event: null }]);
  });

  it("returns [] for non-object input", () => {
    expect(parseActivityState(null, anyId)).toEqual([]);
    expect(parseActivityState("x", anyId)).toEqual([]);
  });
});

// Two servers rooted at the same MULMOTERMINAL_HOME share this file. A persist must rewrite
// only the sessions THIS instance owns and leave the other instance's alone — otherwise a
// full-snapshot overwrite drops or revives the other's sessions (the #672 cross-process bug).
describe("mergeOwnedActivity", () => {
  // Every owned id is still tracked unless the test says it was forgotten by a reap.
  const ownedBy = (...ids: string[]) => ({ isOwned: (id: string) => ids.includes(id), isTracked: anyId });
  const reaped = (owned: string[], forgotten: string[]) => ({
    isOwned: (id: string) => owned.includes(id),
    isTracked: (id: string) => !forgotten.includes(id),
  });

  it("writes this instance's owned entries and preserves another instance's", () => {
    const onDisk = { a1: P({ working: true }), b1: P({ waiting: true, event: "Notification" }) };
    const owned = { a1: P({ waiting: true, event: "Stop" }) };
    // a1 is ours (updated); b1 belongs to the other instance (left as-is on disk).
    expect(mergeOwnedActivity(onDisk, owned, ownedBy("a1"))).toEqual({
      a1: P({ waiting: true, event: "Stop" }),
      b1: P({ waiting: true, event: "Notification" }),
    });
  });

  it("does not drop the other instance's session when ours goes idle", () => {
    // ours (a1) went idle so it's absent from `owned`; the other instance's b1 must survive.
    expect(mergeOwnedActivity({ a1: P({ working: true }), b1: P({ waiting: true }) }, {}, ownedBy("a1"))).toEqual({
      b1: P({ waiting: true }),
    });
  });

  it("removes a reaped owned session whose disk entry has no time", () =>
    expect(mergeOwnedActivity({ a1: P({ working: true }) }, {}, reaped(["a1"], ["a1"]))).toEqual({}));

  it("keeps a reaped idle session's time, which another session's persist used to erase", () =>
    expect(
      mergeOwnedActivity({ a1: P({ event: "Stop", at: 1000 }), a2: P({ working: true, at: 3000 }) }, { a2: P({ at: 4000 }) }, reaped(["a1", "a2"], ["a1"])),
    ).toEqual({
      a1: P({ event: "Stop", at: 1000 }),
      a2: P({ at: 4000 }),
    }));

  it("keeps a reaped session as idle even if its disk entry still says working or waiting", () =>
    expect(mergeOwnedActivity({ a1: P({ working: true, at: 1000 }), a3: P({ waiting: true, at: 2000 }) }, {}, reaped(["a1", "a3"], ["a1", "a3"]))).toEqual({
      a1: P({ at: 1000 }),
      a3: P({ at: 2000 }),
    }));

  it("still removes an owned session that is tracked but absent from the snapshot (hidden)", () =>
    expect(mergeOwnedActivity({ a1: P({ at: 1000 }) }, {}, ownedBy("a1"))).toEqual({}));

  it("drops a malformed time on a reaped entry rather than keeping it", () =>
    expect(mergeOwnedActivity({ a1: P({ at: Number.NaN }) }, {}, reaped(["a1"], ["a1"]))).toEqual({}));

  it("does not keep a foreign id's entry differently when it is untracked", () =>
    expect(mergeOwnedActivity({ b1: P({ working: true }) }, {}, reaped([], ["b1"]))).toEqual({ b1: P({ working: true }) }));

  it("does not revive an owned session from disk — this instance is authoritative for its ids", () => {
    // disk says a1 working (a stale write), but we own it and know it's idle now.
    expect(mergeOwnedActivity({ a1: P({ working: true }) }, { a1: P({ working: false, waiting: false }) }, ownedBy("a1"))).toEqual({
      a1: P({ working: false }),
    });
  });

  it("keeps foreign entries untouched when we own nothing", () => {
    const onDisk = { b1: P({ working: true }), c1: P({ waiting: true }) };
    expect(mergeOwnedActivity(onDisk, {}, { isOwned: never, isTracked: anyId })).toEqual(onDisk);
  });
});

// When the activity last changed survives a restart, so a grid ordering by it does not see every
// restored session as having changed at the restart.
describe("the persisted change time", () => {
  it("is written with the state and read back", () => {
    const snapshot = buildActivitySnapshot([["a", { waiting: true, event: "Stop", at: 1234 }]], never);
    expect(snapshot.a).toEqual(P({ waiting: true, event: "Stop", at: 1234 }));
    expect(parseActivityState(JSON.parse(JSON.stringify(snapshot)), anyId)).toEqual([{ id: "a", ...P({ waiting: true, event: "Stop", at: 1234 }) }]);
  });

  it("stays absent when it is not known, rather than being made up", () => {
    expect(buildActivitySnapshot([["a", { working: true }]], never).a).toEqual(P({ working: true }));
    expect(parseActivityState({ a: { waiting: true } }, anyId)[0]).not.toHaveProperty("at");
  });

  it("drops a stamp that is not a usable time", () => {
    ["1234", -1, null, {}, Number.NaN].forEach((at) => expect(parseActivityState({ a: { waiting: true, at } }, anyId)[0]).not.toHaveProperty("at"));
  });
});

// The ids of closed cells are not removed from the file by a reap, so idle entries are bounded.
describe("boundIdleActivity", () => {
  const idle = (at?: number): PersistedActivity => P(at === undefined ? {} : { at });

  it("keeps everything at or under the bound", () => {
    const entries = { a: idle(1), b: idle(2), c: P({ working: true }) };
    expect(boundIdleActivity(entries, 2)).toEqual(entries);
  });

  it("drops the oldest idle entries past the bound", () => {
    expect(boundIdleActivity({ a: idle(1), b: idle(3), c: idle(2) }, 2)).toEqual({ b: idle(3), c: idle(2) });
  });

  it("never drops a working or waiting entry, whatever its time", () => {
    const entries = { w: P({ working: true, at: 1 }), d: P({ waiting: true, event: "Stop" }), a: idle(5), b: idle(6) };
    expect(boundIdleActivity(entries, 1)).toEqual({ w: entries.w, d: entries.d, b: idle(6) });
  });

  it("keeps one that only its own record calls idle, through the file too", () => {
    const entries = { p: P({ presumedIdle: true, at: 1 }), a: idle(5) };
    expect(boundIdleActivity(entries, 0)).toEqual({ p: entries.p });
    expect(parseActivityState(buildActivitySnapshot([["p", { presumedIdle: true }]], never), anyId)).toEqual([{ id: "p", ...P({ presumedIdle: true }) }]);
  });

  it("drops an idle entry with no time before any timed one", () => {
    expect(boundIdleActivity({ none: idle(), t: idle(1) }, 1)).toEqual({ t: idle(1) });
  });

  it("treats a zero or negative bound as keeping no idle entry", () => {
    const entries = { a: idle(1), w: P({ working: true }) };
    [0, -3].forEach((max) => expect(boundIdleActivity(entries, max)).toEqual({ w: entries.w }));
  });

  it("returns an empty record for an empty one", () => {
    expect(boundIdleActivity({}, 3)).toEqual({});
  });

  const GENERATED_CASES = 300;
  const GENERATED_SEED = 3846;
  const idleIds = (r: Record<string, PersistedActivity>): string[] => Object.keys(r).filter((id) => isIdleEntry(r[id]));
  const isIdleEntry = (a: PersistedActivity): boolean => !a.working && !a.waiting;
  const generatedEntry = (random: SeededRandom): PersistedActivity =>
    random.pick([P({ working: true }), P({ waiting: true }), idle(random.fraction() < 0.2 ? undefined : random.below(1000))]);
  const generatedEntries = (random: SeededRandom): Record<string, PersistedActivity> =>
    Object.fromEntries(Array.from({ length: random.below(30) }, (_, i) => [`s${i}`, generatedEntry(random)]));

  it(`holds the bound, keeps every non-idle entry and only drops the oldest (seed ${GENERATED_SEED})`, () => {
    const random = seededRandom(GENERATED_SEED);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const entries = generatedEntries(random);
      const max = random.below(12);
      const kept = boundIdleActivity(entries, max);
      expect(idleIds(kept)).toHaveLength(Math.min(max, idleIds(entries).length));
      Object.entries(entries)
        .filter(([, a]) => !isIdleEntry(a))
        .forEach(([id, a]) => expect(kept[id]).toEqual(a));
      const oldestKept = Math.min(...idleIds(kept).map((id) => kept[id].at ?? 0));
      idleIds(entries)
        .filter((id) => !(id in kept))
        .forEach((id) => expect(entries[id].at ?? 0).toBeLessThanOrEqual(oldestKept));
    });
  });
});

// The agent runs in tmux and survives a server restart, and so does the work its turn left (#3977).
describe("the persisted background count", () => {
  it("is kept for a session that is otherwise idle, and read back", () => {
    const snapshot = buildActivitySnapshot([["a", { working: false, waiting: false, background: 2 }]], never);
    expect(snapshot).toEqual({ a: P({ background: 2 }) });
    expect(parseActivityState(snapshot, anyId)).toEqual([{ id: "a", ...P({ background: 2 }) }]);
  });

  // A server is what a reap would kill too, and it outlives a restart as well (#4386).
  it("comes back with what is still to be told of the turn, and with no more than the file says", () => {
    const snapshot = buildActivitySnapshot(
      [
        ["a", { background: 1, resultPending: true }],
        ["b", { background: 1, resultPending: false }],
      ],
      never,
    );
    expect(snapshot).toEqual({ a: P({ background: 1, resultPending: true }), b: P({ background: 1 }) });
    expect(parseActivityState(snapshot, anyId)[0]).toMatchObject({ resultPending: true });
    expect(parseActivityState({ a: { ...P({ background: 1 }), resultPending: "yes" } }, anyId)[0]).not.toHaveProperty("resultPending");
  });

  it("is kept apart from the unawaited, which keep an idle session on record by themselves", () => {
    const snapshot = buildActivitySnapshot([["a", { background: 0, unawaited: 1 }]], never);
    expect(snapshot).toEqual({ a: P({ unawaited: 1 }) });
    expect(parseActivityState(snapshot, anyId)).toEqual([{ id: "a", ...P({ unawaited: 1 }) }]);
    expect(Object.keys(boundIdleActivity(snapshot, 0))).toEqual(["a"]);
  });

  it("is not written when there is none", () => {
    expect(buildActivitySnapshot([["a", { working: true, background: 0 }]], never)).toEqual({ a: P({ working: true }) });
  });

  it.each([0, -1, 1.5, "2", null, true])("reads a malformed count as none: %j", (background) => {
    expect(parseActivityState({ a: { working: true, background } }, anyId)).toEqual([{ id: "a", ...P({ working: true }) }]);
  });

  it("does not count a session with background work as idle when bounding", () => {
    const entries = { busy: P({ background: 1, at: 1 }), idle: P({ at: 2 }) };
    expect(Object.keys(boundIdleActivity(entries, 0))).toEqual(["busy"]);
  });

  it("drops the count from a reaped session's kept entry, since the work died with it", () => {
    const merged = mergeOwnedActivity({ a: P({ background: 2, at: 5, event: "Stop" }) }, {}, { isOwned: anyId, isTracked: never });
    expect(merged).toEqual({ a: P({ at: 5, event: "Stop" }) });
  });
});
