// @vitest-environment node
import { describe, it, expect, vi } from "vitest";

import { createSessionActivityPublisher, type SessionActivity, type SessionActivityStore } from "../../../../server/backends/remoteHost/sessionActivity.js";
import type { WorkPhase } from "../../../../server/session/activity/workPhase.js";

const UID = "user-1";
const HOST = "mulmoterminal";

const recorder = () => {
  const writes: Array<{
    sessionId: string;
    rev: number;
    working: boolean;
    waiting: boolean;
    event?: string | null | undefined;
    workPhase?: WorkPhase | null | undefined;
    background?: number | undefined;
  }> = [];
  const removes: string[] = [];
  const store: SessionActivityStore = {
    write: async (_uid, _hostId, sessionId, payload) => {
      writes.push({
        sessionId,
        rev: payload.rev,
        working: payload.working,
        waiting: payload.waiting,
        event: payload.event,
        workPhase: payload.workPhase,
        background: payload.background,
      });
    },
    remove: async (_uid, _hostId, sessionId) => {
      removes.push(sessionId);
    },
  };
  return { writes, removes, store };
};

const publisher = (store: SessionActivityStore, uid: () => string | null = () => UID, onError = vi.fn()) =>
  createSessionActivityPublisher({ uid, hostId: () => HOST, store, onError });

