import { describe, it, expect } from "vitest";
import { chatOfferedFor, chatStatusOf, CLEAR_BOX_AFTER_MS, createBoxClearGate, mayClearBoxBeforeSend, STOP_SETTLE_MS } from "../../../src/components/chatStop";
import { TERMINAL_AGENTS } from "../../../common/sessionAgent";

// The chat view's rules that are not about drawing: who is offered it, when its Stop and its sends
// may write to the terminal, and what status it reads. Pure, so they are pinned here without
// mounting anything.
describe("chatStop", () => {
  it("empties the terminal's own box before a send only for a Claude it has seen finish a turn", () => {
    expect(mayClearBoxBeforeSend("claude", false, "Stop")).toBe(true);
    // Mid-turn the same key interrupts; a session nobody has reported on is not known to be idle.
    expect(mayClearBoxBeforeSend("claude", true, "Stop")).toBe(false);
    expect(mayClearBoxBeforeSend("claude", false, null)).toBe(false);
    expect(mayClearBoxBeforeSend("claude", false, "Notification")).toBe(false);
    expect(mayClearBoxBeforeSend("codex", false, "Stop")).toBe(false);
  });

  it("clears the terminal's box once per finished turn, not once per send", () => {
    const gate = createBoxClearGate();
    expect(gate.mayClear("claude", false, "Stop")).toBe(true);
    gate.sent();
    // The cell still reads "the last turn finished": nothing has reported the new one yet. A second
    // clear now would be a Ctrl-C into the turn the first message started.
    expect(gate.mayClear("claude", false, "Stop")).toBe(false);
    gate.turnStarted();
    gate.turnEnded();
    expect(gate.mayClear("claude", false, "Stop")).toBe(true);
  });

  it("does not give the clear back for a turn that was already running when the message was sent", () => {
    const gate = createBoxClearGate();
    gate.sent(); // typed while turn A runs: queued behind it
    gate.turnEnded(); // A ends — the queued message's turn has not started
    expect(gate.mayClear("claude", false, "Stop")).toBe(false);
    gate.turnStarted();
    gate.turnEnded();
    expect(gate.mayClear("claude", false, "Stop")).toBe(true);
  });

  it("holds its sends for longer than the Ctrl-C takes to follow", () => {
    expect(STOP_SETTLE_MS).toBeGreaterThan(CLEAR_BOX_AFTER_MS);
  });

  it("reads a running turn as running even while the last reply is still unread", () => {
    // A tiled chat: its replies stay unread, so the cell says `done` through the whole next turn.
    expect(chatStatusOf("done", true)).toBe("working");
    expect(chatStatusOf("done", false)).toBe("done");
    // A dialog is what the turn is stuck on, and stays what is shown.
    expect(chatStatusOf("blocked", true)).toBe("blocked");
    expect(chatStatusOf("idle", false)).toBe("idle");
  });

  it("is offered only for the agents that report being stuck on a dialog", () => {
    // Turn status is not enough: cursor and antigravity drive both dots and still cannot say when
    // an approval prompt is up, which is what keeps a message out of it.
    expect(TERMINAL_AGENTS.filter(chatOfferedFor)).toEqual(["claude", "codex"]);
  });
});
