import { describe, it, expect } from "vitest";
import { parseSessionActivityPayload, foldCellActivity, readCellActivity, type ActivityReading } from "../../../src/composables/sessionActivity";

describe("parseSessionActivityPayload", () => {
  it("parses a normal activity push", () => {
    expect(parseSessionActivityPayload({ id: "a", working: true, waiting: false, event: "UserPromptSubmit" })).toEqual({
      id: "a",
      activity: { working: true, waiting: false, event: "UserPromptSubmit", background: 0, changedAt: null },
    });
  });

  it("parses a blocked (Notification) push", () => {
    expect(parseSessionActivityPayload({ id: "a", working: false, waiting: true, event: "Notification" })).toEqual({
      id: "a",
      activity: { working: false, waiting: true, event: "Notification", background: 0, changedAt: null },
    });
  });

  it("treats a closed push as a removal", () => {
    expect(parseSessionActivityPayload({ id: "a", working: false, event: "closed" })).toEqual({ id: "a", closed: true });
  });

  it("defaults missing flags to false / null", () => {
    expect(parseSessionActivityPayload({ id: "a" })).toEqual({
      id: "a",
      activity: { working: false, waiting: false, event: null, background: 0, changedAt: null },
    });
  });

  it("reads the background count, and a malformed one as none (#3977)", () => {
    const activityOf = (background: unknown) => {
      const update = parseSessionActivityPayload({ id: "a", background });
      return update && "activity" in update ? update.activity.background : null;
    };
    expect(activityOf(2)).toBe(2);
    expect(activityOf(-1)).toBe(0);
    expect(activityOf("2")).toBe(0);
  });

  it("rejects payloads without a string id", () => {
    expect(parseSessionActivityPayload({ working: true })).toBeNull();
    expect(parseSessionActivityPayload(null)).toBeNull();
    expect(parseSessionActivityPayload("nope")).toBeNull();
    expect(parseSessionActivityPayload({ id: 42 })).toBeNull();
  });
});

describe("foldCellActivity", () => {
  const reading = (over: Partial<ActivityReading> = {}): ActivityReading => ({
    working: false,
    waiting: false,
    event: null,
    background: 0,
    changedAt: null,
    ...over,
  });
  const DONE = reading({ waiting: true, event: "Stop", changedAt: 100 });

  it("takes the server's stamp for a session it has not seen", () => {
    expect(foldCellActivity(undefined, DONE)).toEqual({ working: false, waiting: true, event: "Stop", background: 0, since: 100 });
  });

  it("moves the time when the attention state changes", () => {
    const done = foldCellActivity(undefined, DONE);
    expect(foldCellActivity(done, reading({ working: true, changedAt: 200 })).since).toBe(200);
  });

  it("keeps the time when an update leaves the state as it was", () => {
    const done = foldCellActivity(undefined, DONE);
    // a later stamp for the same state: a memo republished, or a working flip while still waiting
    expect(foldCellActivity(done, reading({ waiting: true, working: true, event: "Stop", changedAt: 300 })).since).toBe(100);
  });

  it("tells blocked from done by the event, so a dialog opening moves the time", () => {
    const done = foldCellActivity(undefined, DONE);
    expect(foldCellActivity(done, reading({ waiting: true, event: "Notification", changedAt: 400 })).since).toBe(400);
  });

  it("keeps a change that arrives without a stamp unknown, so it never sorts as the newest", () => {
    const done = foldCellActivity(undefined, DONE);
    expect(foldCellActivity(done, reading()).since).toBeNull();
    expect(foldCellActivity(undefined, reading()).since).toBeNull();
  });

  it("does not let an unknown time be overwritten by a later unstamped row of another state", () => {
    const idle = foldCellActivity(undefined, reading());
    expect(foldCellActivity(idle, reading({ waiting: true, event: "Stop" })).since).toBeNull();
  });

  it("fills an unknown time from a later stamp for the same state", () => {
    const unknown = foldCellActivity(undefined, reading({ waiting: true, event: "Stop" }));
    expect(unknown.since).toBeNull();
    expect(foldCellActivity(unknown, DONE).since).toBe(100);
  });
});

describe("readCellActivity's changedAt", () => {
  it("keeps a usable stamp and drops anything else to null", () => {
    expect(readCellActivity({ changedAt: 42 })?.changedAt).toBe(42);
    [undefined, null, "42", -1, Number.NaN, Infinity, {}].forEach((changedAt) => expect(readCellActivity({ changedAt })?.changedAt).toBeNull());
    expect(readCellActivity("junk")).toBeNull();
  });
});
