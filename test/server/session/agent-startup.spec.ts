// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

// The mark a tmux session carries, stood in for by a set: what a host restart does not empty.
const marked = new Set<string>();
const unanswered = new Set<string>();
const tmuxStartupMarked = vi.fn(async (id: string): Promise<boolean | null> => (unanswered.has(id) ? null : marked.has(id)));
const tmuxClearStartupMark = vi.fn(async (id: string) => void marked.delete(id));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({ ...(await importOriginal<object>()), tmuxStartupMarked, tmuxClearStartupMark }));

const {
  agentHeard,
  atStartupScreen,
  forgetAgentStartup,
  noteAgentHook,
  noteAgentStarted,
  noteStartupOver,
  noteStillAsking,
  noteUnattachedHook,
  settleAttached,
} = await import("../../../server/session/agent-startup.js");
const { noteInput } = await import("../../../server/session/write-to-session.js");

const SESSION = "0b7d2c1e-1111-4222-8333-944455556666";

/** What creating the tmux session does, beside what the host notes. */
function start(agent: "claude" | "codex"): void {
  if (agent === "claude") marked.add(SESSION);
  noteAgentStarted(SESSION, false, agent === "claude");
}

/** A host that restarted: nothing remembered, the session's mark as it was. */
const restartHost = (): void => forgetAgentStartup(SESSION);

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  forgetAgentStartup(SESSION);
  marked.clear();
  unanswered.clear();
  vi.clearAllMocks();
});

