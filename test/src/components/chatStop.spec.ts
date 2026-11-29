import { describe, it, expect } from "vitest";
import { chatOfferedFor, chatStatusOf, CLEAR_BOX_AFTER_MS, STOP_SETTLE_MS } from "../../../src/components/chatStop";
import { TERMINAL_AGENTS } from "../../../common/sessionAgent";

// The chat view's rules that are not about drawing: who is offered it, how long its Stop holds the
// sends that follow, and what status it reads. Pure, so they are pinned here without
// mounting anything.
describe("chatStop", () => {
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
    expect(TERMINAL_AGENTS.filter(chatOfferedFor)).toEqual(["claude"]);
  });
});