describe("createSessionActivityPublisher", () => {
  // Signed in, but this machine's channel is not decided for the account yet (or the decision
  // failed): writing anywhere would guess at a channel that may be another machine's (#3092).
  it("writes the current state again to a channel that has not had it", () => {
    const { writes, store } = recorder();
    let channel = "mulmoterminal";
    const switching = createSessionActivityPublisher({ uid: () => UID, hostId: () => channel, store, onError: vi.fn() });
    switching.publish("s1", { working: true, waiting: false });
    channel = "mulmoterminal-0000ffff";
    switching.publish("s1", { working: true, waiting: false });
    expect(writes.map((write) => write.rev)).toEqual([1, 2]);
  });

  // Teardown has to reach every channel the session was written to, or the old one keeps a
  // dead row on the phone after the channel changed or went undecided.
  it("removes the session from every channel it was written to under this account", () => {
    const removed: string[] = [];
    const store: SessionActivityStore = {
      write: async () => undefined,
      remove: async (uid, hostId, sessionId) => {
        removed.push(`${uid}/${hostId}/${sessionId}`);
      },
    };
    let channel: string | null = "mulmoterminal";
    const activity = createSessionActivityPublisher({ uid: () => UID, hostId: () => channel, store, onError: vi.fn() });
    activity.publish("s1", { working: true, waiting: false });
    channel = "mulmoterminal-0000ffff";
    activity.publish("s1", { working: false, waiting: false });
    channel = null;
    activity.forget("s1");
    expect(removed.sort()).toEqual([`${UID}/mulmoterminal-0000ffff/s1`, `${UID}/mulmoterminal/s1`]);
  });

  it("writes and removes nothing while the channel is undecided", () => {
    const { writes, removes, store } = recorder();
    const undecided = createSessionActivityPublisher({ uid: () => UID, hostId: () => null, store, onError: vi.fn() });
    undecided.publish("s1", { working: true, waiting: false });
    undecided.forget("s1");
    expect(writes).toEqual([]);
    expect(removes).toEqual([]);
  });

  it("writes a transition with the state that changed", () => {
    const { writes, store } = recorder();
    publisher(store).publish("s1", { working: true, waiting: false });
    expect(writes).toEqual([{ sessionId: "s1", rev: 1, working: true, waiting: false }]);
  });

  // The host's publishActivity is not only called on transitions — generating an AI
  // title or clearing the header republishes an unchanged pair. Those must not bill a
  // write, nor wake a watching phone into refetching an unchanged screen.
  it("ignores a republished snapshot that did not change", () => {
    const { writes, store } = recorder();
    const activity = publisher(store);
    activity.publish("s1", { working: true, waiting: false });
    activity.publish("s1", { working: true, waiting: false });
    activity.publish("s1", { working: true, waiting: false });
    expect(writes).toHaveLength(1);
  });

  it("writes again once the state really changes", () => {
    const { writes, store } = recorder();
    const activity = publisher(store);
    activity.publish("s1", { working: true, waiting: false });
    activity.publish("s1", { working: false, waiting: true });
    expect(writes.map((entry) => entry.rev)).toEqual([1, 2]);
    expect(writes.at(-1)).toMatchObject({ working: false, waiting: true });
  });

  it("counts revisions per session, not globally", () => {
    const { writes, store } = recorder();
    const activity = publisher(store);
    activity.publish("s1", { working: true, waiting: false });
    activity.publish("s2", { working: true, waiting: false });
    expect(writes.map((entry) => [entry.sessionId, entry.rev])).toEqual([
      ["s1", 1],
      ["s2", 1],
    ]);
  });

  // currentUid() is null while the remote host is disconnected, and it is the guard
  // that makes the store's currentFirestore() safe — that accessor throws when there
  // is no session.
  it("does nothing while the remote host is disconnected", () => {
    const { writes, removes, store } = recorder();
    const activity = publisher(store, () => null);
    activity.publish("s1", { working: true, waiting: false });
    activity.forget("s1");
    expect(writes).toEqual([]);
    expect(removes).toEqual([]);
  });

  it("removes the doc when a session is reaped", () => {
    const { removes, store } = recorder();
    const activity = publisher(store);
    activity.publish("s1", { working: true, waiting: false });
    activity.forget("s1");
    expect(removes).toEqual(["s1"]);
  });

  // A reused id must not inherit the previous session's dedup key, or its first real
  // state would be swallowed as "unchanged".
  it("starts a reused session id from a clean slate", () => {
    const { writes, store } = recorder();
    const activity = publisher(store);
    activity.publish("s1", { working: true, waiting: false });
    activity.forget("s1");
    activity.publish("s1", { working: true, waiting: false });
    expect(writes).toHaveLength(2);
    expect(writes.at(-1)?.rev).toBe(1);
  });

  // #727: the phone speaks the roster's status vocabulary, which needs these two alongside the
  // flags — and the dedup key has to carry them, or a change the user can see is swallowed.
  it("carries the event and the work phase into the written doc", () => {
    const { writes, store } = recorder();
    publisher(store).publish("s1", { working: true, waiting: false, event: "UserPromptSubmit", workPhase: "planning" });
    expect(writes.at(-1)).toMatchObject({ event: "UserPromptSubmit", workPhase: "planning" });
  });

  it("writes when only the work phase moves (planning -> implementing)", () => {
    const { writes, store } = recorder();
    const activity = publisher(store);
    activity.publish("s1", { working: true, waiting: false, event: "PreToolUse", workPhase: "planning" });
    activity.publish("s1", { working: true, waiting: false, event: "PreToolUse", workPhase: "implementing" });
    expect(writes).toHaveLength(2);
    expect(writes.at(-1)).toMatchObject({ workPhase: "implementing" });
  });

  // blocked (Notification) vs done (Stop) share `waiting: true` — without the event in the key the
  // phone would keep showing the superseded one.
  it("writes when only the event moves (blocked -> done)", () => {
    const { writes, store } = recorder();
    const activity = publisher(store);
    activity.publish("s1", { working: false, waiting: true, event: "Notification", workPhase: null });
    activity.publish("s1", { working: false, waiting: true, event: "Stop", workPhase: null });
    expect(writes).toHaveLength(2);
    expect(writes.at(-1)).toMatchObject({ event: "Stop" });
  });

  it("carries the background count, and writes when only it moves", () => {
    const { writes, store } = recorder();
    const activity = publisher(store);
    activity.publish("s1", { working: false, waiting: false, event: "Stop", workPhase: null, background: 2 });
    activity.publish("s1", { working: false, waiting: false, event: "Stop", workPhase: null, background: 1 });
    activity.publish("s1", { working: false, waiting: false, event: "Stop", workPhase: null, background: 1 });
    expect(writes.map((write) => write.background)).toEqual([2, 1]);
  });

  it("still dedups when every published field is unchanged", () => {
    const { writes, store } = recorder();
    const activity = publisher(store);
    const state = { working: true, waiting: false, event: "PreToolUse", workPhase: "implementing" } as const;
    activity.publish("s1", { ...state });
    activity.publish("s1", { ...state });
    expect(writes).toHaveLength(1);
  });

  // The caller sits on the synchronous hook path serving Claude Code's own requests.
  it("reports a failed write without throwing at the caller", async () => {
    const onError = vi.fn();
    const failing: SessionActivityStore = {
      write: async () => {
        throw new Error("offline");
      },
      remove: async () => undefined,
    };
    expect(() => publisher(failing, () => UID, onError).publish("s1", { working: true, waiting: false })).not.toThrow();
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
  });

  // Dedup is recorded optimistically, so without releasing it on failure a lost write
  // would swallow every later publish of the SAME state and strand the phone until
  // some different transition happened.
  it("retries the same state after a failed write", async () => {
    const onError = vi.fn();
    const attempts: number[] = [];
    const flaky: SessionActivityStore = {
      write: async (_uid, _hostId, _sessionId, payload) => {
        attempts.push(payload.rev);
        if (attempts.length === 1) throw new Error("offline");
      },
      remove: async () => undefined,
    };
    const activity = publisher(flaky, () => UID, onError);
    activity.publish("s1", { working: true, waiting: false });
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    activity.publish("s1", { working: true, waiting: false });
    expect(attempts).toEqual([1, 2]);
  });

  // Rolling back blindly would resurrect a state the session has already left.
  it("does not resurrect a state a newer publish superseded", async () => {
    const onError = vi.fn();
    const written: Array<{ working: boolean; waiting: boolean }> = [];
    const failFirst: SessionActivityStore = {
      write: async (_uid, _hostId, _sessionId, payload) => {
        written.push({ working: payload.working, waiting: payload.waiting });
        if (written.length === 1) throw new Error("offline");
      },
      remove: async () => undefined,
    };
    const activity = publisher(failFirst, () => UID, onError);
    activity.publish("s1", { working: true, waiting: false });
    activity.publish("s1", { working: false, waiting: true });
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    activity.publish("s1", { working: false, waiting: true });
    expect(written).toEqual([
      { working: true, waiting: false },
      { working: false, waiting: true },
    ]);
  });
});