describe("agent startup", () => {
  it("holds a Claude the host started until its first hook", () => {
    start("claude");
    expect(atStartupScreen(SESSION)).toBe(true);
    expect(agentHeard(SESSION)).toBe(false);
    noteAgentHook(SESSION);
    expect(atStartupScreen(SESSION)).toBe(false);
    expect(agentHeard(SESSION)).toBe(true);
  });

  it("does not hold an agent nothing is awaited of", () => {
    noteAgentStarted(SESSION, false, false);
    expect(atStartupScreen(SESSION)).toBe(false);
    noteAgentStarted(SESSION, true, false);
    expect(atStartupScreen(SESSION)).toBe(false);
  });

  it("holds an attached session that may still ask, though it carries no mark, until its first hook", async () => {
    noteAgentHook(SESSION);
    noteAgentStarted(SESSION, true, true);
    noteStillAsking(SESSION);
    await settleAttached(SESSION);
    expect([atStartupScreen(SESSION), agentHeard(SESSION)]).toEqual([true, false]);
    noteAgentHook(SESSION);
    expect([atStartupScreen(SESSION), agentHeard(SESSION)]).toEqual([false, true]);
  });

  it("unsets the session's mark at the first hook, and not again at the ones after", async () => {
    start("claude");
    noteAgentHook(SESSION);
    noteAgentHook(SESSION);
    await settled();
    expect(marked.has(SESSION)).toBe(false);
    expect(tmuxClearStartupMark).toHaveBeenCalledTimes(1);
  });

  it("holds an attached session until it has been asked for its mark", async () => {
    noteAgentStarted(SESSION, true, true);
    expect(atStartupScreen(SESSION)).toBe(true);
    await settleAttached(SESSION);
    expect(atStartupScreen(SESSION)).toBe(false);
  });

  it("still holds a session at its startup screen after the host restarted", async () => {
    start("claude");
    restartHost();
    noteAgentStarted(SESSION, true, true);
    await settleAttached(SESSION);
    expect(atStartupScreen(SESSION)).toBe(true);
    noteAgentHook(SESSION);
    expect(atStartupScreen(SESSION)).toBe(false);
  });

  it("does not hold a session that passed its startup screen before the host restarted", async () => {
    start("claude");
    noteAgentHook(SESSION);
    await settled();
    restartHost();
    noteAgentStarted(SESSION, true, true);
    await settleAttached(SESSION);
    expect(atStartupScreen(SESSION)).toBe(false);
    // And the chat is told so: the restarted host remembers no hook, and the window it keeps onto
    // the terminal for a session still starting would otherwise stay open until the next message.
    expect(agentHeard(SESSION)).toBe(true);
  });

  it("holds a session created anew when the one asked about had ended before the attach", async () => {
    start("claude");
    noteAgentHook(SESSION);
    await settled();
    // Reported as an attach, but tmux created a session: it carries the mark.
    marked.add(SESSION);
    noteAgentStarted(SESSION, true, true);
    await settleAttached(SESSION);
    expect(atStartupScreen(SESSION)).toBe(true);
    expect(agentHeard(SESSION)).toBe(false);
  });

  it("reads the mark only after an unsetting under way has finished", async () => {
    start("claude");
    noteAgentHook(SESSION);
    noteAgentStarted(SESSION, true, true);
    await settleAttached(SESSION);
    expect(atStartupScreen(SESSION)).toBe(false);
  });

  it("takes a hook that arrives before the answer as the answer", async () => {
    start("claude");
    restartHost();
    noteAgentStarted(SESSION, true, true);
    const asked = settleAttached(SESSION);
    noteAgentHook(SESSION);
    await asked;
    expect(atStartupScreen(SESSION)).toBe(false);
    expect(agentHeard(SESSION)).toBe(true);
  });

  it("unsets the mark at a hook from a session the restarted host has not attached to yet", async () => {
    start("claude");
    restartHost();
    noteUnattachedHook(SESSION);
    noteUnattachedHook(SESSION);
    await settled();
    expect(tmuxClearStartupMark).toHaveBeenCalledTimes(1);
    noteAgentStarted(SESSION, true, true);
    await settleAttached(SESSION);
    expect(atStartupScreen(SESSION)).toBe(false);
  });

  it("asks again when the agent is started anew in the same session", () => {
    start("claude");
    noteAgentHook(SESSION);
    start("claude");
    expect(atStartupScreen(SESSION)).toBe(true);
    expect(agentHeard(SESSION)).toBe(false);
  });

  it("does not wait for an agent whose hooks are not installed for every session", async () => {
    start("claude");
    start("codex");
    expect(atStartupScreen(SESSION)).toBe(false);
    noteAgentStarted(SESSION, true, false);
    expect(atStartupScreen(SESSION)).toBe(false);
  });

  it("keeps an attached session held when tmux does not say whether it is marked", async () => {
    unanswered.add(SESSION);
    noteAgentStarted(SESSION, true, true);
    await settleAttached(SESSION);
    expect(atStartupScreen(SESSION)).toBe(true);
    noteAgentHook(SESSION);
    expect(atStartupScreen(SESSION)).toBe(false);
  });

  it("is not let go by a key that only moves within a dialog", () => {
    noteAgentStarted(SESSION, false, true);
    noteInput(SESSION, "\x1b[B");
    noteInput(SESSION, "y");
    expect(atStartupScreen(SESSION)).toBe(true);
  });

  it("lets go once the user types an Enter into the terminal, so an agent whose hooks never arrive is not refused for good", () => {
    noteAgentStarted(SESSION, false, true);
    noteInput(SESSION, "\r");
    expect(atStartupScreen(SESSION)).toBe(false);
    // Typing is not a hook: the host still has not heard the agent say it is past its startup screens.
    expect(agentHeard(SESSION)).toBe(false);
  });

  it.each([
    ["is not held again after a host restart once the user has typed past it and the screen was seen to be gone", true],
    ["is held again after a host restart when nothing showed that the user's Enter reached it", false],
  ])("%s", async (_what, seen) => {
    start("claude");
    noteInput(SESSION, "\r");
    if (seen) noteStartupOver(SESSION);
    await settled();
    restartHost();
    noteAgentStarted(SESSION, true, true);
    await settleAttached(SESSION);
    expect(atStartupScreen(SESSION)).toBe(!seen);
  });

  it("is not let go by the terminal's own replies, which no user typed", () => {
    noteAgentStarted(SESSION, false, true);
    // A cursor-position report the terminal answers by itself.
    noteInput(SESSION, "\x1b[12;1R");
    expect(atStartupScreen(SESSION)).toBe(true);
  });
});
