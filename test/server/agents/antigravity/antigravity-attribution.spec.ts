// @vitest-environment node
import { describe, it, expect } from "vitest";
import { hookConversationIdOf, watchedConversationOutcome } from "../../../../server/agents/antigravity/antigravity-attribution.js";

const OWN = "11723809-6245-4649-a089-d243228ab19b";
const OTHER = "9adf6586-78a8-43e8-819e-96d1393a371f";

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

describe("watchedConversationOutcome", () => {
  it("records when no hook has spoken", () => {
    expect(watchedConversationOutcome("a", OWN, new Map())).toBe("record");
  });

  it("records when the hooks speak only of other sessions and other conversations", () => {
    expect(watchedConversationOutcome("a", OWN, new Map([["b", OTHER]]))).toBe("record");
  });

  // The defect: the watcher took the directory another session's first prompt created.
  it("drops a conversation a hook bound to another session, keeping that claim", () => {
    expect(watchedConversationOutcome("a", OTHER, new Map([["b", OTHER]]))).toBe("drop");
  });

  it("drops an answer the session's own hook already gave", () => {
    expect(watchedConversationOutcome("a", OWN, new Map([["a", OWN]]))).toBe("drop");
  });

  it("releases a conversation when the session's own hook named a different one", () => {
    expect(watchedConversationOutcome("a", OTHER, new Map([["a", OWN]]))).toBe("release");
  });

  it("drops rather than releases when another session's hook holds it, whatever this session's hook said", () => {
    expect(
      watchedConversationOutcome(
        "a",
        OTHER,
        new Map([
          ["a", OWN],
          ["b", OTHER],
        ]),
      ),
    ).toBe("drop");
  });
});
