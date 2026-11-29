// @vitest-environment node
// The chat's sender empties Claude's input box with a Ctrl-C before it types. Stop in the chat ends
// with a Ctrl-C of its own, and Claude Code exits on a second one inside its double-press window —
// so a message sent right after Stop on a turn that had already finished must not be cleared for.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const host = vi.hoisted(() => ({
  ptys: new Map<string, unknown>(),
  activity: new Map<string, { working?: boolean }>(),
  lastHookEvent: new Map<string, string>(),
  promptCounts: new Map<string, number>(),
  promptCountWhenHostTyped: new Map<string, number>(),
}));

vi.mock("../../../server/session/registry.js", () => host);
vi.mock("../../../server/config/config-routes.js", () => ({ getTerminalSubmit: () => undefined }));

const { sendChatToSession } = await import("../../../server/session/session-input.js");
const { noteInput, forgetUserInputClock } = await import("../../../server/session/write-to-session.js");
const { CLAUDE_EXIT_WINDOW_MS, EXIT_WINDOW_MARGIN_MS } = await import("../../../server/session/ctrl-c-exit-window.js");

const CTRL_C = "\x03";
const SUBMIT_DELAY_MS = 200;
let seq = 0;

/** A Claude session that has finished its turn, and every chunk typed into it. */
function idleClaude(): { id: string; written: string[] } {
  seq += 1;
  const id = `sess-${seq}`;
  const written: string[] = [];
  host.ptys.set(id, { agent: "claude", term: { write: (chunk: string) => written.push(chunk) } });
  host.activity.set(id, { working: false });
  host.lastHookEvent.set(id, "Stop");
  return { id, written };
}

async function send(id: string): Promise<void> {
  const out = sendChatToSession(id, "next", { multiline: true });
  await vi.advanceTimersByTimeAsync(SUBMIT_DELAY_MS);
  await out;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the chat's clear after a Ctrl-C", () => {
  it("clears the box first when no Ctrl-C has reached the session", async () => {
    const { id, written } = idleClaude();
    await send(id);
    expect(written[0]?.startsWith(CTRL_C)).toBe(true);
    forgetUserInputClock(id);
  });

  it("does not clear right after Stop's Ctrl-C, which would be the press that exits Claude", async () => {
    const { id, written } = idleClaude();
    noteInput(id, CTRL_C);
    vi.advanceTimersByTime(CLAUDE_EXIT_WINDOW_MS - 300);
    await send(id);
    expect(written[0]).toBeDefined();
    expect(written.join("")).not.toContain(CTRL_C);
    expect(written[0]).toContain("next");
    forgetUserInputClock(id);
  });

  it("clears again once the window has passed", async () => {
    const { id, written } = idleClaude();
    noteInput(id, CTRL_C);
    vi.advanceTimersByTime(CLAUDE_EXIT_WINDOW_MS + EXIT_WINDOW_MARGIN_MS + 1);
    await send(id);
    expect(written[0]?.startsWith(CTRL_C)).toBe(true);
    forgetUserInputClock(id);
  });

  it("does not count a keystroke that carries no Ctrl-C", async () => {
    const { id, written } = idleClaude();
    noteInput(id, "\x1b");
    await send(id);
    expect(written[0]?.startsWith(CTRL_C)).toBe(true);
    forgetUserInputClock(id);
  });

  it("forgets the Ctrl-C with the session", async () => {
    const { id, written } = idleClaude();
    noteInput(id, CTRL_C);
    forgetUserInputClock(id);
    await send(id);
    expect(written[0]?.startsWith(CTRL_C)).toBe(true);
  });
});
