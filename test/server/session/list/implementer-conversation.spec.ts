// @vitest-environment node
// Which session the user goes on with when they open the terminal of an implementer (#4308).
import { describe, expect, it } from "vitest";
import { conversationOf, type ConversationReads } from "../../../../server/session/list/implementer-conversation.js";

const OF = { session: "s-7", worktree: "/wt/7" };
const nothing: ConversationReads = {
  kept: async () => null,
  sessionsOf: () => [],
  running: new Set(),
  isAttached: () => false,
  isThere: async () => true,
};
const asked = (reads: Partial<ConversationReads>) => conversationOf("codex", OF, { ...nothing, ...reads });
const rollout: Partial<ConversationReads> = { kept: async () => "rollout", sessionsOf: (id) => (id === "rollout" ? ["s-7", "resumed"] : []) };

describe("what an implementer left to go on with", () => {
  it.each<[string, Partial<ConversationReads>, unknown]>([
    ["its session, while that runs", { ...rollout, running: new Set(["s-7", "other"]) }, { state: "open", id: "s-7", isAttached: false }],
    ["its session, though it has no conversation yet", { running: new Set(["s-7"]) }, { state: "open", id: "s-7", isAttached: false }],
    ["the one its conversation runs in now", { ...rollout, running: new Set(["resumed"]) }, { state: "open", id: "resumed", isAttached: false }],
    ["the conversation itself, resumed under its own id", { ...rollout, running: new Set(["rollout"]) }, { state: "open", id: "rollout", isAttached: false }],
    [
      "the one somebody looks at before another that runs",
      { ...rollout, running: new Set(["s-7", "resumed"]), isAttached: (id) => id === "resumed" },
      { state: "open", id: "resumed", isAttached: true },
    ],
    ["its conversation, when nothing runs it", rollout, { state: "open", id: "rollout", isAttached: false }],
    ["nothing, when another session alone runs", { running: new Set(["other"]) }, { state: "missing" }],
    ["nothing, when its worktree was removed", { ...rollout, isThere: async () => false }, { state: "gone" }],
    [
      "its session though the worktree was removed under it",
      { running: new Set(["s-7"]), isThere: async () => false },
      { state: "open", id: "s-7", isAttached: false },
    ],
  ])("is %s", async (_what, reads, expected) => {
    expect(await asked(reads)).toEqual(expected);
  });
});
