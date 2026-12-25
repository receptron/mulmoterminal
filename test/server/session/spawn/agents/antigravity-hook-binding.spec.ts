// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { bindAntigravityConversationFromHook } from "../../../../../server/session/spawn/agents/antigravity-hook-binding.js";
import {
  antigravityConfirmedConversations,
  antigravityUncheckedSurvivors,
  claimedAntigravityConversations,
  ptys,
} from "../../../../../server/session/registry.js";
import { forgetTerminalLost, noteTerminalLost } from "../../../../../server/session/pty/lost-terminals.js";
import { registerCompletionHook, unregisterCompletionHook } from "../../../../../server/session/activity/completion-hooks.js";

// `remember` appends to the real ~/.mulmoterminal log; this records the calls instead. The reads go
// through the same stub, so a second hook sees what the first one recorded.
const mocks = vi.hoisted(() => ({ known: new Map<string, { conversationId: string; cwd: string }>(), calls: 0, scheduled: false, holdsAgent: true }));
vi.mock("../../../../../server/infra/process/tmux-agent-held.js", () => ({ tmuxHoldsAgentNow: () => mocks.holdsAgent }));
vi.mock("../../../../../server/session/registry.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../../server/session/registry.js")>()),
  antigravityConversations: mocks.known,
  isUserScheduledSession: () => mocks.scheduled,
  rememberAntigravityConversation: vi.fn((sessionId: string, conversationId: string, cwd: string) => {
    mocks.calls += 1;
    mocks.known.set(sessionId, { conversationId, cwd });
  }),
}));

const ID = "4078f9a6-4ce0-4906-a544-ca0cf917eb96";
const CONV = "11723809-6245-4649-a089-d243228ab19b";
const CHILD = "9adf6586-78a8-43e8-819e-96d1393a371f";

const cell = (agent: string, cwd = "/w") => ptys.set(ID, { cwd, agent } as never);

beforeEach(() => {
  ptys.clear();
  mocks.known.clear();
  mocks.calls = 0;
  mocks.scheduled = false;
  mocks.holdsAgent = true;
  antigravityUncheckedSurvivors.clear();
  antigravityConfirmedConversations.clear();
  claimedAntigravityConversations.clear();
  unregisterCompletionHook(ID);
  forgetTerminalLost(ID);
});