// The OTHER write that reaches Firestore. `SessionActivity` has optional fields, so a caller
// passing `event: undefined` would take this doc down the way a stray undefined took down the
// session list (#1042) — and here the loss is silent, since nothing awaits the result. The
// `at: serverTimestamp()` sentinel has to survive that cleaning (local codex review).
describe("what actually reaches the store", () => {
  const raw = () => {
    const payloads: unknown[] = [];
    const store: SessionActivityStore = {
      write: async (_uid, _hostId, _sessionId, payload) => {
        payloads.push(payload);
      },
      remove: async () => undefined,
    };
    return { payloads, store };
  };

  it("carries no undefined key, whatever the caller passed", () => {
    const { payloads, store } = raw();
    publisher(store).publish("s1", { working: true, waiting: false, event: undefined, workPhase: undefined });
    const written = payloads[0] as Record<string, unknown>;
    expect(Object.hasOwn(written, "event")).toBe(false);
    expect(Object.hasOwn(written, "workPhase")).toBe(false);
    expect(Object.hasOwn(written, "background")).toBe(false);
    expect(written.working).toBe(true);
  });

  // An older phone reads an absent key as "no background work", so none is written for zero.
  it.each([0, -1, 1.5, Number.NaN, undefined])("writes no background key for %s", (background) => {
    const { payloads, store } = raw();
    publisher(store).publish("s1", { working: false, waiting: false, background });
    expect(Object.hasOwn(payloads[0] as Record<string, unknown>, "background")).toBe(false);
  });

  // serverTimestamp() is a class instance; flattening it would replace the timestamp with {}.
  it("leaves the server-timestamp sentinel intact", () => {
    const { payloads, store } = raw();
    publisher(store).publish("s1", { working: true, waiting: false });
    const written = payloads[0] as Record<string, unknown>;
    expect(written.at).toBeTruthy();
    expect(Object.keys(written.at as object).length > 0 || typeof written.at !== "object").toBe(true);
  });

  it("keeps a null apart from an absent key", () => {
    const { payloads, store } = raw();
    publisher(store).publish("s1", { working: false, waiting: true, event: null });
    const written = payloads[0] as Record<string, unknown>;
    expect(Object.hasOwn(written, "event")).toBe(true);
    expect(written.event).toBeNull();
  });

  // The payload names its fields one by one rather than copying the activity, which is what keeps
  // it typed without a cast — and also what would silently drop a field added to SessionActivity
  // later. `Required<>` is the tripwire: a new field stops this literal compiling, and adding it
  // here then fails the assertion until the builder carries it too.
  it("writes every field SessionActivity declares", () => {
    const full: Required<SessionActivity> = { working: true, waiting: false, event: "Stop", workPhase: "implementing", background: 3 };
    const { payloads, store } = raw();
    publisher(store).publish("s1", full);
    expect(payloads[0]).toMatchObject(full);
  });
});
