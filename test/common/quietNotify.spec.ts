import { describe, it, expect } from "vitest";
import { QUIET_SILENCED_KINDS, silencedByQuiet } from "../../common/quietNotify";
import { NOTIFY_KINDS } from "../../common/notifyKinds";
import { PUSH_KINDS } from "../../common/pushKinds";

describe("silencedByQuiet", () => {
  it("never silences a session that did not ask for it", () => {
    NOTIFY_KINDS.forEach((kind) => expect(silencedByQuiet(kind, false)).toBe(false));
  });

  it("silences a quiet session's finished turn only", () => {
    expect(NOTIFY_KINDS.filter((kind) => silencedByQuiet(kind, true))).toEqual(["finished"]);
  });

  // The reporter's answer on #4046: a worker blocked on a permission or a question may need a person.
  it("keeps every push kind but finished, so a blocked worker still reaches the phone", () => {
    expect(PUSH_KINDS.filter((kind) => !silencedByQuiet(kind, true))).toEqual(["waiting"]);
  });

  it("names only kinds that exist", () => {
    QUIET_SILENCED_KINDS.forEach((kind) => expect(NOTIFY_KINDS).toContain(kind));
  });
});
