// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { bindAntigravityConversationFromHook } from "../../../../../server/session/spawn/agents/antigravity-hook-binding.js";
import { antigravityHookConversations, claimedAntigravityConversations, ptys } from "../../../../../server/session/registry.js";

// `remember` appends to the real ~/.mulmoterminal log; this records the calls instead. The reads go
// through the same stub, so a second hook sees what the first one recorded.
const mocks = vi.hoisted(() => ({ known: new Map<string, { conversationId: string; cwd: string }>(), calls: 0 }));
vi.mock("../../../../../server/session/registry.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../../server/session/registry.js")>()),
  antigravityConversations: mocks.known,
  rememberAntigravityConversation: vi.fn((sessionId: string, conversationId: string, cwd: string) => {
    mocks.calls += 1;
    mocks.known.set(sessionId, { conversationId, cwd });
  }),
}));

const ID = "4078f9a6-4ce0-4906-a544-ca0cf917eb96";
const CONV = "11723809-6245-4649-a089-d243228ab19b";
const WRONG = "9adf6586-78a8-43e8-819e-96d1393a371f";

const cell = (agent: string, cwd = "/w") => ptys.set(ID, { cwd, agent } as never);

beforeEach(() => {
  ptys.clear();
  mocks.known.clear();
  mocks.calls = 0;
  antigravityHookConversations.clear();
  claimedAntigravityConversations.clear();
});

describe("bindAntigravityConversationFromHook", () => {
  it("maps a live agy session to the conversation its hook names, and claims it", () => {
    cell("antigravity");
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV })).toBe(true);
    expect(mocks.known.get(ID)).toEqual({ conversationId: CONV, cwd: "/w" });
    expect(claimedAntigravityConversations.has(CONV)).toBe(true);
    expect(antigravityHookConversations.get(ID)).toBe(CONV);
  });

  it("replaces a mapping the timing watcher got wrong", () => {
    cell("antigravity");
    mocks.known.set(ID, { conversationId: WRONG, cwd: "/w" });
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV })).toBe(true);
    expect(mocks.known.get(ID)?.conversationId).toBe(CONV);
  });

  it("writes nothing when the mapping is already the hook's answer", () => {
    cell("antigravity");
    bindAntigravityConversationFromHook(ID, { conversationId: CONV });
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV })).toBe(false);
    expect(mocks.calls).toBe(1);
  });

  it("re-records when the cell now runs in another directory", () => {
    cell("antigravity", "/w");
    bindAntigravityConversationFromHook(ID, { conversationId: CONV });
    cell("antigravity", "/moved");
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV })).toBe(true);
    expect(mocks.known.get(ID)?.cwd).toBe("/moved");
  });

  it.each([
    ["no live session", () => undefined],
    ["a shell cell running agy by hand", () => cell("shell")],
    ["a claude cell", () => cell("claude")],
  ])("maps nothing for %s", (_label, setup) => {
    setup();
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV })).toBe(false);
    expect(mocks.calls).toBe(0);
    expect(antigravityHookConversations.size).toBe(0);
    expect(claimedAntigravityConversations.size).toBe(0);
  });

  it.each([null, {}, { conversationId: "not-a-uuid" }, { conversationId: 1 }])("maps nothing for a payload of %j", (payload) => {
    cell("antigravity");
    expect(bindAntigravityConversationFromHook(ID, payload)).toBe(false);
    expect(mocks.calls).toBe(0);
  });
});
