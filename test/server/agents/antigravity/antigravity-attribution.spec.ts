// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  hookBindingFor,
  hookConversationIdOf,
  leavesAttributionToHooks,
  survivorStaysUnchecked,
  turnIsOwn,
} from "../../../../server/agents/antigravity/antigravity-attribution.js";

const OWN = "11723809-6245-4649-a089-d243228ab19b";

describe("hookConversationIdOf", () => {
  it("reads agy's conversationId", () => {
    expect(hookConversationIdOf({ conversationId: OWN, invocationNum: 0 })).toBe(OWN);
  });

  it.each([
    ["no payload", undefined],
    ["null", null],
    ["an array", [OWN]],
    ["a string payload", OWN],
    ["no conversationId", { invocationNum: 0 }],
    ["a number", { conversationId: 7 }],
    ["an empty id", { conversationId: "" }],
    ["an id that is not a uuid", { conversationId: "../brain" }],
    ["a uuid with a path after it", { conversationId: `${OWN}/x` }],
  ])("is null for %s", (_label, payload) => {
    expect(hookConversationIdOf(payload)).toBeNull();
  });
});

describe("hookBindingFor", () => {
  it("binds the first conversation the session's own turn names", () => {
    expect(hookBindingFor(undefined, true)).toBe("bind");
  });

  // An agy started from inside the session posts under its id, after the session's own first hook.
  it("ignores any hook once the session's conversation is confirmed", () => {
    expect(hookBindingFor(OWN, true)).toBe("ignore");
    expect(hookBindingFor(OWN, false)).toBe("ignore");
  });

  it("ignores a turn the session does not own, even before anything is confirmed", () => {
    expect(hookBindingFor(undefined, false)).toBe("ignore");
  });
});

describe("leavesAttributionToHooks", () => {
  it.each([
    [true, false, false, false, "hooks"],
    [true, false, false, true, "hooks"],
    [false, false, false, false, "watcher"],
    [false, false, false, true, "none"],
    [true, true, false, false, "none"],
    [false, true, false, false, "none"],
    [true, false, true, false, "none"],
    [false, false, true, false, "none"],
    [false, true, true, true, "none"],
  ] as const)("hooksReady=%s resuming=%s known=%s scheduledOrUnknown=%s is %s", (hooksReady, resuming, known, scheduled, expected) => {
    expect(leavesAttributionToHooks(hooksReady, resuming, known, scheduled)).toBe(expected);
  });
});

describe("survivorStaysUnchecked", () => {
  it.each([
    [true, false, true, true],
    [true, false, false, false],
    [true, true, true, false],
    [false, false, true, false],
    [false, false, false, false],
  ] as const)("reattached=%s confirmed=%s scheduledOrUnknown=%s is %s", (reattached, confirmed, scheduled, expected) => {
    expect(survivorStaysUnchecked(reattached, confirmed, scheduled)).toBe(expected);
  });
});

describe("turnIsOwn", () => {
  it.each([
    [true, false, true],
    [true, true, true],
    [false, false, false],
    [false, true, false],
    [undefined, false, true],
    [undefined, true, false],
  ] as const)("registered=%s scheduled=%s is %s", (registered, scheduled, expected) => {
    expect(turnIsOwn(registered, scheduled)).toBe(expected);
  });
});