describe("bindAntigravityConversationFromHook", () => {
  it("maps a live agy session to the conversation its first hook names, and claims it", () => {
    cell("antigravity");
    mocks.holdsAgent = false; // Not asked for one that has a terminal.
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV })).toBe(true);
    expect(mocks.known.get(ID)).toEqual({ conversationId: CONV, cwd: "/w" });
    expect(claimedAntigravityConversations.has(CONV)).toBe(true);
    expect(antigravityConfirmedConversations.get(ID)).toBe(CONV);
  });

  it.each([
    { agent: "antigravity", maps: true },
    { agent: "shell", maps: false },
  ])("maps a session that lost its terminal as a live one, by the agent it runs: $agent", ({ agent, maps }) => {
    noteTerminalLost(ID, { cwd: "/w", agent } as never);
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV })).toBe(maps);
    expect(mocks.known.get(ID)).toEqual(maps ? { conversationId: CONV, cwd: "/w" } : undefined);
  });

  it("takes nothing for a session that was closed after it lost its terminal", () => {
    noteTerminalLost(ID, { cwd: "/w", agent: "antigravity" } as never);
    mocks.holdsAgent = false;
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV })).toBe(false);
    expect([mocks.calls, antigravityConfirmedConversations.has(ID), claimedAntigravityConversations.has(CONV)]).toEqual([0, false, false]);
  });

  // An agy started from inside the session inherits its id; its hooks come after the session's own.
  it("keeps the confirmed conversation when a later hook names another", () => {
    cell("antigravity");
    bindAntigravityConversationFromHook(ID, { conversationId: CONV });
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CHILD })).toBe(false);
    expect(mocks.known.get(ID)?.conversationId).toBe(CONV);
    expect(claimedAntigravityConversations.has(CHILD)).toBe(false);
  });

  it("keeps a conversation confirmed at spawn (a resume) against a hook naming another", () => {
    cell("antigravity");
    antigravityConfirmedConversations.set(ID, CONV);
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CHILD })).toBe(false);
    expect(mocks.calls).toBe(0);
  });

  it("does not bind a turn a scheduled run's seed did not start", () => {
    cell("antigravity");
    registerCompletionHook(ID, vi.fn(), "antigravity-hook", (prompt) => prompt === "the seed");
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CHILD, lastUserInput: "a child's prompt" })).toBe(false);
    expect(antigravityConfirmedConversations.has(ID)).toBe(false);
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV, lastUserInput: "the seed" })).toBe(true);
    expect(mocks.known.get(ID)?.conversationId).toBe(CONV);
  });

  // A reattach can carry the default workspace instead of the one the surviving agy runs in.
  it("confirms, but does not rewrite, a mapping that differs only in its directory", () => {
    cell("antigravity", "/default");
    mocks.known.set(ID, { conversationId: CONV, cwd: "/project" });
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV })).toBe(false);
    expect(mocks.calls).toBe(0);
    expect(mocks.known.get(ID)?.cwd).toBe("/project");
    expect(antigravityConfirmedConversations.get(ID)).toBe(CONV);
  });

  // Its registration is consumed when the run ends and lost on a restart; after that nothing can tell
  // the run's turns from a child agy's, so none of them binds.
  it("binds nothing for a scheduled run whose completion hook is gone", () => {
    cell("antigravity");
    mocks.scheduled = true;
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV, lastUserInput: "anything" })).toBe(false);
    expect(mocks.calls).toBe(0);
  });

  it("binds a scheduled run's seed turn while its completion hook is registered", () => {
    cell("antigravity");
    mocks.scheduled = true;
    registerCompletionHook(ID, vi.fn(), "antigravity-hook", (prompt) => prompt === "the seed");
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV, lastUserInput: "the seed" })).toBe(true);
  });

  // What the timing watcher recorded before the hook arrived was a guess, maybe another cell's.
  it("replaces the watcher's guess and gives its claim back", () => {
    cell("antigravity");
    mocks.known.set(ID, { conversationId: CHILD, cwd: "/w" });
    claimedAntigravityConversations.add(CHILD);
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV })).toBe(true);
    expect(mocks.known.get(ID)?.conversationId).toBe(CONV);
    expect(claimedAntigravityConversations.has(CHILD)).toBe(false);
  });

  it("keeps the claim on the replaced guess when another session's hook confirmed it", () => {
    cell("antigravity");
    mocks.known.set(ID, { conversationId: CHILD, cwd: "/w" });
    claimedAntigravityConversations.add(CHILD);
    antigravityConfirmedConversations.set("another", CHILD);
    bindAntigravityConversationFromHook(ID, { conversationId: CONV });
    expect(claimedAntigravityConversations.has(CHILD)).toBe(true);
  });

  // A reaped session drops its confirmation but keeps its record, and boot claims from the records.
  it("keeps the claim on the replaced guess when another session's record names it", () => {
    cell("antigravity");
    mocks.known.set(ID, { conversationId: CHILD, cwd: "/w" });
    mocks.known.set("reaped", { conversationId: CHILD, cwd: "/w" });
    claimedAntigravityConversations.add(CHILD);
    bindAntigravityConversationFromHook(ID, { conversationId: CONV });
    expect(claimedAntigravityConversations.has(CHILD)).toBe(true);
  });

  it("binds nothing for a survivor whose scheduled-run mark is not yet known", () => {
    cell("antigravity");
    antigravityUncheckedSurvivors.add(ID);
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV })).toBe(false);
    expect(mocks.calls).toBe(0);
  });

  it.each([
    ["no live session", () => undefined],
    ["a shell cell running agy by hand", () => cell("shell")],
    ["a claude cell", () => cell("claude")],
  ])("maps nothing for %s", (_label, setup) => {
    setup();
    expect(bindAntigravityConversationFromHook(ID, { conversationId: CONV })).toBe(false);
    expect(mocks.calls).toBe(0);
    expect(antigravityConfirmedConversations.size).toBe(0);
    expect(claimedAntigravityConversations.size).toBe(0);
  });

  it.each([null, {}, { conversationId: "not-a-uuid" }, { conversationId: 1 }])("maps nothing for a payload of %j", (payload) => {
    cell("antigravity");
    expect(bindAntigravityConversationFromHook(ID, payload)).toBe(false);
    expect(mocks.calls).toBe(0);
  });
});
