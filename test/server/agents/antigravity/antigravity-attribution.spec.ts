// @vitest-environment node
import { describe, it, expect } from "vitest";
import { hookBindingFor, hookConversationIdOf, leavesAttributionToHooks } from "../../../../server/agents/antigravity/antigravity-attribution.js";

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
    [true, false, false, "hooks"],
    [false, false, false, "watcher"],
    [true, true, false, "none"],
    [false, true, false, "none"],
    [true, false, true, "none"],
    [false, false, true, "none"],
    [false, true, true, "none"],
  ] as const)("hooksReady=%s resuming=%s known=%s is %s", (hooksReady, resuming, known, expected) => {
    expect(leavesAttributionToHooks(hooksReady, resuming, known)).toBe(expected);
  });
});
